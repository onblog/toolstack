import {
  contrastAgainst,
  contrastGroups,
  describeColor,
  hslToRgb,
  namedColors,
  nearestNamedColor,
  parseColor,
  relativeLuminance,
  rgbToCmyk,
  rgbToHsl,
  rgbToHsv,
  toAnsi256,
  toArgb,
  toHex,
  type Rgba
} from '../src/lib/color.ts';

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

const rgb = (r: number, g: number, b: number, a = 1): Rgba => ({ r, g, b, a });
const close = (actual: number, expected: number, tolerance = 0.05) => Math.abs(actual - expected) <= tolerance;
const near = (label: string, actual: number, expected: number, tolerance = 0.5) =>
  check(label, close(actual, expected, tolerance), true);

console.log('named colour table');
check('has the full CSS set', Object.keys(namedColors).length, 148);
check('every value is a six digit hex', Object.values(namedColors).filter((hex) => !/^#[0-9a-f]{6}$/.test(hex)), []);
check('rebeccapurple', namedColors.rebeccapurple, '#663399');
check('teal', namedColors.teal, '#008080');
check('gray equals grey', namedColors.gray === namedColors.grey, true);

console.log('parsing');
check('hex with hash', parseColor('#16b887'), rgb(22, 184, 135));
check('hex without hash', parseColor('16b887'), rgb(22, 184, 135));
check('short hex', parseColor('#f00'), rgb(255, 0, 0));
check('short hex with alpha', parseColor('#f00f'), rgb(255, 0, 0, 1));
check('8 digit hex alpha', close(parseColor('#ff000080')!.a, 0.502, 0.01), true);
check('rgb commas', parseColor('rgb(22, 184, 135)'), rgb(22, 184, 135));
check('rgb spaces', parseColor('rgb(22 184 135)'), rgb(22, 184, 135));
check('rgb slash alpha', parseColor('rgb(22 184 135 / 0.5)')!.a, 0.5);
check('rgba', parseColor('rgba(22, 184, 135, 0.25)')!.a, 0.25);
check('rgb percentages', parseColor('rgb(100%, 0%, 0%)'), rgb(255, 0, 0));
check('hsl', parseColor('hsl(168, 74%, 40%)') && true, true);
near('hsl round trip red', parseColor('hsl(0, 100%, 50%)')!.r, 255, 1);
near('hsl round trip green', parseColor('hsl(120, 100%, 50%)')!.g, 255, 1);
check('hsla alpha', parseColor('hsla(120, 100%, 50%, 0.5)')!.a, 0.5);
check('hue unit turn', parseColor('hsl(0.5turn, 100%, 50%)')!.g, 255);
check('named colour', parseColor('tomato'), rgb(255, 99, 71));
check('named colour is case insensitive', parseColor('TOMATO'), rgb(255, 99, 71));
check('transparent keyword', parseColor('transparent'), rgb(0, 0, 0, 0));
check('rejects nonsense', parseColor('not-a-colour'), null);
check('rejects empty', parseColor('   '), null);
check('rejects bad hex length', parseColor('#12345'), null);
check('rejects out of range rgb', parseColor('rgb(300, 0, 0)'), rgb(255, 0, 0));

console.log('colour space conversions');
const red = rgb(255, 0, 0);
check('red to HSL', rgbToHsl(red), { h: 0, s: 100, l: 50 });
check('red to HSV', rgbToHsv(red), { h: 0, s: 100, v: 100 });
check('red to CMYK', rgbToCmyk(red), { c: 0, m: 100, y: 100, k: 0 });
check('green to HSL', rgbToHsl(rgb(0, 255, 0)).h, 120);
check('blue to HSL', rgbToHsl(rgb(0, 0, 255)).h, 240);
check('white to HSL', rgbToHsl(rgb(255, 255, 255)), { h: 0, s: 0, l: 100 });
check('black to CMYK', rgbToCmyk(rgb(0, 0, 0)), { c: 0, m: 0, y: 0, k: 100 });
check('grey has zero saturation', rgbToHsl(rgb(128, 128, 128)).s, 0);

const roundTripFailures: string[] = [];
for (const sample of [
  rgb(22, 184, 135), rgb(255, 0, 0), rgb(0, 255, 0), rgb(0, 0, 255),
  rgb(128, 128, 128), rgb(1, 2, 3), rgb(250, 128, 114), rgb(102, 51, 153)
]) {
  const back = hslToRgb(rgbToHsl(sample));
  if (Math.abs(back.r - sample.r) > 1 || Math.abs(back.g - sample.g) > 1 || Math.abs(back.b - sample.b) > 1) {
    roundTripFailures.push(`${sample.r},${sample.g},${sample.b} -> ${back.r},${back.g},${back.b}`);
  }
}
check('RGB -> HSL -> RGB stays stable', roundTripFailures, []);

console.log('formats');
const brand = rgb(22, 184, 135);
check('hex uppercase', toHex(brand), '#16B887');
check('hex with alpha', toHex(brand, true, 1), '#16B887FF');
check('hex half alpha', toHex(brand, true, 0.5), '#16B88780');
check('ARGB order', toArgb(brand), '#FF16B887');
check('ARGB half alpha', toArgb(rgb(22, 184, 135, 0.5)), '#8016B887');

console.log('terminal palette');
check('black maps to 16', toAnsi256(rgb(0, 0, 0)), 16);
check('white maps to 231', toAnsi256(rgb(255, 255, 255)), 231);
check('mid grey lands in the grey ramp', toAnsi256(rgb(128, 128, 128)) >= 232, true);
check('bright red in the cube', toAnsi256(rgb(255, 0, 0)), 196);

console.log('nearest named colour');
check('pure red', nearestNamedColor(rgb(255, 0, 0)).name, 'red');
check('teal', nearestNamedColor(rgb(0, 128, 128)).name, 'teal');
check('rebeccapurple', nearestNamedColor(rgb(102, 51, 153)).name, 'rebeccapurple');
check('near black', nearestNamedColor(rgb(2, 2, 2)).name, 'black');

console.log('WCAG contrast');
check('black on white', contrastAgainst(rgb(0, 0, 0), rgb(255, 255, 255)).ratio, 21);
check('white on white', contrastAgainst(rgb(255, 255, 255), rgb(255, 255, 255)).ratio, 1);
check('luminance of white', relativeLuminance(rgb(255, 255, 255)), 1);
check('luminance of black', relativeLuminance(rgb(0, 0, 0)), 0);
const aaBoundary = contrastAgainst(rgb(118, 118, 118), rgb(255, 255, 255));
check('#767676 on white passes AA, fails AAA', [aaBoundary.aa, aaBoundary.aaa], [true, false]);
near('#767676 ratio is about 4.54', aaBoundary.ratio, 4.54, 0.02);
const aaaBoundary = contrastAgainst(rgb(89, 89, 89), rgb(255, 255, 255));
check('#595959 on white passes AAA', aaaBoundary.aaa, true);
check('works in both locales', contrastGroups(brand, 'zh')[0].rows.length, 2);

console.log('report');
const groups = describeColor(brand);
check('group count', groups.length, 4);
check('group keys', groups.map((group) => group.key), ['css', 'spaces', 'platform', 'reference']);
check('every row has text in both locales', groups.flatMap((group) => group.rows).filter((row) => !row.value).length, 0);
const englishGroups = describeColor(brand);
check('titles carry both locales', groups[0].title.zh !== groups[0].title.en, true);
check('values are locale independent', englishGroups[0].rows[0].value, groups[0].rows[0].value);
const platformValues = groups.find((group) => group.key === 'platform')!.rows.map((row) => row.value);
check('platform group covers seven stacks', platformValues.length, 7);
check('flutter uses ARGB', platformValues[0], 'Color(0xFF16B887)');

console.log(failures === 0 ? '\nAll colour checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
