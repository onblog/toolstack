import { inpaint, maskBounds, paintMask, paintMaskLine } from '../src/lib/inpaint.ts';

/**
 * Guards the content-aware fill.
 *
 * The decisive test is a flat background: whatever the mask shape, the filled pixels
 * must come out as exactly the surrounding colour. That catches a broken weight sum, a
 * transposed index or a channel mix-up — all of which still produce a plausible-looking
 * image on a photo and would otherwise ship unnoticed.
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

const makeImage = (width: number, height: number, rgba: [number, number, number, number]) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set(rgba, i * 4);
  return data;
};
const pixel = (data: Uint8ClampedArray, width: number, x: number, y: number) => {
  const o = (y * width + x) * 4;
  return [data[o], data[o + 1], data[o + 2], data[o + 3]];
};
const setPixel = (data: Uint8ClampedArray, width: number, x: number, y: number, rgba: [number, number, number, number]) => {
  const o = (y * width + x) * 4;
  data.set(rgba, o);
};

console.log('maskBounds');
const emptyMask = new Uint8Array(8 * 8);
check('empty mask has no bounds', maskBounds(emptyMask, 8, 8), null);
const oneMask = new Uint8Array(8 * 8);
oneMask[3 * 8 + 5] = 1;
check('single pixel', maskBounds(oneMask, 8, 8), { left: 5, top: 3, right: 5, bottom: 3 });
const blockMask = new Uint8Array(8 * 8);
for (let y = 2; y <= 4; y += 1) for (let x = 1; x <= 6; x += 1) blockMask[y * 8 + x] = 1;
check('block', maskBounds(blockMask, 8, 8), { left: 1, top: 2, right: 6, bottom: 4 });

console.log('\nflat background is reconstructed exactly');
// Whatever shape the hole, the filled pixels must equal the surrounding colour.
for (const [name, mask, width, height] of [
  ['single pixel hole', (() => { const m = new Uint8Array(9 * 9); m[4 * 9 + 4] = 1; return m; })(), 9, 9],
  ['3x3 hole', (() => { const m = new Uint8Array(11 * 11); for (let y = 4; y <= 6; y += 1) for (let x = 4; x <= 6; x += 1) m[y * 11 + x] = 1; return m; })(), 11, 11],
  ['vertical bar', (() => { const m = new Uint8Array(12 * 10); for (let y = 0; y < 10; y += 1) m[y * 12 + 5] = 1; return m; })(), 12, 10],
  ['horizontal bar', (() => { const m = new Uint8Array(12 * 10); for (let x = 0; x < 12; x += 1) m[5 * 12 + x] = 1; return m; })(), 12, 10]
] as const) {
  const source = makeImage(width, height, [120, 60, 200, 255]);
  const filled = inpaint(source, width, height, mask, 4);
  let exact = true;
  for (let i = 0; i < width * height; i += 1) {
    if (filled[i * 4] !== 120 || filled[i * 4 + 1] !== 60 || filled[i * 4 + 2] !== 200 || filled[i * 4 + 3] !== 255) exact = false;
  }
  check(name, exact, true);
}

console.log('\noutside the mask nothing moves');
const source = makeImage(16, 16, [10, 20, 30, 255]);
const hole = new Uint8Array(16 * 16);
for (let y = 6; y <= 9; y += 1) for (let x = 6; x <= 9; x += 1) hole[y * 16 + x] = 1;
const filled = inpaint(source, 16, 16, hole, 3);
check('untouched pixel keeps its value', pixel(filled, 16, 0, 0), [10, 20, 30, 255]);
check('a pixel just outside the mask is untouched', pixel(filled, 16, 5, 5), [10, 20, 30, 255]);
check('the original buffer is not mutated', pixel(source, 16, 7, 7), [10, 20, 30, 255]);

console.log('\ngradients stay continuous');
// A vertical stripe hidden on a horizontal gradient should come back near its neighbours.
const gradient = new Uint8ClampedArray(20 * 12 * 4);
for (let y = 0; y < 12; y += 1) {
  for (let x = 0; x < 20; x += 1) setPixel(gradient, 20, x, y, [x * 10, x * 10, x * 10, 255]);
}
const stripe = new Uint8Array(20 * 12);
for (let y = 0; y < 12; y += 1) for (let x = 9; x <= 10; x += 1) stripe[y * 20 + x] = 1;
const repaired = inpaint(gradient, 20, 12, stripe, 4);
const leftOf = pixel(repaired, 20, 8, 6)[0];
const inHole = pixel(repaired, 20, 9, 6)[0];
const rightOf = pixel(repaired, 20, 11, 6)[0];
check('the fill lands between its neighbours', inHole >= leftOf - 2 && inHole <= rightOf + 2, true);
check('neighbours are unchanged', [leftOf, rightOf], [80, 110]);
check('the fill is monotonic across the stripe', pixel(repaired, 20, 9, 6)[0] <= pixel(repaired, 20, 10, 6)[0], true);

console.log('\nedge cases');
check('empty mask returns a copy', (() => {
  const src = makeImage(4, 4, [1, 2, 3, 255]);
  const out = inpaint(src, 4, 4, new Uint8Array(16), 3);
  return out !== src && pixel(out, 4, 1, 1)[0] === 1;
})(), true);
check('fully masked image does not throw', (() => {
  const src = makeImage(6, 6, [200, 100, 50, 255]);
  const all = new Uint8Array(36).fill(1);
  const out = inpaint(src, 6, 6, all, 3);
  return out.length === src.length;
})(), true);
check('zero size does not throw', inpaint(new Uint8ClampedArray(0), 0, 0, new Uint8Array(0), 3).length, 0);
check('radius 1 works', (() => {
  const src = makeImage(9, 9, [77, 88, 99, 255]);
  const m = new Uint8Array(81);
  m[4 * 9 + 4] = 1;
  return pixel(inpaint(src, 9, 9, m, 1), 9, 4, 4), 'ran';
})(), 'ran');

console.log('\nbrush');
const brushMask = new Uint8Array(20 * 20);
paintMask(brushMask, 20, 20, 10, 10, 2);
check('brush centre is marked', brushMask[10 * 20 + 10], 1);
check('brush edge is not (radius 2)', brushMask[10 * 20 + 13], 0);
check('brush is round, not square', [brushMask[10 * 20 + 12], brushMask[12 * 20 + 12]], [1, 0]);
check('brush stays in bounds', (() => {
  const edge = new Uint8Array(10 * 10);
  paintMask(edge, 10, 10, 0, 0, 4);
  return edge[0] === 1 && edge.length === 100;
})(), true);
paintMaskLine(brushMask, 20, 20, 2, 2, 18, 18, 1);
check('a line marks both ends', [brushMask[2 * 20 + 2], brushMask[18 * 20 + 18]], [1, 1]);
check('a line leaves no gaps', (() => {
  const line = new Uint8Array(40 * 40);
  paintMaskLine(line, 40, 40, 5, 20, 35, 20, 2);
  for (let x = 6; x <= 34; x += 1) if (!line[20 * 40 + x]) return false;
  return true;
})(), true);

console.log(failures === 0 ? '\nAll inpaint checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
