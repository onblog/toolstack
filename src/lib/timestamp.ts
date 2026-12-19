/**
 * Timestamp engine: time-zone aware conversion between Unix epochs and wall
 * clock values. Pure logic without DOM access, so it runs in the browser, at
 * build time, and in plain Node scripts.
 *
 * Time zone handling relies on `Intl.DateTimeFormat`; offsets are derived per
 * instant, which makes daylight saving transitions behave correctly.
 */

export type TimestampLocale = 'en' | 'zh';
export type TimeUnit = 'seconds' | 'milliseconds';

export interface Bi {
  en: string;
  zh: string;
}

export interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday, matching `Date.prototype.getDay`. */
  weekday: number;
}

export interface ResultRow {
  key: string;
  label: Bi;
  value: string;
}

const message = (en: string, zh: string): Bi => ({ en, zh });

const WEEKDAYS: Record<TimestampLocale, string[]> = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  zh: ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
};

const pad = (value: number, length = 2): string => String(Math.abs(value)).padStart(length, '0');

/** Curated list: every zone people actually reach for, without a 400 row list. */
export const commonTimeZones: string[] = [
  'UTC',
  'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Taipei', 'Asia/Tokyo', 'Asia/Seoul',
  'Asia/Singapore', 'Asia/Bangkok', 'Asia/Kolkata', 'Asia/Dubai',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Moscow', 'Europe/Istanbul',
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'America/Sao_Paulo', 'America/Mexico_City',
  'Australia/Sydney', 'Pacific/Auckland', 'Africa/Cairo', 'Africa/Johannesburg'
];

export const localTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

/** Zones the picker offers: the local zone first, then the curated list. */
export const timeZoneChoices = (): string[] => {
  const local = localTimeZone();
  return [local, ...commonTimeZones.filter((zone) => zone !== local)];
};

const formatters = new Map<string, Intl.DateTimeFormat>();

const formatterFor = (timeZone: string): Intl.DateTimeFormat => {
  const cached = formatters.get(timeZone);
  if (cached) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }
  formatters.set(timeZone, formatter);
  return formatter;
};

/** Wall clock reading of an instant in the given zone. */
export const epochToWallClock = (epochMs: number, timeZone: string): WallClock => {
  const parts = formatterFor(timeZone).formatToParts(new Date(Math.floor(epochMs / 1000) * 1000));
  const pick = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((item) => item.type === type);
    return part ? Number(part.value) : 0;
  };
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  return {
    year,
    month,
    day,
    hour: pick('hour'),
    minute: pick('minute'),
    second: pick('second'),
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  };
};

/** Offset of the zone at that instant, in milliseconds (east of UTC is positive). */
export const timeZoneOffset = (epochMs: number, timeZone: string): number => {
  const wall = epochToWallClock(epochMs, timeZone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return asUtc - Math.floor(epochMs / 1000) * 1000;
};

/**
 * Inverse of `epochToWallClock`: interprets the parts as a wall clock reading in
 * the given zone. The offset is resolved twice so that daylight saving edges are
 * handled with the post-transition offset.
 */
export const wallClockToEpoch = (wall: WallClock, timeZone: string): number => {
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  const first = asUtc - timeZoneOffset(asUtc, timeZone);
  return asUtc - timeZoneOffset(first, timeZone);
};

export const formatWallClock = (wall: WallClock): string =>
  `${pad(wall.year, 4)}-${pad(wall.month)}-${pad(wall.day)} ${pad(wall.hour)}:${pad(wall.minute)}:${pad(wall.second)}`;

export const formatOffset = (offsetMs: number): string => {
  const sign = offsetMs < 0 ? '-' : '+';
  const total = Math.floor(Math.abs(offsetMs) / 60000);
  return `UTC${sign}${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
};

export const timeZoneLabel = (timeZone: string, reference: number): string =>
  timeZone === 'UTC' ? 'UTC' : `${timeZone} (${formatOffset(timeZoneOffset(reference, timeZone))})`;

export const weekdayLabel = (weekday: number, locale: TimestampLocale): string => WEEKDAYS[locale][weekday] ?? '';

const WALL_PATTERN = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,3}))?)?)?$/;

/** Parses `YYYY-MM-DD HH:mm:ss` and its common variants. */
export const parseWallClock = (input: string): { wall?: WallClock; error?: Bi } => {
  const trimmed = input.trim();
  if (trimmed === '') return { error: message('Enter a date and time.', '请输入日期时间。') };
  const match = WALL_PATTERN.exec(trimmed);
  if (!match) {
    return { error: message(
      'Use a format like 2026-09-28 16:35:22.',
      '请使用类似 2026-09-28 16:35:22 的格式。'
    ) };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] === undefined ? 0 : Number(match[4]);
  const minute = match[5] === undefined ? 0 : Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (month < 1 || month > 12) return { error: message('Month must be between 1 and 12.', '月份需要在 1 到 12 之间。') };
  if (hour > 23 || minute > 59 || second > 59) {
    return { error: message('Time must be within 00:00:00 and 23:59:59.', '时间需要在 00:00:00 到 23:59:59 之间。') };
  }
  const probe = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return { error: message(`${year}-${pad(month)}-${pad(day)} is not a real date.`, `${year}-${pad(month)}-${pad(day)} 不是有效日期。`) };
  }
  return { wall: { year, month, day, hour, minute, second, weekday: probe.getUTCDay() } };
};

/** Parses an integer timestamp in the given unit. */
export const parseTimestamp = (input: string, unit: TimeUnit): { epochMs?: number; error?: Bi } => {
  const trimmed = input.trim();
  if (trimmed === '') return { error: message('Enter a timestamp.', '请输入时间戳。') };
  if (!/^-?\d+$/.test(trimmed)) {
    return { error: message('A timestamp is a whole number.', '时间戳应为整数。') };
  }
  const value = Number(trimmed);
  const epochMs = unit === 'seconds' ? value * 1000 : value;
  if (!Number.isFinite(epochMs) || Math.abs(epochMs) > 8.64e15) {
    return { error: message('That timestamp is outside the supported range.', '该时间戳超出可表示范围。') };
  }
  return { epochMs };
};

export const relativeTime = (epochMs: number, now: number, locale: TimestampLocale): string => {
  const diff = epochMs - now;
  const abs = Math.abs(diff);
  const zh = locale === 'zh';
  if (abs < 1000) return zh ? '刚刚' : 'just now';
  const units: Array<{ size: number; zh: string; en: string }> = [
    { size: 31536000000, zh: '年', en: 'year' },
    { size: 2592000000, zh: '个月', en: 'month' },
    { size: 86400000, zh: '天', en: 'day' },
    { size: 3600000, zh: '小时', en: 'hour' },
    { size: 60000, zh: '分钟', en: 'minute' },
    { size: 1000, zh: '秒', en: 'second' }
  ];
  for (const item of units) {
    if (abs >= item.size || item.size === 1000) {
      const value = Math.floor(abs / item.size);
      if (zh) return diff < 0 ? `${value} ${item.zh}前` : `${value} ${item.zh}后`;
      return diff < 0 ? `${value} ${item.en}${value === 1 ? '' : 's'} ago` : `in ${value} ${item.en}${value === 1 ? '' : 's'}`;
    }
  }
  return '';
};

/** Every representation the result panel shows for one instant. */
export const describeEpoch = (
  epochMs: number,
  timeZone: string,
  locale: TimestampLocale,
  now: number
): ResultRow[] => {
  const wall = epochToWallClock(epochMs, timeZone);
  const date = new Date(epochMs);
  const utcWall = epochToWallClock(epochMs, 'UTC');
  return [
    {
      key: 'zone',
      label: timeZone === 'UTC' ? { en: 'UTC time', zh: 'UTC 时间' } : message(`${timeZone} time`, `${timeZone} 时间`),
      value: formatWallClock(wall)
    },
    { key: 'weekday', label: message('Weekday', '星期'), value: weekdayLabel(wall.weekday, locale) },
    { key: 'utc', label: message('UTC', 'UTC'), value: `${formatWallClock(utcWall)} UTC` },
    { key: 'iso', label: message('ISO 8601', 'ISO 8601'), value: date.toISOString() },
    { key: 'rfc', label: message('RFC 2822', 'RFC 2822'), value: date.toUTCString() },
    { key: 'relative', label: message('Relative to now', '相对现在'), value: relativeTime(epochMs, now, locale) },
    { key: 'seconds', label: message('Seconds', '秒'), value: String(Math.floor(epochMs / 1000)) },
    { key: 'milliseconds', label: message('Milliseconds', '毫秒'), value: String(epochMs) }
  ];
};

/** Splits a batch of timestamps separated by newlines, spaces, commas or semicolons. */
export const parseTimestampBatch = (input: string, unit: TimeUnit): { epochs: number[]; invalid: string[] } => {
  const tokens = input.split(/[\s,;]+/).filter(Boolean);
  const epochs: number[] = [];
  const invalid: string[] = [];
  for (const token of tokens) {
    const { epochMs } = parseTimestamp(token, unit);
    if (epochMs === undefined) invalid.push(token);
    else epochs.push(epochMs);
  }
  return { epochs, invalid };
};

export const unitLabel = (unit: TimeUnit, locale: TimestampLocale): string =>
  unit === 'seconds'
    ? (locale === 'zh' ? '秒' : 'Seconds')
    : (locale === 'zh' ? '毫秒' : 'Milliseconds');
