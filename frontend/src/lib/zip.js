const encoder = new TextEncoder();
const MAX_FILES = 101;
const MAX_TOTAL_BYTES = 2 * 1024 * 1024;

function safePath(value) {
  if (typeof value !== 'string') return false;
  const path = value.trim();
  return Boolean(path)
    && path.length <= 240
    && !path.startsWith('/')
    && !/^[a-z]:/i.test(path)
    && !path.includes('\\')
    && !path.split('/').some((part) => !part || part === '.' || part === '..');
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function header(size, signature) {
  const bytes = new Uint8Array(size);
  new DataView(bytes.buffer).setUint32(0, signature, true);
  return bytes;
}

export function createZipBlob(files) {
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) {
    throw new Error('A project ZIP must contain between 1 and 101 files.');
  }

  const seen = new Set();
  let totalBytes = 0;
  const entries = files.map((file) => {
    const path = typeof file?.path === 'string' ? file.path.trim() : '';
    if (!safePath(path) || seen.has(path) || typeof file?.content !== 'string') {
      throw new Error('The project contains an invalid or duplicate file path.');
    }
    seen.add(path);
    const name = encoder.encode(path);
    const data = encoder.encode(file.content);
    totalBytes += data.byteLength;
    if (totalBytes > MAX_TOTAL_BYTES) {
      throw new Error('The project exceeds the 2 MB ZIP export limit.');
    }
    return { name, data, crc: crc32(data), offset: 0 };
  });

  const localParts = [];
  const centralParts = [];
  let localOffset = 0;

  for (const entry of entries) {
    const local = header(30, 0x04034b50);
    const localView = new DataView(local.buffer);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint32(14, entry.crc, true);
    localView.setUint32(18, entry.data.byteLength, true);
    localView.setUint32(22, entry.data.byteLength, true);
    localView.setUint16(26, entry.name.byteLength, true);
    localView.setUint16(28, 0, true);
    entry.offset = localOffset;
    localParts.push(local, entry.name, entry.data);
    localOffset += local.byteLength + entry.name.byteLength + entry.data.byteLength;

    const central = header(46, 0x02014b50);
    const centralView = new DataView(central.buffer);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint32(16, entry.crc, true);
    centralView.setUint32(20, entry.data.byteLength, true);
    centralView.setUint32(24, entry.data.byteLength, true);
    centralView.setUint16(28, entry.name.byteLength, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, entry.offset, true);
    centralParts.push(central, entry.name);
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.byteLength, 0);
  const end = header(22, 0x06054b50);
  const endView = new DataView(end.buffer);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, localOffset, true);
  endView.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, end], { type: 'application/zip' });
}
