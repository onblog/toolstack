import {
  changeByPercent,
  formatNumber,
  formatPercent,
  panels,
  parseEntry,
  percentChange,
  percentOf,
  summarizeChange,
  valueOfPercent
} from '../src/lib/percentage.ts';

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

console.log('portion: X is what percent of Y');
check('25 of 200', percentOf(25, 200), 12.5);
check('50 of 50', percentOf(50, 50), 100);
check('0 of 200', percentOf(0, 200), 0);
check('300 of 200 (over 100%)', percentOf(300, 200), 150);
check('negative part', percentOf(-50, 200), -25);
check('dividing by zero has no answer', percentOf(25, 0), null);

console.log('percent: what is X% of Y');
check('25% of 200', valueOfPercent(200, 25), 50);
check('0% of 200', valueOfPercent(200, 0), 0);
check('100% of 200', valueOfPercent(200, 100), 200);
check('150% of 200', valueOfPercent(200, 150), 300);
check('negative percentage', valueOfPercent(200, -25), -50);
check('fractional percentage', valueOfPercent(200, 12.5), 25);

console.log('change: from X to Y');
check('25 to 200', percentChange(25, 200), 700);
check('200 to 25', percentChange(200, 25), -87.5);
check('same value', percentChange(50, 50), 0);
check('0 to 100 undefined', percentChange(0, 100), null);
check('negative base uses magnitude', percentChange(-100, -50), 50);
check('increase by a quarter', changeByPercent(200, 25), 250);
check('decrease by a quarter', changeByPercent(200, -25), 150);

console.log('change summary');
check('increase text carries a plus', summarizeChange(25, 200)?.text, '+700%');
check('decrease text', summarizeChange(200, 25)?.text, '-87.5%');
check('direction increase', summarizeChange(25, 200)?.direction, 'increase');
check('direction decrease', summarizeChange(200, 25)?.direction, 'decrease');
check('direction same', summarizeChange(50, 50)?.direction, 'same');
check('undefined base', summarizeChange(0, 100), null);

console.log('formatting');
check('trims trailing zeros', formatNumber(12.5), '12.5');
check('whole number', formatNumber(50), '50');
check('rounds long decimals', formatNumber(1 / 3), '0.333333');
check('negative zero becomes zero', formatNumber(-0), '0');
check('not a number', formatNumber(Number.POSITIVE_INFINITY), '—');
check('percent suffix', formatPercent(12.5), '12.5%');

console.log('entry parsing');
check('plain integer', parseEntry('25'), 25);
check('decimal', parseEntry('12.5'), 12.5);
check('leading dot', parseEntry('.5'), 0.5);
check('negative', parseEntry('-3'), -3);
check('thousands separators', parseEntry('1,000'), 1000);
check('exponent', parseEntry('1e2'), 100);
check('spaces trimmed', parseEntry('  7  '), 7);
check('rejects letters', parseEntry('12a'), null);
check('rejects empty', parseEntry('  '), null);
check('rejects lone minus', parseEntry('-'), null);

console.log('panel definitions');
check('three panels', panels.map((panel) => panel.key), ['portion', 'percent', 'change']);
check('every panel has two fields', panels.map((panel) => panel.fields.length), [2, 2, 2]);
const missingText: string[] = [];
for (const panel of panels) {
  if (!panel.title.en || !panel.title.zh || !panel.description.en || !panel.description.zh) missingText.push(panel.key);
  for (const field of panel.fields) {
    if (!field.label.en || !field.label.zh || !field.initial) missingText.push(`${panel.key}.${field.key}`);
  }
}
check('every panel is documented in both locales', missingText, []);
check('seed values reproduce documented examples', [
  percentOf(Number(panels[0].fields[0].initial), Number(panels[0].fields[1].initial)),
  valueOfPercent(Number(panels[1].fields[0].initial), Number(panels[1].fields[1].initial)),
  percentChange(Number(panels[2].fields[0].initial), Number(panels[2].fields[1].initial))
], [12.5, 50, 700]);

console.log(failures === 0 ? '\nAll percentage checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
