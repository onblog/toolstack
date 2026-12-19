import {
  BASIC_DEDUCTION_MONTHLY,
  MONTHS_PER_YEAR,
  annualBrackets,
  annualSummary,
  bracketFor,
  compareBonus,
  deductionItems,
  monthlyBrackets,
  monthlyDeductionTotal,
  monthlySchedule,
  taxFor
} from '../src/lib/tax.ts';

/**
 * Guards the income tax layer.
 *
 * The rate table is transcribed from the tax authority's published table, so it
 * is asserted value by value rather than by formula: a typo in a 速算扣除数
 * would otherwise only show up as a slightly wrong number that nobody checks.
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

section('rate table (as published)');
check('seven brackets', annualBrackets.length, 7);
check('upper bounds', annualBrackets.map((b) => b.upTo === Number.POSITIVE_INFINITY ? 'inf' : b.upTo), [36000, 144000, 300000, 420000, 660000, 960000, 'inf']);
check('rates', annualBrackets.map((b) => b.rate), [0.03, 0.1, 0.2, 0.25, 0.3, 0.35, 0.45]);
check('quick deductions', annualBrackets.map((b) => b.deduction), [0, 2520, 16920, 31920, 52920, 85920, 181920]);
check('monthly table for bonuses', monthlyBrackets.map((b) => b.deduction), [0, 210, 1410, 2660, 4410, 7160, 15160]);
check('basic deduction', BASIC_DEDUCTION_MONTHLY, 5000);

section('tax at each bracket boundary');
// Worked by hand from 应纳税额 = 应纳税所得额 × 税率 − 速算扣除数.
check('zero', taxFor(0), 0);
check('negative', taxFor(-100), 0);
check('exactly 36000', taxFor(36000), 1080);
close('one yuan over 36000', taxFor(36001), 1080.1);
check('exactly 144000', taxFor(144000), 11880);
check('exactly 300000', taxFor(300000), 43080);
check('exactly 420000', taxFor(420000), 73080);
check('exactly 660000', taxFor(660000), 145080);
check('exactly 960000', taxFor(960000), 250080);
check('one million', taxFor(1000000), 268080);
// The table is continuous: stepping over a boundary must not make the tax jump.
close('continuous across 36000', taxFor(36001) - taxFor(36000), 0.1);
// 144001 已进入 20% 档，所以边际差是 0.2 而不是 0.1
close('continuous across 144000', taxFor(144001) - taxFor(144000), 0.2);
check('bracket lookup at the edge', bracketFor(36000).rate, 0.03);
check('bracket lookup just over', bracketFor(36000.01).rate, 0.1);
check('bracket lookup at the top', bracketFor(5_000_000).rate, 0.45);

section('special deductions');
check('eight items', deductionItems.length, 8);
check('nothing selected', monthlyDeductionTotal({}), 0);
check('two children', monthlyDeductionTotal({ 'child-education': 2 }), 4000);
check('fractional headcount is floored', monthlyDeductionTotal({ 'child-education': 2.7 }), 4000);
check('elderly care plus one child', monthlyDeductionTotal({ 'elderly-care': 1, 'child-education': 1 }), 5000);
// The three rent tiers are alternatives, not additive.
check('rent tiers take the highest only', monthlyDeductionTotal({ 'housing-rent-l1': 1, 'housing-rent-l3': 1 }), 1500);
check('rent tier 2 alone', monthlyDeductionTotal({ 'housing-rent-l2': 1 }), 1100);
check('non-per-person items ignore the count', monthlyDeductionTotal({ 'housing-loan': 5 }), 1000);
check(
  'every item is a positive monthly amount',
  deductionItems.every((item) => item.monthly > 0),
  true
);

section('cumulative withholding');
// 20000 gross, 3000 social insurance, 2000 additional: 10000 taxable per month.
const rows = monthlySchedule({ grossMonthly: 20000, socialMonthly: 3000, additionalMonthly: 2000 });
check('twelve rows', rows.length, 12);
check('month 1 tax', rows[0].monthTax, 300);
check('month 2 tax', rows[1].monthTax, 300);
check('month 3 tax', rows[2].monthTax, 300);
// Crossing 36000 of cumulative taxable in month 4 lifts the marginal rate.
check('month 4 crosses into 10%', rows[3].monthTax, 580);
check('month 4 rate', rows[3].rate, 0.1);
check('month 5 settles at the new rate', rows[4].monthTax, 1000);
check('month 12 cumulative taxable', rows[11].cumulativeTaxable, 120000);
check('month 12 cumulative tax', rows[11].cumulativeTax, 9480);
check('monthly taxes sum to the annual figure', Math.round(rows.reduce((s, r) => s + r.monthTax, 0) * 100) / 100, 9480);
check('net pay month 1', rows[0].net, 16700);

// A salary that never leaves the 3% band pays the same every month.
const flat = monthlySchedule({ grossMonthly: 10000, socialMonthly: 2000, additionalMonthly: 0 });
check('flat months are all equal', new Set(flat.map((r) => r.monthTax)).size, 1);
check('flat monthly tax', flat[0].monthTax, 90);
check('partial year stops early', monthlySchedule({ grossMonthly: 10000, socialMonthly: 2000, additionalMonthly: 0, months: 1 }).length, 1);
check('zero salary is all zero', monthlySchedule({ grossMonthly: 0, socialMonthly: 0, additionalMonthly: 0 }).every((r) => r.monthTax === 0 && r.net === 0), true);

section('annual summary');
const summary = annualSummary({ grossMonthly: 10000, socialMonthly: 2000, additionalMonthly: 0 });
check('annual gross', summary.annualGross, 120000);
check('annual deduction', summary.annualDeduction, 84000);
check('taxable', summary.taxable, 36000);
check('tax', summary.tax, 1080);
check('net', summary.net, 94920);
close('effective rate', summary.effectiveRate, 1080 / 120000);

section('year-end bonus');
// 36000 splits evenly into 3000/month, exactly on the 3% boundary.
const atBoundary = compareBonus(36000, 0);
check('bonus of 36000 separately', atBoundary.separate, 1080);
check('bonus of 36000 combined', atBoundary.combined, 1080);
// One yuan more and the whole bonus moves to 10%, which is the notorious cliff.
const overBoundary = compareBonus(36001, 0);
close('bonus of 36001 separately jumps', overBoundary.separate, 3390.1, 0.001);
close('bonus of 36001 combined stays smooth', overBoundary.combined, 1080.1, 0.001);
check('so combining wins', overBoundary.better, 'combined');
close('and the saving is the difference', overBoundary.saving, 2310, 0.001);
// With a high base salary the conclusion flips.
const highBase = compareBonus(50000, 100000);
check('separate tax with a high base', highBase.separate, 4790);
check('combined tax with a high base', highBase.combined, 5600);
check('separate wins here', highBase.better, 'separate');
close('saving with a high base', highBase.saving, 810, 0.001);
check('zero bonus is neutral', compareBonus(0, 100000).saving, 0);
check('months constant', MONTHS_PER_YEAR, 12);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
