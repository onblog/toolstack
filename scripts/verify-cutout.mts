import {
  ALPHA_LIMITS,
  DEFAULT_ALPHA,
  DEFAULT_CUTOUT,
  MAX_EDGE,
  clamp,
  composeCutout,
  cutoutFileName,
  featherMask,
  fitWithin,
  judgeMask,
  maskStats,
  parseHex,
  resolveAlpha
} from '../src/lib/cutout.ts';

/**
 * Guards the cutout compositing layer.
 *
 * The model itself is exercised in the browser (a real portrait is segmented and
 * the mask is checked for a plausible shape), so this file covers what is
 * deterministic: the confidence → alpha mapping, the box blur, compositing over
 * a colour, and the verdict that decides whether a mask counts as a person.
 *
 * The alpha mapping is the one that decides visual quality: feeding raw
 * confidence straight to alpha 255 leaves a grey halo around hair, so the
 * transition band must widen in the middle and saturate outside it.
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

const close = (label: string, actual: number, expected: number, tolerance = 1e-6) => {
  if (Math.abs(actual - expected) <= tolerance) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ~${expected}\n       actual   ${actual}`);
  }
};

const section = (title: string) => console.log(`\n${title}`);

section('clamp');
check('below', clamp(-1, 0, 1), 0);
check('above', clamp(2, 0, 1), 1);
check('NaN falls back to min', clamp(Number.NaN, 0, 1), 0);

section('confidence to alpha');
// A hard edge: everything at or above the threshold becomes opaque.
check('hard edge keeps the foreground', resolveAlpha(0.5, 0.5, 0), 1);
check('hard edge drops just below', resolveAlpha(0.49, 0.5, 0), 0);
check('hard edge treats exactly the threshold as foreground', resolveAlpha(0.5, 0.5, 0), 1);
// A 0.4-wide band centred on 0.5 spans 0.3–0.7.
close('the middle of the band is half opaque', resolveAlpha(0.5, 0.5, 0.4), 0.5);
close('a quarter up the band', resolveAlpha(0.4, 0.5, 0.4), 0.25);
close('three quarters up the band', resolveAlpha(0.6, 0.5, 0.4), 0.75);
check('below the band is fully transparent', resolveAlpha(0.3, 0.5, 0.4), 0);
check('above the band is fully opaque', resolveAlpha(0.7, 0.5, 0.4), 1);
check('zero confidence stays zero', resolveAlpha(0, 0.5, 0.4), 0);
check('full confidence stays one', resolveAlpha(1, 0.5, 0.4), 1);
// threshold clamps to 1, so half-confidence is background, not foreground.
check('a threshold clamped to 1 makes everything background', resolveAlpha(0.5, 5, 0), 0);
// feather clamps to 1, giving a ramp across the whole range: (0.5-0)/1.
close('a feather clamped to 1 gives a full-range ramp', resolveAlpha(0.5, 0.5, 5), 0.5);
// With the band spanning 0–1 nothing saturates; the value maps linearly.
close('a full-range band maps linearly', resolveAlpha(0.05, 0.5, 1), 0.05);
check('defaults are sane', DEFAULT_ALPHA, { threshold: 0.5, feather: 0.25 });

section('hex parsing');
check('six digit hex', parseHex('#ff8800'), [255, 136, 0]);
check('without the hash', parseHex('00ff00'), [0, 255, 0]);
check('case insensitive', parseHex('#AABBCC'), [170, 187, 204]);
check('garbage falls back to white', parseHex('nope'), [255, 255, 255]);
check('short hex falls back', parseHex('#fff'), [255, 255, 255]);
check('empty falls back', parseHex(''), [255, 255, 255]);

section('mask statistics');
// A 2×2 mask with the left column as foreground.
const stats = maskStats([1, 0, 1, 0], 2, 2);
check('foreground count', stats.foreground, 2);
check('total pixels', stats.total, 4);
check('ratio', stats.ratio, 0.5);
check('bbox covers the left column', stats.bbox, [0, 0, 0, 1]);
check('mean', stats.mean, 0.5);
const empty = maskStats([0, 0, 0, 0], 2, 2);
check('an empty mask has no bbox', empty.bbox, null);
check('an empty mask has zero ratio', empty.ratio, 0);
const full = maskStats([1, 1, 1, 1], 2, 2);
check('a full mask covers everything', full.bbox, [0, 0, 1, 1]);
check('a full mask has ratio one', full.ratio, 1);
check('a custom threshold changes the count', maskStats([0.6, 0.4], 2, 1, 0.5).foreground, 1);
check('statistics survive an empty buffer', maskStats([], 0, 0), {
  width: 0,
  height: 0,
  foreground: 0,
  total: 0,
  ratio: 0,
  bbox: null,
  mean: 0
});

section('feather blur');
const sharp = new Float32Array([1, 0]);
check('radius zero returns the same array', featherMask(sharp, 2, 1, 0), sharp);
// With a radius of 1 each sample averages three clamped neighbours:
// left = (1+1+0)/3, right = (1+0+0)/3.
const blurred = featherMask(new Float32Array([1, 0]), 2, 1, 1);
close('left softens', blurred[0], 2 / 3);
close('right softens', blurred[1], 1 / 3);
check('blurring preserves the length', blurred.length, 2);
const flat = featherMask(new Float32Array([1, 1, 1, 1]), 2, 2, 1);
check('a flat mask is unchanged by blurring', Array.from(flat).every((value) => Math.abs(value - 1) < 1e-6), true);
check('the input is not modified', Array.from(sharp), [1, 0]);

section('compositing');
const source = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255]);
const mask = [1, 0];
const transparent = composeCutout(source, mask, 2, 1, { ...DEFAULT_CUTOUT, background: 'transparent' });
check('the foreground keeps its colour', [transparent[0], transparent[1], transparent[2], transparent[3]], [255, 0, 0, 255]);
check('the background becomes fully transparent', [transparent[4], transparent[5], transparent[6], transparent[7]], [255, 0, 0, 0]);
const solid = composeCutout(source, mask, 2, 1, { ...DEFAULT_CUTOUT, background: 'color', color: '#0000ff' });
check('the foreground is untouched over a colour', [solid[0], solid[1], solid[2], solid[3]], [255, 0, 0, 255]);
check('the background is filled and opaque', [solid[4], solid[5], solid[6], solid[7]], [0, 0, 255, 255]);
// A half-opaque pixel over white should land halfway between red and white.
const mixed = composeCutout(source, [0.5], 1, 1, { ...DEFAULT_CUTOUT, background: 'color', color: '#ffffff', feather: 0.5 });
check('a half edge blends towards the background', [mixed[0], mixed[1], mixed[2], mixed[3]], [255, 128, 128, 255]);
check('the default background is transparent', DEFAULT_CUTOUT.background, 'transparent');
check('the output has four channels per pixel', composeCutout(source, mask, 2, 1, DEFAULT_CUTOUT).length, 8);

section('size limits');
check('max edge', MAX_EDGE, 2048);
check('a small image is not upscaled', fitWithin(100, 50), { width: 100, height: 50 });
check('a wide image is scaled by its long edge', fitWithin(4096, 2048), { width: 2048, height: 1024 });
check('a tall image is scaled by its long edge', fitWithin(1000, 3000), { width: 683, height: 2048 });
check('a square at the limit is untouched', fitWithin(2048, 2048), { width: 2048, height: 2048 });
check('zero is rejected', fitWithin(0, 100), { width: 0, height: 0 });
check('a custom limit works', fitWithin(2000, 1000, 500), { width: 500, height: 250 });

section('output name');
check('jpeg becomes png', cutoutFileName('photo.jpg'), 'photo-cutout.png');
check('png keeps png', cutoutFileName('photo.png'), 'photo-cutout.png');
check('path separators are stripped', cutoutFileName('a/b:c.png'), 'a-b-c-cutout.png');
check('spaces collapse', cutoutFileName('my  photo.png'), 'my photo-cutout.png');
check('jpeg output extension', cutoutFileName('photo.png', 'jpeg'), 'photo-cutout.jpg');
check('CJK survives', cutoutFileName('证件照.jpg'), '证件照-cutout.png');
check('a nameless upload falls back', cutoutFileName(''), 'cutout-cutout.png');

section('verdict');
check('a plausible mask is ok', judgeMask({ ...stats, ratio: 0.4 }), 'ok');
check('an empty mask is flagged', judgeMask({ ...stats, ratio: 0.001 }), 'empty');
check('a mask covering everything is flagged', judgeMask({ ...stats, ratio: 0.99 }), 'everything');
check('the lower bound is inclusive', judgeMask({ ...stats, ratio: 0.005 }), 'ok');
check('the upper bound is inclusive', judgeMask({ ...stats, ratio: 0.97 }), 'ok');
check('just above the upper bound flips', judgeMask({ ...stats, ratio: 0.971 }), 'everything');
check('alpha limits are documented', ALPHA_LIMITS.threshold, [0, 1]);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
