import { dropWhiteBackground, inkBounds, interpolate, midpoint, scaleWidth, signatureFileName } from '../src/lib/signature.ts';

/**
 * Guards the signature pad maths. The pixel routines are the risky part: an export
 * that crops wrongly, or that fails to clear the paper white, is invisible until a
 * user pastes the signature onto a dark document.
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

const blank = (width: number, height: number) => new Uint8ClampedArray(width * height * 4);
const put = (data: Uint8ClampedArray, width: number, x: number, y: number, rgba: [number, number, number, number]) => {
  const offset = (y * width + x) * 4;
  data[offset] = rgba[0];
  data[offset + 1] = rgba[1];
  data[offset + 2] = rgba[2];
  data[offset + 3] = rgba[3];
};
const get = (data: Uint8ClampedArray, width: number, x: number, y: number) => {
  const offset = (y * width + x) * 4;
  return [data[offset], data[offset + 1], data[offset + 2], data[offset + 3]];
};
const INK: [number, number, number, number] = [16, 23, 35, 255];

console.log('midpoint and interpolation');
check('midpoint', midpoint({ x: 0, y: 0 }, { x: 10, y: 20 }), { x: 5, y: 10 });
// 10px over a 2px step = 5 segments; the end point is included, the start is not.
check('interpolate subdivides', interpolate({ x: 0, y: 0 }, { x: 10, y: 0 }, 2), [
  { x: 2, y: 0 }, { x: 4, y: 0 }, { x: 6, y: 0 }, { x: 8, y: 0 }, { x: 10, y: 0 }
]);
check('short hop lands exactly on the target', interpolate({ x: 0, y: 0 }, { x: 1, y: 0 }, 2), [{ x: 1, y: 0 }]);
check('zero-length move still yields one point', interpolate({ x: 3, y: 4 }, { x: 3, y: 4 }, 2), [{ x: 3, y: 4 }]);
// Steps follow the euclidean length (hypot(4,4) = 5.657 -> 3 steps), not per axis.
check('diagonal keeps its direction', interpolate({ x: 0, y: 0 }, { x: 4, y: 4 }, 2), [
  { x: 4 / 3, y: 4 / 3 }, { x: 8 / 3, y: 8 / 3 }, { x: 4, y: 4 }
]);
check('every interpolated point is collinear', interpolate({ x: 0, y: 0 }, { x: 9, y: 3 }, 1).every((p) => Math.abs(p.y * 3 - p.x) < 1e-9), true);

console.log('\ninkBounds');
check('blank pad has no bounds', inkBounds(blank(4, 4), 4, 4), null);
const single = blank(4, 4);
put(single, 4, 1, 2, INK);
check('single pixel', inkBounds(single, 4, 4), { left: 1, top: 2, right: 2, bottom: 3, width: 1, height: 1 });
const spread = blank(8, 8);
put(spread, 8, 1, 1, INK);
put(spread, 8, 6, 5, INK);
check('right/bottom are exclusive', inkBounds(spread, 8, 8), { left: 1, top: 1, right: 7, bottom: 6, width: 6, height: 5 });
const corner = blank(4, 4);
put(corner, 4, 0, 0, INK);
put(corner, 4, 3, 3, INK);
check('touching every edge', inkBounds(corner, 4, 4), { left: 0, top: 0, right: 4, bottom: 4, width: 4, height: 4 });
const faint = blank(4, 4);
put(faint, 4, 2, 2, [16, 23, 35, 4]);
check('alpha below the threshold is ignored', inkBounds(faint, 4, 4), null);
put(faint, 4, 1, 1, [16, 23, 35, 8]);
check('alpha at the threshold counts', inkBounds(faint, 4, 4), { left: 1, top: 1, right: 2, bottom: 2, width: 1, height: 1 });

console.log('\ndropWhiteBackground');
const strip = new Uint8ClampedArray([
  255, 255, 255, 255, // pure white -> fully transparent
  0, 0, 0, 255, //          pure black -> untouched
  128, 128, 128, 255 //     mid grey -> partial alpha
]);
const changed = dropWhiteBackground(strip, 219, 40);
check('white becomes transparent', get(strip, 3, 0, 0), [255, 255, 255, 0]);
check('black is left alone', get(strip, 3, 1, 0), [0, 0, 0, 255]);
// (219 - 128) / (219 - 40) = 0.5084, times 255, rounded.
check('grey keeps proportional alpha', get(strip, 3, 2, 0)[3], 130);
check('returns how many pixels changed', changed, 2);

const offWhite = new Uint8ClampedArray([250, 250, 250, 255]);
dropWhiteBackground(offWhite, 219, 40);
check('paper off-white is cleared too', offWhite[3], 0);

const already = new Uint8ClampedArray([255, 255, 255, 0]);
check('an already transparent white is not counted again', dropWhiteBackground(already, 219, 40), 0);

const dark = new Uint8ClampedArray([20, 20, 20, 255, 30, 30, 30, 255]);
check('dark ink is never modified', dropWhiteBackground(dark, 219, 40), 0);
check('dark ink keeps full alpha', [dark[3], dark[7]], [255, 255]);

const scaled = new Uint8ClampedArray([255, 255, 255, 128]);
dropWhiteBackground(scaled, 219, 40);
check('alpha scales rather than being forced to 255', scaled[3], 0);

const custom = new Uint8ClampedArray([200, 200, 200, 255]);
dropWhiteBackground(custom, 100, 40);
check('a lower white point treats grey as paper', custom[3], 0);

console.log('\nstroke width and file name');
check('high-DPI stroke is scaled up', scaleWidth(3, 2, 1), 6);
check('canvas scaling applies on top', scaleWidth(3, 2, 0.5), 3);
check('never below half a pixel', scaleWidth(0.1, 1, 1), 0.5);
check('file name is deterministic', signatureFileName('20260928'), 'signature-20260928.png');

console.log(failures === 0 ? '\nAll signature checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
