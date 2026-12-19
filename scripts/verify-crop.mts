import { MIN_EDGE, clamp, fitRatio, moveRect, normalizeRect, resizeRect } from '../src/lib/crop.ts';

/**
 * Guards the crop selection geometry. Everything here is pure maths, so it can be
 * checked without a browser — the DOM layer only converts to displayed pixels.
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

const r = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

console.log('clamp');
check('below range', clamp(-5, 0, 10), 0);
check('above range', clamp(15, 0, 10), 10);

console.log('\nmoveRect');
check('moves freely', moveRect(r(10, 10, 100, 100), 20, 30, 800, 600), r(30, 40, 100, 100));
check('stops at right/bottom edge', moveRect(r(600, 400, 100, 100), 500, 500, 800, 600), r(700, 500, 100, 100));
check('stops at origin', moveRect(r(50, 50, 100, 100), -500, -500, 800, 600), r(0, 0, 100, 100));

console.log('\nresizeRect (free ratio)');
check('se shrinks', resizeRect('se', r(0, 0, 800, 600), -100, -100, 800, 600, null), r(0, 0, 700, 500));
check('nw grows', resizeRect('nw', r(100, 100, 400, 300), -50, -50, 800, 600, null), r(50, 50, 450, 350));
check('e touches one axis only', resizeRect('e', r(0, 0, 400, 300), -100, 0, 800, 600, null), r(0, 0, 300, 300));
check('nw cannot leave the image', resizeRect('nw', r(20, 20, 400, 300), -100, -100, 800, 600, null), r(0, 0, 420, 320));
check('keeps the minimum edge', resizeRect('se', r(0, 0, 400, 300), -1000, -1000, 800, 600, null), r(0, 0, MIN_EDGE, MIN_EDGE));
check('se cannot exceed the image', resizeRect('se', r(0, 0, 400, 300), 5000, 5000, 800, 600, null), r(0, 0, 800, 600));

console.log('\nresizeRect (locked square)');
check('se keeps 1:1', resizeRect('se', r(0, 0, 400, 400), -100, -100, 800, 600, 1), r(0, 0, 300, 300));
check('se stays inside 800x600', resizeRect('se', r(0, 0, 600, 600), 300, 300, 800, 600, 1), r(0, 0, 600, 600));
check('the shorter axis wins', resizeRect('se', r(0, 0, 400, 400), 1000, 0, 800, 600, 1), r(0, 0, 600, 600));
check('nw anchored at the far corner', resizeRect('nw', r(200, 100, 400, 400), -100, -100, 800, 600, 1), r(100, 0, 500, 500));

console.log('\nresizeRect (locked 16:9)');
check('width drives height', resizeRect('se', r(0, 0, 320, 180), 160, 0, 800, 600, 16 / 9), r(0, 0, 480, 270));

console.log('\nnormalizeRect (typed fields)');
check('width drives height under 1:1', normalizeRect(r(0, 0, 200, 600), 800, 600, 1, 'width'), r(0, 0, 200, 200));
check('height drives width under 1:1', normalizeRect(r(0, 0, 200, 300), 800, 600, 1, 'height'), r(0, 0, 300, 300));
check('width drives height under 16:9', normalizeRect(r(0, 0, 320, 10), 800, 600, 16 / 9, 'width'), r(0, 0, 320, 180));
check('x is clamped to fit the width', normalizeRect(r(9999, 0, 200, 200), 800, 600, null, 'x'), r(600, 0, 200, 200));
check('zero falls back to the minimum', normalizeRect(r(0, 0, 0, 0), 800, 600, null, 'width'), r(0, 0, MIN_EDGE, MIN_EDGE));
check('NaN falls back to the minimum', normalizeRect(r(0, 0, Number.NaN, Number.NaN), 800, 600, null, 'width'), r(0, 0, MIN_EDGE, MIN_EDGE));
check('oversized is clamped to the image', normalizeRect(r(0, 0, 5000, 5000), 800, 600, null, 'width'), r(0, 0, 800, 600));
check('negative x is clamped', normalizeRect(r(-50, -50, 200, 200), 800, 600, null, 'x'), r(0, 0, 200, 200));

console.log('\nfitRatio');
check('square inside a wide image', fitRatio(r(0, 0, 800, 600), 800, 600, 1), r(100, 0, 600, 600));
check('free ratio is untouched', fitRatio(r(5, 5, 100, 50), 800, 600, null), r(5, 5, 100, 50));
// Reshaping keeps the current width as the driver and re-centres; it never scales
// the selection up, so switching ratios cannot make the crop jump in size.
check('wide ratio reshapes by width', fitRatio(r(0, 0, 100, 100), 800, 600, 4), r(0, 37.5, 100, 25));
check('tall ratio shrinks to fit', fitRatio(r(0, 0, 800, 600), 800, 600, 0.5), r(250, 0, 300, 600));
check('stays inside when already off centre', fitRatio(r(700, 500, 100, 100), 800, 600, 1), r(700, 500, 100, 100));

console.log(failures === 0 ? '\nAll crop checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
