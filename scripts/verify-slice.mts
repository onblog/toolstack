import { bandEdges, computeGrid, gridPresets, normalizeSpec, sliceFileName } from '../src/lib/slice.ts';

/**
 * Guards the grid geometry. The interesting case is a span that does not divide
 * evenly: the remainder must be spread across the leading bands, and no pixel may be
 * lost or counted twice.
 */

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ${e}\n       actual   ${a}`);
  }
};

console.log('bandEdges');
check('divides evenly', bandEdges(9, 3), [0, 3, 6, 9]);
check('remainder goes to the front', bandEdges(10, 3), [0, 4, 7, 10]);
check('remainder spread over leading bands', bandEdges(11, 4), [0, 3, 6, 9, 11]);
// 2 pixels over 5 bands: the first two get one each, the rest get zero.
check('span smaller than count', bandEdges(2, 5), [0, 1, 2, 2, 2, 2]);
check('single band', bandEdges(7, 1), [0, 7]);
check('zero span', bandEdges(0, 3), [0, 0, 0, 0]);

console.log('\nnormalizeSpec');
check('clamps rows to the image height', normalizeSpec({ rows: 999, columns: 1, gap: 0 }, 100, 40), { rows: 40, columns: 1, gap: 0 });
check('rejects zero and negatives', normalizeSpec({ rows: 0, columns: -3, gap: -5 }, 100, 100), { rows: 1, columns: 1, gap: 0 });
check('fractions are floored', normalizeSpec({ rows: 2.9, columns: 3.9, gap: 0 }, 100, 100), { rows: 2, columns: 3, gap: 0 });
check('gap cannot consume a whole cell', normalizeSpec({ rows: 3, columns: 3, gap: 500 }, 90, 90), { rows: 3, columns: 3, gap: 29 });

console.log('\ncomputeGrid — no gap');
const basic = computeGrid(300, 300, { rows: 3, columns: 3, gap: 0 });
check('produces rows x columns tiles', basic.length, 9);
check('indexes run in reading order', basic.map((s) => s.index), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
check('first tile sits at the origin', [basic[0].x, basic[0].y, basic[0].width, basic[0].height], [0, 0, 100, 100]);
check('last tile ends at the bottom right', [basic[8].x + basic[8].width, basic[8].y + basic[8].height], [300, 300]);
check('tiles cover every column without overlapping', [basic[0].x, basic[1].x, basic[2].x], [0, 100, 200]);
check('row and column are recorded', [basic[4].row, basic[4].column], [1, 1]);

const ragged = computeGrid(100, 70, { rows: 3, columns: 3, gap: 0 });
check('uneven span still covers the full width', ragged[2].x + ragged[2].width, 100);
check('uneven span still covers the full height', ragged[8].y + ragged[8].height, 70);
check('widths differ by at most one pixel', Math.max(...ragged.map((s) => s.width)) - Math.min(...ragged.map((s) => s.width)) <= 1, true);
check('heights differ by at most one pixel', Math.max(...ragged.map((s) => s.height)) - Math.min(...ragged.map((s) => s.height)) <= 1, true);
check('the wider column comes first', [ragged[0].width, ragged[2].width], [34, 33]);

const totalArea = (w: number, h: number, rows: number, columns: number) =>
  computeGrid(w, h, { rows, columns, gap: 0 }).reduce((sum, s) => sum + s.width * s.height, 0);
check('no pixels are lost at 100x70 in 3x3', totalArea(100, 70, 3, 3), 100 * 70);
check('no pixels are lost at 997x631 in 7x5', totalArea(997, 631, 7, 5), 997 * 631);

console.log('\ncomputeGrid — with gap');
const gapped = computeGrid(300, 300, { rows: 3, columns: 3, gap: 10 });
// 300 - 5*2 margin - 10*2 gutter = 270, split three ways.
check('tiles shrink by the gutters', gapped[0].width, 90);
check('gaps sit between tiles', [gapped[0].x + gapped[0].width, gapped[1].x], [95, 105]);
check('margin is half the gutter', gapped[0].x, 5);
check('the layout is symmetric', gapped[0].x, 300 - (gapped[2].x + gapped[2].width));
check('gutters are exactly the requested size', gapped[1].x - (gapped[0].x + gapped[0].width), 10);
check('last tile still lands inside the image', gapped[8].x + gapped[8].width <= 300, true);
check('gapped grid never overflows', computeGrid(100, 100, { rows: 2, columns: 2, gap: 4 }).every((s) => s.x >= 0 && s.y >= 0 && s.x + s.width <= 100 && s.y + s.height <= 100), true);

console.log('\npresets and file names');
check('every preset is a positive grid', gridPresets.every((p) => p.rows >= 1 && p.columns >= 1), true);
check('preset ids are unique', new Set(gridPresets.map((p) => p.id)).size, gridPresets.length);
check('nine tiles need two digits', sliceFileName('photo', { row: 0, column: 0, index: 0, x: 0, y: 0, width: 1, height: 1 }, 9), 'photo-1.png');
check('ten tiles pad the first', sliceFileName('photo', { row: 0, column: 0, index: 0, x: 0, y: 0, width: 1, height: 1 }, 10), 'photo-01.png');
check('hundredth tile is padded', sliceFileName('photo', { row: 0, column: 0, index: 99, x: 0, y: 0, width: 1, height: 1 }, 100), 'photo-100.png');

console.log(failures === 0 ? '\nAll slice checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
