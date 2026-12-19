import {
  DEFAULT_DPI,
  backdrops,
  coverRect,
  findSpec,
  mmToPixels,
  parseHex,
  photoSpecs,
  photoTarget,
  pixelsToMm,
  replaceBackdrop,
  sampleBackdrop
} from '../src/lib/photo-spec.ts';

/**
 * Guards the ID photo maths. The resolution conversion is the part that must be exact:
 * an exam portal that demands 295x413 rejects anything else, so an off-by-one here is a
 * failed application rather than a cosmetic issue.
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
/** For values with genuine rounding ambiguity. */
const checkNear = (label: string, actual: number, expected: number, tolerance = 1) => {
  if (Math.abs(actual - expected) <= tolerance) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ${expected} ±${tolerance}\n       actual   ${actual}`);
  }
};

console.log('spec table');
check('has the common Chinese sizes', photoSpecs.map((s) => s.id).includes('one-inch') && photoSpecs.map((s) => s.id).includes('two-inch'), true);
check('ids are unique', new Set(photoSpecs.map((s) => s.id)).size, photoSpecs.length);
check('every size is positive', photoSpecs.every((s) => s.widthMm > 0 && s.heightMm > 0), true);
check('1 inch is portrait', photoSpecs.find((s) => s.id === 'one-inch')!.heightMm > photoSpecs.find((s) => s.id === 'one-inch')!.widthMm, true);
check('US visa is square', photoSpecs.find((s) => s.id === 'us-visa')!.widthMm === photoSpecs.find((s) => s.id === 'us-visa')!.heightMm, true);
check('unknown id falls back instead of crashing', findSpec('nope').id, photoSpecs[3].id);
check('known id resolves', findSpec('two-inch').widthMm, 35);

console.log('\nmillimetre to pixel conversion');
check('1 inch at 300 dpi', [mmToPixels(25, 300), mmToPixels(35, 300)], [295, 413]);
check('2 inch at 300 dpi', [mmToPixels(35, 300), mmToPixels(49, 300)], [413, 579]);
check('exactly one inch', mmToPixels(25.4, 300), 300);
check('600 dpi doubles', mmToPixels(25.4, 600), 600);
check('350 dpi scales', mmToPixels(35, 350), 482);
// 35mm at 300dpi rounds to 413px, which converts back to 34.967mm.
checkNear('round trip', pixelsToMm(mmToPixels(35, 300), 300), 35, 0.05);
check('zero stays zero', mmToPixels(0, 300), 0);

const oneInch = photoTarget(findSpec('one-inch'), DEFAULT_DPI);
check('default dpi is 300', DEFAULT_DPI, 300);
check('target carries the spec', oneInch.spec.id, 'one-inch');
check('target pixels', [oneInch.width, oneInch.height], [295, 413]);

console.log('\ncoverRect');
// Source wider than the target: full height, selection narrowed and centred.
check('wide source', coverRect(800, 600, 295, 413), { x: 186, y: 0, width: 429, height: 600 });
// 600/800 = 0.750 is still wider than 295/413 = 0.714, so the height fills and the
// width is trimmed; x centres the leftover 29px as round(14.5) = 15.
check('portrait source, wider than the target ratio', coverRect(600, 800, 295, 413), { x: 15, y: 0, width: 571, height: 800 });
// A genuinely narrower source: 0.5 < 0.714, so the width fills and the height is trimmed.
check('narrow source', coverRect(400, 800, 295, 413), { x: 0, y: 120, width: 400, height: 560 });
check('already the right ratio fills the frame', coverRect(295, 413, 295, 413), { x: 0, y: 0, width: 295, height: 413 });
check('square target from a wide source', coverRect(1000, 500, 100, 100), { x: 250, y: 0, width: 500, height: 500 });
check('never exceeds the source', (() => {
  const rect = coverRect(800, 600, 295, 413);
  return rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 800 && rect.y + rect.height <= 600;
})(), true);
check('degenerate input does not divide by zero', coverRect(0, 0, 295, 413), { x: 0, y: 0, width: 1, height: 1 });
check('the ratio is preserved', (() => {
  const rect = coverRect(1234, 567, 295, 413);
  return Math.abs(rect.width / rect.height - 295 / 413) < 0.01;
})(), true);

console.log('\nbackdrops');
check('four options', backdrops.map((b) => b.id), ['keep', 'white', 'blue', 'red']);
check('keep has no colour', backdrops[0].color, null);
check('hex parsing', parseHex('#438edb'), [67, 142, 219]);
check('hex parsing without the hash', parseHex('d90000'), [217, 0, 0]);
check('white parses', parseHex('#ffffff'), [255, 255, 255]);

const corners = new Uint8ClampedArray(4 * 4 * 4);
const paint = (x: number, y: number, rgb: [number, number, number]) => {
  const offset = (y * 4 + x) * 4;
  corners[offset] = rgb[0];
  corners[offset + 1] = rgb[1];
  corners[offset + 2] = rgb[2];
  corners[offset + 3] = 255;
};
paint(2, 2, [240, 240, 240]);
paint(1, 2, [230, 230, 230]);
paint(2, 1, [250, 250, 250]);
paint(1, 1, [240, 240, 240]);
check('corner sampling averages', sampleBackdrop(corners, 4, 4, 2), [240, 240, 240]);
check('a tiny image does not throw', sampleBackdrop(new Uint8ClampedArray(4), 1, 1), [255, 255, 255]);

console.log('\nreplaceBackdrop');
const strip = new Uint8ClampedArray([
  255, 255, 255, 255, // backdrop -> fully replaced
  0, 0, 0, 255, //       subject -> untouched
  200, 200, 200, 255 //  partial edge -> blended
]);
const touched = replaceBackdrop(strip, [255, 255, 255], [67, 142, 219], 60, 24);
check('backdrop takes the new colour', [strip[0], strip[1], strip[2]], [67, 142, 219]);
check('subject is untouched', [strip[4], strip[5], strip[6]], [0, 0, 0]);
// distance 55, between softness 24 and tolerance 60: mix = (60-55)/(60-24) = 0.1389
checkNear('edge is blended, not cut', strip[8], 182, 1);
checkNear('edge green channel', strip[9], 192, 1);
checkNear('edge blue channel', strip[10], 203, 1);
check('reports how many pixels changed', touched, 2);
check('alpha is left alone', [strip[3], strip[7], strip[11]], [255, 255, 255]);

const nothing = new Uint8ClampedArray([10, 10, 10, 255]);
check('a subject-only image is unchanged', replaceBackdrop(nothing, [255, 255, 255], [67, 142, 219]), 0);
const exact = new Uint8ClampedArray([67, 142, 219, 255]);
check('already the target colour is not blended again', replaceBackdrop(exact, [255, 255, 255], [67, 142, 219]), 0);

console.log(failures === 0 ? '\nAll photo spec checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
