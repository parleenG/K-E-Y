import { Router } from 'express';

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
const cache = new Map();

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

export function createExtensionsRouter({ fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  const router = Router();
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
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'KEY-Extensions-Marketplace'
    };
    if (process.env.GITHUB_API_TOKEN) headers.Authorization = 'Bearer ' + process.env.GITHUB_API_TOKEN;
    let response;
    try {
      response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(8000) });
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
  return router;
}
