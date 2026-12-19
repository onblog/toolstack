import {
  DEFAULT_DELAY,
  DELAY_MAX,
  DELAY_MIN,
  DELAY_STEP_MS,
  MAX_FRAMES,
  PLACEHOLDER_SLOTS,
  SIZE_LIMITS,
  canAddFrames,
  clamp,
  fitModes,
  fitRect,
  formatDuration,
  gifFileName,
  loopOptions,
  moveFrame,
  paletteSizes,
  placeholderSlots,
  quantiseDelay,
  removeFrame,
  resolveCanvasSize,
  sizePresets,
  totalDuration,
  type GifFrame
} from '../src/lib/gif.ts';

/**
 * Guards the GIF workspace logic.
 *
 * The encoder itself is exercised in the browser (a real GIF is generated and
 * reopened), so this file covers what can be checked without one: the canvas fit
 * maths, the delay quantisation that GIF's 1/100 s field forces, ordering and
 * naming. `fitRect` is the risky one — contain and cover differ only in min vs
 * max, so a swap produces a plausible-looking rect that crops when it should
 * letterbox.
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

const section = (title: string) => console.log(`\n${title}`);

section('clamp');
check('below min', clamp(-5, 0, 10), 0);
check('above max', clamp(99, 0, 10), 10);
check('NaN falls back to min', clamp(Number.NaN, 3, 10), 3);

section('delay quantisation');
check('step constant', DELAY_STEP_MS, 10);
check('a round value is untouched', quantiseDelay(200), 200);
check('rounded up', quantiseDelay(205), 210);
check('rounded down', quantiseDelay(204), 200);
check('rounded to nearest', quantiseDelay(206), 210);
check('below the minimum is raised', quantiseDelay(5), DELAY_MIN);
check('above the maximum is lowered', quantiseDelay(99_999), DELAY_MAX);
check('negative is raised to the minimum', quantiseDelay(-100), DELAY_MIN);
check('NaN falls back to the minimum', quantiseDelay(Number.NaN), DELAY_MIN);
check('every result is a multiple of the step', [20, 205, 1234, 9999].every((ms) => quantiseDelay(ms) % DELAY_STEP_MS === 0), true);
check('default delay', DEFAULT_DELAY, 200);

section('canvas fit');
// 100×50 source into a 200×200 canvas: contain scales by 2, cover by 4.
check('contain letterboxes horizontally', fitRect(100, 50, 200, 200, 'contain'), { x: 0, y: 50, width: 200, height: 100 });
check('cover crops horizontally', fitRect(100, 50, 200, 200, 'cover'), { x: -100, y: 0, width: 400, height: 200 });
// Portrait source: the overflow moves to the other axis.
check('contain letterboxes vertically', fitRect(50, 100, 200, 200, 'contain'), { x: 50, y: 0, width: 100, height: 200 });
check('cover crops vertically', fitRect(50, 100, 200, 200, 'cover'), { x: 0, y: -100, width: 200, height: 400 });
check('a matching ratio needs no adjustment', fitRect(100, 100, 300, 300, 'contain'), { x: 0, y: 0, width: 300, height: 300 });
check('contain never exceeds the canvas', (() => { const r = fitRect(1234, 567, 300, 300, 'contain'); return r.width <= 300.001 && r.height <= 300.001; })(), true);
check('cover never falls short', (() => { const r = fitRect(1234, 567, 300, 300, 'cover'); return r.width >= 299.999 && r.height >= 299.999; })(), true);
check('a zero source is rejected', fitRect(0, 50, 200, 200, 'contain'), { x: 0, y: 0, width: 0, height: 0 });
check('a zero canvas is rejected', fitRect(100, 50, 0, 200, 'cover'), { x: 0, y: 0, width: 0, height: 0 });
check('negative sizes are rejected', fitRect(-10, 50, 200, 200, 'contain'), { x: 0, y: 0, width: 0, height: 0 });

section('duration');
const frames: GifFrame[] = [
  { id: 'a', name: 'a.png', delay: 200 },
  { id: 'b', name: 'b.png', delay: 300 },
  { id: 'c', name: 'c.png', delay: 205 }
];
check('sum uses the quantised values', totalDuration(frames), 200 + 300 + 210);
check('empty is zero', totalDuration([]), 0);
check('milliseconds below a second', formatDuration(500), '500 ms');
check('exactly one second', formatDuration(1000), '1.0 s');
check('one and a half seconds', formatDuration(1500), '1.5 s');
check('ten seconds drops the decimal', formatDuration(10_000), '10 s');
check('thirty seconds', formatDuration(30_000), '30 s');
check('a minute exactly', formatDuration(60_000), '1m 0s');
check('a minute and a half', formatDuration(90_000), '1m 30s');

section('ordering');
const list = ['a', 'b', 'c', 'd'];
check('move to the front', moveFrame(list, 2, 0), ['c', 'a', 'b', 'd']);
check('move to the back', moveFrame(list, 0, 3), ['b', 'c', 'd', 'a']);
check('moving to the same place is a no-op', moveFrame(list, 1, 1), list);
check('an out-of-range target is a no-op', moveFrame(list, 0, 9), list);
check('a negative source is a no-op', moveFrame(list, -1, 2), list);
check('the input array is not mutated', list, ['a', 'b', 'c', 'd']);
check('remove one', removeFrame(list, 1), ['a', 'c', 'd']);
check('removing the last remaining frame is refused', removeFrame(['only'], 0), ['only']);
check('an out-of-range removal is a no-op', removeFrame(list, 9), list);

section('output name');
check('path separators become dashes', gifFileName('a/b:c'), 'a-b-c.gif');
check('the extension is replaced', gifFileName('holiday.jpeg'), 'holiday.gif');
check('spaces are collapsed', gifFileName('my   frames'), 'my frames.gif');
check('leading dots are stripped', gifFileName('...x...'), 'x.gif');
check('blank falls back', gifFileName('   '), 'animation.gif');
check('empty falls back', gifFileName(''), 'animation.gif');
check('CJK survives', gifFileName('春节'), '春节.gif');

section('canvas size');
check('source preset uses the first image', resolveCanvasSize('source', 0, 0, 800, 600), { width: 800, height: 600 });
check('square preset', resolveCanvasSize('square', 0, 0, 800, 600), { width: 480, height: 480 });
check('wide preset', resolveCanvasSize('wide', 0, 0, 800, 600), { width: 640, height: 360 });
check('custom values are respected', resolveCanvasSize('custom', 1000, 500, 800, 600), { width: 1000, height: 500 });
check('custom below the minimum is raised', resolveCanvasSize('custom', 5, 5, 800, 600), { width: SIZE_LIMITS.min, height: SIZE_LIMITS.min });
check('custom above the maximum is lowered', resolveCanvasSize('custom', 9999, 9999, 800, 600), { width: SIZE_LIMITS.max, height: SIZE_LIMITS.max });
check('an unknown preset falls through to custom', resolveCanvasSize('nope', 320, 240, 800, 600), { width: 320, height: 240 });
check('a huge source is clamped', resolveCanvasSize('source', 0, 0, 9999, 9999), { width: SIZE_LIMITS.max, height: SIZE_LIMITS.max });

section('frame budget');
check('max frames', MAX_FRAMES, 60);
check('room for three', canAddFrames(0, 3), true);
check('exactly at the limit', canAddFrames(57, 3), true);
check('one over the limit', canAddFrames(58, 3), false);

section('blank slots');
check('an empty list gets three slots', placeholderSlots(0), PLACEHOLDER_SLOTS);
check('three placeholders', PLACEHOLDER_SLOTS, 3);
check('one real frame drops the slots', placeholderSlots(1), 0);
check('many frames stay slot-free', placeholderSlots(MAX_FRAMES), 0);
check('a negative count is treated as empty', placeholderSlots(-5), PLACEHOLDER_SLOTS);

section('catalogue');
check('two fit modes', fitModes.map((mode) => mode.id), ['contain', 'cover']);
check('five size presets', sizePresets.length, 5);
check('the first preset is source-sized', sizePresets[0].id, 'source');
check('preset ids are unique', new Set(sizePresets.map((preset) => preset.id)).size, sizePresets.length);
check('palette sizes descend from 256', paletteSizes, [256, 128, 64, 32]);
check('256 is the GIF ceiling', Math.max(...paletteSizes), 256);
check('loop options include forever', loopOptions[0].value, 0);
check('loop values ascend', loopOptions.every((option, index) => index === 0 || option.value > loopOptions[index - 1].value), true);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
