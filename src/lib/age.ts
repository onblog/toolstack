/**
 * Exact age maths.
 *
 * Free of the DOM so the calendar edge cases can be verified with plain Node
 * (see `scripts/verify-age.mts`). Two of them are easy to get wrong and are the reason
 * this module exists rather than inline arithmetic:
 *
 * 1. A 29 February birthday has no anniversary in a common year. Everyone expects the
 *    celebration on 1 March, so `nextBirthday` rolls forward instead of landing on
 *    1 March only by accident of `Date` overflow.
 * 2. Total days must be counted in calendar days, not milliseconds. Dividing a
 *    millisecond difference rounds badly across a daylight-saving change.
 */

import type { Locale } from '../data/tools';

export interface ZodiacSign {
  id: string;
  label: Record<Locale, string>;
  symbol: string;
}

export interface AgeResult {
  years: number;
  months: number;
  days: number;
  totalDays: number;
  totalWeeks: number;
  /** Whole months lived, as a calendar span. */
  totalMonths: number;
  totalHours: number;
  totalMinutes: number;
  /** Days until the next anniversary, 0 when today is the day. */
  daysUntilBirthday: number;
  nextBirthday: Date;
  /** The age that birthday will reach. */
  turning: number;
  zodiac: ZodiacSign;
  chineseZodiac: string;
  /** Weekday the person was born on, 0 = Sunday. */
  bornWeekday: number;
  /** True for people born on 29 February. */
  leapDay: boolean;
  /** True when the reference date is the birthday itself. */
  isBirthdayToday: boolean;
}

export const isLeapYear = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Days in a month, with the month allowed to run outside 0-11. */
export const daysInMonth = (year: number, month: number): number => {
  const normalisedYear = year + Math.floor(month / 12);
  const normalisedMonth = ((month % 12) + 12) % 12;
  return new Date(normalisedYear, normalisedMonth + 1, 0).getDate();
};

/** Strips the time so comparisons are day-granular and DST-proof. */
export const startOfDay = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Calendar days between two dates, immune to DST shifts. */
export const daysBetween = (from: Date, to: Date): number => {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / 86400000);
};

const CAPRICORN: ZodiacSign = { id: 'capricorn', label: { en: 'Capricorn', zh: '摩羯座' }, symbol: '♑' };

/**
 * Start of each sign, in calendar order. Capricorn straddles the new year, so it
 * appears both as the 22 December boundary and as the fallback for early January.
 */
const ZODIAC_STARTS: Array<{ sign: ZodiacSign; from: [number, number] }> = [
  { sign: { id: 'aquarius', label: { en: 'Aquarius', zh: '水瓶座' }, symbol: '♒' }, from: [1, 20] },
  { sign: { id: 'pisces', label: { en: 'Pisces', zh: '双鱼座' }, symbol: '♓' }, from: [2, 19] },
  { sign: { id: 'aries', label: { en: 'Aries', zh: '白羊座' }, symbol: '♈' }, from: [3, 21] },
  { sign: { id: 'taurus', label: { en: 'Taurus', zh: '金牛座' }, symbol: '♉' }, from: [4, 20] },
  { sign: { id: 'gemini', label: { en: 'Gemini', zh: '双子座' }, symbol: '♊' }, from: [5, 21] },
  { sign: { id: 'cancer', label: { en: 'Cancer', zh: '巨蟹座' }, symbol: '♋' }, from: [6, 22] },
  { sign: { id: 'leo', label: { en: 'Leo', zh: '狮子座' }, symbol: '♌' }, from: [7, 23] },
  { sign: { id: 'virgo', label: { en: 'Virgo', zh: '处女座' }, symbol: '♍' }, from: [8, 23] },
  { sign: { id: 'libra', label: { en: 'Libra', zh: '天秤座' }, symbol: '♎' }, from: [9, 23] },
  { sign: { id: 'scorpio', label: { en: 'Scorpio', zh: '天蝎座' }, symbol: '♏' }, from: [10, 24] },
  { sign: { id: 'sagittarius', label: { en: 'Sagittarius', zh: '射手座' }, symbol: '♐' }, from: [11, 23] },
  { sign: CAPRICORN, from: [12, 22] }
];

/**
 * Western sign, which follows the Gregorian calendar exactly.
 *
 * Scans the boundaries from December backwards and returns the first one the date has
 * reached; anything before 20 January falls through to Capricorn.
 */
export const zodiacFor = (month: number, day: number): ZodiacSign => {
  for (let index = ZODIAC_STARTS.length - 1; index >= 0; index -= 1) {
    const [fromMonth, fromDay] = ZODIAC_STARTS[index].from;
    if (month > fromMonth || (month === fromMonth && day >= fromDay)) return ZODIAC_STARTS[index].sign;
  }
  return CAPRICORN;
};

const CHINESE_ZODIAC: Array<Record<Locale, string>> = [
  { en: 'Rat', zh: '鼠' },
  { en: 'Ox', zh: '牛' },
  { en: 'Tiger', zh: '虎' },
  { en: 'Rabbit', zh: '兔' },
  { en: 'Dragon', zh: '龙' },
  { en: 'Snake', zh: '蛇' },
  { en: 'Horse', zh: '马' },
  { en: 'Goat', zh: '羊' },
  { en: 'Monkey', zh: '猴' },
  { en: 'Rooster', zh: '鸡' },
  { en: 'Dog', zh: '狗' },
  { en: 'Pig', zh: '猪' }
];

/**
 * Chinese zodiac by Gregorian year.
 *
 * This is the common approximation: the real boundary is Chinese New Year, which lands
 * between late January and mid February. The UI states that caveat rather than
 * pretending to know the lunar calendar.
 */
export const chineseZodiacFor = (year: number, locale: Locale): string => {
  const index = (((year - 4) % 12) + 12) % 12;
  return CHINESE_ZODIAC[index][locale];
};

/** The anniversary in a given year, rolling 29 February to 1 March when needed. */
export const birthdayInYear = (birth: Date, year: number): Date => {
  const isLeapDay = birth.getMonth() === 1 && birth.getDate() === 29;
  if (isLeapDay && !isLeapYear(year)) return new Date(year, 2, 1);
  return new Date(year, birth.getMonth(), birth.getDate());
};

/**
 * Adds months, clamping to the end of the target month: Jan 31 + 1 month is Feb 28.
 */
export const addMonths = (date: Date, count: number): Date => {
  const total = date.getMonth() + count;
  const year = date.getFullYear() + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  return new Date(year, month, Math.min(date.getDate(), daysInMonth(year, month)));
};

export const computeAge = (birth: Date, reference: Date = new Date(), locale: Locale = 'zh'): AgeResult => {
  const start = startOfDay(birth);
  const today = startOfDay(reference);

  // Anchor arithmetic rather than borrowing a month from "today": borrow from the
  // current month and a 29 February birthday comes out a few days off, because the
  // anniversary of a leap day is 1 March in a common year, not 28 February.
  let years = today.getFullYear() - start.getFullYear();
  let anchor = birthdayInYear(start, start.getFullYear() + years);
  // daysBetween(from, to) is `to - from`, so a negative value means the anchor is still
  // ahead of today and the anniversary has not happened this year yet.
  if (daysBetween(anchor, today) < 0) {
    years -= 1;
    anchor = birthdayInYear(start, start.getFullYear() + years);
  }
  let months = 0;
  while (daysBetween(addMonths(anchor, months + 1), today) >= 0) months += 1;
  const days = daysBetween(addMonths(anchor, months), today);

  const totalDays = Math.max(0, daysBetween(start, today));

  let next = birthdayInYear(start, today.getFullYear());
  if (daysBetween(today, next) < 0) next = birthdayInYear(start, today.getFullYear() + 1);
  const daysUntilBirthday = Math.max(0, daysBetween(today, next));
  const turning = next.getFullYear() - start.getFullYear();

  const leapDay = start.getMonth() === 1 && start.getDate() === 29;

  return {
    years,
    months,
    days,
    totalDays,
    totalWeeks: Math.floor(totalDays / 7),
    totalMonths: years * 12 + months,
    totalHours: totalDays * 24,
    totalMinutes: totalDays * 24 * 60,
    daysUntilBirthday,
    nextBirthday: next,
    turning,
    zodiac: zodiacFor(start.getMonth() + 1, start.getDate()),
    chineseZodiac: chineseZodiacFor(start.getFullYear(), locale),
    bornWeekday: start.getDay(),
    leapDay,
    isBirthdayToday: start.getMonth() === today.getMonth() && start.getDate() === today.getDate()
  };
};

/** Parses `YYYY-MM-DD`, rejecting dates the calendar does not actually have. */
export const parseDate = (value: string): Date | null => {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  // `new Date` silently rolls 2026-02-30 into March, so check the round trip.
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
};

export const formatDate = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const WEEKDAYS: Array<Record<Locale, string>> = [
  { en: 'Sunday', zh: '星期日' },
  { en: 'Monday', zh: '星期一' },
  { en: 'Tuesday', zh: '星期二' },
  { en: 'Wednesday', zh: '星期三' },
  { en: 'Thursday', zh: '星期四' },
  { en: 'Friday', zh: '星期五' },
  { en: 'Saturday', zh: '星期六' }
];
