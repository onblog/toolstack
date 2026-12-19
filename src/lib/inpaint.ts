/**
 * Content-aware fill for the watermark remover.
 *
 * This is the Telea fast-marching method — the same algorithm OpenCV exposes as
 * `inpaint()` — rewritten in TypeScript. It grows a distance field inwards from the
 * edge of the damaged region and fills each pixel with a weighted average of the known
 * neighbours, so a watermark over a plain or gently graded background disappears.
 *
 * Two deliberate differences from the common JavaScript port:
 *
 * 1. The three colour channels share one distance field and one weight set. The weight
 *    only depends on geometry and the level set, never on colour, so running the
 *    algorithm once instead of three times is exact and roughly 3x faster.
 * 2. Work is confined to the bounding box of the mask expanded by the radius, so a
 *    small watermark on a large photo costs a small amount of work.
 *
 * Texture cannot be invented: a watermark over grass, hair or foliage will smear.
 */

/**
 * Min-heap of pixel indices ordered by `keys[index]`.
 *
 * The field is assigned explicitly rather than declared as a constructor parameter:
 * `scripts/verify-*.mts` run these modules through Node's type stripping, which rejects
 * TypeScript-only syntax such as parameter properties.
 */
class IndexHeap {
  private heap: number[] = [];
  private readonly keys: Float32Array;

  constructor(keys: Float32Array) {
    this.keys = keys;
  }

  get size(): number {
    return this.heap.length;
  }

  push(index: number): void {
    const heap = this.heap;
    heap.push(index);
    let child = heap.length - 1;
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (this.keys[heap[parent]] <= this.keys[heap[child]]) break;
      const swap = heap[parent];
      heap[parent] = heap[child];
      heap[child] = swap;
      child = parent;
    }
  }

  pop(): number {
    const heap = this.heap;
    const top = heap[0];
    const last = heap.pop() as number;
    if (heap.length > 0) {
      heap[0] = last;
      let parent = 0;
      for (;;) {
        const left = parent * 2 + 1;
        const right = left + 1;
        let smallest = parent;
        if (left < heap.length && this.keys[heap[left]] < this.keys[heap[smallest]]) smallest = left;
        if (right < heap.length && this.keys[heap[right]] < this.keys[heap[smallest]]) smallest = right;
        if (smallest === parent) break;
        const swap = heap[parent];
        heap[parent] = heap[smallest];
        heap[smallest] = swap;
        parent = smallest;
      }
    }
    return top;
  }
}

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Tight bounding box of the mask, or null when nothing is marked. */
export const maskBounds = (mask: Uint8Array, width: number, height: number): Bounds | null => {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      if (!mask[row + x]) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  return right < 0 ? null : { left, top, right, bottom };
};

const KNOWN = 0;
const BAND = 1;
const INSIDE = 2;
const LARGE = 1e6;

/**
 * Fills every pixel marked in `mask` from its surroundings.
 *
 * `data` is RGBA; `mask` holds 1 for pixels to replace and 0 to keep. Returns a new
 * image so the caller keeps the original for the before/after comparison.
 */
export const inpaint = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array,
  radius = 5
): Uint8ClampedArray => {
  const output = new Uint8ClampedArray(data);
  if (width <= 0 || height <= 0) return output;

  const bounds = maskBounds(mask, width, height);
  if (!bounds) return output;

  // Grow the working window by the sampling radius plus one ring for the level set.
  const pad = Math.max(1, Math.round(radius)) + 1;
  const left = Math.max(0, bounds.left - pad);
  const top = Math.max(0, bounds.top - pad);
  const right = Math.min(width - 1, bounds.right + pad);
  const bottom = Math.min(height - 1, bounds.bottom + pad);
  const spanWidth = right - left + 1;
  const spanHeight = bottom - top + 1;
  const size = spanWidth * spanHeight;

  const flag = new Uint8Array(size);
  const u = new Float32Array(size);
  const index = (x: number, y: number) => (y - top) * spanWidth + (x - left);

  // Classify: inside the mask, on its border, or untouched.
  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) {
      const local = index(x, y);
      if (!mask[y * width + x]) continue;
      flag[local] = INSIDE;
      // Dilating the mask by one pixel yields the initial band.
      if (x > 0 && !mask[y * width + x - 1]) flag[index(x - 1, y)] ||= BAND;
      if (x < width - 1 && !mask[y * width + x + 1]) flag[index(x + 1, y)] ||= BAND;
      if (y > 0 && !mask[(y - 1) * width + x]) flag[index(x, y - 1)] ||= BAND;
      if (y < height - 1 && !mask[(y + 1) * width + x]) flag[index(x, y + 1)] ||= BAND;
    }
  }
  for (let i = 0; i < size; i += 1) {
    if (flag[i] === 0) flag[i] = KNOWN;
    if (flag[i] === INSIDE) u[i] = LARGE;
  }

  const heap = new IndexHeap(u);
  for (let i = 0; i < size; i += 1) {
    if (flag[i] === BAND) {
      u[i] = 0;
      heap.push(i);
    }
  }

  const global = (local: number) => ((top + Math.floor(local / spanWidth)) * width + (left + (local % spanWidth))) * 4;

  const gradient = (values: Float32Array, local: number, step: number): number => {
    // Reading past the window is not just wrong, it poisons the whole fill: the missing
    // entry makes the difference NaN, and writing NaN into a Uint8ClampedArray lands on
    // 0. Treating out-of-range as INSIDE degrades the derivative to a one-sided
    // difference instead.
    const aheadIndex = local + step;
    const behindIndex = local - step;
    const ahead = aheadIndex >= 0 && aheadIndex < size ? flag[aheadIndex] : INSIDE;
    const behind = behindIndex >= 0 && behindIndex < size ? flag[behindIndex] : INSIDE;
    const aheadValue = aheadIndex >= 0 && aheadIndex < size ? values[aheadIndex] : 0;
    const behindValue = behindIndex >= 0 && behindIndex < size ? values[behindIndex] : 0;

    if (ahead !== INSIDE) {
      if (behind !== INSIDE) return (aheadValue - behindValue) * 0.5;
      return aheadValue - values[local];
    }
    if (behind !== INSIDE) return values[local] - behindValue;
    return 0;
  };

  const levelSet = (a: number, b: number): number => {
    const ua = u[a];
    const ub = u[b];
    if (flag[a] === KNOWN) {
      if (flag[b] === KNOWN) {
        const perpendicular = Math.sqrt(Math.max(0, 2 - (ua - ub) * (ua - ub)));
        let s = (ua + ub - perpendicular) * 0.5;
        if (s >= ua && s >= ub) return s;
        s += perpendicular;
        if (s >= ua && s >= ub) return s;
      } else {
        return 1 + ua;
      }
    } else if (flag[b] === KNOWN) {
      return 1 + ub;
    }
    return LARGE;
  };

  const fill = (local: number) => {
    const x = local % spanWidth;
    const y = Math.floor(local / spanWidth);
    const gradX = gradient(u, local, 1);
    const gradY = gradient(u, local, spanWidth);
    let red = 0;
    let green = 0;
    let blue = 0;
    let alpha = 0;
    let norm = 0;

    // Offsets are computed in 2D rather than from a flat list: a flat neighbour index
    // would wrap to the previous row at the window edge and pull in the wrong pixels.
    const samplingRadius = Math.max(1, Math.round(radius));
    for (let dy = -samplingRadius; dy <= samplingRadius; dy += 1) {
      const half = Math.floor(Math.sqrt(samplingRadius * samplingRadius - dy * dy));
      for (let dx = -half; dx <= half; dx += 1) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= spanWidth || ny < 0 || ny >= spanHeight) continue;
        const neighbour = ny * spanWidth + nx;
        if (flag[neighbour] !== KNOWN) continue;
        const squared = dx * dx + dy * dy;
        if (squared === 0) continue;

        const geometric = 1 / (squared * Math.sqrt(squared));
        const level = 1 / (1 + Math.abs(u[neighbour] - u[local]));
        const direction = Math.abs(dx * gradX + dy * gradY);
        const weight = geometric * level * direction + 1e-6;
        const offset = global(neighbour);
        red += weight * (output[offset] ?? 0);
        green += weight * (output[offset + 1] ?? 0);
        blue += weight * (output[offset + 2] ?? 0);
        alpha += weight * (output[offset + 3] ?? 255);
        norm += weight;
      }
    }

    if (norm <= 0) return;
    const target = global(local);
    output[target] = Math.round(red / norm);
    output[target + 1] = Math.round(green / norm);
    output[target + 2] = Math.round(blue / norm);
    output[target + 3] = Math.round(alpha / norm);
  };

  while (heap.size > 0) {
    const local = heap.pop();
    flag[local] = KNOWN;
    const x = local % spanWidth;

    const neighbours = [-spanWidth, -1, spanWidth, 1];
    for (const step of neighbours) {
      const neighbour = local + step;
      if (neighbour < 0 || neighbour >= size) continue;
      // Guard horizontal wraps: the window is a rectangle inside the image.
      if (step === -1 && x === 0) continue;
      if (step === 1 && x === spanWidth - 1) continue;
      if (flag[neighbour] === KNOWN) continue;

      // The level set takes the minimum over all four diagonal combinations, which is
      // what makes the distance field approximate a true Euclidean distance.
      let best = LARGE;
      const neighbourX = neighbour % spanWidth;
      for (const vertical of [-spanWidth, spanWidth]) {
        for (const horizontal of [-1, 1]) {
          const a = neighbour + vertical;
          const b = neighbour + horizontal;
          if (a < 0 || a >= size || b < 0 || b >= size) continue;
          // Reject horizontal wraps across the window edge.
          if (Math.abs((b % spanWidth) - neighbourX) !== 1) continue;
          const candidate = levelSet(a, b);
          if (candidate < best) best = candidate;
        }
      }
      if (best < LARGE) u[neighbour] = best;

      if (flag[neighbour] === INSIDE) {
        flag[neighbour] = BAND;
        fill(neighbour);
        heap.push(neighbour);
      }
    }
  }

  return output;
};

/** Paints a soft round brush mark into the mask. */
export const paintMask = (
  mask: Uint8Array,
  width: number,
  height: number,
  centerX: number,
  centerY: number,
  radius: number
): void => {
  const r = Math.max(0, radius);
  const rSquared = r * r;
  const minY = Math.max(0, Math.floor(centerY - r));
  const maxY = Math.min(height - 1, Math.ceil(centerY + r));
  const minX = Math.max(0, Math.floor(centerX - r));
  const maxX = Math.min(width - 1, Math.ceil(centerX + r));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x - centerX;
      const dy = y - centerY;
      if (dx * dx + dy * dy <= rSquared) mask[y * width + x] = 1;
    }
  }
};

/** Connects two brush samples so a fast drag does not leave gaps in the mask. */
export const paintMaskLine = (
  mask: Uint8Array,
  width: number,
  height: number,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  radius: number
): void => {
  const distance = Math.hypot(toX - fromX, toY - fromY);
  const steps = Math.max(1, Math.ceil(distance / Math.max(1, radius / 2)));
  for (let i = 0; i <= steps; i += 1) {
    paintMask(mask, width, height, fromX + ((toX - fromX) * i) / steps, fromY + ((toY - fromY) * i) / steps, radius);
  }
};
