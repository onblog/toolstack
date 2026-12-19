/**
 * ID photo specifications: millimetre sizes, resolution maths and the pixel operations
 * used when swapping the backdrop.
 *
 * Kept free of the DOM so everything can be verified with plain Node
 * (see `scripts/verify-photo-spec.mts`).
 */

import type { CropRect } from './image';

export interface PhotoSpec {
  id: string;
  label: { en: string; zh: string };
  widthMm: number;
  heightMm: number;
  /** Where this size is normally required. */
  use?: { en: string; zh: string };
}

/**
 * Sizes in millimetres, as printed on the photo. Chinese ID sizes are conventionally
 * quoted in 寸; the millimetre figures below are the ones print shops actually use.
 */
export const photoSpecs: PhotoSpec[] = [
  { id: 'one-inch', label: { en: '1 inch', zh: '一寸' }, widthMm: 25, heightMm: 35, use: { en: 'forms, resumes', zh: '证件、简历' } },
  { id: 'small-one-inch', label: { en: 'Small 1 inch', zh: '小一寸' }, widthMm: 22, heightMm: 32, use: { en: 'student card', zh: '学生证' } },
  { id: 'large-one-inch', label: { en: 'Large 1 inch', zh: '大一寸' }, widthMm: 33, heightMm: 48, use: { en: 'exam registration', zh: '考试报名' } },
  { id: 'two-inch', label: { en: '2 inch', zh: '二寸' }, widthMm: 35, heightMm: 49, use: { en: 'standard ID photo', zh: '标准证件照' } },
  { id: 'small-two-inch', label: { en: 'Small 2 inch', zh: '小二寸' }, widthMm: 35, heightMm: 45, use: { en: 'passport, visa', zh: '护照、签证' } },
  { id: 'large-two-inch', label: { en: 'Large 2 inch', zh: '大二寸' }, widthMm: 35, heightMm: 53, use: { en: 'resume, portfolio', zh: '简历、作品集' } },
  { id: 'driving-licence', label: { en: 'Driving licence', zh: '驾驶证' }, widthMm: 22, heightMm: 32, use: { en: 'licence renewal', zh: '换证' } },
  { id: 'social-security', label: { en: 'Social security card', zh: '社保卡' }, widthMm: 26, heightMm: 32, use: { en: 'social security', zh: '社保' } },
  { id: 'us-visa', label: { en: 'US visa', zh: '美国签证' }, widthMm: 51, heightMm: 51, use: { en: 'DS-160', zh: 'DS-160' } },
  { id: 'japan-visa', label: { en: 'Japan visa', zh: '日本签证' }, widthMm: 45, heightMm: 45, use: { en: 'visa application', zh: '签证申请' } },
  { id: 'custom', label: { en: 'Custom size', zh: '自定义尺寸' }, widthMm: 35, heightMm: 49, use: { en: 'enter your own', zh: '自行填写' } }
];

export const findSpec = (id: string): PhotoSpec => photoSpecs.find((spec) => spec.id === id) ?? photoSpecs[3];

/** `pixels = millimetres / 25.4 * dpi`, rounded. 1 inch at 300 dpi is 295x413. */
export const mmToPixels = (mm: number, dpi: number): number => Math.round((mm / 25.4) * dpi);

export const pixelsToMm = (pixels: number, dpi: number): number => (pixels / dpi) * 25.4;

export interface PhotoTarget {
  width: number;
  height: number;
  dpi: number;
  spec: PhotoSpec;
}

export const photoTarget = (spec: PhotoSpec, dpi: number): PhotoTarget => ({
  width: mmToPixels(spec.widthMm, dpi),
  height: mmToPixels(spec.heightMm, dpi),
  dpi,
  spec
});

export const DPI_PRESETS = [300, 350, 600] as const;
export const DEFAULT_DPI = 300;

/**
 * Largest centred rectangle inside the source that matches the target ratio.
 *
 * Starting the selection here means the photo is already framed the way the spec wants,
 * so the user only has to nudge it rather than shrink it from the full image.
 */
export const coverRect = (sourceWidth: number, sourceHeight: number, targetWidth: number, targetHeight: number): CropRect => {
  if (sourceWidth <= 0 || sourceHeight <= 0 || targetWidth <= 0 || targetHeight <= 0) {
    return { x: 0, y: 0, width: Math.max(1, sourceWidth), height: Math.max(1, sourceHeight) };
  }
  if (sourceWidth * targetHeight > sourceHeight * targetWidth) {
    // Source is wider than the target: full height, narrower selection.
    const width = Math.round((sourceHeight * targetWidth) / targetHeight);
    return { x: Math.round((sourceWidth - width) / 2), y: 0, width, height: sourceHeight };
  }
  const height = Math.round((sourceWidth * targetHeight) / targetWidth);
  return { x: 0, y: Math.round((sourceHeight - height) / 2), width: sourceWidth, height };
};

export interface Backdrop {
  id: string;
  label: { en: string; zh: string };
  /** null keeps the original backdrop. */
  color: string | null;
}

/** Blue and red follow the values print shops in China usually ask for. */
export const backdrops: Backdrop[] = [
  { id: 'keep', label: { en: 'Keep original', zh: '保留原背景' }, color: null },
  { id: 'white', label: { en: 'White', zh: '白底' }, color: '#ffffff' },
  { id: 'blue', label: { en: 'Blue', zh: '蓝底' }, color: '#438edb' },
  { id: 'red', label: { en: 'Red', zh: '红底' }, color: '#d90000' }
];

export const parseHex = (hex: string): [number, number, number] => {
  const clean = hex.replace('#', '');
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16)
  ];
};

/** Average colour of the four corners, used as the backdrop to key out. */
export const sampleBackdrop = (data: Uint8ClampedArray, width: number, height: number, inset = 2): [number, number, number] => {
  const samples: Array<[number, number]> = [
    [inset, inset],
    [width - 1 - inset, inset],
    [inset, height - 1 - inset],
    [width - 1 - inset, height - 1 - inset]
  ];
  let red = 0;
  let green = 0;
  let blue = 0;
  let counted = 0;
  for (const [x, y] of samples) {
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const offset = (y * width + x) * 4;
    red += data[offset] ?? 0;
    green += data[offset + 1] ?? 0;
    blue += data[offset + 2] ?? 0;
    counted += 1;
  }
  if (counted === 0) return [255, 255, 255];
  return [Math.round(red / counted), Math.round(green / counted), Math.round(blue / counted)];
};

/**
 * Replaces the backdrop colour with `to`, feathering the edge.
 *
 * Pixels within `softness` of the sampled colour are fully replaced; between there and
 * `tolerance` the new colour is blended in proportionally, so hair and shoulders do not
 * get a hard cut-out line. Returns the number of pixels touched.
 */
export const replaceBackdrop = (
  data: Uint8ClampedArray,
  from: [number, number, number],
  to: [number, number, number],
  tolerance = 60,
  softness = 24
): number => {
  let touched = 0;
  for (let i = 0; i < data.length; i += 4) {
    const distance = Math.max(
      Math.abs((data[i] ?? 0) - from[0]),
      Math.abs((data[i + 1] ?? 0) - from[1]),
      Math.abs((data[i + 2] ?? 0) - from[2])
    );
    if (distance >= tolerance) continue;
    const mix = distance <= softness ? 1 : (tolerance - distance) / Math.max(1, tolerance - softness);
    data[i] = Math.round((data[i] ?? 0) * (1 - mix) + to[0] * mix);
    data[i + 1] = Math.round((data[i + 1] ?? 0) * (1 - mix) + to[1] * mix);
    data[i + 2] = Math.round((data[i + 2] ?? 0) * (1 - mix) + to[2] * mix);
    touched += 1;
  }
  return touched;
};

/** Exam portals usually cap the upload, 20 KB and 50 KB being the common limits. */
export const SIZE_LIMITS = [20, 30, 50, 100, 200, 500] as const;

export const fileSizeLabel = (kb: number): string => `${kb} KB`;
