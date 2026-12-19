/**
 * Crontab engine: dialect definitions, expression parsing, validation,
 * human readable descriptions and next-run calculation.
 *
 * Everything in this module is pure logic without DOM access, so it can run
 * in the browser, during the Astro build, and in plain Node scripts.
 */

export type CronDialect = 'linux' | 'spring' | 'quartz';
export type CronLocale = 'en' | 'zh';
export type CronFieldKey = 'second' | 'minute' | 'hour' | 'dayOfMonth' | 'month' | 'dayOfWeek' | 'year';

export interface Bi {
  en: string;
  zh: string;
}

export interface CronFieldSpec {
  key: CronFieldKey;
  label: Bi;
  /** Inclusive range of values accepted *before* `normalize` is applied. */
  min: number;
  max: number;
  names?: Record<string, number>;
  /** Maps a raw field value to the internal value (day of week: 0 = Sunday). */
  normalize?: (value: number) => number;
  required: boolean;
  allowQuestion: boolean;
  allowLast: boolean;
  allowNearestWeekday: boolean;
  allowNth: boolean;
  specialChars: string[];
  note: Bi;
}

export type CronSpecial =
  | { kind: 'lastDay' }
  | { kind: 'lastWeekday' }
  | { kind: 'nearestWeekday'; day: number }
  | { kind: 'lastWeekdayOfMonth'; weekday: number }
  | { kind: 'nthWeekdayOfMonth'; weekday: number; nth: number };

export type CronSegment =
  | { kind: 'any' }
  | { kind: 'allStep'; step: number }
  | { kind: 'range'; from: number; to: number; step: number | null }
  | { kind: 'valueStep'; start: number; step: number }
  | { kind: 'value'; value: number }
  | { kind: 'special'; special: CronSpecial };

export interface CronField {
  key: CronFieldKey;
  raw: string;
  /** True when the field is `*` or `?`, i.e. it does not restrict anything. */
  any: boolean;
  /** Sorted, unique internal values (day of week: 0 = Sunday). */
  values: number[];
  segments: CronSegment[];
  specials: CronSpecial[];
  error: Bi | null;
}

export interface CronSchedule {
  dialect: CronDialect;
  expression: string;
  fields: Record<CronFieldKey, CronField>;
  hasSeconds: boolean;
  errors: Bi[];
  warnings: Bi[];
  valid: boolean;
}

export interface CronDialectInfo {
  key: CronDialect;
  label: string;
  note: Bi;
  fields: CronFieldSpec[];
  /** ASCII diagram of the field layout, one line per row. */
  diagram: { zh: string[]; en: string[] };
  example: string;
}

const WEEKDAY_NAMES: Record<string, number> = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
const WEEKDAY_NAMES_QUARTZ: Record<string, number> = { SUN: 1, MON: 2, TUE: 3, WED: 4, THU: 5, FRI: 6, SAT: 7 };
const MONTH_NAMES: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12
};

const WEEKDAY_LABELS: Record<CronLocale, string[]> = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  zh: ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
};

const MONTH_LABELS: Record<CronLocale, string[]> = {
  en: ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  zh: ['', '1 月', '2 月', '3 月', '4 月', '5 月', '6 月', '7 月', '8 月', '9 月', '10 月', '11 月', '12 月']
};

const ORDINALS: Record<CronLocale, string[]> = {
  en: ['', '1st', '2nd', '3rd', '4th', '5th'],
  zh: ['', '第 1', '第 2', '第 3', '第 4', '第 5']
};

const baseSpec = (spec: Partial<CronFieldSpec> & Pick<CronFieldSpec, 'key' | 'label' | 'min' | 'max'>): CronFieldSpec => ({
  required: true,
  allowQuestion: false,
  allowLast: false,
  allowNearestWeekday: false,
  allowNth: false,
  specialChars: ['*', ',', '-', '/'],
  note: { en: '', zh: '' },
  ...spec
});

const monthField = (): CronFieldSpec => baseSpec({
  key: 'month', label: { en: 'Month', zh: '月' }, min: 1, max: 12, names: MONTH_NAMES,
  note: {
    en: 'Standard implementations also accept JAN–DEC.',
    zh: '标准实现也接受 JAN–DEC 名称。'
  }
});

const linuxDayOfMonth = (): CronFieldSpec => baseSpec({
  key: 'dayOfMonth', label: { en: 'Day of month', zh: '日' }, min: 1, max: 31,
  allowQuestion: true, allowLast: true, allowNearestWeekday: true,
  specialChars: ['*', ',', '-', '/', '?', 'L', 'W'],
  note: {
    en: '`?` and `W` are not part of the POSIX crontab format; only some implementations honour them.',
    zh: '`?` 与 `W` 不属于 POSIX crontab 标准，仅部分实现支持。'
  }
});

const linuxDayOfWeek = (): CronFieldSpec => baseSpec({
  key: 'dayOfWeek', label: { en: 'Day of week', zh: '星期' }, min: 0, max: 7, names: WEEKDAY_NAMES,
  normalize: (value) => (value === 7 ? 0 : value),
  allowQuestion: true, allowLast: true, allowNth: true,
  specialChars: ['*', ',', '-', '/', '?', 'L', '#'],
  note: {
    en: '0 and 7 both mean Sunday. `?`, `L` and `#` are non-standard extensions.',
    zh: '0 和 7 都表示周日。`?`、`L`、`#` 属于非标准扩展。'
  }
});

const quartzDayOfWeek = (): CronFieldSpec => baseSpec({
  key: 'dayOfWeek', label: { en: 'Day of week', zh: '星期' }, min: 1, max: 7, names: WEEKDAY_NAMES_QUARTZ,
  normalize: (value) => value - 1,
  allowQuestion: true, allowLast: true, allowNth: true,
  specialChars: ['*', ',', '-', '/', '?', 'L', '#'],
  note: {
    en: 'Quartz uses 1–7 where 1 is Sunday. `L` and `#` are supported natively.',
    zh: 'Quartz 使用 1–7，其中 1 为周日。原生支持 `L` 与 `#`。'
  }
});

export const cronDialects: Record<CronDialect, CronDialectInfo> = {
  linux: {
    key: 'linux',
    label: 'Linux',
    note: {
      en: 'Five fields: minute, hour, day of month, month, day of week.',
      zh: '五个字段：分钟、小时、日、月、星期。'
    },
    example: '0 9 * * 1-5',
    fields: [
      baseSpec({ key: 'minute', label: { en: 'Minute', zh: '分钟' }, min: 0, max: 59 }),
      baseSpec({ key: 'hour', label: { en: 'Hour', zh: '小时' }, min: 0, max: 23 }),
      linuxDayOfMonth(),
      monthField(),
      linuxDayOfWeek()
    ],
    diagram: {
      en: [
        '*    *    *    *    *',
        '-    -    -    -    -',
        '|    |    |    |    |',
        '|    |    |    |    +----- day of week (0-7, Sunday = 0 or 7)',
        '|    |    |    +---------- month (1-12)',
        '|    |    +--------------- day of month (1-31)',
        '|    +-------------------- hour (0-23)',
        '+------------------------- minute (0-59)'
      ],
      zh: [
        '*    *    *    *    *',
        '-    -    -    -    -',
        '|    |    |    |    |',
        '|    |    |    |    +----- 星期 (0-7，0 和 7 均为周日)',
        '|    |    |    +---------- 月 (1-12)',
        '|    |    +--------------- 日 (1-31)',
        '|    +-------------------- 小时 (0-23)',
        '+------------------------- 分钟 (0-59)'
      ]
    }
  },
  spring: {
    key: 'spring',
    label: 'Java (Spring)',
    note: {
      en: 'Six fields: second, minute, hour, day of month, month, day of week. Spring accepts 0–7 for the day of week.',
      zh: '六个字段：秒、分钟、小时、日、月、星期。Spring 的星期取值为 0–7。'
    },
    example: '0 0 9 * * MON-FRI',
    fields: [
      baseSpec({ key: 'second', label: { en: 'Second', zh: '秒' }, min: 0, max: 59 }),
      baseSpec({ key: 'minute', label: { en: 'Minute', zh: '分钟' }, min: 0, max: 59 }),
      baseSpec({ key: 'hour', label: { en: 'Hour', zh: '小时' }, min: 0, max: 23 }),
      linuxDayOfMonth(),
      monthField(),
      linuxDayOfWeek()
    ],
    diagram: {
      en: [
        '*    *    *    *    *    *',
        '-    -    -    -    -    -',
        '|    |    |    |    |    |',
        '|    |    |    |    |    +----- day of week (0-7, Sunday = 0 or 7, MON-FRI names)',
        '|    |    |    |    +---------- month (1-12)',
        '|    |    |    +--------------- day of month (1-31)',
        '|    |    +-------------------- hour (0-23)',
        '|    +------------------------- minute (0-59)',
        '+------------------------------ second (0-59)'
      ],
      zh: [
        '*    *    *    *    *    *',
        '-    -    -    -    -    -',
        '|    |    |    |    |    |',
        '|    |    |    |    |    +----- 星期 (0-7，0 和 7 均为周日，可用 MON-FRI)',
        '|    |    |    |    +---------- 月 (1-12)',
        '|    |    |    +--------------- 日 (1-31)',
        '|    |    +-------------------- 小时 (0-23)',
        '|    +------------------------- 分钟 (0-59)',
        '+------------------------------ 秒 (0-59)'
      ]
    }
  },
  quartz: {
    key: 'quartz',
    label: 'Java (Quartz)',
    note: {
      en: 'Six required fields plus an optional year: second, minute, hour, day of month, month, day of week, year.',
      zh: '六个必填字段加一个可选的年：秒、分钟、小时、日、月、星期、年。'
    },
    example: '0 0 18 ? * MON-FRI *',
    fields: [
      baseSpec({ key: 'second', label: { en: 'Second', zh: '秒' }, min: 0, max: 59 }),
      baseSpec({ key: 'minute', label: { en: 'Minute', zh: '分钟' }, min: 0, max: 59 }),
      baseSpec({ key: 'hour', label: { en: 'Hour', zh: '小时' }, min: 0, max: 23 }),
      baseSpec({
        key: 'dayOfMonth', label: { en: 'Day of month', zh: '日' }, min: 1, max: 31,
        allowQuestion: true, allowLast: true, allowNearestWeekday: true,
        specialChars: ['*', ',', '-', '/', '?', 'L', 'W'],
        note: {
          en: 'Use `?` when the day of week is specified instead. `L` is the last day, `LW` the last weekday, `15W` the weekday nearest to the 15th.',
          zh: '当指定了星期时应改用 `?`。`L` 表示最后一天，`LW` 表示最后一个工作日，`15W` 表示最接近 15 日的工作日。'
        }
      }),
      monthField(),
      quartzDayOfWeek(),
      baseSpec({
        key: 'year', label: { en: 'Year', zh: '年' }, min: 1970, max: 2099, required: false,
        note: {
          en: 'Optional. Omit it or use `*` to run every year.',
          zh: '可选字段。省略或使用 `*` 表示每年。'
        }
      })
    ],
    diagram: {
      en: [
        '*    *    *    *    *    *    *',
        '-    -    -    -    -    -    -',
        '|    |    |    |    |    |    |',
        '|    |    |    |    |    |    +----- year (1970-2099, optional)',
        '|    |    |    |    |    +---------- day of week (1-7, Sunday = 1)',
        '|    |    |    |    +--------------- month (1-12)',
        '|    |    |    +-------------------- day of month (1-31, L W ?)',
        '|    |    +------------------------- hour (0-23)',
        '|    +------------------------------ minute (0-59)',
        '+----------------------------------- second (0-59)'
      ],
      zh: [
        '*    *    *    *    *    *    *',
        '-    -    -    -    -    -    -',
        '|    |    |    |    |    |    |',
        '|    |    |    |    |    |    +----- 年 (1970-2099，可选)',
        '|    |    |    |    |    +---------- 星期 (1-7，1 为周日)',
        '|    |    |    |    +--------------- 月 (1-12)',
        '|    |    |    +-------------------- 日 (1-31，支持 L W ?)',
        '|    |    +------------------------- 小时 (0-23)',
        '|    +------------------------------ 分钟 (0-59)',
        '+----------------------------------- 秒 (0-59)'
      ]
    }
  }
};

export const dialectOrder: CronDialect[] = ['linux', 'spring', 'quartz'];

const message = (en: string, zh: string): Bi => ({ en, zh });

const emptyField = (key: CronFieldKey, raw: string, any: boolean): CronField => ({
  key, raw, any, values: [], segments: any ? [{ kind: 'any' }] : [], specials: [], error: null
});

const displayValue = (spec: CronFieldSpec, value: number, locale: CronLocale): string => {
  const normalized = spec.normalize ? spec.normalize(value) : value;
  if (spec.key === 'month' && normalized >= 1 && normalized <= 12) return MONTH_LABELS[locale][normalized];
  if (spec.key === 'dayOfWeek' && normalized >= 0 && normalized <= 6) return WEEKDAY_LABELS[locale][normalized];
  return String(value);
};

interface ParseFieldResult {
  field: CronField;
  error: Bi | null;
}

const parseField = (raw: string, spec: CronFieldSpec, position: number): ParseFieldResult => {
  const field: CronField = { key: spec.key, raw, any: false, values: [], segments: [], specials: [], error: null };
  const trimmed = raw.trim();

  if (trimmed === '') {
    return { field, error: message(
      `Field ${position} (${spec.label.en}) is empty.`,
      `第 ${position} 个字段（${spec.label.zh}）不能为空。`
    ) };
  }

  const outOfRange = (token: string): Bi => message(
    `Field ${position} (${spec.label.en}) value "${token}" is outside ${spec.min}-${spec.max}.`,
    `第 ${position} 个字段（${spec.label.zh}）的取值 "${token}" 超出 ${spec.min}-${spec.max}。`
  );

  const resolve = (token: string): { value?: number; error?: Bi } => {
    const upper = token.toUpperCase();
    if (spec.names && upper in spec.names) return { value: spec.names[upper] };
    if (!/^\d+$/.test(token)) {
      return { error: message(
        `Field ${position} (${spec.label.en}) contains "${token}", which is not a valid value.`,
        `第 ${position} 个字段（${spec.label.zh}）中的 "${token}" 不是有效的取值。`
      ) };
    }
    const value = Number(token);
    if (value < spec.min || value > spec.max) return { error: outOfRange(token) };
    return { value };
  };

  const push = (value: number) => {
    const internal = spec.normalize ? spec.normalize(value) : value;
    if (!field.values.includes(internal)) field.values.push(internal);
  };

  const segments = trimmed.split(',').map((item) => item.trim());
  if (segments.some((item) => item === '')) {
    return { field, error: message(
      `Field ${position} (${spec.label.en}) contains an empty list item.`,
      `第 ${position} 个字段（${spec.label.zh}）中存在空的列表项。`
    ) };
  }

  for (const segment of segments) {
    if (segment === '*') {
      field.any = true;
      field.segments.push({ kind: 'any' });
      continue;
    }

    if (segment === '?') {
      if (!spec.allowQuestion) {
        return { field, error: message(
          `Field ${position} (${spec.label.en}) does not accept "?".`,
          `第 ${position} 个字段（${spec.label.zh}）不支持 "?"。`
        ) };
      }
      field.any = true;
      field.segments.push({ kind: 'any' });
      continue;
    }

    const allStep = segment.match(/^\*\/(\d+)$/);
    if (allStep) {
      const step = Number(allStep[1]);
      if (step < 1) return { field, error: message(
        `Field ${position} (${spec.label.en}) needs a step of at least 1.`,
        `第 ${position} 个字段（${spec.label.zh}）的步长至少为 1。`
      ) };
      field.segments.push({ kind: 'allStep', step });
      for (let value = spec.min; value <= spec.max; value += step) push(value);
      continue;
    }

    const rangeStep = segment.match(/^([A-Za-z0-9]+)-([A-Za-z0-9]+)\/(\d+)$/);
    if (rangeStep) {
      const from = resolve(rangeStep[1]);
      const to = resolve(rangeStep[2]);
      const step = Number(rangeStep[3]);
      if (from.error || to.error) return { field, error: (from.error ?? to.error)! };
      if (step < 1) return { field, error: message(
        `Field ${position} (${spec.label.en}) needs a step of at least 1.`,
        `第 ${position} 个字段（${spec.label.zh}）的步长至少为 1。`
      ) };
      if (from.value! > to.value!) return { field, error: message(
        `Field ${position} (${spec.label.en}) has a reversed range "${rangeStep[1]}-${rangeStep[2]}".`,
        `第 ${position} 个字段（${spec.label.zh}）的范围 "${rangeStep[1]}-${rangeStep[2]}" 起点大于终点。`
      ) };
      field.segments.push({ kind: 'range', from: from.value!, to: to.value!, step });
      for (let value = from.value!; value <= to.value!; value += step) push(value);
      continue;
    }

    const range = segment.match(/^([A-Za-z0-9]+)-([A-Za-z0-9]+)$/);
    if (range) {
      const from = resolve(range[1]);
      const to = resolve(range[2]);
      if (from.error || to.error) return { field, error: (from.error ?? to.error)! };
      if (from.value! > to.value!) return { field, error: message(
        `Field ${position} (${spec.label.en}) has a reversed range "${range[1]}-${range[2]}".`,
        `第 ${position} 个字段（${spec.label.zh}）的范围 "${range[1]}-${range[2]}" 起点大于终点。`
      ) };
      field.segments.push({ kind: 'range', from: from.value!, to: to.value!, step: null });
      for (let value = from.value!; value <= to.value!; value += 1) push(value);
      continue;
    }

    const valueStep = segment.match(/^([A-Za-z0-9]+)\/(\d+)$/);
    if (valueStep) {
      const start = resolve(valueStep[1]);
      const step = Number(valueStep[2]);
      if (start.error) return { field, error: start.error };
      if (step < 1) return { field, error: message(
        `Field ${position} (${spec.label.en}) needs a step of at least 1.`,
        `第 ${position} 个字段（${spec.label.zh}）的步长至少为 1。`
      ) };
      field.segments.push({ kind: 'valueStep', start: start.value!, step });
      for (let value = start.value!; value <= spec.max; value += step) push(value);
      continue;
    }

    const nearestWeekday = segment.match(/^(\d+)W$/i);
    if (nearestWeekday) {
      if (!spec.allowNearestWeekday) return { field, error: message(
        `Field ${position} (${spec.label.en}) does not support "W".`,
        `第 ${position} 个字段（${spec.label.zh}）不支持 "W"。`
      ) };
      const day = Number(nearestWeekday[1]);
      if (day < spec.min || day > spec.max) return { field, error: outOfRange(String(day)) };
      const special: CronSpecial = { kind: 'nearestWeekday', day };
      field.specials.push(special);
      field.segments.push({ kind: 'special', special });
      continue;
    }

    const nthWeekday = segment.match(/^(\d+)#(\d+)$/);
    if (nthWeekday) {
      if (!spec.allowNth) return { field, error: message(
        `Field ${position} (${spec.label.en}) does not support "#".`,
        `第 ${position} 个字段（${spec.label.zh}）不支持 "#"。`
      ) };
      const weekday = resolve(nthWeekday[1]);
      const nth = Number(nthWeekday[2]);
      if (weekday.error) return { field, error: weekday.error };
      if (nth < 1 || nth > 5) return { field, error: message(
        `Field ${position} (${spec.label.en}) only accepts "#1" through "#5".`,
        `第 ${position} 个字段（${spec.label.zh}）的 "#" 只接受 1 到 5。`
      ) };
      const special: CronSpecial = { kind: 'nthWeekdayOfMonth', weekday: spec.normalize!(weekday.value!), nth };
      field.specials.push(special);
      field.segments.push({ kind: 'special', special });
      continue;
    }

    const lastWeekdayOfMonth = segment.match(/^(\d+)L$/i);
    if (lastWeekdayOfMonth) {
      if (!spec.allowLast || spec.key !== 'dayOfWeek') return { field, error: message(
        `Field ${position} (${spec.label.en}) does not support "${segment}".`,
        `第 ${position} 个字段（${spec.label.zh}）不支持 "${segment}"。`
      ) };
      const weekday = resolve(lastWeekdayOfMonth[1]);
      if (weekday.error) return { field, error: weekday.error };
      const special: CronSpecial = { kind: 'lastWeekdayOfMonth', weekday: spec.normalize!(weekday.value!) };
      field.specials.push(special);
      field.segments.push({ kind: 'special', special });
      continue;
    }

    if (/^LW$/i.test(segment)) {
      if (!spec.allowLast || !spec.allowNearestWeekday) return { field, error: message(
        `Field ${position} (${spec.label.en}) does not support "${segment}".`,
        `第 ${position} 个字段（${spec.label.zh}）不支持 "${segment}"。`
      ) };
      const special: CronSpecial = { kind: 'lastWeekday' };
      field.specials.push(special);
      field.segments.push({ kind: 'special', special });
      continue;
    }

    if (/^L$/i.test(segment)) {
      if (!spec.allowLast || spec.key !== 'dayOfMonth') return { field, error: message(
        `Field ${position} (${spec.label.en}) does not support a bare "L"; use it with a weekday, for example "5L".`,
        `第 ${position} 个字段（${spec.label.zh}）不支持单独使用 "L"，请搭配星期使用，例如 "5L"。`
      ) };
      const special: CronSpecial = { kind: 'lastDay' };
      field.specials.push(special);
      field.segments.push({ kind: 'special', special });
      continue;
    }

    const single = resolve(segment);
    if (single.error) return { field, error: single.error };
    field.segments.push({ kind: 'value', value: single.value! });
    push(single.value!);
  }

  field.values.sort((a, b) => a - b);
  return { field, error: null };
};

const fieldCountMessage = (dialect: CronDialect, expected: string, actual: number): Bi => message(
  `${cronDialects[dialect].label} expressions use ${expected} fields, but ${actual} were provided.`,
  `${cronDialects[dialect].label} 表达式需要 ${expected} 个字段，当前提供了 ${actual} 个。`
);

/** Parses a full expression for the given dialect. Never throws. */
export const parseSchedule = (expression: string, dialect: CronDialect): CronSchedule => {
  const specs = cronDialects[dialect].fields;
  const tokens = expression.trim() === '' ? [] : expression.trim().split(/\s+/);
  const required = specs.filter((spec) => spec.required).length;
  const errors: Bi[] = [];
  const warnings: Bi[] = [];
  const fields = {} as Record<CronFieldKey, CronField>;

  for (const spec of specs) fields[spec.key] = emptyField(spec.key, '', true);
  // Dialects without a year field still get an unrestricted placeholder, so
  // consumers can treat every field key uniformly.
  if (!fields.year) fields.year = emptyField('year', '*', true);

  if (tokens.length === 0) {
    return {
      dialect, expression, fields, hasSeconds: specs.some((spec) => spec.key === 'second'),
      errors: [message('Enter a cron expression first.', '请先输入 Crontab 表达式。')],
      warnings, valid: false
    };
  }

  if (tokens.length < required || tokens.length > specs.length) {
    const expected = required === specs.length ? String(required) : `${required} or ${specs.length}`;
    errors.push(fieldCountMessage(dialect, expected, tokens.length));
    return {
      dialect, expression, fields, hasSeconds: specs.some((spec) => spec.key === 'second'),
      errors, warnings, valid: false
    };
  }

  specs.forEach((spec, index) => {
    const raw = tokens[index] ?? '*';
    const { field, error } = parseField(raw, spec, index + 1);
    fields[spec.key] = field;
    if (error && !field.error) field.error = error;
    if (error) errors.push(error);
  });

  if (dialect === 'quartz' && fields.dayOfMonth.raw.trim() !== '?' && fields.dayOfWeek.raw.trim() !== '?') {
    warnings.push(message(
      'Quartz requires exactly one of day of month and day of week to be set; use "?" for the other one.',
      'Quartz 要求「日」与「星期」中只指定一个，另一个应写为 "?"。'
    ));
  }

  if (dialect === 'linux' && (fields.dayOfMonth.specials.length > 0 || fields.dayOfWeek.specials.length > 0)) {
    warnings.push(message(
      '"L", "W" and "#" are not part of the standard crontab format; support depends on the cron implementation.',
      '"L"、"W"、"#" 不属于标准 crontab 格式，是否生效取决于具体的 cron 实现。'
    ));
  }

  return {
    dialect, expression, fields,
    hasSeconds: specs.some((spec) => spec.key === 'second'),
    errors, warnings, valid: errors.length === 0
  };
};

const specOf = (schedule: CronSchedule, key: CronFieldKey): CronFieldSpec =>
  cronDialects[schedule.dialect].fields.find((spec) => spec.key === key)!;

/** Human readable text for a single field, used by the field cards. */
export const describeField = (field: CronField, spec: CronFieldSpec, locale: CronLocale): string => {
  const zh = locale === 'zh';
  if (field.any) {
    if (field.raw.trim() === '?') return zh ? '不指定' : 'not specified';
    switch (spec.key) {
      case 'second': return zh ? '每秒' : 'every second';
      case 'minute': return zh ? '每分钟' : 'every minute';
      case 'hour': return zh ? '每小时' : 'every hour';
      case 'dayOfMonth': return zh ? '每天' : 'every day';
      case 'month': return zh ? '每月' : 'every month';
      case 'dayOfWeek': return zh ? '不限定星期' : 'any day of the week';
      default: return zh ? '每年' : 'every year';
    }
  }

  const unit = ((): Bi => {
    switch (spec.key) {
      case 'second': return message('second', '秒');
      case 'minute': return message('minute', '分钟');
      case 'hour': return message('hour', '小时');
      case 'dayOfMonth': return message('day', '日');
      case 'month': return message('month', '月');
      case 'dayOfWeek': return message('day of week', '星期');
      default: return message('year', '年');
    }
  })();

  const describeSegment = (segment: CronSegment): string => {
    switch (segment.kind) {
      case 'any':
        return zh ? '不限' : 'any';
      case 'allStep':
        return zh ? `每 ${segment.step} ${unit.zh}` : `every ${segment.step} ${unit.en}s`;
      case 'range': {
        const from = displayValue(spec, segment.from, locale);
        const to = displayValue(spec, segment.to, locale);
        if (segment.step) {
          return zh
            ? `${from} 至 ${to} 之间每 ${segment.step} ${unit.zh}`
            : `every ${segment.step} ${unit.en}s from ${from} to ${to}`;
        }
        return zh ? `${from} 至 ${to}` : `${from} to ${to}`;
      }
      case 'valueStep': {
        const start = displayValue(spec, segment.start, locale);
        return zh
          ? `从 ${start} 开始每 ${segment.step} ${unit.zh}`
          : `every ${segment.step} ${unit.en}s from ${start}`;
      }
      case 'value':
        return displayValue(spec, segment.value, locale);
      default: {
        const special = segment.special;
        switch (special.kind) {
          case 'lastDay':
            return zh ? '当月最后一天' : 'the last day of the month';
          case 'lastWeekday':
            return zh ? '当月最后一个工作日' : 'the last weekday of the month';
          case 'nearestWeekday':
            return zh
              ? `最接近 ${special.day} 日的工作日`
              : `the weekday nearest to day ${special.day}`;
          case 'lastWeekdayOfMonth':
            return zh
              ? `当月最后一个${WEEKDAY_LABELS.zh[special.weekday]}`
              : `the last ${WEEKDAY_LABELS.en[special.weekday]} of the month`;
          default:
            return zh
              ? `当月${ORDINALS.zh[special.nth]}个${WEEKDAY_LABELS.zh[special.weekday]}`
              : `the ${ORDINALS.en[special.nth]} ${WEEKDAY_LABELS.en[special.weekday]} of the month`;
        }
      }
    }
  };

  return field.segments.map(describeSegment).join(zh ? '、' : ', ');
};

const single = (field: CronField): number | null =>
  !field.any && field.specials.length === 0 && field.values.length === 1 ? field.values[0] : null;

const pad = (value: number) => String(value).padStart(2, '0');

/** One-line summary of the whole expression. */
export const summarizeSchedule = (schedule: CronSchedule, locale: CronLocale): string => {
  if (!schedule.valid) return '';
  const zh = locale === 'zh';
  const fields = schedule.fields;

  const timeText = ((): string => {
    const hour = single(fields.hour);
    const minute = single(fields.minute);
    const second = schedule.hasSeconds ? single(fields.second) : 0;
    if (hour !== null && minute !== null && second !== null) {
      return schedule.hasSeconds
        ? `${pad(hour)}:${pad(minute)}:${pad(second)}`
        : `${pad(hour)}:${pad(minute)}`;
    }
    const parts: string[] = [];
    if (!fields.hour.any) parts.push(describeField(fields.hour, specOf(schedule, 'hour'), locale));
    if (!fields.minute.any) parts.push(describeField(fields.minute, specOf(schedule, 'minute'), locale));
    if (schedule.hasSeconds && !fields.second.any) parts.push(describeField(fields.second, specOf(schedule, 'second'), locale));
    if (parts.length === 0) return zh ? '每分钟' : 'every minute';
    return parts.join(zh ? '' : ' ');
  })();

  const dateText = ((): string => {
    const parts: string[] = [];
    const dow = fields.dayOfWeek;
    const dom = fields.dayOfMonth;
    if (!dow.any && !dom.any) {
      parts.push(zh
        ? `${describeField(dow, specOf(schedule, 'dayOfWeek'), locale)} 或 ${describeField(dom, specOf(schedule, 'dayOfMonth'), locale)}`
        : `${describeField(dow, specOf(schedule, 'dayOfWeek'), locale)} or ${describeField(dom, specOf(schedule, 'dayOfMonth'), locale)}`);
    } else if (!dow.any) {
      parts.push(describeField(dow, specOf(schedule, 'dayOfWeek'), locale));
    } else if (!dom.any) {
      const value = describeField(dom, specOf(schedule, 'dayOfMonth'), locale);
      parts.push(zh ? `每月 ${value}` : value);
    }
    if (!fields.month.any) parts.push(describeField(fields.month, specOf(schedule, 'month'), locale));
    if (!fields.year.any && fields.year.values.length > 0) parts.push(describeField(fields.year, specOf(schedule, 'year'), locale));
    if (parts.length === 0) return zh ? '每天' : 'every day';
    return parts.join(zh ? '，' : ', ');
  })();

  return zh ? `${dateText} ${timeText}` : `${timeText} on ${dateText}`;
};

const lastDayOfMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

/** True when `date` is a weekday and no later weekday exists in the same month. */
const isLastWeekdayOfMonth = (date: Date): boolean => {
  const weekday = date.getDay();
  if (weekday < 1 || weekday > 5) return false;
  const last = lastDayOfMonth(date.getFullYear(), date.getMonth());
  for (let day = date.getDate() + 1; day <= last; day += 1) {
    const next = new Date(date.getFullYear(), date.getMonth(), day).getDay();
    if (next >= 1 && next <= 5) return false;
  }
  return true;
};

const nearestWeekdayDate = (year: number, month: number, target: number): number => {
  const weekday = new Date(year, month, target).getDay();
  if (weekday === 6) {
    const previous = new Date(year, month, target - 1);
    return previous.getMonth() === month ? target - 1 : target + 2;
  }
  if (weekday === 0) {
    const next = new Date(year, month, target + 1);
    return next.getMonth() === month ? target + 1 : target - 2;
  }
  return target;
};

const matchesValues = (field: CronField, value: number, spec: CronFieldSpec): boolean => {
  if (field.any) return true;
  const internal = spec.normalize ? spec.normalize(value) : value;
  return field.values.includes(internal);
};

const matchesDayOfMonth = (schedule: CronSchedule, date: Date): boolean => {
  const field = schedule.fields.dayOfMonth;
  const spec = specOf(schedule, 'dayOfMonth');
  if (field.any) return true;
  for (const special of field.specials) {
    const last = lastDayOfMonth(date.getFullYear(), date.getMonth());
    if (special.kind === 'lastDay' && date.getDate() === last) return true;
    if (special.kind === 'lastWeekday' && isLastWeekdayOfMonth(date)) return true;
    if (special.kind === 'nearestWeekday' && date.getDate() === nearestWeekdayDate(date.getFullYear(), date.getMonth(), special.day)) return true;
  }
  return matchesValues(field, date.getDate(), spec);
};

const matchesDayOfWeek = (schedule: CronSchedule, date: Date): boolean => {
  const field = schedule.fields.dayOfWeek;
  if (field.any) return true;
  const weekday = date.getDay();
  const last = lastDayOfMonth(date.getFullYear(), date.getMonth());
  for (const special of field.specials) {
    if (special.kind === 'lastWeekdayOfMonth' && special.weekday === weekday && date.getDate() + 7 > last) return true;
    if (special.kind === 'nthWeekdayOfMonth' && special.weekday === weekday && Math.floor((date.getDate() - 1) / 7) + 1 === special.nth) return true;
  }
  return field.values.includes(weekday);
};

const matchesDay = (schedule: CronSchedule, date: Date): boolean => {
  const dom = schedule.fields.dayOfMonth;
  const dow = schedule.fields.dayOfWeek;
  if (dom.any && dow.any) return true;
  if (dom.any) return matchesDayOfWeek(schedule, date);
  if (dow.any) return matchesDayOfMonth(schedule, date);
  // POSIX semantics: when both are restricted, either one may match.
  return matchesDayOfMonth(schedule, date) || matchesDayOfWeek(schedule, date);
};

const nextValueIn = (field: CronField, current: number): number | null => {
  for (const value of field.values) if (value > current) return value;
  return null;
};

/**
 * Returns the next `count` execution times strictly after `from`, in local time.
 * Walks field by field, jumping to the next candidate instead of scanning every
 * second, and gives up after eight years so impossible expressions terminate.
 */
export const nextRuns = (schedule: CronSchedule, from: Date, count: number): Date[] => {
  if (!schedule.valid) return [];
  const results: Date[] = [];
  const cursor = new Date(from.getTime());
  cursor.setMilliseconds(0);
  if (schedule.hasSeconds) {
    cursor.setSeconds(cursor.getSeconds() + 1);
  } else {
    cursor.setSeconds(0);
    cursor.setMinutes(cursor.getMinutes() + 1);
  }

  const yearLimit = from.getFullYear() + 8;
  const monthSpec = specOf(schedule, 'month');
  const hourSpec = specOf(schedule, 'hour');
  const minuteSpec = specOf(schedule, 'minute');
  const secondSpec = specOf(schedule, 'second');
  const yearField = schedule.fields.year;

  let guard = 0;
  while (results.length < count && guard < 100000) {
    guard += 1;
    if (cursor.getFullYear() > yearLimit) break;

    if (!yearField.any && !yearField.values.includes(cursor.getFullYear())) {
      const next = nextValueIn(yearField, cursor.getFullYear());
      if (next === null) break;
      cursor.setFullYear(next, 0, 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }

    if (!matchesValues(schedule.fields.month, cursor.getMonth() + 1, monthSpec)) {
      const next = nextValueIn(schedule.fields.month, cursor.getMonth() + 1);
      if (next === null) cursor.setFullYear(cursor.getFullYear() + 1, 0, 1);
      else cursor.setMonth(next - 1, 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }

    if (!matchesDay(schedule, cursor)) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }

    if (!matchesValues(schedule.fields.hour, cursor.getHours(), hourSpec)) {
      const next = nextValueIn(schedule.fields.hour, cursor.getHours());
      if (next === null) {
        cursor.setDate(cursor.getDate() + 1);
        cursor.setHours(0, 0, 0, 0);
      } else {
        cursor.setHours(next, 0, 0, 0);
      }
      continue;
    }

    if (!matchesValues(schedule.fields.minute, cursor.getMinutes(), minuteSpec)) {
      const next = nextValueIn(schedule.fields.minute, cursor.getMinutes());
      if (next === null) cursor.setHours(cursor.getHours() + 1, 0, 0, 0);
      else cursor.setMinutes(next, 0, 0);
      continue;
    }

    if (schedule.hasSeconds && !matchesValues(schedule.fields.second, cursor.getSeconds(), secondSpec)) {
      const next = nextValueIn(schedule.fields.second, cursor.getSeconds());
      if (next === null) cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
      else cursor.setSeconds(next, 0);
      continue;
    }

    results.push(new Date(cursor.getTime()));
    if (schedule.hasSeconds) cursor.setSeconds(cursor.getSeconds() + 1);
    else cursor.setMinutes(cursor.getMinutes() + 1);
  }

  return results;
};

/** Formats an execution time as `YYYY-MM-DD HH:mm` plus a weekday label. */
export const formatRunTime = (date: Date, locale: CronLocale, withSeconds: boolean): string => {
  const datePart = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const timePart = withSeconds
    ? `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    : `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return `${datePart} ${timePart} ${WEEKDAY_LABELS[locale][date.getDay()]}`;
};

/** Short relative time such as `in 3 h` / `3 小时后`. */
export const formatRelative = (date: Date, from: Date, locale: CronLocale): string => {
  const seconds = Math.max(0, Math.round((date.getTime() - from.getTime()) / 1000));
  const zh = locale === 'zh';
  const units: Array<{ size: number; en: string; zh: string }> = [
    { size: 86400, en: 'd', zh: '天' },
    { size: 3600, en: 'h', zh: '小时' },
    { size: 60, en: 'min', zh: '分钟' },
    { size: 1, en: 's', zh: '秒' }
  ];
  for (const unit of units) {
    if (seconds >= unit.size || unit.size === 1) {
      const value = Math.round(seconds / unit.size);
      return zh ? `${value} ${unit.zh}后` : `in ${value} ${unit.en}`;
    }
  }
  return '';
};

/** Convenience wrapper used by the UI layer. */
export const analyze = (expression: string, dialect: CronDialect, from: Date, count: number, locale: CronLocale) => {
  const schedule = parseSchedule(expression, dialect);
  return {
    schedule,
    summary: summarizeSchedule(schedule, locale),
    runs: nextRuns(schedule, from, count)
  };
};
