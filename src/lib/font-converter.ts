/**
 * 字体格式转换的纯逻辑层。
 *
 * 这里只负责「这是什么格式」「这个方向该走哪条转换路径」「OTF 输出是否安全」
 * 这类可以离线断言的规则；真正的解包、CFF↔glyf 轮廓转换与编码在
 * `font-converter-engine.ts`。
 *
 * 关键区分：
 * - TTF / OTF 是**轮廓格式**（glyf / CFF）；
 * - WOFF / WOFF2 / EOT 是**容器或包装格式**，内部仍然是 sfnt。
 *
 * 所以 TTF↔OTF 必须重建轮廓（有损），而 WOFF/WOFF2/EOT 与 sfnt 之间只是
 * 解包/重新包装（字形与表格保留）。
 */

export type FontFormat = 'ttf' | 'otf' | 'woff' | 'woff2' | 'eot';
export type SfntFlavor = 'truetype' | 'cff';

export const FONT_FORMATS: FontFormat[] = ['woff2', 'ttf', 'woff', 'eot', 'otf'];

export const FORMAT_LABELS: Record<FontFormat, string> = {
  ttf: 'TTF',
  otf: 'OTF',
  woff: 'WOFF',
  woff2: 'WOFF2',
  eot: 'EOT'
};

export const MIME_TYPES: Record<FontFormat, string> = {
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
  eot: 'application/vnd.ms-fontobject'
};

/** OTF 输出（glyf → CFF）的安全上限：超过后浏览器内存很容易撑不住。 */
export const OTF_MAX_GLYPHS = 4000;
export const OTF_MAX_BYTES = 4 * 1024 * 1024;

export const MAX_INPUT_BYTES = 64 * 1024 * 1024;

export type ConversionKind = 'copy' | 'container' | 'cff-to-truetype' | 'truetype-to-cff';

export interface ConversionPlan {
  kind: ConversionKind;
  /** 字形与表格是否原样保留；TTF↔OTF 的轮廓转换是有损的。 */
  lossless: boolean;
  outlineConversion: boolean;
  targetIsEot: boolean;
}

const tagAt = (bytes: Uint8Array, offset: number): string => {
  if (offset < 0 || offset + 4 > bytes.length) return '';
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
};

const readUint16BE = (bytes: Uint8Array, offset: number): number => {
  if (offset < 0 || offset + 2 > bytes.length) return 0;
  return (bytes[offset] << 8) | bytes[offset + 1];
};

const readUint32BE = (bytes: Uint8Array, offset: number): number => {
  if (offset < 0 || offset + 4 > bytes.length) return 0;
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
};

const readUint32LE = (bytes: Uint8Array, offset: number): number => {
  if (offset < 0 || offset + 4 > bytes.length) return 0;
  return ((bytes[offset + 3] << 24) | (bytes[offset + 2] << 16) | (bytes[offset + 1] << 8) | bytes[offset]) >>> 0;
};

const readUint16LE = (bytes: Uint8Array, offset: number): number => {
  if (offset < 0 || offset + 2 > bytes.length) return 0;
  return bytes[offset] | (bytes[offset + 1] << 8);
};

const isSfntVersion = (version: number): boolean => version === 0x00010000 || version === 0x74727565;

const isEotVersion = (version: number): boolean =>
  version === 0x00010000 || version === 0x00020001 || version === 0x00020002;

/** 通过文件头识别格式。EOT 没有统一的首四字节签名，按规范读 offset 8/34。 */
export const detectFontFormat = (bytes: Uint8Array): FontFormat | null => {
  if (!bytes || bytes.length < 4) return null;

  const signature = tagAt(bytes, 0);
  if (signature === 'wOFF') return 'woff';
  if (signature === 'wOF2') return 'woff2';

  const version = readUint32BE(bytes, 0);
  if (isSfntVersion(version)) return 'ttf';
  if (version === 0x4f54544f) return 'otf';

  if (bytes.length >= 36) {
    const eotVersion = readUint32LE(bytes, 8);
    const magic = readUint16LE(bytes, 34);
    if (isEotVersion(eotVersion) && magic === 0x504c) return 'eot';
  }

  return null;
};


/** 容器内部到底是 glyf 还是 CFF。EOT 按规范只承载 TrueType。 */
export const sfntFlavorOf = (bytes: Uint8Array, format: FontFormat): SfntFlavor | null => {
  if (format === 'eot') {
    return detectFontFormat(bytes) === 'eot' ? 'truetype' : null;
  }

  const versionOffset = format === 'woff' || format === 'woff2' ? 4 : 0;
  const version = readUint32BE(bytes, versionOffset);
  if (isSfntVersion(version)) return 'truetype';
  if (version === 0x4f54544f) return 'cff';
  return null;
};

/** 解包后 sfnt 的大致大小：用于 OTF 输出上限的预判。 */
export const totalSfntSize = (bytes: Uint8Array, format: FontFormat): number | null => {
  if (format === 'ttf' || format === 'otf') return bytes.length;
  if (format === 'woff' || format === 'woff2') {
    const size = readUint32BE(bytes, 16);
    return size > 0 ? size : null;
  }
  if (format === 'eot') {
    const size = readUint32LE(bytes, 4);
    return size > 0 ? size : null;
  }
  return null;
};

/** 从 sfnt 表目录读取 maxp.numGlyphs。 */
const sfntGlyphCount = (bytes: Uint8Array): number | null => {
  if (bytes.length < 12) return null;
  const numTables = readUint16BE(bytes, 4);
  if (numTables <= 0 || numTables > 512) return null;

  for (let index = 0; index < numTables; index += 1) {
    const record = 12 + index * 16;
    if (record + 16 > bytes.length) return null;
    if (tagAt(bytes, record) !== 'maxp') continue;
    const offset = readUint32BE(bytes, record + 8);
    if (offset + 6 > bytes.length) return null;
    return readUint16BE(bytes, offset + 4);
  }
  return null;
};

/** 从 WOFF 表目录读取 maxp；压缩过的 maxp 直接放弃（正常不会压缩 32 字节）。 */
const woffGlyphCount = (bytes: Uint8Array): number | null => {
  const numTables = readUint16BE(bytes, 12);
  if (numTables <= 0 || numTables > 512) return null;

  for (let index = 0; index < numTables; index += 1) {
    const record = 44 + index * 20;
    if (record + 20 > bytes.length) return null;
    if (tagAt(bytes, record) !== 'maxp') continue;
    const offset = readUint32BE(bytes, record + 4);
    const compLength = readUint32BE(bytes, record + 8);
    const origLength = readUint32BE(bytes, record + 12);
    if (compLength !== origLength || offset + 6 > bytes.length) return null;
    return readUint16BE(bytes, offset + 4);
  }
  return null;
};

/**
 * 读取字形数。WOFF2 / EOT 需要额外解包才能拿到，返回 null 由调用方在解包后复核。
 */
export const readGlyphCount = (bytes: Uint8Array, format: FontFormat): number | null => {
  if (format === 'ttf' || format === 'otf') return sfntGlyphCount(bytes);
  if (format === 'woff') return woffGlyphCount(bytes);
  return null;
};

export const planConversion = (
  source: FontFormat,
  target: FontFormat,
  flavor: SfntFlavor
): ConversionPlan => {
  if (source === target) {
    return { kind: 'copy', lossless: true, outlineConversion: false, targetIsEot: target === 'eot' };
  }

  // WOFF / WOFF2 可以包装任意 sfnt（glyf 或 CFF），不需要动轮廓。
  if (target === 'woff' || target === 'woff2') {
    return { kind: 'container', lossless: true, outlineConversion: false, targetIsEot: false };
  }

  if (target === 'eot') {
    return flavor === 'cff'
      ? { kind: 'cff-to-truetype', lossless: false, outlineConversion: true, targetIsEot: true }
      : { kind: 'container', lossless: true, outlineConversion: false, targetIsEot: true };
  }

  if (target === 'ttf') {
    return flavor === 'cff'
      ? { kind: 'cff-to-truetype', lossless: false, outlineConversion: true, targetIsEot: false }
      : { kind: 'container', lossless: true, outlineConversion: false, targetIsEot: false };
  }

  // target === 'otf'
  return flavor === 'cff'
    ? { kind: 'container', lossless: true, outlineConversion: false, targetIsEot: false }
    : { kind: 'truetype-to-cff', lossless: false, outlineConversion: true, targetIsEot: false };
};

export interface OtfEligibility {
  allowed: boolean;
  reason: 'ok' | 'already-cff' | 'too-large' | 'too-many-glyphs' | 'unknown-format';
  glyphCount: number | null;
  sfntSize: number | null;
}

/**
 * 判断当前字体是否适合输出为真正的 OTF（CFF）。
 *
 * - 源已经是 CFF：只需重新包装，不重建轮廓，永远允许；
 * - 源是 glyf：按解包后大小与字形数卡上限；
 * - WOFF2 / EOT 的字形数要解包后才知道，先按 sfnt 大小放行，转换器会再复核。
 */
export const otfEligibility = (bytes: Uint8Array, format: FontFormat): OtfEligibility => {
  const flavor = sfntFlavorOf(bytes, format);
  const glyphCount = readGlyphCount(bytes, format);
  const sfntSize = totalSfntSize(bytes, format);

  if (!flavor) {
    return { allowed: false, reason: 'unknown-format', glyphCount, sfntSize };
  }
  if (flavor === 'cff') {
    return { allowed: true, reason: 'already-cff', glyphCount, sfntSize };
  }
  if (sfntSize !== null && sfntSize > OTF_MAX_BYTES) {
    return { allowed: false, reason: 'too-large', glyphCount, sfntSize };
  }
  if (glyphCount !== null && glyphCount > OTF_MAX_GLYPHS) {
    return { allowed: false, reason: 'too-many-glyphs', glyphCount, sfntSize };
  }
  if (sfntSize === null) {
    return { allowed: false, reason: 'unknown-format', glyphCount, sfntSize };
  }
  return { allowed: true, reason: 'ok', glyphCount, sfntSize };
};

/** 输出文件名：保留原文件名（含中文），只替换扩展名。 */
export const outputFileName = (name: string, target: FontFormat): string => {
  const base = name
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .trim();
  return `${base || 'font'}.${target}`;
};

/** 带符号的体积变化：负数表示变小。 */
export const sizeChangePercent = (originalSize: number, outputSize: number): number => {
  if (!(originalSize > 0) || !(outputSize >= 0)) return 0;
  return ((outputSize - originalSize) / originalSize) * 100;
};

/** 用 sfnt 表目录判断是否包含某张表（可变字体提示会用到）。 */
export const hasSfntTable = (bytes: Uint8Array, tag: string): boolean => {
  if (bytes.length < 12) return false;
  const numTables = readUint16BE(bytes, 4);
  if (numTables <= 0 || numTables > 512) return false;
  for (let index = 0; index < numTables; index += 1) {
    const record = 12 + index * 16;
    if (record + 16 > bytes.length) return false;
    if (tagAt(bytes, record) === tag) return true;
  }
  return false;
};
