/**
 * Crop selection geometry, kept free of the DOM so it can be verified with plain
 * Node (see `scripts/verify-crop.mts`).
 *
 * Every rectangle is expressed in **source pixels**, not screen pixels: the UI
 * converts to displayed coordinates only when it positions the selection box.
 */

import type { CropRect } from './image';

/** Smallest crop edge, in source pixels. */
export const MIN_EDGE = 16;

export type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type CropDriver = 'x' | 'y' | 'width' | 'height';

export const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/** Moves the selection, keeping it fully inside the image. */
export const moveRect = (
  origin: CropRect,
  dx: number,
  dy: number,
  maxWidth: number,
  maxHeight: number
): CropRect => ({
  x: clamp(origin.x + dx, 0, Math.max(0, maxWidth - origin.width)),
  y: clamp(origin.y + dy, 0, Math.max(0, maxHeight - origin.height)),
  width: origin.width,
  height: origin.height
});

/**
 * Resizes the selection from `handle`.
 *
 * With `aspect` set, only corner handles are offered by the UI: the opposite corner
 * becomes the anchor, the dragged width drives the height, and the result is shrunk
 * to stay inside the image rather than being pushed out of bounds.
 */
export const resizeRect = (
  handle: CropHandle,
  origin: CropRect,
  dx: number,
  dy: number,
  maxWidth: number,
  maxHeight: number,
  aspect: number | null
): CropRect => {
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.includes('n');
  const south = handle.includes('s');

  let left = origin.x;
  let top = origin.y;
  let right = origin.x + origin.width;
  let bottom = origin.y + origin.height;

  if (west) left = clamp(origin.x + dx, 0, right - MIN_EDGE);
  if (east) right = clamp(right + dx, left + MIN_EDGE, maxWidth);
  if (north) top = clamp(origin.y + dy, 0, bottom - MIN_EDGE);
  if (south) bottom = clamp(bottom + dy, top + MIN_EDGE, maxHeight);

  if (aspect) {
    const anchorX = west ? right : left;
    const anchorY = north ? bottom : top;
    const roomX = west ? anchorX : maxWidth - anchorX;
    const roomY = north ? anchorY : maxHeight - anchorY;
    let width = right - left;
    let height = width / aspect;
    if (height > roomY) {
      height = roomY;
      width = height * aspect;
    }
    if (width > roomX) {
      width = roomX;
      height = width / aspect;
    }
    width = clamp(width, MIN_EDGE, Math.max(MIN_EDGE, roomX));
    height = clamp(height, MIN_EDGE, Math.max(MIN_EDGE, roomY));
    left = west ? anchorX - width : anchorX;
    right = west ? anchorX : anchorX + width;
    top = north ? anchorY - height : anchorY;
    bottom = north ? anchorY : anchorY + height;
  }

  return {
    x: left,
    y: top,
    width: Math.max(MIN_EDGE, right - left),
    height: Math.max(MIN_EDGE, bottom - top)
  };
};

/**
 * Clamps typed values into the image, honouring a locked ratio.
 *
 * Under a locked ratio one axis drives the other, and that axis has to be the field
 * the user actually edited — otherwise typing a width is silently reverted by the
 * height sitting in the neighbouring box.
 */
export const normalizeRect = (
  input: CropRect,
  maxWidth: number,
  maxHeight: number,
  aspect: number | null,
  driver: CropDriver
): CropRect => {
  const wantedWidth = Math.round(input.width);
  const wantedHeight = Math.round(input.height);
  let width = clamp(Number.isFinite(wantedWidth) && wantedWidth > 0 ? wantedWidth : MIN_EDGE, MIN_EDGE, maxWidth);
  let height = clamp(Number.isFinite(wantedHeight) && wantedHeight > 0 ? wantedHeight : MIN_EDGE, MIN_EDGE, maxHeight);

  if (aspect) {
    if (driver === 'height') {
      width = height * aspect;
      if (width > maxWidth) {
        width = maxWidth;
        height = width / aspect;
      }
    } else {
      height = width / aspect;
      if (height > maxHeight) {
        height = maxHeight;
        width = height * aspect;
      }
    }
  }

  const x = clamp(Math.round(input.x) || 0, 0, Math.max(0, maxWidth - width));
  const y = clamp(Math.round(input.y) || 0, 0, Math.max(0, maxHeight - height));
  return { x, y, width: Math.round(width), height: Math.round(height) };
};

/** Reshapes the selection to `aspect`, keeping it centred and inside the image. */
export const fitRatio = (
  current: CropRect,
  maxWidth: number,
  maxHeight: number,
  aspect: number | null
): CropRect => {
  if (!aspect) return current;
  const centreX = current.x + current.width / 2;
  const centreY = current.y + current.height / 2;
  let width = current.width;
  let height = width / aspect;
  if (height > maxHeight) {
    height = maxHeight;
    width = height * aspect;
  }
  if (width > maxWidth) {
    width = maxWidth;
    height = width / aspect;
  }
  return {
    x: clamp(centreX - width / 2, 0, Math.max(0, maxWidth - width)),
    y: clamp(centreY - height / 2, 0, Math.max(0, maxHeight - height)),
    width: Math.round(width),
    height: Math.round(height)
  };
};
