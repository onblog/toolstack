import { analyze, formatRunTime, nextRuns, parseSchedule, summarizeSchedule, type CronDialect } from '../src/lib/cron.ts';

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ${e}\n       actual   ${a}`);
  }
};

const from = new Date(2026, 8, 28, 15, 0, 0); // 2026-09-28 15:00 Monday
const runs = (expression: string, dialect: CronDialect, count = 3) => {
  const schedule = parseSchedule(expression, dialect);
  if (!schedule.valid) return schedule.errors.map((error) => error.en);
  return nextRuns(schedule, from, count).map((date) => formatRunTime(date, 'en', schedule.hasSeconds));
};

console.log('linux basics');
check('*/5 fields', parseSchedule('*/5 * * * *', 'linux').fields.minute.values, [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
check('0 9 * * 1-5', runs('0 9 * * 1-5', 'linux'), ['2026-09-29 09:00 Tue', '2026-09-30 09:00 Wed', '2026-10-01 09:00 Thu']);
check('0 0 1 * *', runs('0 0 1 * *', 'linux'), ['2026-10-01 00:00 Thu', '2026-11-01 00:00 Sun', '2026-12-01 00:00 Tue']);
check('*/15 * * * *', runs('*/15 * * * *', 'linux', 2), ['2026-09-28 15:15 Mon', '2026-09-28 15:30 Mon']);
check('30 8 * * * same day', runs('30 8 * * *', 'linux', 1), ['2026-09-29 08:30 Tue']);
check('month names', parseSchedule('0 0 1 JAN,DEC *', 'linux').fields.month.values, [1, 12]);

console.log('special characters');
check('L last day', runs('0 0 L * *', 'linux', 2), ['2026-09-30 00:00 Wed', '2026-10-31 00:00 Sat']);
check('15W nearest weekday', runs('0 0 15W * *', 'linux', 3), ['2026-10-15 00:00 Thu', '2026-11-16 00:00 Mon', '2026-12-15 00:00 Tue']);
check('LW last weekday', runs('0 0 LW * *', 'linux', 2), ['2026-09-30 00:00 Wed', '2026-10-30 00:00 Fri']);
check('5L last friday', runs('0 0 * * 5L', 'linux', 2), ['2026-10-30 00:00 Fri', '2026-11-27 00:00 Fri']);
check('5#3 third friday', runs('0 0 * * 5#3', 'linux', 2), ['2026-10-16 00:00 Fri', '2026-11-20 00:00 Fri']);
check('1st saturday with W fallback', runs('0 0 1W * *', 'linux', 3), ['2026-10-01 00:00 Thu', '2026-11-02 00:00 Mon', '2026-12-01 00:00 Tue']);

console.log('weekday semantics');
check('sunday 0', runs('0 0 * * 0', 'linux', 1), ['2026-10-04 00:00 Sun']);
check('sunday 7', runs('0 0 * * 7', 'linux', 1), ['2026-10-04 00:00 Sun']);
check('SUN name', runs('0 0 * * SUN', 'linux', 1), ['2026-10-04 00:00 Sun']);
check('FRI name', runs('0 0 * * FRI', 'linux', 1), ['2026-10-02 00:00 Fri']);
check('dom OR dow', runs('0 0 1 * 1', 'linux', 3), ['2026-10-01 00:00 Thu', '2026-10-05 00:00 Mon', '2026-10-12 00:00 Mon']);
check('dom restricted, dow star', runs('0 0 1 * *', 'linux', 1), ['2026-10-01 00:00 Thu']);

console.log('spring');
check('MON-FRI 9:00', runs('0 0 9 * * MON-FRI', 'spring', 2), ['2026-09-29 09:00:00 Tue', '2026-09-30 09:00:00 Wed']);
check('every 15 seconds', runs('*/15 * * * * *', 'spring', 3), ['2026-09-28 15:00:15 Mon', '2026-09-28 15:00:30 Mon', '2026-09-28 15:00:45 Mon']);
check('seconds and question mark', runs('30 0 12 ? * MON', 'spring', 1), ['2026-10-05 12:00:30 Mon']);

console.log('quartz');
check('quartz 1 = sunday', runs('0 0 0 ? * 1', 'quartz', 1), ['2026-10-04 00:00:00 Sun']);
check('quartz 7 = saturday', runs('0 0 0 ? * 7', 'quartz', 1), ['2026-10-03 00:00:00 Sat']);
check('quartz last day', runs('0 0 18 L * ?', 'quartz', 2), ['2026-09-30 18:00:00 Wed', '2026-10-31 18:00:00 Sat']);
check('quartz weekday range', runs('0 0 18 ? * MON-FRI', 'quartz', 1), ['2026-09-28 18:00:00 Mon']);
check('quartz year', runs('0 0 0 1 1 ? 2030', 'quartz', 1), ['2030-01-01 00:00:00 Tue']);

console.log('validation');
check('field count', parseSchedule('0 9 * *', 'linux').errors.map((error) => error.en), ['Linux expressions use 5 fields, but 4 were provided.']);
check('minute range', parseSchedule('60 9 * * *', 'linux').errors[0].en, 'Field 1 (Minute) value "60" is outside 0-59.');
check('hour range', parseSchedule('0 25 * * *', 'linux').errors[0].en, 'Field 2 (Hour) value "25" is outside 0-23.');
check('day range', parseSchedule('0 9 32 * *', 'linux').errors[0].en, 'Field 3 (Day of month) value "32" is outside 1-31.');
check('reversed range', parseSchedule('0 9 * * 5-1', 'linux').errors[0].en, 'Field 5 (Day of week) has a reversed range "5-1".');
check('question in minute', parseSchedule('? 9 * * *', 'linux').errors[0].en, 'Field 1 (Minute) does not accept "?".');
check('bad name', parseSchedule('0 9 * * MONDAY', 'linux').errors.length, 1);
check('empty', parseSchedule('   ', 'linux').valid, false);
check('impossible date returns nothing', runs('0 0 30 2 *', 'linux', 3), []);
check('quartz warning', parseSchedule('0 0 12 * * MON', 'quartz').warnings.length, 1);
check('linux L warning', parseSchedule('0 0 L * *', 'linux').warnings.length, 1);

console.log('description');
check('summary weekday', summarizeSchedule(parseSchedule('0 9 * * 1-5', 'linux'), 'zh'), '周一 至 周五 09:00');
check('summary daily', summarizeSchedule(parseSchedule('30 8 * * *', 'linux'), 'en'), '08:30 on every day');
check('summary last day', summarizeSchedule(parseSchedule('0 0 18 L * ?', 'quartz'), 'en'), '18:00:00 on the last day of the month');
check('summary every 5 minutes', summarizeSchedule(parseSchedule('*/5 * * * *', 'linux'), 'zh'), '每天 每 5 分钟');

console.log('analysis wrapper');
check('analyze invalid', analyze('bad expr here now', 'linux', from, 3, 'en').runs.length, 0);
check('analyze count', analyze('* * * * *', 'linux', from, 7, 'en').runs.length, 7);

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
