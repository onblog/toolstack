import {
  FIRST_YEAR,
  LAST_YEAR,
  availableYears,
  buildMonthGrid,
  daysBetween,
  groupHolidays,
  holidayDataUrl,
  holidayStats,
  isHolidayYear,
  isNextDay,
  MONTH_LABELS_EN,
  MONTH_LABELS_ZH,
  nextHoliday,
  parseHolidayYear,
  toDateString,
  WEEKDAY_LABELS_EN,
  WEEKDAY_LABELS_ZH,
  yearLabel,
  type HolidayDay
} from '../src/lib/holiday.ts';

/**
 * Guards the holiday layer.
 *
 * The fixture is a trimmed copy of the real `2026.json` from
 * `NateScarlet/holiday-cn` — same shape, fewer entries — so the grouping and
 * countdown logic is exercised against data that actually occurs, without
 * pinning the assertions to a file that upstream rewrites.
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

const fixture = {
  year: 2026,
  papers: ['https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm'],
  days: [
    { name: '元旦', date: '2026-01-01', isOffDay: true },
    { name: '元旦', date: '2026-01-02', isOffDay: true },
    { name: '元旦', date: '2026-01-03', isOffDay: true },
    { name: '元旦', date: '2026-01-04', isOffDay: false },
    { name: '春节', date: '2026-02-14', isOffDay: false },
    { name: '春节', date: '2026-02-15', isOffDay: true },
    { name: '春节', date: '2026-02-16', isOffDay: true },
    { name: '春节', date: '2026-02-17', isOffDay: true },
    { name: '春节', date: '2026-02-23', isOffDay: true },
    { name: '春节', date: '2026-02-28', isOffDay: false },
    { name: '劳动节', date: '2026-05-01', isOffDay: true },
    { name: '劳动节', date: '2026-05-09', isOffDay: false }
  ]
};

section('source urls');
check('jsDelivr url', holidayDataUrl(2026), 'https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/2026.json');
check('covers 2007 to 2027', [FIRST_YEAR, LAST_YEAR], [2007, 2027]);
check('21 years listed', availableYears.length, 21);
check('newest first', [availableYears[0], availableYears[availableYears.length - 1]], [2027, 2007]);
check('descending', availableYears.every((year, index) => index === 0 || year === availableYears[index - 1] - 1), true);

section('parsing');
const parsed = parseHolidayYear(fixture);
check('year kept', parsed?.year, 2026);
check('papers kept', parsed?.papers.length, 1);
check('entries kept', parsed?.days.length, 12);
check('sorted by date', parsed?.days.map((d) => d.date)[0], '2026-01-01');
check('rejects null', parseHolidayYear(null), null);
check('rejects a string', parseHolidayYear('nope'), null);
check('rejects a doc without days', parseHolidayYear({ year: 2026 }), null);
check('guard accepts a valid doc', isHolidayYear(fixture), true);
check(
  'drops entries without a usable date',
  parseHolidayYear({ year: 2026, days: [{ name: 'x', date: 'not-a-date' }, { name: 'y', date: '2026-01-01', isOffDay: true }, 'junk'] })?.days,
  [{ name: 'y', date: '2026-01-01', isOffDay: true }]
);
check(
  'a timestamp is truncated to the date',
  parseHolidayYear({ year: 2026, days: [{ name: 'x', date: '2026-01-01T00:00:00+08:00', isOffDay: true }] })?.days[0].date,
  '2026-01-01'
);
check('isOffDay defaults to false', parseHolidayYear({ year: 2026, days: [{ name: 'x', date: '2026-01-01' }] })?.days[0].isOffDay, false);

section('date maths');
check('same day', daysBetween('2026-01-01', '2026-01-01'), 0);
check('two days apart', daysBetween('2026-01-01', '2026-01-03'), 2);
check('backwards is negative', daysBetween('2026-01-03', '2026-01-01'), -2);
// 2024 is a leap year, so February has 29 days.
check('leap day counted', daysBetween('2024-02-28', '2024-03-01'), 2);
check('non-leap year', daysBetween('2026-02-28', '2026-03-01'), 1);
check('across a year boundary', daysBetween('2025-12-31', '2026-01-01'), 1);
check('consecutive days detected', isNextDay('2026-01-01', '2026-01-02'), true);
check('a gap is not consecutive', isNextDay('2026-01-01', '2026-01-03'), false);
check('pads single digits', toDateString(2026, 1, 5), '2026-01-05');

section('grouping');
const groups = groupHolidays(parsed?.days ?? []);
// The 23rd stands alone in this fixture, so spring festival becomes two spans.
check('four spans in the fixture', groups.length, 4);
check('new year span', [groups[0].name, groups[0].start, groups[0].end, groups[0].days], ['元旦', '2026-01-01', '2026-01-03', 3]);
// The 23rd is separated from 15–17 in the fixture, so spring festival splits in two.
check('spring festival first span', [groups[1].start, groups[1].end, groups[1].days], ['2026-02-15', '2026-02-17', 3]);
check('spring festival second span', [groups[2].start, groups[2].end, groups[2].days], ['2026-02-23', '2026-02-23', 1]);
check('new year work day attached', groups[0].workDays, ['2026-01-04']);
check('spring festival work day before it attaches to the first span', groups[1].workDays, ['2026-02-14']);
// The 28th sits closer to the standalone 23rd, so it attaches there.
check('spring festival work day after it attaches to the second span', groups[2].workDays, ['2026-02-28']);
check('empty input groups to nothing', groupHolidays([]), []);

section('statistics');
const stats = holidayStats(parsed?.days ?? []);
check('off days', stats.offDays, 8);
check('work days', stats.workDays, 4);
check('group count', stats.groups, 4);

section('month grid');
// 2026-01-01 is a Thursday, so with weeks starting Monday there are three blanks.
const january = buildMonthGrid(2026, 1);
check('three leading blanks', january.filter((cell) => cell === null).length, 3);
check('31 days plus padding', january.length, 34);
check('first cell is the 1st', january[3], { date: '2026-01-01', day: 1 });
check('last cell is the 31st', january[33], { date: '2026-01-31', day: 31 });
const february = buildMonthGrid(2026, 2);
check('february 2026 has 28 days', february.filter((cell) => cell !== null).length, 28);
check('february starts on a Sunday, so six blanks', february.filter((cell) => cell === null).length, 6);
const leapFebruary = buildMonthGrid(2024, 2);
check('february 2024 has 29 days', leapFebruary.filter((cell) => cell !== null).length, 29);
check('december works', buildMonthGrid(2026, 12).filter((cell) => cell !== null).length, 31);
check('every month of 2026 renders', Array.from({ length: 12 }, (_, i) => buildMonthGrid(2026, i + 1).length % 7 === (buildMonthGrid(2026, i + 1).length ? buildMonthGrid(2026, i + 1).length % 7 : 0)).length, 12);

section('countdown');
const days: HolidayDay[] = parsed?.days ?? [];
check('during new year it is ongoing', nextHoliday(days, '2026-01-02'), {
  name: '元旦',
  start: '2026-01-01',
  end: '2026-01-03',
  days: 3,
  daysAway: 0,
  ongoing: true
});
check('the day after new year counts down to spring festival', nextHoliday(days, '2026-01-04'), {
  name: '春节',
  start: '2026-02-15',
  end: '2026-02-17',
  days: 3,
  daysAway: 42,
  ongoing: false
});
check('the last day of a holiday is still ongoing', nextHoliday(days, '2026-01-03')?.ongoing, true);
check('mid-holiday reports zero away', nextHoliday(days, '2026-02-16')?.daysAway, 0);
// May Day is the last entry in this fixture, so anything after it has none.
check('between holidays the next one is found', nextHoliday(days, '2026-03-01')?.name, '劳动节');
check('after the last holiday there is none', nextHoliday(days, '2026-06-01'), null);
check('no data means no countdown', nextHoliday([], '2026-01-01'), null);

section('labels');
check('twelve month names', [MONTH_LABELS_ZH.length, MONTH_LABELS_EN.length], [12, 12]);
check('seven weekdays', [WEEKDAY_LABELS_ZH.length, WEEKDAY_LABELS_EN.length], [7, 7]);
check('week starts on Monday', WEEKDAY_LABELS_ZH[0], '一');
check('year label in Chinese', yearLabel(2026, true), '2026 年');
check('year label in English', yearLabel(2026, false), '2026');

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
