import { createHash } from 'node:crypto';
import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withWorkspaceTransaction } from '../db/pool.js';

const CATEGORIES = new Set(['all','skills','mcp','plugins','integrations']);
const SORTS = new Set(['stars','updated','forks']);
const CATEGORY_QUERY = {
  all: 'AI agent tools',
  skills: 'agent skills SKILL.md',
  mcp: 'MCP server model context protocol',
  plugins: 'AI agent plugin',
  integrations: 'AI agent integrations'
};
const CACHE_TTL_MS = 30_000;
const MAX_SKILL_BYTES = 64 * 1024;
const MAX_SKILL_CANDIDATES = 10;
const cache = new Map();
const inspectionCache = new Map();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA40 = /^[a-f0-9]{40}$/i;
const SHA256 = /^[a-f0-9]{64}$/i;
const REPO_SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;

function apiError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}
function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
function normalizeText(value, maxLength, label) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.length > maxLength || /[\u0000-\u001f]/.test(value)) {
    throw apiError(400, 'INVALID_SEARCH', label + ' is invalid.');
  }
  return value.trim();
}
function validateWorkspace(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw apiError(400, 'INVALID_WORKSPACE', 'A valid workspaceId is required.');
}
function validateRepository(owner, repo) {
  if (typeof owner !== 'string' || typeof repo !== 'string' ||
      !REPO_SEGMENT.test(owner) || !REPO_SEGMENT.test(repo) || owner === '.' || owner === '..' || repo === '.' || repo === '..') {
    throw apiError(400, 'INVALID_REPOSITORY', 'A valid public GitHub owner/repository is required.');
  }
  return { owner, repo, fullName: owner + '/' + repo };
}
function validateRepositoryFullName(value) {
  if (typeof value !== 'string' || value.length > 205) throw apiError(400, 'INVALID_REPOSITORY', 'A valid repository name is required.');
  const parts = value.split('/');
  if (parts.length !== 2) throw apiError(400, 'INVALID_REPOSITORY', 'Repository must use owner/repository format.');
  return validateRepository(parts[0], parts[1]);
}
function validateCommitSha(value) {
  if (typeof value !== 'string' || !SHA40.test(value)) throw apiError(400, 'INVALID_COMMIT', 'A full 40-character Git commit SHA is required.');
  return value.toLowerCase();
}
function validateSkillPath(value) {
  if (typeof value !== 'string' || value.length > 500 || value.startsWith('/') ||
      !value.endsWith('/SKILL.md') || value.includes('\\') ||
      value.split('/').some((part) => !part || part === '.' || part === '..' || !/^[A-Za-z0-9_.-]+$/.test(part))) {
    throw apiError(400, 'INVALID_SKILL_PATH', 'Skill path must point to a SKILL.md inside a named directory.');
  }
  return value;
}
function parseYamlScalar(value) {
  const text = String(value || '').trim();
  if (text.startsWith('"') && text.endsWith('"')) {
    try { return JSON.parse(text); } catch { throw apiError(422, 'INVALID_SKILL_MANIFEST', 'Skill frontmatter contains an invalid quoted value.'); }
  }
  if (text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replace(/''/g, "'");
  return text.replace(/\s+#.*$/, '').trim();
}
export function parseSkillManifest(content, skillPath) {
  if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') < 1 || Buffer.byteLength(content, 'utf8') > MAX_SKILL_BYTES) {
    throw apiError(422, 'INVALID_SKILL_MANIFEST', 'SKILL.md must be a UTF-8 text file no larger than 64 KiB.');
  }
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) throw apiError(422, 'INVALID_SKILL_MANIFEST', 'SKILL.md must begin with YAML frontmatter.');
  const lines = match[1].split(/\r?\n/);
  const nameLines = lines.filter((line) => /^name\\s*:/.test(line));
  const descriptionLines = lines.map((line, index) => ({ line, index })).filter(({ line }) => /^description\\s*:/.test(line));
  const nameLine = nameLines[0];
  const descriptionIndex = descriptionLines[0]?.index ?? -1;
  if (nameLines.length !== 1 || descriptionLines.length !== 1) {
    throw apiError(422, 'INVALID_SKILL_MANIFEST', 'Skill frontmatter must include exactly one name and description.');
  }
    throw apiError(422, 'INVALID_SKILL_MANIFEST', 'Skill frontmatter must include both name and description.');
  }
  const name = parseYamlScalar(nameLine.slice(nameLine.indexOf(':') + 1));
  const rawDescription = lines[descriptionIndex].slice(lines[descriptionIndex].indexOf(':') + 1).trim();
  let description;
  if (/^[|>][+-]?$/.test(rawDescription)) {
    const continuation = [];
    for (const line of lines.slice(descriptionIndex + 1)) {
      if (line && !/^\\s/.test(line)) break;
      if (line.trim()) continuation.push(line.trim());
    }
    description = continuation.join(rawDescription.startsWith('>') ? ' ' : '\\n').trim();
  } else {
    description = parseYamlScalar(rawDescription);
  }
  if (typeof name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 64 ||
      typeof description !== 'string' || description.length < 1 || description.length > 1024) {
    throw apiError(422, 'INVALID_SKILL_MANIFEST', 'Skill name or description does not meet the Agent Skills format requirements.');
  }
  const directoryName = skillPath.split('/').at(-2);
  if (directoryName !== name) throw apiError(422, 'SKILL_NAME_PATH_MISMATCH', 'The SKILL.md parent directory must match its frontmatter name.');
  return { name, description };
}

function createGitHubClient(fetchImpl) {
  async function json(path) {
    const url = new URL(path, 'https://api.github.com');
    let response;
    try {
      response = await fetchImpl(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'KEY-Extensions-Marketplace',
          ...(process.env.GITHUB_API_TOKEN ? { Authorization: 'Bearer ' + process.env.GITHUB_API_TOKEN } : {})
        },
        signal: AbortSignal.timeout(8000)
      });
    } catch {
      throw apiError(503, 'GITHUB_UNAVAILABLE', 'GitHub could not be reached. Please retry shortly.');
    }
    if (response.status === 403 || response.status === 429) {
      throw apiError(503, 'GITHUB_RATE_LIMITED', 'GitHub API is rate-limited. Please retry shortly.');
    }
    if (response.status === 404) throw apiError(404, 'GITHUB_RESOURCE_NOT_FOUND', 'The requested public GitHub repository or file was not found.');
    if (!response.ok) throw apiError(502, 'GITHUB_REQUEST_FAILED', 'GitHub returned an unsuccessful response.');
    try { return await response.json(); }
    catch { throw apiError(502, 'GITHUB_INVALID_RESPONSE', 'GitHub returned an invalid response.'); }
  }

  async function repository(owner, repo) {
    const data = await json('/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo));
    if (data.private !== false) throw apiError(404, 'GITHUB_RESOURCE_NOT_FOUND', 'Only public GitHub repositories can be inspected.');
    if (data.archived || data.disabled) throw apiError(422, 'REPOSITORY_UNAVAILABLE', 'Archived or disabled repositories cannot be saved as extensions.');
    if (typeof data.default_branch !== 'string' || !data.default_branch) throw apiError(422, 'REPOSITORY_UNAVAILABLE', 'The repository has no readable default branch.');
    return data;
  }

  async function file(owner, repo, path, ref) {
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    const data = await json('/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo) +
      '/contents/' + encodedPath + '?ref=' + encodeURIComponent(ref));
    if (data.type !== 'file' || data.encoding !== 'base64' || typeof data.content !== 'string') {
      throw apiError(422, 'INVALID_SKILL_MANIFEST', 'GitHub did not return a readable text file.');
    }
    const bytes = Buffer.from(data.content.replace(/\\s/g, ''), 'base64');
    let content;
    try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw apiError(422, 'INVALID_SKILL_MANIFEST', 'SKILL.md must contain valid UTF-8 text.'); }
    if (!Number.isSafeInteger(Number(data.size)) || bytes.byteLength !== Number(data.size) || bytes.byteLength > MAX_SKILL_BYTES) {
      throw apiError(422, 'INVALID_SKILL_MANIFEST', 'The skill file size is invalid or exceeds 64 KiB.');
      throw apiError(422, 'INVALID_SKILL_MANIFEST', 'The skill file size is invalid or exceeds 64 KiB.');
    }
    return content;
  }

  return { json, repository, file };
}

function requireAuth(req) {
  if (!req.auth?.userId) throw apiError(401, 'UNAUTHENTICATED', 'Sign in to manage workspace skills.');
}
function requireWorkspaceAdmin(role) {
  if (!['owner', 'admin'].includes(role)) throw apiError(403, 'EXTENSION_ADMIN_REQUIRED', 'Only workspace owners and admins can manage shared skills.');
}

export function createExtensionsRouter({
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  databaseContext = { withWorkspaceTransaction },
  authMiddleware,
  production = false,
  webOrigin = process.env.WEB_ORIGIN || 'http://localhost:5173'
} = {}) {
  const router = Router();
  const authenticate = authMiddleware || createAuthMiddleware({ production, databaseContext });
  const github = createGitHubClient(fetchImpl);

  function assertSameOrigin(req) {
    const origin = req.get('origin');
    if ((production && !origin) || (origin && origin !== webOrigin)) {
      throw apiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
    }
  }

  router.get('/github/search', asyncRoute(async (req, res) => {
    if (typeof fetchImpl !== 'function') throw apiError(503, 'SEARCH_UNAVAILABLE', 'GitHub search is unavailable.');
    const category = req.query.category === undefined ? 'all' : req.query.category;
    if (typeof category !== 'string' || !CATEGORIES.has(category)) {
      throw apiError(400, 'INVALID_CATEGORY', 'Choose a supported extension category.');
    }
    const query = normalizeText(req.query.q, 160, 'Search query');
    const sort = req.query.sort === undefined ? 'stars' : req.query.sort;
    if (typeof sort !== 'string' || !SORTS.has(sort)) throw apiError(400, 'INVALID_SORT', 'Sort must be stars, updated, or forks.');
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    if (!Number.isInteger(page) || page < 1 || page > 100) throw apiError(400, 'INVALID_PAGE', 'Page must be between 1 and 100.');
    const searchTerms = category === 'all' ? [query || CATEGORY_QUERY.all] : [CATEGORY_QUERY[category], query].filter(Boolean);
    const q = searchTerms.join(' ') + ' fork:false';
    const cacheKey = [category, q, sort, page].join('|');
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > now()) {
      res.setHeader('Cache-Control', 'public, max-age=15');
      res.setHeader('X-K-E-Y-Cache', 'HIT');
      return res.json(cached.payload);
    }
    const url = new URL('https://api.github.com/search/repositories');
    url.search = new URLSearchParams({ q, sort, order: 'desc', per_page: '12', page: String(page) }).toString();
    let response;
    try {
      response = await fetchImpl(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'KEY-Extensions-Marketplace',
          ...(process.env.GITHUB_API_TOKEN ? { Authorization: 'Bearer ' + process.env.GITHUB_API_TOKEN } : {})
        },
        signal: AbortSignal.timeout(8000)
      });
    } catch {
      throw apiError(503, 'GITHUB_UNAVAILABLE', 'GitHub could not be reached. Please retry shortly.');
    }
    if (response.status === 403 || response.status === 429) throw apiError(503, 'GITHUB_RATE_LIMITED', 'GitHub search is rate-limited. Please retry shortly.');
    if (!response.ok) throw apiError(502, 'GITHUB_SEARCH_FAILED', 'GitHub search returned an unsuccessful response.');
    const data = await response.json();
    const items = Array.isArray(data.items) ? data.items : [];
    const payload = {
      totalCount: Number(data.total_count) || 0,
      incompleteResults: Boolean(data.incomplete_results),
      items: items.map((repo) => ({
        id: repo.id,
        name: repo.name,
        full_name: repo.full_name,
        description: repo.description,
        html_url: repo.html_url,
        stargazers_count: repo.stargazers_count,
        forks_count: repo.forks_count,
        language: repo.language,
        updated_at: repo.updated_at,
        topics: Array.isArray(repo.topics) ? repo.topics : [],
        license: repo.license ? { spdx_id: repo.license.spdx_id, name: repo.license.name } : null,
        archived: Boolean(repo.archived),
        disabled: Boolean(repo.disabled)
      }))
    };
    cache.set(cacheKey, { expiresAt: now() + CACHE_TTL_MS, payload });
    if (cache.size > 200) {
      for (const [key, value] of cache) if (value.expiresAt <= now()) cache.delete(key);
      while (cache.size > 200) cache.delete(cache.keys().next().value);
    }
    res.setHeader('Cache-Control', 'public, max-age=15');
    res.setHeader('X-K-E-Y-Cache', 'MISS');
    return res.json(payload);
  }));

  router.get('/github/:owner/:repo/skills', asyncRoute(async (req, res) => {
    if (typeof fetchImpl !== 'function') throw apiError(503, 'SEARCH_UNAVAILABLE', 'GitHub inspection is unavailable.');
    const repository = validateRepository(req.params.owner, req.params.repo);
    const inspectionKey = repository.fullName.toLowerCase();
    const cachedInspection = inspectionCache.get(inspectionKey);
    if (cachedInspection && cachedInspection.expiresAt > now()) {
      res.setHeader('Cache-Control', 'private, max-age=15');
      return res.json(cachedInspection.payload);
    }
    const repoData = await github.repository(repository.owner, repository.repo);
    const commitData = await github.json('/repos/' + encodeURIComponent(repository.owner) + '/' +
      encodeURIComponent(repository.repo) + '/commits/' + encodeURIComponent(repoData.default_branch));
    const commitSha = validateCommitSha(commitData.sha);
    const tree = await github.json('/repos/' + encodeURIComponent(repository.owner) + '/' +
      encodeURIComponent(repository.repo) + '/git/trees/' + commitSha + '?recursive=1');
    if (tree.truncated) throw apiError(422, 'REPOSITORY_TREE_TOO_LARGE', 'GitHub could not return a complete repository tree. Inspect a smaller repository or skill folder.');
    const candidates = (Array.isArray(tree.tree) ? tree.tree : [])
      .filter((entry) => entry.type === 'blob' && typeof entry.path === 'string' &&
        entry.path.endsWith('/SKILL.md') && !entry.path.split('/').some((part) => ['.git','node_modules','vendor','dist','build'].includes(part)))
      .slice(0, MAX_SKILL_CANDIDATES);
    const skills = [];
    for (const entry of candidates) {
      try {
        const skillPath = validateSkillPath(entry.path);
        if (Number(entry.size) > MAX_SKILL_BYTES) continue;
        const content = await github.file(repository.owner, repository.repo, skillPath, commitSha);
        const manifest = parseSkillManifest(content, skillPath);
        skills.push({
          ...manifest,
          path: skillPath,
          byteLength: Buffer.byteLength(content, 'utf8'),
          manifestSha256: createHash('sha256').update(content, 'utf8').digest('hex'),
          preview: content.slice(0, 4000),
          previewTruncated: content.length > 4000
        });
      } catch (error) {
        if (error.status === 503) throw error;
        // Unsupported or malformed skills are omitted, never silently installable.
      }
    }
    const payload = {
      repository: repository.fullName,
      repositoryUrl: repoData.html_url,
      defaultBranch: repoData.default_branch,
      commitSha,
      license: repoData.license ? { spdxId: repoData.license.spdx_id, name: repoData.license.name } : null,
      skills
    };
    inspectionCache.set(inspectionKey, { expiresAt: now() + CACHE_TTL_MS, payload });
    if (inspectionCache.size > 100) inspectionCache.delete(inspectionCache.keys().next().value);
    res.setHeader('Cache-Control', 'private, max-age=15');
    return res.json(payload);
    });
  }));

  router.get('/installed', authenticate, asyncRoute(async (req, res) => {
    requireAuth(req);
    const workspaceId = req.query.workspaceId;
    validateWorkspace(workspaceId);
    const extensions = await databaseContext.withWorkspaceTransaction(req.auth.userId, workspaceId, async (db) => {
      const result = await db.query(
        "SELECT id,extension_type,repository_full_name,repository_url,commit_sha,manifest_path,manifest_sha256,name,description,license_spdx_id,status,created_at,updated_at FROM public.workspace_extensions WHERE workspace_id=$1 AND status<>'removed' ORDER BY created_at DESC,id",
        [workspaceId]
      );
      return result.rows;
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ extensions });
  }));

  router.post('/skills/install', authenticate, asyncRoute(async (req, res) => {
    requireAuth(req);
    assertSameOrigin(req);
    const body = req.body || {};
    validateWorkspace(body.workspaceId);
    if (body.confirmed !== true) throw apiError(400, 'INSTALL_CONFIRMATION_REQUIRED', 'Confirm that you reviewed this skill before saving it.');
    await databaseContext.withWorkspaceTransaction(req.auth.userId, body.workspaceId, async (_db, membership) => {
      requireWorkspaceAdmin(membership?.role);
    });
    const repository = validateRepositoryFullName(body.repositoryFullName);
    const commitSha = validateCommitSha(body.commitSha);
    const skillPath = validateSkillPath(body.skillPath);
    if (typeof body.manifestSha256 !== 'string' || !SHA256.test(body.manifestSha256)) {
      throw apiError(400, 'INVALID_MANIFEST_DIGEST', 'A SHA-256 manifest digest is required.');
    }
    const repoData = await github.repository(repository.owner, repository.repo);
    const content = await github.file(repository.owner, repository.repo, skillPath, commitSha);
    const digest = createHash('sha256').update(content, 'utf8').digest('hex');
    if (digest !== body.manifestSha256.toLowerCase()) {
      throw apiError(409, 'SKILL_CONTENT_CHANGED', 'The skill content no longer matches the inspected version. Inspect it again before saving.');
    }
    const manifest = parseSkillManifest(content, skillPath);
    const saved = await databaseContext.withWorkspaceTransaction(req.auth.userId, body.workspaceId, async (db, membership) => {
      requireWorkspaceAdmin(membership?.role);
      const result = await db.query(
        "INSERT INTO public.workspace_extensions (workspace_id,created_by,extension_type,source_type,repository_full_name,repository_url,commit_sha,manifest_path,manifest_sha256,name,description,manifest_content,license_spdx_id,status) VALUES ($1,$2,'agent_skill','github',$3,$4,$5,$6,$7,$8,$9,$10,$11,'saved') ON CONFLICT (workspace_id,repository_full_name,commit_sha,manifest_path) DO UPDATE SET manifest_sha256=EXCLUDED.manifest_sha256,manifest_content=EXCLUDED.manifest_content,license_spdx_id=EXCLUDED.license_spdx_id,status='saved',updated_at=now() RETURNING id,extension_type,repository_full_name,repository_url,commit_sha,manifest_path,manifest_sha256,name,description,license_spdx_id,status,created_at,updated_at",
        [body.workspaceId, req.auth.userId, repository.fullName, repoData.html_url || ('https://github.com/' + repository.fullName), commitSha, skillPath, digest, manifest.name, manifest.description, content, repoData.license?.spdx_id || null]
      );
      const extension = result.rows[0];
      await db.query(
        "INSERT INTO public.workspace_extension_events (workspace_id,extension_id,actor_user_id,event_type,details) VALUES ($1,$2,$3,'skill_saved',$4::jsonb)",
        [body.workspaceId, extension.id, req.auth.userId, JSON.stringify({
          repository: repository.fullName,
          commitSha,
          skillPath,
          manifestSha256: digest,
          licenseSpdxId: repoData.license?.spdx_id || null
        })]
      );
      return extension;
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({ extension: saved });
  }));

  router.delete('/installed/:id', authenticate, asyncRoute(async (req, res) => {
    requireAuth(req);
    assertSameOrigin(req);
    const workspaceId = req.body?.workspaceId;
    validateWorkspace(workspaceId);
    if (req.body?.confirmed !== true) throw apiError(400, 'UNINSTALL_CONFIRMATION_REQUIRED', 'Confirm that you want to remove this saved skill.');
    if (typeof req.params.id !== 'string' || !UUID.test(req.params.id)) throw apiError(400, 'INVALID_EXTENSION_ID', 'Extension ID is invalid.');
    const removed = await databaseContext.withWorkspaceTransaction(req.auth.userId, workspaceId, async (db, membership) => {
      requireWorkspaceAdmin(membership?.role);
      const result = await db.query(
        "UPDATE public.workspace_extensions SET status='removed',updated_at=now() WHERE workspace_id=$1 AND id=$2 AND extension_type='agent_skill' AND status<>'removed' RETURNING id,name,repository_full_name,commit_sha,manifest_path,status",
        [workspaceId, req.params.id]
      );
      if (result.rowCount !== 1) throw apiError(404, 'EXTENSION_NOT_FOUND', 'Saved skill was not found in this workspace.');
      await db.query(
        "INSERT INTO public.workspace_extension_events (workspace_id,extension_id,actor_user_id,event_type,details) VALUES ($1,$2,$3,'skill_uninstalled',$4::jsonb)",
        [workspaceId, req.params.id, req.auth.userId, JSON.stringify({ name: result.rows[0].name, repository: result.rows[0].repository_full_name })]
      );
      return result.rows[0];
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ extension: removed });
  }));

  return router;
}
