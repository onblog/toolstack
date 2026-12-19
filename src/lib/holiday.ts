/**
 * 中国法定节假日（放假安排）。
 *
 * 数据来自 `NateScarlet/holiday-cn`（MIT），它每日抓取国务院公告并发布成按年的
 * JSON，通过 jsDelivr 分发且带 `Access-Control-Allow-Origin: *`，所以可以像
 * WHOIS 那样直接由浏览器拉取，不需要后端。也因为这个工具需要联网，页面上没有
 * 沿用「仅在浏览器本地运行」的说明。
 *
 * JSON 里只列出「节假日」与「调休上班日」，普通工作日不在其中：
 *   { year, papers: [国务院公告链接], days: [{ name, date, isOffDay }] }
 *
 * 所有日期运算都走 UTC。用本地时区构造 `Date` 会在东八区之外偏移一天，而这里
 * 的日期是纯粹的日历标签，不表示时刻。
 */

export const HOLIDAY_REPO = 'NateScarlet/holiday-cn';

/** jsDelivr 直连，带 CORS。用 @master 以便国务院发布新一年安排后自动生效。 */
export const holidayDataUrl = (year: number): string =>
  `https://cdn.jsdelivr.net/gh/${HOLIDAY_REPO}@master/${year}.json`;

/** 上游覆盖的年份区间。 */
export const FIRST_YEAR = 2007;
export const LAST_YEAR = 2027;

export const availableYears: number[] = Array.from(
  { length: LAST_YEAR - FIRST_YEAR + 1 },
  (_, index) => LAST_YEAR - index
);

export interface HolidayDay {
  name: string;
  /** `YYYY-MM-DD` */
  date: string;
  /** true = 放假，false = 调休上班。 */
  isOffDay: boolean;
}

export interface HolidayYear {
  year: number;
  /** 国务院公告链接，可能为空。 */
  papers: string[];
  days: HolidayDay[];
}

export const isHolidayYear = (value: unknown): value is HolidayYear => {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.year === 'number' && Array.isArray(candidate.days);
};

/**
 * 把上游 JSON 收敛成内部结构：丢掉缺字段的条目、把日期统一成 `YYYY-MM-DD`、
 * 并按日期排序，后面的分组与日历都依赖这个顺序。
 */
export const parseHolidayYear = (input: unknown): HolidayYear | null => {
  if (!isHolidayYear(input)) return null;
  // The guard narrowed `input` to HolidayYear, so it has to be widened back
  // through `unknown` before its fields can be read defensively.
  const record = input as unknown as Record<string, unknown>;

  const days: HolidayDay[] = [];
  for (const entry of record.days as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const item = entry as Record<string, unknown>;
    const date = typeof item.date === 'string' ? item.date.slice(0, 10) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    days.push({
      name: typeof item.name === 'string' ? item.name : '',
      date,
      isOffDay: item.isOffDay === true
    });
  }
  days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const papers = Array.isArray(record.papers)
    ? (record.papers as unknown[]).filter((value): value is string => typeof value === 'string')
    : [];

  return { year: Number(record.year), papers, days };
};

/* ------------------------------------------------------------------ 分组 */

export interface HolidayGroup {
  name: string;
  start: string;
  end: string;
  /** 连续放假天数。 */
  days: number;
  /** 调休上班日（可能落在假期前后）。 */
  workDays: string[];
}

/**
 * 按假期名把连续放假日合成一段。上游给的是一天一条，界面需要的是
 * 「春节 2 月 15 日 – 2 月 23 日，共 9 天」这种读法。
 *
 * 同一个名字可能出现多段（例如元旦与春节之间不连续），所以名字相同的相邻日
 * 只有日期相连才合并。
 */
export const groupHolidays = (days: HolidayDay[]): HolidayGroup[] => {
  const off = days.filter((day) => day.isOffDay).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  const work = days.filter((day) => !day.isOffDay).map((day) => day.date);

  const groups: HolidayGroup[] = [];
  for (const day of off) {
    const last = groups[groups.length - 1];
    if (last && last.name === day.name && isNextDay(last.end, day.date)) {
      last.end = day.date;
      last.days += 1;
      continue;
    }
    groups.push({ name: day.name, start: day.date, end: day.date, days: 1, workDays: [] });
  }

  // 把调休日挂到相邻的那个假期上，取日期上最近的一段。
  for (const date of work) {
    let best: HolidayGroup | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const group of groups) {
      const distance = Math.min(Math.abs(daysBetween(group.start, date)), Math.abs(daysBetween(group.end, date)));
      if (distance < bestDistance) {
        bestDistance = distance;
        best = group;
      }
    }
    best?.workDays.push(date);
  }

  for (const group of groups) group.workDays.sort();
  return groups;
};

export const pad2 = (value: number): string => String(value).padStart(2, '0');

export const toDateString = (year: number, month: number, day: number): string =>
  `${year}-${pad2(month)}-${pad2(day)}`;

const parseParts = (date: string): [number, number, number] => {
  const [year, month, day] = date.split('-').map(Number);
  return [year || 0, month || 1, day || 1];
};

/** 两个日历日期相差的天数（b − a），按 UTC 计算，避免时区与夏令时干扰。 */
export const daysBetween = (a: string, b: string): number => {
  const [ay, am, ad] = parseParts(a);
  const [by, bm, bd] = parseParts(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
};

export const isNextDay = (a: string, b: string): boolean => daysBetween(a, b) === 1;

/* ------------------------------------------------------------------ 日历 */

export interface CalendarCell {
  date: string;
  day: number;
}

/**
 * 一个月的日历格子，按中国的习惯从周一开始，前面用 null 补齐。
 * 只返回本月日期，跨月补位交给渲染层，这样调用方不必判断 `inMonth`。
 */
export const buildMonthGrid = (year: number, month: number): Array<CalendarCell | null> => {
  const first = new Date(Date.UTC(year, month - 1, 1));
  // getUTCDay() 是 0=周日；转成 0=周一。
  const lead = (first.getUTCDay() + 6) % 7;
  const dayCount = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const cells: Array<CalendarCell | null> = [];
  for (let index = 0; index < lead; index += 1) cells.push(null);
  for (let day = 1; day <= dayCount; day += 1) {
    cells.push({ date: toDateString(year, month, day), day });
  }
  return cells;
};

export const MONTH_LABELS_ZH = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
export const MONTH_LABELS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAY_LABELS_ZH = ['一', '二', '三', '四', '五', '六', '日'];
export const WEEKDAY_LABELS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/* ------------------------------------------------------------------ 统计 */

export interface HolidayStats {
  offDays: number;
  workDays: number;
  groups: number;
}

export const holidayStats = (days: HolidayDay[]): HolidayStats => ({
  offDays: days.filter((day) => day.isOffDay).length,
  workDays: days.filter((day) => !day.isOffDay).length,
  groups: groupHolidays(days).length
});

/* ---------------------------------------------------------------- 倒计时 */

export interface UpcomingHoliday {
  name: string;
  start: string;
  end: string;
  days: number;
  /** 距离开始还有几天；0 表示今天就是第一天。 */
  daysAway: number;
  /** 今天是否落在假期内。 */
  ongoing: boolean;
}

/**
 * 相对给定日期，下一个尚未结束的假期。`today` 以 `YYYY-MM-DD` 传入而不是读系统
 * 时间，这样它可以被断言。
 */
export const nextHoliday = (days: HolidayDay[], today: string): UpcomingHoliday | null => {
  for (const group of groupHolidays(days)) {
    if (daysBetween(today, group.end) < 0) continue;
    const daysAway = Math.max(0, daysBetween(today, group.start));
    return {
      name: group.name,
      start: group.start,
      end: group.end,
      days: group.days,
      daysAway,
      ongoing: daysAway === 0 && daysBetween(today, group.end) >= 0
    };
  }
  return null;
};

/** 年份选择器里把 2026 显示成「2026 年」。 */
export const yearLabel = (year: number, zh: boolean): string => (zh ? `${year} 年` : String(year));
