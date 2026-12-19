import {
  addMonths,
  birthdayInYear,
  chineseZodiacFor,
  computeAge,
  daysBetween,
  daysInMonth,
  formatDate,
  isLeapYear,
  parseDate,
  zodiacFor
} from '../src/lib/age.ts';

/**
 * Guards the age maths.
 *
 * Every case pins an explicit reference date instead of "now", so the suite cannot start
 * failing on a particular day of the year. The interesting cases are 29 February
 * birthdays, month-end clamping and the sign boundaries.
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

const ref = new Date(2026, 8, 28); // 2026-09-28
const at = (value: string) => new Date(`${value}T00:00:00`);
const ymd = (birth: string, reference = ref) => {
  const result = computeAge(at(birth), reference, 'zh');
  return [result.years, result.months, result.days];
};

console.log('calendar helpers');
check('leap years', [isLeapYear(2024), isLeapYear(2026), isLeapYear(2000), isLeapYear(1900)], [true, false, true, false]);
check('days in February', [daysInMonth(2024, 1), daysInMonth(2026, 1)], [29, 28]);
check('days in a 31-day month', daysInMonth(2026, 0), 31);
check('month index runs past December', daysInMonth(2026, 12), 31);
check('month index runs before January', daysInMonth(2026, -1), 31);
check('daysBetween counts calendar days', daysBetween(at('2026-09-01'), at('2026-09-28')), 27);
check('daysBetween is signed', daysBetween(at('2026-09-28'), at('2026-09-01')), -27);
check('addMonths clamps to month end', formatDate(addMonths(at('2026-01-31'), 1)), '2026-02-28');
check('addMonths keeps leap day', formatDate(addMonths(at('2026-01-31'), 13)), '2027-02-28');
check('addMonths goes back a year', formatDate(addMonths(at('2026-03-15'), -12)), '2025-03-15');

console.log('\nexact age');
check('1990-05-20', ymd('1990-05-20'), [36, 4, 8]);
check('2000-01-31 (month-end birth)', ymd('2000-01-31', at('2026-03-01')), [26, 1, 1]);
check('1990-12-31 across the new year', ymd('1990-12-31', at('2026-01-01')), [35, 0, 1]);
check('same day is zero', ymd('2026-09-28'), [0, 0, 0]);
check('one day old', ymd('2026-09-27'), [0, 0, 1]);
check('the day before a birthday', ymd('1990-09-29'), [35, 11, 30]);
check('on the birthday itself', ymd('1990-09-28'), [36, 0, 0]);

console.log('\n29 February birthdays (the reason this module exists)');
// 2026 is not a leap year, so the anniversary is 1 March.
check('leap day, common year', ymd('2000-02-29'), [26, 6, 27]);
check('leap day on its 1 March anniversary', ymd('2000-02-29', at('2027-03-01')), [27, 0, 0]);
check('leap day in a leap year', ymd('2000-02-29', at('2028-02-29')), [28, 0, 0]);
check('anniversary rolls to 1 March', formatDate(birthdayInYear(at('2000-02-29'), 2026)), '2026-03-01');
check('anniversary keeps 29 Feb in a leap year', formatDate(birthdayInYear(at('2000-02-29'), 2028)), '2028-02-29');
check('flagged as a leap-day birth', computeAge(at('2000-02-29'), ref).leapDay, true);
check('a normal birth is not flagged', computeAge(at('1990-05-20'), ref).leapDay, false);

console.log('\ntotals and countdown');
const adult = computeAge(at('1990-05-20'), ref, 'zh');
check('total days', adult.totalDays, 13280);
check('total weeks', adult.totalWeeks, Math.floor(13280 / 7));
check('total months', adult.totalMonths, 36 * 12 + 4);
check('total hours', adult.totalHours, 13280 * 24);
check('next birthday', formatDate(adult.nextBirthday), '2027-05-20');
check('days until next birthday', adult.daysUntilBirthday, 234);
check('turning age', adult.turning, 37);
check('not the birthday today', adult.isBirthdayToday, false);
const birthdayToday = computeAge(at('1990-09-28'), ref, 'zh');
check('birthday detected', birthdayToday.isBirthdayToday, true);
check('zero days to wait on the day', birthdayToday.daysUntilBirthday, 0);
check('turns the same age on the day', [birthdayToday.turning, birthdayToday.years], [36, 36]);
check('weekday of birth', adult.bornWeekday, at('1990-05-20').getDay());

console.log('\nzodiac');
check('19 Jan is Capricorn', zodiacFor(1, 19).id, 'capricorn');
check('20 Jan starts Aquarius', zodiacFor(1, 20).id, 'aquarius');
check('18 Feb is still Aquarius', zodiacFor(2, 18).id, 'aquarius');
check('19 Feb starts Pisces', zodiacFor(2, 19).id, 'pisces');
check('21 Dec is Sagittarius', zodiacFor(12, 21).id, 'sagittarius');
check('22 Dec starts Capricorn', zodiacFor(12, 22).id, 'capricorn');
check('every sign is reachable', new Set([...Array(12)].map((_, index) => zodiacFor(index + 1, 25).id)).size, 12);
check('zodiac follows the birth date', computeAge(at('1990-05-20'), ref).zodiac.id, 'taurus');
check('chinese zodiac 2020 is the rat', chineseZodiacFor(2020, 'zh'), '鼠');
check('chinese zodiac 2021 is the ox', chineseZodiacFor(2021, 'zh'), '牛');
check('chinese zodiac cycles every 12 years', chineseZodiacFor(1996, 'zh'), chineseZodiacFor(2008, 'zh'));
check('chinese zodiac has English too', chineseZodiacFor(2020, 'en'), 'Rat');

console.log('\nparsing');
check('valid date', formatDate(parseDate('1990-05-20')!), '1990-05-20');
check('single-digit month and day', formatDate(parseDate('1990-5-2')!), '1990-05-02');
check('rejects 30 February', parseDate('2026-02-30'), null);
check('rejects 31 April', parseDate('2026-04-31'), null);
check('accepts 29 February in a leap year', formatDate(parseDate('2024-02-29')!), '2024-02-29');
check('rejects 29 February in a common year', parseDate('2026-02-29'), null);
check('rejects month 13', parseDate('2026-13-01'), null);
check('rejects month 0', parseDate('2026-00-10'), null);
check('rejects day 0', parseDate('2026-01-00'), null);
check('rejects free text', parseDate('yesterday'), null);
check('rejects an empty string', parseDate(''), null);

console.log(failures === 0 ? '\nAll age checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
