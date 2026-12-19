/**
 * Image metadata readers: JPEG/EXIF, PNG text chunks and WebP containers.
 *
 * Everything here works on a byte array and never touches the DOM, so the parsers can
 * be verified against hand-built byte sequences (see `scripts/verify-image-metadata.mts`).
 * All reads are bounds-checked: a truncated or hostile file must return partial data,
 * not throw.
 */

export interface MetadataEntry {
  /** Display group, e.g. `EXIF`, `Camera`, `GPS`. */
  group: string;
  label: string;
  value: string;
}

export interface MetadataResult {
  /** Detected container, or `unknown`. */
  format: 'jpeg' | 'png' | 'webp' | 'gif' | 'unknown';
  /** Image dimensions when the container states them. */
  width?: number;
  height?: number;
  entries: MetadataEntry[];
  /** Raw text chunks keyed by their keyword. */
  textChunks: Record<string, string>;
  /** True when at least one parser recognised a structure. */
  parsed: boolean;
}

const ascii = (bytes: Uint8Array, start: number, length: number): string => {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    const byte = bytes[start + i];
    if (byte === undefined) break;
    out += String.fromCharCode(byte);
  }
  return out;
};

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0): boolean =>
  signature.every((byte, index) => bytes[offset + index] === byte);

export const detectFormat = (bytes: Uint8Array): MetadataResult['format'] => {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return 'png';
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return 'gif';
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  return 'unknown';
};

// ---------------------------------------------------------------- PNG

export interface PngChunk {
  type: string;
  length: number;
  dataStart: number;
}

/** Walks the chunk list. The 8-byte signature is skipped; IHDR onwards is returned. */
export const parsePngChunks = (bytes: Uint8Array): { chunks: PngChunk[]; width?: number; height?: number } => {
  const chunks: PngChunk[] = [];
  let width: number | undefined;
  let height: number | undefined;
  if (!startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return { chunks };

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = ascii(bytes, offset + 4, 4);
    const dataStart = offset + 8;
    if (length > bytes.length - dataStart - 4 || length < 0) break;
    chunks.push({ type, length, dataStart });
    if (type === 'IHDR' && length >= 8) {
      width = view.getUint32(dataStart);
      height = view.getUint32(dataStart + 4);
    }
    if (type === 'IEND') break;
    offset = dataStart + length + 4;
  }
  return { chunks, width, height };
};

const parsePngText = (bytes: Uint8Array, chunk: PngChunk): [string, string] | null => {
  const raw = bytes.subarray(chunk.dataStart, chunk.dataStart + chunk.length);
  const separator = raw.indexOf(0);
  if (separator <= 0) return null;
  const keyword = ascii(raw, 0, separator);

  if (chunk.type === 'tEXt') {
    return [keyword, ascii(raw, separator + 1, raw.length - separator - 1)];
  }
  if (chunk.type === 'iTXt') {
    // keyword \0 compressionFlag compressionMethod language \0 translated \0 text
    const compressionFlag = raw[separator + 1] ?? 0;
    if (compressionFlag !== 0) return [keyword, ''];
    let cursor = separator + 3;
    const languageEnd = raw.indexOf(0, cursor);
    if (languageEnd < 0) return [keyword, ''];
    cursor = languageEnd + 1;
    const translatedEnd = raw.indexOf(0, cursor);
    if (translatedEnd < 0) return [keyword, ''];
    return [keyword, ascii(raw, translatedEnd + 1, raw.length - translatedEnd - 1)];
  }
  return null;
};

// ---------------------------------------------------------------- EXIF

interface IfdContext {
  view: DataView;
  bytes: Uint8Array;
  /** `II` = little endian, `MM` = big endian. */
  little: boolean;
  tiffStart: number;
}

const TYPE_SIZES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

const readTagValue = (context: IfdContext, type: number, count: number, valueOffset: number): string | number | null => {
  const size = TYPE_SIZES[type];
  if (!size) return null;
  const total = size * count;
  const { view, bytes, little } = context;
  // Values of four bytes or fewer live inline in the entry itself.
  const base = total <= 4 ? valueOffset : context.tiffStart + view.getUint32(valueOffset, little);
  if (base < 0 || base + total > bytes.length) return null;

  switch (type) {
    case 1:
    case 7:
      return Array.from(bytes.subarray(base, base + Math.min(count, 32)))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join(' ');
    case 2:
      return ascii(bytes, base, count).replace(/\0+$/, '');
    case 3:
      return view.getUint16(base, little);
    case 4:
      return view.getUint32(base, little);
    case 9:
      return view.getInt32(base, little);
    case 5:
    case 10: {
      const numerator = type === 5 ? view.getUint32(base, little) : view.getInt32(base, little);
      const denominator = type === 5 ? view.getUint32(base + 4, little) : view.getInt32(base + 4, little);
      if (denominator === 0) return null;
      return numerator / denominator;
    }
    default:
      return null;
  }
};

/** Human labels for the tags worth showing; anything else is skipped. */
const TAG_LABELS: Record<number, [string, string]> = {
  0x010f: ['Camera', 'Make'],
  0x0110: ['Camera', 'Model'],
  0x0112: ['Image', 'Orientation'],
  0x011a: ['Image', 'XResolution'],
  0x011b: ['Image', 'YResolution'],
  0x0131: ['Image', 'Software'],
  0x0132: ['Image', 'DateTime'],
  0x829a: ['Exposure', 'ExposureTime'],
  0x829d: ['Exposure', 'FNumber'],
  0x8827: ['Exposure', 'ISO'],
  0x9003: ['Exposure', 'DateTimeOriginal'],
  0x920a: ['Exposure', 'FocalLength'],
  0x9286: ['Exposure', 'UserComment'],
  0xa002: ['Image', 'PixelXDimension'],
  0xa003: ['Image', 'PixelYDimension'],
  0xa405: ['Exposure', 'FocalLengthIn35mm'],
  0xa432: ['Exposure', 'LensSpecification'],
  0xa434: ['Camera', 'LensModel'],
  0x0001: ['GPS', 'LatitudeRef'],
  0x0002: ['GPS', 'Latitude'],
  0x0003: ['GPS', 'LongitudeRef'],
  0x0004: ['GPS', 'Longitude'],
  0x0006: ['GPS', 'Altitude'],
  0x8298: ['Image', 'Copyright'],
  0x010e: ['Image', 'ImageDescription'],
  0x0100: ['Image', 'ImageWidth'],
  0x0101: ['Image', 'ImageLength']
};

const readIfd = (context: IfdContext, offset: number, entries: MetadataEntry[], depth = 0): void => {
  if (depth > 3) return;
  const { view, little } = context;
  const absolute = context.tiffStart + offset;
  if (absolute + 2 > context.bytes.length) return;
  const count = view.getUint16(absolute, little);
  if (count > 512) return;

  for (let i = 0; i < count; i += 1) {
    const entryStart = absolute + 2 + i * 12;
    if (entryStart + 12 > context.bytes.length) return;
    const tag = view.getUint16(entryStart, little);
    const type = view.getUint16(entryStart + 2, little);
    const itemCount = view.getUint32(entryStart + 4, little);
    const valueOffset = entryStart + 8;

    if (tag === 0x8769) {
      const sub = readTagValue(context, type, itemCount, valueOffset);
      if (typeof sub === 'number') readIfd(context, sub, entries, depth + 1);
      continue;
    }
    if (tag === 0x8825) {
      const sub = readTagValue(context, type, itemCount, valueOffset);
      if (typeof sub === 'number') readIfd(context, sub, entries, depth + 1);
      continue;
    }

    const label = TAG_LABELS[tag];
    if (!label) continue;
    const value = readTagValue(context, type, itemCount, valueOffset);
    if (value === null || value === '') continue;
    entries.push({ group: label[0], label: label[1], value: formatTagValue(tag, value, itemCount) });
  }
};

const formatTagValue = (tag: number, value: string | number, count: number): string => {
  if (typeof value === 'string') return value.trim();
  if (tag === 0x829a && value > 0) return value < 1 ? `1/${Math.round(1 / value)} s` : `${value} s`;
  if (tag === 0x829d) return `f/${value}`;
  if (tag === 0x920a || tag === 0xa405) return `${value} mm`;
  if (tag === 0x0006) return `${value} m`;
  if (tag === 0x0112) {
    return ['', 'Normal', 'Mirrored', 'Rotated 180', 'Mirrored + 180', 'Mirrored + 90 CW', 'Rotated 90 CW', 'Mirrored + 90 CCW', 'Rotated 90 CCW'][value] ?? String(value);
  }
  if (tag === 0x0002 || tag === 0x0004) return `${value} (${count} values)`;
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
};

/**
 * Reads an EXIF block. `payload` must start at the TIFF header (the `Exif\0\0` prefix
 * is stripped by the caller).
 */
export const parseExif = (payload: Uint8Array): MetadataEntry[] => {
  const entries: MetadataEntry[] = [];
  if (payload.length < 8) return entries;
  const order = ascii(payload, 0, 2);
  if (order !== 'II' && order !== 'MM') return entries;
  const little = order === 'II';
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  if (view.getUint16(2, little) !== 42) return entries;
  const ifdOffset = view.getUint32(4, little);
  readIfd({ view, bytes: payload, little, tiffStart: 0 }, ifdOffset, entries);
  return entries;
};

/** Finds the APP1 marker and returns the EXIF payload, or null. */
export const extractJpegExif = (bytes: Uint8Array): Uint8Array | null => {
  if (!startsWith(bytes, [0xff, 0xd8])) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xda || marker === 0xd9) break;
    const length = view.getUint16(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) break;
    if (marker === 0xe1 && ascii(bytes, offset + 4, 6) === 'Exif\0\0') {
      return bytes.subarray(offset + 10, offset + 2 + length);
    }
    offset += 2 + length;
  }
  return null;
};

export const readJpegSize = (bytes: Uint8Array): { width?: number; height?: number } => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 9 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xda || marker === 0xd9) break;
    const length = view.getUint16(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) break;
    // SOF0..SOF15 except DHT (c4), JPG (c8) and DAC (cc) carry the frame size.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
    }
    offset += 2 + length;
  }
  return {};
};

// ---------------------------------------------------------------- WebP

export const readWebpChunks = (bytes: Uint8Array): MetadataEntry[] => {
  const entries: MetadataEntry[] = [];
  if (ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') return entries;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = ascii(bytes, offset, 4);
    const size = view.getUint32(offset + 4, true);
    if (size > bytes.length - offset - 8) break;
    if (type === 'EXIF') entries.push({ group: 'Image', label: 'EXIF chunk', value: `${size} bytes` });
    if (type === 'XMP ') entries.push({ group: 'Image', label: 'XMP chunk', value: `${size} bytes` });
    if (type === 'ICCP') entries.push({ group: 'Image', label: 'ICC profile', value: `${size} bytes` });
    if (type === 'VP8X' && size >= 10) {
      const width = 1 + (bytes[offset + 12] ?? 0) + ((bytes[offset + 13] ?? 0) << 8) + ((bytes[offset + 14] ?? 0) << 16);
      const height = 1 + (bytes[offset + 15] ?? 0) + ((bytes[offset + 16] ?? 0) << 8) + ((bytes[offset + 17] ?? 0) << 16);
      entries.push({ group: 'Image', label: 'Canvas', value: `${width} × ${height}` });
    }
    offset += 8 + size + (size % 2);
  }
  return entries;
};

// ---------------------------------------------------------------- entry point

export const readMetadata = (bytes: Uint8Array): MetadataResult => {
  const format = detectFormat(bytes);
  const result: MetadataResult = { format, entries: [], textChunks: {}, parsed: false };

  if (format === 'png') {
    const { chunks, width, height } = parsePngChunks(bytes);
    result.width = width;
    result.height = height;
    if (chunks.length > 0) result.parsed = true;
    for (const chunk of chunks) {
      if (chunk.type !== 'tEXt' && chunk.type !== 'iTXt') continue;
      const text = parsePngText(bytes, chunk);
      if (text && text[0]) result.textChunks[text[0]] = text[1];
    }
    result.entries.push({ group: 'Image', label: 'Chunks', value: String(chunks.length) });
    result.entries.push({ group: 'Image', label: 'Color type', value: String(bytes[25] ?? '?') });
  }

  if (format === 'jpeg') {
    const size = readJpegSize(bytes);
    result.width = size.width;
    result.height = size.height;
    const exif = extractJpegExif(bytes);
    if (exif) {
      result.parsed = true;
      result.entries.push(...parseExif(exif));
    }
  }

  if (format === 'webp') {
    const webpEntries = readWebpChunks(bytes);
    if (webpEntries.length > 0) result.parsed = true;
    result.entries.push(...webpEntries);
  }

  return result;
};

/** Stable Diffusion and ComfyUI both stash their parameters in PNG text chunks. */
export const GENERATION_KEYS = ['parameters', 'prompt', 'workflow', 'Comment', 'Description', 'Software', 'Author', 'Title', 'Copyright'];

export const findGenerationData = (chunks: Record<string, string>): Record<string, string> => {
  const found: Record<string, string> = {};
  for (const key of Object.keys(chunks)) {
    if (GENERATION_KEYS.some((candidate) => candidate.toLowerCase() === key.toLowerCase())) {
      found[key] = chunks[key];
    }
  }
  return found;
};
