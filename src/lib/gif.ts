/**
 * GIF 制作的纯逻辑层。
 *
 * 编码本身交给 `gifenc`（MIT），它在 `src/scripts/gif.ts` 里按需动态导入 —— 只有
 * 点「生成」时才加载，首屏不为 15 KB 的编码器买单。这里放的是可断言的部分：
 * 尺寸适配、帧参数钳制、时长统计、顺序调整。
 *
 * 一个必须处理的前提：GIF 的每一帧尺寸必须一致，而用户选的图片往往长短不一。
 * 所以每张图都要先按 contain / cover 缩放贴进同一块画布，不能直接把原图丢给
 * 编码器。
 */

// fitRect 的几何在 image.ts，GIF 与 PDF 共用一份实现。先导入再导出：
// `export ... from` 不会把名字引入本地作用域，而 FitMode 在本文件里也要用。
import { fitRect, type FitMode, type FitRect } from './image.ts';
export { fitRect };
export type { FitMode, FitRect };

export interface GifFrame {
  id: string;
  /** 原始文件名，用于列表显示。 */
  name: string;
  /** 该帧停留时长，毫秒。 */
  delay: number;
}

/** GIF 的延迟字段以 1/100 秒为单位，所以 10 ms 是它能表达的最小步进。 */
export const DELAY_STEP_MS = 10;
export const DELAY_MIN = 20;
export const DELAY_MAX = 10_000;
export const DEFAULT_DELAY = 200;

export interface FitModeMeta {
  id: FitMode;
  label: { en: string; zh: string };
  note: { en: string; zh: string };
}

export const fitModes: FitModeMeta[] = [
  {
    id: 'contain',
    label: { en: 'Fit (letterbox)', zh: '完整显示（留边）' },
    note: { en: 'Keeps every pixel; the rest of the canvas is filled with the background colour.', zh: '完整保留画面，不足的部分用背景色填充。' }
  },
  {
    id: 'cover',
    label: { en: 'Fill (crop)', zh: '铺满（裁切）' },
    note: { en: 'Fills the canvas edge to edge, cropping what overflows.', zh: '铺满整块画布，超出部分被裁掉。' }
  }
];

export interface SizePreset {
  id: string;
  label: { en: string; zh: string };
  width: number;
  height: number;
}

export const sizePresets: SizePreset[] = [
  { id: 'source', label: { en: 'Same as the first image', zh: '与第一张图相同' }, width: 0, height: 0 },
  { id: 'square', label: { en: 'Square 480 × 480', zh: '正方形 480 × 480' }, width: 480, height: 480 },
  { id: 'wide', label: { en: 'Wide 640 × 360', zh: '宽屏 640 × 360' }, width: 640, height: 360 },
  { id: 'portrait', label: { en: 'Portrait 360 × 640', zh: '竖版 360 × 640' }, width: 360, height: 640 },
  { id: 'sticker', label: { en: 'Sticker 320 × 320', zh: '表情包 320 × 320' }, width: 320, height: 320 }
];

export const SIZE_LIMITS = { min: 16, max: 2000 };

/** 调色板越大画面越好、文件越大。256 是 GIF 的上限。 */
export const paletteSizes = [256, 128, 64, 32];

export interface LoopOption {
  value: number;
  label: { en: string; zh: string };
}

/** `0` 在 GIF 的 Netscape 扩展里表示无限循环。 */
export const loopOptions: LoopOption[] = [
  { value: 0, label: { en: 'Loop forever', zh: '无限循环' } },
  { value: 1, label: { en: 'Play twice', zh: '播放 2 次' } },
  { value: 3, label: { en: 'Play 4 times', zh: '播放 4 次' } },
  { value: 5, label: { en: 'Play 6 times', zh: '播放 6 次' } },
  { value: 10, label: { en: 'Play 11 times', zh: '播放 11 次' } }
];

export const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

/** 取整到 10 ms —— GIF 的延迟精度只有 1/100 秒，更细的值会被编码器截断。 */
export const quantiseDelay = (ms: number): number => {
  const clamped = clamp(ms, DELAY_MIN, DELAY_MAX);
  return Math.round(clamped / DELAY_STEP_MS) * DELAY_STEP_MS;
};

/** 一轮播放的总时长（毫秒），不含循环。 */
export const totalDuration = (frames: Array<{ delay: number }>): number =>
  frames.reduce((sum, frame) => sum + quantiseDelay(frame.delay), 0);

export const formatDuration = (ms: number): string => {
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes}m ${rest}s`;
};

/**
 * 把 `from` 位置的帧移动到 `to`。越界时原样返回，调用方不必先判断。
 */
export const moveFrame = <T>(frames: T[], from: number, to: number): T[] => {
  if (from === to || from < 0 || to < 0 || from >= frames.length || to >= frames.length) return frames;
  const next = frames.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

/** 把第 `index` 帧删除；只剩一帧时不动，因为 GIF 至少要有一帧。 */
export const removeFrame = <T>(frames: T[], index: number): T[] => {
  if (frames.length <= 1 || index < 0 || index >= frames.length) return frames;
  return frames.filter((_, position) => position !== index);
};

const FILE_SAFE = /[\\/:*?"<>|\u0000-\u001f]/g;

export const gifFileName = (base: string, fallback = 'animation'): string => {
  const cleaned = (base ?? '')
    .replace(/\.[^.]+$/, '')
    .replace(FILE_SAFE, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 60)
    .trim();
  return `${cleaned === '' ? fallback : cleaned}.gif`;
};

/** 解析画布尺寸：`source` 预设用第一张图的原始尺寸，其余用预设或自定义值。 */
export const resolveCanvasSize = (
  presetId: string,
  customWidth: number,
  customHeight: number,
  sourceWidth: number,
  sourceHeight: number
): { width: number; height: number } => {
  if (presetId === 'source') {
    return {
      width: Math.round(clamp(sourceWidth, SIZE_LIMITS.min, SIZE_LIMITS.max)),
      height: Math.round(clamp(sourceHeight, SIZE_LIMITS.min, SIZE_LIMITS.max))
    };
  }
  const preset = sizePresets.find((entry) => entry.id === presetId);
  if (preset && preset.width > 0) return { width: preset.width, height: preset.height };
  return {
    width: Math.round(clamp(customWidth, SIZE_LIMITS.min, SIZE_LIMITS.max)),
    height: Math.round(clamp(customHeight, SIZE_LIMITS.min, SIZE_LIMITS.max))
  };
};

/** 单张图最多 60 帧：再多，编码时间和文件体积都会失控。 */
export const MAX_FRAMES = 60;

export const canAddFrames = (current: number, incoming: number): boolean => current + incoming <= MAX_FRAMES;

export const frameId = (index: number, name: string): string => `${index}-${name}`;

/** 空状态展示的占位帧数量：三格足够让人看出「这里是一串帧」。 */
export const PLACEHOLDER_SLOTS = 3;

/**
 * 要渲染几张空白占位帧。
 *
 * 只有在还没有任何真实帧时才铺占位帧——一旦有图，列表就只显示真实帧，
 * 免得占位帧被误认成待编码的内容。负数按 0 处理，容错调用方。
 */
export const placeholderSlots = (frameCount: number): number =>
  frameCount > 0 ? 0 : PLACEHOLDER_SLOTS;
