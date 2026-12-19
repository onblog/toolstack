import {
  commonTimeZones,
  describeEpoch,
  epochToWallClock,
  formatOffset,
  formatWallClock,
  localTimeZone,
  parseTimestamp,
  parseTimestampBatch,
  parseWallClock,
  relativeTime,
  timeZoneChoices,
  timeZoneOffset,
  wallClockToEpoch
} from '../src/lib/timestamp.ts';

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

console.log('epoch -> wall clock');
check('epoch 0 UTC', formatWallClock(epochToWallClock(0, 'UTC')), '1970-01-01 00:00:00');
check('epoch 0 Shanghai', formatWallClock(epochToWallClock(0, 'Asia/Shanghai')), '1970-01-01 08:00:00');
check('epoch 0 New York', formatWallClock(epochToWallClock(0, 'America/New_York')), '1969-12-31 19:00:00');
check('weekday of epoch 0', epochToWallClock(0, 'UTC').weekday, 4);
check('milliseconds are ignored', formatWallClock(epochToWallClock(1234, 'UTC')), '1970-01-01 00:00:01');

console.log('offsets');
check('Shanghai is +8', timeZoneOffset(0, 'Asia/Shanghai'), 28800000);
check('New York EST', timeZoneOffset(Date.UTC(2026, 0, 15), 'America/New_York'), -18000000);
check('New York EDT', timeZoneOffset(Date.UTC(2026, 6, 15), 'America/New_York'), -14400000);
check('formatOffset +08:00', formatOffset(28800000), 'UTC+08:00');
check('formatOffset -03:30', formatOffset(-12600000), 'UTC-03:30');

console.log('daylight saving edges');
check('NY before spring forward', timeZoneOffset(Date.UTC(2026, 2, 8, 6, 59), 'America/New_York'), -18000000);
check('NY after spring forward', timeZoneOffset(Date.UTC(2026, 2, 8, 7, 0), 'America/New_York'), -14400000);
check('NY before fall back', timeZoneOffset(Date.UTC(2026, 10, 1, 5, 59), 'America/New_York'), -14400000);
check('NY after fall back', timeZoneOffset(Date.UTC(2026, 10, 1, 6, 0), 'America/New_York'), -18000000);
check('London before spring forward', timeZoneOffset(Date.UTC(2026, 2, 29, 0, 59), 'Europe/London'), 0);
check('London after spring forward', timeZoneOffset(Date.UTC(2026, 2, 29, 1, 0), 'Europe/London'), 3600000);

console.log('wall clock -> epoch');
check('Shanghai 16:35:22', wallClockToEpoch({ year: 2026, month: 9, day: 28, hour: 16, minute: 35, second: 22, weekday: 1 }, 'Asia/Shanghai'), Date.UTC(2026, 8, 28, 8, 35, 22));
check('UTC noon', wallClockToEpoch({ year: 2026, month: 1, day: 1, hour: 12, minute: 0, second: 0, weekday: 4 }, 'UTC'), Date.UTC(2026, 0, 1, 12, 0, 0));
check('NY summer noon', wallClockToEpoch({ year: 2026, month: 7, day: 15, hour: 12, minute: 0, second: 0, weekday: 3 }, 'America/New_York'), Date.UTC(2026, 6, 15, 16, 0, 0));
check('NY winter noon', wallClockToEpoch({ year: 2026, month: 1, day: 15, hour: 12, minute: 0, second: 0, weekday: 4 }, 'America/New_York'), Date.UTC(2026, 0, 15, 17, 0, 0));
check('NY just after spring forward', wallClockToEpoch({ year: 2026, month: 3, day: 8, hour: 3, minute: 0, second: 0, weekday: 0 }, 'America/New_York'), Date.UTC(2026, 2, 8, 7, 0, 0));

console.log('round trip across every offered zone');
const instants = [
  Date.UTC(2020, 0, 1, 0, 0, 0),
  Date.UTC(2026, 0, 15, 12, 0, 0),
  Date.UTC(2026, 3, 10, 6, 30, 0),
  Date.UTC(2026, 6, 15, 23, 45, 0),
  Date.UTC(2026, 9, 5, 18, 20, 0),
  Date.UTC(2030, 11, 31, 23, 59, 59)
];
let roundTripFailures: string[] = [];
for (const zone of commonTimeZones) {
  for (const instant of instants) {
    const back = wallClockToEpoch(epochToWallClock(instant, zone), zone);
    if (back !== instant) roundTripFailures.push(`${zone} @ ${new Date(instant).toISOString()} -> ${new Date(back).toISOString()}`);
  }
}
check(`round trip ${commonTimeZones.length} zones x ${instants.length} instants`, roundTripFailures, []);

console.log('wall clock parsing');
check('standard', parseWallClock('2026-09-28 16:35:22').wall && formatWallClock(parseWallClock('2026-09-28 16:35:22').wall!), '2026-09-28 16:35:22');
check('T separator', formatWallClock(parseWallClock('2026-09-28T16:35:22').wall!), '2026-09-28 16:35:22');
check('slashes and padding', formatWallClock(parseWallClock('2026/9/8 1:2:3').wall!), '2026-09-08 01:02:03');
check('date only', formatWallClock(parseWallClock('2026-09-28').wall!), '2026-09-28 00:00:00');
check('minutes only', formatWallClock(parseWallClock('2026-09-28 16:35').wall!), '2026-09-28 16:35:00');
check('rejects Feb 30', parseWallClock('2026-02-30').error !== undefined, true);
check('rejects month 13', parseWallClock('2026-13-01').error !== undefined, true);
check('rejects garbage', parseWallClock('hello').error !== undefined, true);
check('rejects empty', parseWallClock('   ').error !== undefined, true);
check('rejects hour 24', parseWallClock('2026-09-28 24:00').error !== undefined, true);

console.log('timestamp parsing');
check('seconds', parseTimestamp('1790584534', 'seconds').epochMs, 1790584534000);
check('milliseconds', parseTimestamp('1790584534000', 'milliseconds').epochMs, 1790584534000);
check('negative', parseTimestamp('-86400', 'seconds').epochMs, -86400000);
check('rejects text', parseTimestamp('12ab', 'seconds').error !== undefined, true);
check('rejects empty', parseTimestamp('', 'seconds').error !== undefined, true);
check('accepts far future', parseTimestamp('999999999999999', 'milliseconds').epochMs, 999999999999999);
check('rejects out of range', parseTimestamp('99999999999999999', 'milliseconds').error !== undefined, true);

console.log('relative time');
check('two hours ago', relativeTime(1000000 - 7200000, 1000000, 'en'), '2 hours ago');
check('in three days zh', relativeTime(1000000 + 259200000, 1000000, 'zh'), '3 天后');
check('just now', relativeTime(1000500, 1000000, 'zh'), '刚刚');
check('singular', relativeTime(1000000 - 86400000, 1000000, 'en'), '1 day ago');

console.log('batch parsing');
check(
  'mixed separators',
  parseTimestampBatch('1700000000 1700000001\n1700000002,1700000003;oops', 'seconds'),
  { epochs: [1700000000000, 1700000001000, 1700000002000, 1700000003000], invalid: ['oops'] }
);
check('empty input', parseTimestampBatch('   ', 'seconds'), { epochs: [], invalid: [] });

console.log('describe epoch');
const rows = describeEpoch(1790584534000, 'Asia/Shanghai', 'zh', 1790584534000);
check('row count', rows.length, 8);
check('zone row', rows[0].value, '2026-09-28 16:35:34');
check('weekday row', rows[1].value, '星期一');
check('iso row', rows[3].value, '2026-09-28T08:35:34.000Z');
check('seconds row', rows[6].value, '1790584534');

console.log('helpers');
check('local zone is available', typeof localTimeZone(), 'string');
const choices = timeZoneChoices();
check('local zone is first', choices[0], localTimeZone());
check('no duplicate zones', choices.length, new Set(choices).size);
check('utc present', choices.includes('UTC'), true);

console.log(failures === 0 ? '\nAll timestamp checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
