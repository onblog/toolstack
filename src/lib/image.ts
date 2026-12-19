/**
 * Browser-side image helpers shared by the image tools.
 *
 * Everything runs on canvas; nothing leaves the page. The ICO writer builds the
 * container by hand so a real `favicon.ico` can be produced without a server.
 */

export interface LoadedImage {
  element: HTMLImageElement;
  width: number;
  height: number;
  name: string;
  size: number;
  type: string;
  dataUrl: string;
}

export const readAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(file);
  });

export const loadImageElement = (source: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('decode failed'));
    image.src = source;
  });

export const loadImageFile = async (file: File): Promise<LoadedImage> => {
  const dataUrl = await readAsDataUrl(file);
  const element = await loadImageElement(dataUrl);
  return {
    element,
    width: element.naturalWidth,
    height: element.naturalHeight,
    name: file.name,
    size: file.size,
    type: file.type || 'image/*',
    dataUrl
  };
};

/** Scales `width` x `height` down so the longest edge fits `max`, never enlarging. */
export const fitWithin = (width: number, height: number, max: number): { width: number; height: number } => {
  if (max <= 0 || (width <= max && height <= max)) return { width, height };
  const ratio = Math.min(max / width, max / height);
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
};

export type FitMode = 'contain' | 'cover';

export interface FitRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 把 `srcW × srcH` 的图按 contain 或 cover 贴进 `dstW × dstH` 画布，返回目标矩形。
 * 两种模式的差别只在缩放取 min 还是 max，之后都是居中；cover 会得到负数或零的
 * 偏移，调用方据此裁切。GIF 合成与 PDF 图片排版共用这段几何。
 */
export const fitRect = (
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  mode: FitMode
): FitRect => {
  if (!(srcW > 0) || !(srcH > 0) || !(dstW > 0) || !(dstH > 0)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const scale = mode === 'cover' ? Math.max(dstW / srcW, dstH / srcH) : Math.min(dstW / srcW, dstH / srcH);
  const width = srcW * scale;
  const height = srcH * scale;
  return {
    x: (dstW - width) / 2,
    y: (dstH - height) / 2,
    width,
    height
  };
};

export const drawToCanvas = (
  image: HTMLImageElement,
  width: number,
  height: number,
  background?: string
): HTMLCanvasElement => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);
  return canvas;
};

export const canvasToBlob = (canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error(`${type} is not supported by this browser`))),
      type,
      quality
    );
  });

export const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
};

export const downloadBlob = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

/**
 * Builds a real .ico container. Each entry is a PNG, which Windows Vista and
 * every modern browser accept inside an icon file.
 */
export const buildIco = async (entries: Array<{ size: number; blob: Blob }>): Promise<Blob> => {
  const images = await Promise.all(
    entries.map(async (entry) => ({ size: entry.size, data: new Uint8Array(await entry.blob.arrayBuffer()) }))
  );
  const directorySize = 6 + images.length * 16;
  const total = directorySize + images.reduce((sum, item) => sum + item.data.length, 0);
  const output = new Uint8Array(total);
  const view = new DataView(output.buffer);

  view.setUint16(0, 0, true);
  view.setUint16(2, 1, true);
  view.setUint16(4, images.length, true);

  let offset = directorySize;
  images.forEach((item, index) => {
    const entry = 6 + index * 16;
    const dimension = item.size >= 256 ? 0 : item.size;
    view.setUint8(entry, dimension);
    view.setUint8(entry + 1, dimension);
    view.setUint8(entry + 2, 0);
    view.setUint8(entry + 3, 0);
    view.setUint16(entry + 4, 1, true);
    view.setUint16(entry + 6, 32, true);
    view.setUint32(entry + 8, item.data.length, true);
    view.setUint32(entry + 12, offset, true);
    output.set(item.data, offset);
    offset += item.data.length;
  });

  return new Blob([output], { type: 'image/x-icon' });
};

/** Renders one square size of an image, used by the favicon set. */
export const renderSquare = async (
  image: HTMLImageElement,
  size: number,
  type = 'image/png',
  quality?: number
): Promise<Blob> => {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  context.imageSmoothingQuality = 'high';
  // Cover-fit the source into the square, centred.
  const ratio = Math.max(size / image.naturalWidth, size / image.naturalHeight);
  const width = image.naturalWidth * ratio;
  const height = image.naturalHeight * ratio;
  context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
  return canvasToBlob(canvas, type, quality);
};

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Draws only the `source` rectangle of `image` (in natural pixels) into a canvas.
 * Used by the cropper, where the selection can be scaled independently of the output.
 */
export const cropToCanvas = (
  image: HTMLImageElement,
  source: CropRect,
  output?: { width: number; height: number },
  background?: string
): HTMLCanvasElement => {
  const width = Math.max(1, Math.round(output?.width ?? source.width));
  const height = Math.max(1, Math.round(output?.height ?? source.height));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, source.x, source.y, source.width, source.height, 0, 0, width, height);
  return canvas;
};
