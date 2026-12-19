/**
 * 人像抠图的合成层。
 *
 * 分割本身由 MediaPipe 的 Selfie Segmentation 完成（在 `src/scripts/cutout.ts`
 * 里动态加载），这里放的是拿到置信度遮罩之后的确定性处理：阈值与羽化、把遮罩
 * 合成为带 alpha 的像素、背景替换、统计。
 *
 * 为什么要单独处理边缘：模型输出的是每像素 0–1 的置信度，直接乘 255 会得到一层
 * 灰蒙蒙的半透明边缘（头发、肩膀尤其明显）。所以先把置信度映射成 alpha：以阈值为
 * 中心做一段线性过渡，过渡带内的值保留渐变（保住发丝），带外的值直接压到 0 或 1
 * （去掉灰边）。
 */

/** 遮罩的阈值与过渡带宽度，都是 0–1。 */
export interface AlphaOptions {
  /** 置信度低于它视为背景。 */
  threshold: number;
  /** 过渡带总宽度；0 表示硬边。 */
  feather: number;
}

export const ALPHA_LIMITS = {
  threshold: [0, 1],
  feather: [0, 1]
} as const;

export const DEFAULT_ALPHA: AlphaOptions = { threshold: 0.5, feather: 0.25 };

export const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

/**
 * 单点置信度 → alpha（0–1）。过渡带内线性插值，带外二值化。
 */
export const resolveAlpha = (value: number, threshold: number, feather: number): number => {
  const t = clamp(threshold, ALPHA_LIMITS.threshold[0], ALPHA_LIMITS.threshold[1]);
  const f = clamp(feather, ALPHA_LIMITS.feather[0], ALPHA_LIMITS.feather[1]);
  if (f <= 0) return value >= t ? 1 : 0;
  const low = t - f / 2;
  const high = t + f / 2;
  if (value <= low) return 0;
  if (value >= high) return 1;
  return (value - low) / (high - low);
};

export interface MaskStats {
  width: number;
  height: number;
  /** 被判定为前景的像素数（alpha 过半）。 */
  foreground: number;
  total: number;
  ratio: number;
  /** 前景包围盒 `[minX, minY, maxX, maxY]`，没有前景时为 null。 */
  bbox: [number, number, number, number] | null;
  /** 置信度的均值，用来判断模型是否真的识别到了人。 */
  mean: number;
}

/**
 * 统计遮罩。`mean` 接近 0 或 1 都值得警惕：前者通常意味着图里没有可识别的
 * 人像，后者意味着遮罩几乎覆盖全图，两种情况下结果都不该被当成抠图成功。
 */
export const maskStats = (
  mask: Float32Array | number[],
  width: number,
  height: number,
  threshold = DEFAULT_ALPHA.threshold
): MaskStats => {
  const total = Math.min(mask.length, width * height);
  let foreground = 0;
  let sum = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let index = 0; index < total; index += 1) {
    const value = mask[index];
    sum += value;
    if (value < threshold) continue;
    foreground += 1;
    const x = index % width;
    const y = Math.floor(index / width);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  return {
    width,
    height,
    foreground,
    total,
    ratio: total > 0 ? foreground / total : 0,
    bbox: maxX >= 0 ? [minX, minY, maxX, maxY] : null,
    mean: total > 0 ? sum / total : 0
  };
};

/** 盒式模糊，把遮罩的边界抹开一点，减轻锯齿。区域外的取样按边缘值处理。 */
export const featherMask = (
  mask: Float32Array,
  width: number,
  height: number,
  radius: number
): Float32Array => {
  const r = Math.max(0, Math.floor(radius));
  if (r === 0 || width <= 0 || height <= 0) return mask;

  const horizontal = new Float32Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      let count = 0;
      for (let dx = -r; dx <= r; dx += 1) {
        const sx = Math.min(width - 1, Math.max(0, x + dx));
        sum += mask[row + sx];
        count += 1;
      }
      horizontal[row + x] = sum / count;
    }
  }

  const out = new Float32Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      let count = 0;
      for (let dy = -r; dy <= r; dy += 1) {
        const sy = Math.min(height - 1, Math.max(0, y + dy));
        sum += horizontal[sy * width + x];
        count += 1;
      }
      out[y * width + x] = sum / count;
    }
  }
  return out;
};

export type CutoutBackground = 'transparent' | 'color';

export interface CutoutOptions extends AlphaOptions {
  background: CutoutBackground;
  /** `#rrggbb`，仅当 background 为 color 时使用。 */
  color: string;
}

export const DEFAULT_CUTOUT: CutoutOptions = { ...DEFAULT_ALPHA, background: 'transparent', color: '#ffffff' };

export const parseHex = (value: string): [number, number, number] => {
  const match = /^#?([0-9a-f]{6})$/i.exec((value ?? '').trim());
  if (!match) return [255, 255, 255];
  const int = Number.parseInt(match[1], 16);
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
};

/**
 * 把遮罩合成为最终像素：前景保留原色并按 alpha 抠出，背景按选项填色或留透明。
 * 全程原地写入一个新数组，不改动输入。
 */
export const composeCutout = (
  source: Uint8ClampedArray,
  mask: Float32Array | number[],
  width: number,
  height: number,
  options: CutoutOptions
): Uint8ClampedArray => {
  const out = new Uint8ClampedArray(width * height * 4);
  const [br, bg, bb] = parseHex(options.color);
  const solid = options.background === 'color';

  for (let index = 0; index < width * height; index += 1) {
    const alpha = resolveAlpha(mask[index] ?? 0, options.threshold, options.feather);
    const s = index * 4;
    const a = alpha * 255;

    if (solid) {
      // Composite the foreground over the chosen colour so the result is opaque.
      const fg = alpha;
      const bga = 1 - fg;
      out[s] = source[s] * fg + br * bga;
      out[s + 1] = source[s + 1] * fg + bg * bga;
      out[s + 2] = source[s + 2] * fg + bb * bga;
      out[s + 3] = 255;
    } else {
      out[s] = source[s];
      out[s + 1] = source[s + 1];
      out[s + 2] = source[s + 2];
      out[s + 3] = a;
    }
  }

  return out;
};

/* ------------------------------------------------------------------ limits */

/**
 * 输入的画布上限。分割模型内部按固定尺度推理，超大图既不会更准，也会让
 * `getImageData` 与逐像素合成变得很慢。
 */
export const MAX_EDGE = 2048;

export const fitWithin = (width: number, height: number, max = MAX_EDGE): { width: number; height: number } => {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
};

const FILE_SAFE = /[\\/:*?"<>|\u0000-\u001f]/g;

/** 输出名：`photo.jpg` → `photo-cutout.png`（保留 alpha 需要 PNG）。 */
export const cutoutFileName = (name: string, format: 'png' | 'jpeg' = 'png', fallback = 'cutout'): string => {
  const base = (name ?? '')
    .replace(/\.[^.]+$/, '')
    .replace(FILE_SAFE, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/, '')
    .slice(0, 60)
    .trim();
  return `${base === '' ? fallback : base}-cutout.${format === 'jpeg' ? 'jpg' : 'png'}`;
};

/** 判断遮罩是否「像一张抠好的人像」，用于给出失败提示而不是交出空白图。 */
export type CutoutVerdict = 'ok' | 'empty' | 'everything';

export const judgeMask = (stats: MaskStats): CutoutVerdict => {
  if (stats.ratio < 0.005) return 'empty';
  if (stats.ratio > 0.97) return 'everything';
  return 'ok';
};
