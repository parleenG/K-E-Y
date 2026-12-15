const TEXT_EXTENSIONS = new Set([
  'c', 'cc', 'conf', 'css', 'csv', 'go', 'h', 'hpp', 'html', 'ini', 'java',
  'js', 'jsx', 'json', 'jsonl', 'log', 'md', 'mjs', 'py', 'rb', 'rs', 'sh', 'sql', 'svg',
  'toml', 'ts', 'tsx', 'txt', 'xml', 'yaml', 'yml'
]);

export const MAX_ORCHESTRATION_FILES = 4;
export const MAX_ORCHESTRATION_FILE_BYTES = 256 * 1024;
export const MAX_ORCHESTRATION_TOTAL_BYTES = 512 * 1024;

export function getOrchestrationAttachmentError(file) {
  if (!file || typeof file.name !== 'string') return 'Choose a valid file.';
  if (file.size > MAX_ORCHESTRATION_FILE_BYTES) return 'Files must be 256 KB or smaller.';

  const extension = file.name.toLowerCase().split('.').pop();
  const isTextMime = typeof file.type === 'string' && (
    file.type.startsWith('text/') ||
    ['application/json', 'application/javascript', 'application/xml', 'application/yaml', 'image/svg+xml'].includes(file.type)
  );
  if (!TEXT_EXTENSIONS.has(extension) && !isTextMime) {
    return 'This composer accepts text files only. PDF and other document extraction is not available here.';
  }
  return null;
}

export function growComposerTextarea(element, maxHeight = 240) {
  if (!element?.style) return;
  element.style.height = 'auto';
  const height = Math.min(element.scrollHeight || 0, maxHeight);
  if (height > 0) element.style.height = `${height}px`;
  element.style.overflowY = (element.scrollHeight || 0) > maxHeight ? 'auto' : 'hidden';
}
