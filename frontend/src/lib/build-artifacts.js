const MAX_FILES = 100;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_TOTAL_BYTES = 700 * 1024;

export function isSafeSourcePath(value) {
  if (typeof value !== 'string') return false;
  const path = value.trim();
  return Boolean(path)
    && path.length <= 240
    && !path.startsWith('/')
    && !/^[a-z]:/i.test(path)
    && !path.includes('\\')
    && !path.split('/').some((part) => !part || part === '.' || part === '..');
}

export function parseArtifactCodeBlocks(source) {
  const blocks = [];
  const sourceFiles = new Map();
  let totalBytes = 0;
  const codeBlockRegex = new RegExp('(?:^|\\n)\\x60\\x60\\x60([a-zA-Z0-9_./-]*)([^\\r\\n]*)\\r?\\n([\\s\\S]*?)\\r?\\n?\\x60\\x60\\x60', 'g');
  let match;

  while ((match = codeBlockRegex.exec(String(source || ''))) !== null) {
    const token = (match[1] || '').trim().toLowerCase();
    const info = (match[2] || '').trim();
    const code = (match[3] || '').trim();
    let filePath = info.match(/(?:^|\s)(?:path|file|filename)\s*=\s*["']?([^"'\s]+)/i)?.[1] || '';
    if (!filePath) filePath = info.match(/^:?([a-zA-Z0-9_@./-]+\.[a-zA-Z0-9]+)$/)?.[1] || '';
    if (!filePath && token.includes('/') && /\.[a-z0-9]+$/i.test(token)) filePath = token;

    const extension = filePath ? filePath.split('.').pop().toLowerCase() : '';
    const language = filePath
      ? ({ js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', jsx: 'jsx', tsx: 'tsx', html: 'html', htm: 'html', css: 'css', json: 'json', md: 'markdown' }[extension] || token)
      : token;
    blocks.push({ lang: language, code, filePath: filePath || null });

    if (!filePath || !isSafeSourcePath(filePath)) continue;
    const bytes = new TextEncoder().encode(code).byteLength;
    if (bytes > MAX_FILE_BYTES) continue;
    const existing = sourceFiles.get(filePath);
    if (!existing && sourceFiles.size >= MAX_FILES) continue;
    const nextTotal = totalBytes - (existing ? new TextEncoder().encode(existing.content).byteLength : 0) + bytes;
    if (nextTotal > MAX_TOTAL_BYTES) continue;
    totalBytes = nextTotal;
    sourceFiles.set(filePath, { path: filePath, content: code, language });
  }

  return { blocks, sourceFiles: [...sourceFiles.values()] };
}

export function mergeBuildSourceFiles(previous = [], updates = []) {
  const merged = new Map();
  for (const file of Array.isArray(previous) ? previous : []) {
    if (isSafeSourcePath(file?.path) && typeof file.content === 'string') merged.set(file.path, file);
  }
  for (const file of Array.isArray(updates) ? updates : []) {
    if (isSafeSourcePath(file?.path) && typeof file.content === 'string') merged.set(file.path, file);
  }
  return [...merged.values()];
}
