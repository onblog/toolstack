/**
 * Rules behind the SVG → PNG / JPG / ICO converter.
 *
 * The canvas work (decoding, rasterising, building the ICO container) lives in
 * `src/scripts/svg-converter.ts` and `src/lib/image.ts`. Everything that is only
 * string or number arithmetic lives here, so `scripts/verify-svg-converter.mts`
 * can check the tricky rules — unit parsing, viewBox fallbacks, name cleaning —
 * with plain Node and no DOM.
 */

export type SvgFormat = 'png' | 'jpg' | 'ico';

export interface SvgSize {
  width: number;
  height: number;
}

/** Largest edge we rasterise. Beyond this the canvas blows up on low-memory devices. */
export const MAX_EDGE = 4096;

/** Preset squares offered next to the width/height fields. */
export const SIZE_PRESETS = [16, 32, 64, 128, 256, 512, 1024];

/** Sizes packed into one .ico. 256 is the container's ceiling. */
export const ICO_SIZES = [16, 32, 48, 64, 128, 256];

export const FORMATS: SvgFormat[] = ['png', 'jpg', 'ico'];

export const FORMAT_MIME: Record<SvgFormat, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  ico: 'image/x-icon'
};

/** JPG has no alpha channel, so that format always paints a background. */
export const needsBackground = (format: SvgFormat): boolean => format === 'jpg';

/** Only JPG uses the quality slider; PNG and ICO are lossless. */
export const isLossy = (format: SvgFormat): boolean => format === 'jpg';

export const formatMime = (format: SvgFormat): string => FORMAT_MIME[format];

/** The file extension equals the format id for all three targets. */
export const formatExtension = (format: SvgFormat): string => format;

export const isSvgFormat = (value: string): value is SvgFormat =>
  value === 'png' || value === 'jpg' || value === 'ico';

/** CSS absolute units in CSS pixels; a bare number is already px. */
const UNIT_SCALE: Record<string, number> = {
  '': 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  mm: 96 / 25.4,
  cm: 96 / 2.54,
  in: 96
};

/**
 * Parses one SVG length attribute into CSS pixels.
 *
 * Returns null for anything we cannot resolve without a layout pass: percentages,
 * unknown keywords and malformed values. `em` / `ex` use the browser defaults
 * (16px / 8px) so an icon that sizes itself in em still converts.
 */
export const parseLength = (value: string | null | undefined): number | null => {
  const text = (value ?? '').trim();
  if (!text) return null;
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*([a-zA-Z%]*)$/.exec(text);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return null;
  const unit = match[2].toLowerCase();
  if (unit === '%') return null;
  if (unit === 'em') return amount * 16;
  if (unit === 'ex') return amount * 8;
  const scale = UNIT_SCALE[unit];
  return scale === undefined ? null : amount * scale;
};

/** Reads the `width` / `height` of a `viewBox`; the trailing two numbers are the size. */
export const parseViewBox = (value: string | null | undefined): SvgSize | null => {
  const parts = (value ?? '').trim().split(/[\s,]+/).filter(Boolean);
  if (parts.length !== 4) return null;
  const numbers = parts.map(Number);
  if (numbers.some((part) => !Number.isFinite(part))) return null;
  const width = numbers[2];
  const height = numbers[3];
  return width > 0 && height > 0 ? { width, height } : null;
};

/** The opening `<svg …>` tag, or null when the text is not SVG at all. */
export const rootTagOf = (source: string): string | null => /<svg\b[^>]*>/i.exec(source)?.[0] ?? null;

/**
 * Reads one attribute from a tag string, single or double quoted.
 *
 * The name must be preceded by whitespace, not merely by a word boundary:
 * `stroke-width="2"` contains a `-width=` that a `\bwidth` anchor would happily
 * match, which would then be reported as the icon's own width.
 */
export const attributeOf = (tag: string, name: string): string | null => {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
  if (!match) return null;
  return match[2] ?? match[3] ?? null;
};

/**
 * The size the file declares for itself: width/height when both are absolute and
 * usable, otherwise the viewBox. A file with neither is unresolvable.
 */
export const intrinsicSize = (source: string): SvgSize | null => {
  const tag = rootTagOf(source);
  if (!tag) return null;
  const width = parseLength(attributeOf(tag, 'width'));
  const height = parseLength(attributeOf(tag, 'height'));
  if (width !== null && height !== null && width > 0 && height > 0) return { width, height };
  return parseViewBox(attributeOf(tag, 'viewBox'));
};

/** Declared aspect ratio (height / width), or null when the file declares no size. */
export const aspectRatio = (source: string): number | null => {
  const size = intrinsicSize(source);
  return size ? size.height / size.width : null;
};

/** Keeps a dimension inside 1..max and on a whole pixel. */
export const clampEdge = (value: number, max = MAX_EDGE): number => {
  if (!Number.isFinite(value) || value <= 0) return 1;
  return Math.min(max, Math.max(1, Math.round(value)));
};

/** The paired dimension for a locked aspect ratio; a locked ratio of 0 falls back to square. */
export const heightForWidth = (width: number, ratio: number | null): number =>
  clampEdge(width * (ratio !== null && Number.isFinite(ratio) && ratio > 0 ? ratio : 1));

/** Drops invalid and duplicate ICO sizes, ascending. */
export const normaliseIcoSizes = (input: readonly number[]): number[] => [
  ...new Set(input.filter((size) => Number.isInteger(size) && size >= 1 && size <= 256))
].sort((a, b) => a - b);

const DIMENSION_ATTR = /\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/gi;

const numberText = (value: number): string =>
  Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));

/**
 * Rewrites the opening tag so the SVG decodes at exactly `width × height`.
 *
 * Three fixes are applied because pasted markup is rarely complete:
 * 1. a missing `xmlns` is added — without it an `<img>` refuses to decode the blob;
 * 2. a missing `viewBox` is synthesised from the declared size — without it the
 *    drawing keeps its intrinsic coordinates and ignores the canvas size;
 * 3. declared width/height are replaced with the requested ones.
 *
 * Returns null when the text has no usable `<svg>` root at all.
 */
export const normaliseSvg = (source: string, size: SvgSize): string | null => {
  const tag = rootTagOf(source);
  if (!tag) return null;

  const width = clampEdge(size.width);
  const height = clampEdge(size.height);
  const declared = intrinsicSize(source) ?? { width, height };

  let next = tag.replace(DIMENSION_ATTR, '');
  if (!/\sxmlns\s*=/i.test(next)) {
    next = next.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\sviewBox\s*=/i.test(next)) {
    next = next.replace(
      /^<svg/i,
      `<svg viewBox="0 0 ${numberText(declared.width)} ${numberText(declared.height)}"`
    );
  }

  const parts = /^(.*?)(\s*\/?>)$/s.exec(next);
  const head = parts?.[1] ?? next;
  const tail = parts?.[2] ?? '>';
  return source.replace(tag, `${head} width="${width}" height="${height}"${tail}`);
};

/**
 * A download-safe stem for the SVG: no directories, no extension, no characters
 * that upset a file system. Falls back to `svg-image` for empty input.
 */
export const baseName = (name: string): string => {
  const withoutPath = (name ?? '').trim().split(/[\\/]/).pop() ?? '';
  const stem = withoutPath.replace(/\.[^.]+$/, '');
  const safe = stem.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '');
  return safe || 'svg-image';
};
