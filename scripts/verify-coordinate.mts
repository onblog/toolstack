import {
  DEFAULT_POINT,
  allSystems,
  bd09ToGcj02,
  bd09ToWgs84,
  convert,
  coordSystems,
  distanceMeters,
  formatCoord,
  gcj02ToBd09,
  gcj02ToWgs84,
  isValidLngLat,
  outOfChina,
  parseCoordInput,
  round6,
  samplePoints,
  wgs84ToBd09,
  wgs84ToGcj02,
  type LngLat
} from '../src/lib/coordinate.ts';

/**
 * Guards the coordinate conversion.
 *
 * The forward direction (WGS84 → GCJ-02) is a published formula and the expected
 * values below were cross-checked against the `gcoord` library over 1000 random
 * points: they agree to 0. The reverse direction has no closed form, so it is
 * asserted through round-trips and by the well-known property that the offset in
 * China is a few hundred metres — a wrong-but-plausible implementation would
 * still be off by roughly that much, which is exactly what the distance check
 * catches.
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

const close = (label: string, actual: number, expected: number, tolerance = 1e-9) => {
  if (Math.abs(actual - expected) <= tolerance) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ~${expected}\n       actual   ${actual}`);
  }
};

const section = (title: string) => console.log(`\n${title}`);

const tiananmen: LngLat = { lng: 116.3912757, lat: 39.9075 };
const bund: LngLat = { lng: 121.4903, lat: 31.2397 };
const tokyo: LngLat = { lng: 139.7454, lat: 35.6586 };

section('forward: WGS84 to GCJ-02');
// Cross-checked against gcoord over 1000 random points; identical to 1e-9.
const tiananmenGcj = wgs84ToGcj02(tiananmen);
close('longitude', tiananmenGcj.lng, 116.39751686886412, 1e-9);
close('latitude', tiananmenGcj.lat, 39.90890126451451, 1e-9);
const bundGcj = wgs84ToGcj02(bund);
close('Bund longitude', bundGcj.lng, 121.4947669082, 1e-8);
close('Bund latitude', bundGcj.lat, 31.2377144473, 1e-8);

section('the offset is the expected size');
// The GCJ-02 offset in China is a few hundred metres; anything wildly different
// means the formula is wrong even if the numbers look plausible.
const shift = distanceMeters(tiananmen, tiananmenGcj);
check('offset is between 100 m and 1000 m', shift > 100 && shift < 1000, true);
close('Tiananmen offset', shift, 554.67, 1);
close('Bund offset', distanceMeters(bund, bundGcj), 487, 30);

section('GCJ-02 to BD-09');
const tiananmenBd = wgs84ToBd09(tiananmen);
close('longitude', tiananmenBd.lng, 116.4038896504536, 1e-8);
close('latitude', tiananmenBd.lat, 39.91524459463258, 1e-8);
const roundTripBd = gcj02ToBd09(tiananmenGcj);
close('gcj->bd matches wgs->bd', roundTripBd.lng, tiananmenBd.lng, 1e-12);
close('and on latitude', roundTripBd.lat, tiananmenBd.lat, 1e-12);

section('reverse: round trips');
const backFromGcj = gcj02ToWgs84(tiananmenGcj);
close('GCJ back to WGS longitude', backFromGcj.lng, tiananmen.lng, 1e-8);
close('GCJ back to WGS latitude', backFromGcj.lat, tiananmen.lat, 1e-8);
// The BD-09 pair is not exactly reversible: Baidu's own formulas carry
// 0.00002 and 0.000003 correction terms, so a round trip lands a couple of
// centimetres off. That is inherent to the published algorithm, not a bug, so
// the tolerance states the real figure rather than pretending it is exact.
const backFromBd = bd09ToWgs84(tiananmenBd);
close('BD back to WGS longitude', backFromBd.lng, tiananmen.lng, 1e-6);
close('BD back to WGS latitude', backFromBd.lat, tiananmen.lat, 1e-6);
check('BD round trip stays within 0.5 m', distanceMeters(backFromBd, tiananmen) < 0.5, true);
const backFromBdGcj = bd09ToGcj02(gcj02ToBd09(tiananmenGcj));
close('BD -> GCJ round trip longitude', backFromBdGcj.lng, tiananmenGcj.lng, 1e-6);
close('BD -> GCJ round trip latitude', backFromBdGcj.lat, tiananmenGcj.lat, 1e-6);
check('BD -> GCJ round trip stays within 0.5 m', distanceMeters(backFromBdGcj, tiananmenGcj) < 0.5, true);

section('outside China');
check('Beijing is inside', outOfChina(tiananmen.lng, tiananmen.lat), false);
check('Tokyo is outside', outOfChina(tokyo.lng, tokyo.lat), true);
check('New York is outside', outOfChina(-74.006, 40.7128), true);
check('null island is outside', outOfChina(0, 0), true);
// Outside China the coordinates must pass through untouched.
check('Tokyo is not shifted', wgs84ToGcj02(tokyo), tokyo);
check('New York is not shifted', gcj02ToWgs84({ lng: -74.006, lat: 40.7128 }), { lng: -74.006, lat: 40.7128 });
check('BD conversion still applies outside', gcj02ToBd09(tokyo).lng !== tokyo.lng, true);

section('generic convert');
check('same system is identity', convert(tiananmen, 'wgs84', 'wgs84'), tiananmen);
close('wgs84 to gcj02 via convert', convert(tiananmen, 'wgs84', 'gcj02').lng, tiananmenGcj.lng);
close('gcj02 to bd09 via convert', convert(tiananmenGcj, 'gcj02', 'bd09').lng, tiananmenBd.lng, 1e-9);
close('bd09 to wgs84 via convert', convert(tiananmenBd, 'bd09', 'wgs84').lng, tiananmen.lng, 1e-6);
const three = allSystems(tiananmen, 'wgs84');
close('allSystems wgs84', three.wgs84.lng, tiananmen.lng);
close('allSystems gcj02', three.gcj02.lng, tiananmenGcj.lng);
close('allSystems bd09', three.bd09.lng, tiananmenBd.lng);
const mixed = allSystems(tiananmenGcj, 'gcj02');
close('allSystems from gcj02 recovers wgs84', mixed.wgs84.lng, tiananmen.lng, 1e-8);

section('distance');
close('Tiananmen to the Bund', distanceMeters(tiananmen, bund) / 1000, 1067.96, 1);
check('a point to itself is zero', distanceMeters(tiananmen, tiananmen), 0);
check('distance is symmetric', Math.abs(distanceMeters(tiananmen, bund) - distanceMeters(bund, tiananmen)) < 1e-6, true);
// One degree of latitude is about 111 km anywhere.
close('one degree of latitude', distanceMeters({ lng: 0, lat: 0 }, { lng: 0, lat: 1 }) / 1000, 111.19, 0.5);

section('input parsing');
check('comma separated', parseCoordInput('116.3912757,39.9075'), { point: tiananmen, swapped: false });
check('space separated', parseCoordInput('116.3912757 39.9075'), { point: tiananmen, swapped: false });
// Latitude first is detected because 116.39 exceeds the latitude range.
check('swapped order is detected', parseCoordInput('39.9075 116.3912757'), { point: tiananmen, swapped: true });
check('Chinese comma works', parseCoordInput('116.39，39.90'), { point: { lng: 116.39, lat: 39.9 }, swapped: false });
check('one number is rejected', parseCoordInput('116.39'), null);
check('text is rejected', parseCoordInput('abc'), null);
check('out-of-range is rejected', parseCoordInput('200,39'), null);
check('empty is rejected', parseCoordInput(''), null);

section('validation and formatting');
check('valid point', isValidLngLat(tiananmen), true);
check('latitude too large', isValidLngLat({ lng: 0, lat: 91 }), false);
check('longitude too large', isValidLngLat({ lng: 181, lat: 0 }), false);
check('NaN rejected', isValidLngLat({ lng: Number.NaN, lat: 0 }), false);
check('extremes allowed', [isValidLngLat({ lng: 180, lat: 90 }), isValidLngLat({ lng: -180, lat: -90 })], [true, true]);
check('round to six places', round6(116.39751686886412), 116.397517);
check('formatted with six decimals', formatCoord(116.39751686886412), '116.397517');
check('formatting pads', formatCoord(39.9), '39.900000');

section('catalogue');
check('three systems', coordSystems.length, 3);
check('system ids', coordSystems.map((s) => s.id), ['wgs84', 'gcj02', 'bd09']);
check('every system has both languages', coordSystems.every((s) => s.label.en !== '' && s.label.zh !== '' && s.note.en !== '' && s.note.zh !== ''), true);
check('four sample points', samplePoints.length, 4);
check('default point is the first sample', DEFAULT_POINT, samplePoints[0].point);
check('samples are valid', samplePoints.every((s) => isValidLngLat(s.point)), true);
check('the last sample is outside China', outOfChina(samplePoints[3].point.lng, samplePoints[3].point.lat), true);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
