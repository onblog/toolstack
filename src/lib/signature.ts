/**
 * Signature pad helpers: stroke sampling and the pixel operations used when exporting.
 *
 * The pixel routines work on a plain RGBA array and never touch the DOM, so they can be
 * verified with hand-built buffers (see `scripts/verify-signature.mts`).
 */

export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  left: number;
  top: number;
  /** Exclusive. */
  right: number;
  /** Exclusive. */
  bottom: number;
  width: number;
  height: number;
}

export const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Fills in points between two samples.
 *
 * A pointer can move dozens of pixels between frames; drawing only the sampled points
 * leaves visible gaps when the stroke is thin, so the segment is subdivided.
 */
export const interpolate = (from: Point, to: Point, maxStep = 2): Point[] => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(distance / Math.max(0.5, maxStep)));
  const points: Point[] = [];
  for (let i = 1; i <= steps; i += 1) {
    points.push({ x: from.x + (dx * i) / steps, y: from.y + (dy * i) / steps });
  }
  return points;
};

/**
 * Bounding box of everything with meaningful alpha.
 *
 * Returns null for a blank pad so the caller can say "nothing drawn" instead of
 * exporting a 1x1 image. Done as a two-pass scan so a full-size pad is not copied.
 */
export const inkBounds = (data: Uint8ClampedArray, width: number, height: number, minAlpha = 8): Bounds | null => {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const alpha = data[rowStart + x * 4 + 3] ?? 0;
      if (alpha < minAlpha) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }

  if (right < 0 || bottom < 0) return null;
  return { left, top, right: right + 1, bottom: bottom + 1, width: right + 1 - left, height: bottom + 1 - top };
};

/**
 * Makes light pixels transparent, for signatures photographed on paper.
 *
 * Alpha is scaled by how dark the pixel is rather than switched at a hard cut-off, so
 * the anti-aliased edges of the stroke fade out instead of turning into stair steps.
 * Returns the number of pixels that changed.
 */
export const dropWhiteBackground = (data: Uint8ClampedArray, whitePoint = 219, blackPoint = 40): number => {
  const span = Math.max(1, whitePoint - blackPoint);
  let changed = 0;
  for (let i = 0; i < data.length; i += 4) {
    const luminance = 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
    if (luminance <= blackPoint) continue;
    const scale = luminance >= whitePoint ? 0 : (whitePoint - luminance) / span;
    const alpha = Math.round((data[i + 3] ?? 255) * scale);
    if (alpha !== data[i + 3]) {
      data[i + 3] = alpha;
      changed += 1;
    }
  }
  return changed;
};

/** Scales stroke width with the canvas so a high-DPI pad does not draw hair-thin lines. */
export const scaleWidth = (width: number, devicePixelRatio: number, canvasScale: number): number =>
  Math.max(0.5, width * devicePixelRatio * canvasScale);

/** Default file name, kept deterministic so tests can assert it. */
export const signatureFileName = (stamp: string): string => `signature-${stamp}.png`;
