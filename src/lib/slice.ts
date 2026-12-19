/**
 * Even slicing of an image into a grid.
 *
 * Kept free of the DOM so the geometry can be verified with plain Node
 * (see `scripts/verify-slice.mts`). All coordinates are in source pixels.
 */

export interface SliceRect {
  /** Zero-based grid position, handy for naming files. */
  row: number;
  column: number;
  /** Reading order index, so tiles can be posted in sequence. */
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GridSpec {
  rows: number;
  columns: number;
  /** Gutter in source pixels between tiles, and around the outside. */
  gap: number;
}

/**
 * `count + 1` boundaries covering `span` exactly.
 *
 * A span that does not divide evenly is spread one pixel at a time over the leading
 * bands instead of dumping the whole remainder on the last one: 10 into 3 gives
 * 4/3/3 rather than 3/3/4. Every band therefore differs by at most one pixel, which
 * is what keeps a photo grid from showing a visibly fatter last column.
 */
export const bandEdges = (span: number, count: number): number[] => {
  const safeCount = Math.max(1, Math.floor(count));
  const base = Math.floor(span / safeCount);
  const extra = span - base * safeCount;
  const edges = new Array<number>(safeCount + 1);
  edges[0] = 0;
  for (let i = 0; i < safeCount; i += 1) {
    edges[i + 1] = edges[i] + base + (i < extra ? 1 : 0);
  }
  return edges;
};

/** Clamps a requested grid into something the image can actually produce. */
export const normalizeSpec = (spec: GridSpec, width: number, height: number): GridSpec => {
  const rows = Math.min(Math.max(1, Math.floor(spec.rows)), Math.max(1, height));
  const columns = Math.min(Math.max(1, Math.floor(spec.columns)), Math.max(1, width));
  // Leave at least one pixel per cell for the gap to be meaningful.
  const maxGap = Math.max(0, Math.floor(Math.min(width / columns, height / rows)) - 1);
  const gap = Math.min(Math.max(0, Math.floor(spec.gap)), maxGap);
  return { rows, columns, gap };
};

/**
 * Splits `width` x `height` into `columns` x `rows` tiles.
 *
 * With a gap, the outer margin is half the gutter so neighbouring tiles still read as
 * evenly spaced once assembled.
 */
export const computeGrid = (width: number, height: number, spec: GridSpec): SliceRect[] => {
  const { rows, columns, gap } = normalizeSpec(spec, width, height);
  const margin = Math.floor(gap / 2);
  const usableWidth = width - margin * 2 - gap * (columns - 1);
  const usableHeight = height - margin * 2 - gap * (rows - 1);

  const xEdges = bandEdges(usableWidth, columns).map((edge) => edge + margin);
  const yEdges = bandEdges(usableHeight, rows).map((edge) => edge + margin);

  const slices: SliceRect[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const left = xEdges[column] + column * gap;
      const top = yEdges[row] + row * gap;
      slices.push({
        row,
        column,
        index: row * columns + column,
        x: left,
        y: top,
        width: xEdges[column + 1] - xEdges[column],
        height: yEdges[row + 1] - yEdges[row]
      });
    }
  }
  return slices;
};

export interface GridPreset {
  id: string;
  rows: number;
  columns: number;
  label: { en: string; zh: string };
}

export const gridPresets: GridPreset[] = [
  { id: '3x3', rows: 3, columns: 3, label: { en: '3 × 3 grid post', zh: '3 × 3 九宫格' } },
  { id: '2x2', rows: 2, columns: 2, label: { en: '2 × 2', zh: '2 × 2' } },
  { id: '1x3', rows: 1, columns: 3, label: { en: '1 × 3 banner', zh: '1 × 3 长条' } },
  { id: '3x1', rows: 3, columns: 1, label: { en: '3 × 1 strip', zh: '3 × 1 竖条' } },
  { id: '2x3', rows: 2, columns: 3, label: { en: '2 × 3', zh: '2 × 3' } },
  { id: '4x4', rows: 4, columns: 4, label: { en: '4 × 4', zh: '4 × 4' } }
];

/** Zero-padded name so files sort in reading order. */
export const sliceFileName = (baseName: string, slice: SliceRect, total: number): string => {
  const digits = String(total).length;
  return `${baseName}-${String(slice.index + 1).padStart(digits, '0')}.png`;
};
