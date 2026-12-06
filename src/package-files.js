export const maxExtraFileBytes = 4 * 1024 * 1024;
const maxExtraBytes = 12 * 1024 * 1024;
const maxExtraFiles = 32;
export const extraFileTypes = '.lua,.animation,.png,.ogg';

const textDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function encodeExtraFile(bytes) {
  const parts = [];
  const chunkSize = 0x6000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + chunkSize))));
  }
  return parts.join('');
}

export function packageFileBytes(data) {
  if (typeof data !== 'string' || data.length > Math.ceil(maxExtraFileBytes / 3) * 4) {
    throw new Error('Use files up to 4 MiB each.');
  }
  let raw;
  try {
    raw = atob(data);
  } catch {
    throw new Error('The file data could not be read.');
  }
  if (raw.length > maxExtraFileBytes) throw new Error('Use files up to 4 MiB each.');
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export const readPackageText = (bytes) => textDecoder.decode(bytes);

export function readPackageFiles(entries, decodePng) {
  if (!Array.isArray(entries) || entries.length > maxExtraFiles) throw new Error('Use up to 32 additional package files.');
  const paths = new Set();
  const result = [];
  let total = 0;
  for (const entry of entries) {
    const path = entry?.path;
    if (typeof path !== 'string' || path.length > 120 || !/\.(lua|animation|png|ogg)$/.test(path) ||
        !path.split('/').every((part) => /^[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_-])?$/.test(part) && !reserved.test(part))) {
      throw new Error('Use a relative file path like effects/hit.png with letters, numbers, dots, dashes and underscores.');
    }
    const folded = path.toLowerCase();
    if (paths.has(folded) || [...paths].some((current) => folded.startsWith(current + '/') || current.startsWith(folded + '/'))) {
      throw new Error(path + ' conflicts with another package file.');
    }
    paths.add(folded);
    let bytes;
    try {
      bytes = packageFileBytes(entry.data);
      if (path.endsWith('.lua') || path.endsWith('.animation')) readPackageText(bytes);
      if (path.endsWith('.png')) decodePng(entry.data);
      if (path.endsWith('.ogg') && String.fromCharCode(...bytes.subarray(0, 4)) !== 'OggS') {
        throw new Error('Use an Ogg audio file.');
      }
    } catch (error) {
      throw new Error(path + ' · ' + (error instanceof TypeError ? 'Use UTF-8 text.' : error.message));
    }
    total += bytes.length;
    if (total > maxExtraBytes) throw new Error('Additional package files can use up to 12 MiB in total.');
    result.push({ path, data: entry.data, bytes });
  }
  return result;
}
