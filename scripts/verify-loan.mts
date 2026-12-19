import {
  buildLoan,
  compareMethods,
  defaultLoan,
  equalInstalmentPayment,
  termPresets,
  yearlyRows
} from '../src/lib/loan.ts';

/**
 * Guards the loan maths.
 *
 * The reference numbers are the textbook ones: 1,000,000 at 4.9% over 360
 * months is the standard example and its payment is 5307.2672. Properties that
 * must hold for any input (principal fully repaid, fixed principal in the
 * equal-principal schedule, less total interest than the equal-instalment one)
 * are asserted separately, since they catch sign and indexing errors that a
 * single reference figure would not.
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

const close = (label: string, actual: number, expected: number, tolerance = 0.01) => {
  if (Math.abs(actual - expected) <= tolerance) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ~${expected}\n       actual   ${actual}`);
  }
};

const section = (title: string) => console.log(`\n${title}`);

const rate = (percent: number) => percent / 100 / 12;

section('payment formula');
close('the textbook case', equalInstalmentPayment(1_000_000, rate(4.9), 360), 5307.2672, 0.001);
close('another common case', equalInstalmentPayment(1_000_000, rate(3.1), 360), 4270.164, 0.001);
close('shorter term', equalInstalmentPayment(500_000, rate(4.2), 240), 3082.8537, 0.001);
close('zero rate degenerates to a straight split', equalInstalmentPayment(100_000, 0, 100), 1000);
check('zero months pays nothing', equalInstalmentPayment(100_000, rate(4.9), 0), 0);

section('equal instalment schedule');
const inst = buildLoan({ principal: 1_000_000, annualRate: 4.9, months: 360, method: 'equal-instalment' });
check('one row per month', inst.rows.length, 360);
close('fixed payment', inst.rows[0].payment, 5307.2672, 0.001);
close('payment stays fixed in the middle', inst.rows[180].payment, 5307.2672, 0.001);
check('principal is fully repaid', Math.round(inst.rows[359].remaining * 100) / 100, 0);
close('total interest equals payment × months − principal', inst.totalInterest, inst.rows[0].payment * 360 - 1_000_000, 1);
close('total payment', inst.totalPayment, 1_910_616.19, 1);
check('interest falls over time', inst.rows[0].interestPart > inst.rows[359].interestPart, true);
check('principal rises over time', inst.rows[0].principalPart < inst.rows[359].principalPart, true);
check(
  'every row pays the same total',
  inst.rows.slice(0, 359).every((row) => Math.abs(row.payment - inst.rows[0].payment) < 0.01),
  true
);

section('equal principal schedule');
const prin = buildLoan({ principal: 1_000_000, annualRate: 4.9, months: 360, method: 'equal-principal' });
check('one row per month', prin.rows.length, 360);
// 1000000/360 = 2777.7778 principal, plus 1000000 * 0.049/12 = 4083.3333 interest.
close('first payment', prin.firstPayment, 6861.1111, 0.001);
close('last payment', prin.lastPayment, 2789.1204, 0.001);
check(
  'principal part is identical every month',
  prin.rows.every((row) => Math.abs(row.principalPart - 1_000_000 / 360) < 1e-9),
  true
);
check('payment declines', prin.rows[0].payment > prin.rows[180].payment && prin.rows[180].payment > prin.rows[359].payment, true);
check('principal fully repaid', Math.round(prin.rows[359].remaining * 100) / 100, 0);
close('total interest', prin.totalInterest, 737_041.67, 1);
close('last payment formula', prin.lastPayment, 1_000_000 / 360 * (1 + rate(4.9)), 0.01);

section('the two methods compared');
check('equal principal always costs less interest', prin.totalInterest < inst.totalInterest, true);
const cmp = compareMethods({ principal: 1_000_000, annualRate: 4.9, months: 360 });
close('interest saved', cmp.interestSaved, 173_574.53, 1);
close('extra first payment', cmp.firstPaymentExtra, 1553.8439, 0.001);
check('comparison keeps both schedules', [cmp.instalment.rows.length, cmp.principal.rows.length], [360, 360]);

section('yearly rollup');
const years = yearlyRows(inst.rows);
check('thirty years', years.length, 30);
close('first year is twelve payments', years[0].payment, 5307.2672 * 12, 1);
check('yearly payments sum to the total', Math.abs(years.reduce((s, y) => s + y.payment, 0) - inst.totalPayment) < 1, true);
check('final balance is zero', Math.round(years[29].remaining * 100) / 100, 0);
check('yearly interest exceeds principal early on', years[0].interestPart > years[0].principalPart, true);
check('and flips later', years[29].principalPart > years[29].interestPart, true);

section('edges');
const zero = buildLoan({ principal: 0, annualRate: 4.9, months: 360, method: 'equal-instalment' });
check('no principal means no rows', zero.rows.length, 0);
check('and no totals', [zero.totalPayment, zero.totalInterest, zero.firstPayment], [0, 0, 0]);
const noMonths = buildLoan({ principal: 1_000_000, annualRate: 4.9, months: 0, method: 'equal-instalment' });
check('no term means no rows', noMonths.rows.length, 0);
const noInterest = buildLoan({ principal: 120_000, annualRate: 0, months: 12, method: 'equal-instalment' });
close('zero rate monthly payment', noInterest.firstPayment, 10_000);
check('zero rate has no interest', noInterest.totalInterest, 0);
const negative = buildLoan({ principal: -5, annualRate: -1, months: -3, method: 'equal-instalment' });
check('negatives are clamped away', [negative.principal, negative.months, negative.rows.length], [0, 0, 0]);

section('presets');
check('six term presets', termPresets.length, 6);
check('presets are ascending', termPresets.every((value, index) => index === 0 || value > termPresets[index - 1]), true);
close('default term is thirty years', defaultLoan.months, 360);
check('default method', defaultLoan.method, 'equal-instalment');
const fromDefault = buildLoan(defaultLoan);
close('default loan payment', fromDefault.firstPayment, 4270.164, 0.001);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
