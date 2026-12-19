import {
  convertUnit,
  findUnit,
  formatUnitValue,
  getCategoryBySlug,
  parseUnitInput,
  referenceRows,
  unitCategories,
  unitCategoryOrder,
  type UnitCategoryId
} from '../src/lib/units.ts';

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

const convert = (categoryId: UnitCategoryId, from: string, to: string, value: number): string => {
  const category = unitCategories[categoryId];
  const source = findUnit(category, from);
  const target = findUnit(category, to);
  if (!source || !target) throw new Error(`missing unit ${from} -> ${to} in ${categoryId}`);
  return formatUnitValue(convertUnit(value, source, target));
};

console.log('temperature (affine scales)');
check('0 °C → °F', convert('temperature', 'c', 'f', 0), '32');
check('100 °C → °F', convert('temperature', 'c', 'f', 100), '212');
check('37 °C → °F', convert('temperature', 'c', 'f', 37), '98.6');
check('-40 °C → °F', convert('temperature', 'c', 'f', -40), '-40');
check('0 °C → K', convert('temperature', 'c', 'k', 0), '273.15');
check('0 K → °C', convert('temperature', 'k', 'c', 0), '-273.15');
check('0 °C → °R', convert('temperature', 'c', 'r', 0), '491.67');
check('32 °F → °C', convert('temperature', 'f', 'c', 32), '0');
check('98.6 °F → °C', convert('temperature', 'f', 'c', 98.6), '37');
check('273.15 K → °F', convert('temperature', 'k', 'f', 273.15), '32');

console.log('length');
check('1 m → cm', convert('length', 'm', 'cm', 1), '100');
check('1 m → mm', convert('length', 'm', 'mm', 1), '1000');
check('1 km → m', convert('length', 'km', 'm', 1), '1000');
check('1 mi → km', convert('length', 'mi', 'km', 1), '1.609344');
check('1 in → cm', convert('length', 'in', 'cm', 1), '2.54');
check('1 ft → m', convert('length', 'ft', 'm', 1), '0.3048');
check('1 nmi → km', convert('length', 'nmi', 'km', 1), '1.852');
check('1 m → ft', convert('length', 'm', 'ft', 1), '3.280839895');

console.log('weight');
check('1 kg → g', convert('weight', 'kg', 'g', 1), '1000');
check('1 t → kg', convert('weight', 't', 'kg', 1), '1000');
check('1 lb → g', convert('weight', 'lb', 'g', 1), '453.59237');
check('1 oz → g', convert('weight', 'oz', 'g', 1), '28.34952313');
check('1 斤 → g', convert('weight', 'jin', 'g', 1), '500');
check('1 两 → g', convert('weight', 'liang', 'g', 1), '50');
check('1 kg → lb', convert('weight', 'kg', 'lb', 1), '2.204622622');

console.log('area');
check('1 ha → m²', convert('area', 'ha', 'm2', 1), '10000');
check('1 km² → ha', convert('area', 'km2', 'ha', 1), '100');
check('1 亩 → m²', convert('area', 'mu', 'm2', 1), '666.6666667');
check('1 acre → m²', convert('area', 'ac', 'm2', 1), '4046.856422');
check('1 m² → ft²', convert('area', 'm2', 'ft2', 1), '10.76391042');

console.log('volume');
check('1 m³ → L', convert('volume', 'm3', 'l', 1), '1000');
check('1 L → mL', convert('volume', 'l', 'ml', 1), '1000');
check('1 gal → L', convert('volume', 'gal', 'l', 1), '3.785411784');
check('1 imp gal → L', convert('volume', 'galuk', 'l', 1), '4.54609');
check('1 ft³ → L', convert('volume', 'ft3', 'l', 1), '28.31684659');
check('1 pt → mL', convert('volume', 'pt', 'ml', 1), '473.176473');

console.log('speed');
check('1 m/s → km/h', convert('speed', 'ms', 'kmh', 1), '3.6');
check('1 km/h → m/s', convert('speed', 'kmh', 'ms', 1), '0.2777777778');
check('1 mph → km/h', convert('speed', 'mph', 'kmh', 1), '1.609344');
check('1 kn → km/h', convert('speed', 'kn', 'kmh', 1), '1.852');
check('1 m/s → mph', convert('speed', 'ms', 'mph', 1), '2.236936292');

console.log('data storage (decimal vs binary)');
check('1 B → bit', convert('data', 'B', 'b', 1), '8');
check('1 KB → B', convert('data', 'KB', 'B', 1), '1000');
check('1 KiB → B', convert('data', 'KiB', 'B', 1), '1024');
check('1 MB → KiB', convert('data', 'MB', 'KiB', 1), '976.5625');
check('1 GiB → GB', convert('data', 'GiB', 'GB', 1), '1.073741824');
check('1 TB → GiB', convert('data', 'TB', 'GiB', 1), '931.3225746');
check('1 MiB → MB', convert('data', 'MiB', 'MB', 1), '1.048576');

console.log('time');
check('1 h → s', convert('time', 'h', 's', 1), '3600');
check('1 d → h', convert('time', 'd', 'h', 1), '24');
check('1 wk → d', convert('time', 'wk', 'd', 1), '7');
check('1 yr → d', convert('time', 'yr', 'd', 1), '365');
check('1 s → ms', convert('time', 's', 'ms', 1), '1000');
check('1 ms → µs', convert('time', 'ms', 'us', 1), '1000');

console.log('round trip for every unit pair');
const roundTripFailures: string[] = [];
for (const category of Object.values(unitCategories)) {
  for (const source of category.units) {
    for (const target of category.units) {
      for (const value of [1, 2.5, -3, 0.125]) {
        const there = convertUnit(value, source, target);
        const back = convertUnit(there, target, source);
        if (Math.abs(back - value) > Math.abs(value) * 1e-9 + 1e-9) {
          roundTripFailures.push(`${category.id}: ${value} ${source.id}->${target.id}->${back}`);
        }
      }
    }
  }
}
check('round trips across all categories', roundTripFailures, []);

console.log('formatting');
check('zero', formatUnitValue(0), '0');
check('trailing zeros trimmed', formatUnitValue(1000000), '1000000');
check('repeating decimal', formatUnitValue(1 / 3), '0.3333333333');
check('tiny value uses exponent', formatUnitValue(1e-7), '1e-7');
check('huge value uses exponent', formatUnitValue(1.5e16), '1.5e+16');
check('negative', formatUnitValue(-273.15), '-273.15');
check('non finite', formatUnitValue(Number.POSITIVE_INFINITY), '');

console.log('input parsing');
check('plain integer', parseUnitInput('42'), 42);
check('decimal', parseUnitInput('3.14'), 3.14);
check('leading dot', parseUnitInput('.5'), 0.5);
check('negative', parseUnitInput('-40'), -40);
check('thousands separators', parseUnitInput('1,000,000'), 1000000);
check('exponent', parseUnitInput('1e3'), 1000);
check('surrounding spaces', parseUnitInput('  7  '), 7);
check('rejects letters', parseUnitInput('12abc'), null);
check('rejects empty', parseUnitInput('   '), null);
check('rejects lone dash', parseUnitInput('-'), null);

console.log('category integrity');
check('order covers every category', unitCategoryOrder.length, Object.keys(unitCategories).length);
check('order ids are valid', unitCategoryOrder.filter((id) => !unitCategories[id]), []);
const slugs = Object.values(unitCategories).map((category) => category.slug);
check('slugs are unique', slugs.length, new Set(slugs).size);
const badUnits: string[] = [];
const badReferences: string[] = [];
const emptyReferences: string[] = [];
for (const category of Object.values(unitCategories)) {
  const ids = category.units.map((unit) => unit.id);
  if (ids.length !== new Set(ids).size) badUnits.push(`${category.id}: 单位 id 重复`);
  for (const reference of category.references) {
    if (!findUnit(category, reference.from) || !findUnit(category, reference.to)) {
      badReferences.push(`${category.id}: ${reference.from}->${reference.to}`);
    }
  }
  for (const locale of ['en', 'zh'] as const) {
    const rows = referenceRows(category, locale);
    if (rows.length !== category.references.length || rows.some((row) => !row.text.includes('='))) {
      emptyReferences.push(`${category.id}/${locale}`);
    }
  }
}
check('unit ids unique per category', badUnits, []);
check('references point at real units', badReferences, []);
check('reference rows render in both locales', emptyReferences, []);

console.log('slug lookup');
check('lookup by slug', getCategoryBySlug('temperature-converter')?.id, 'temperature');
check('unknown slug', getCategoryBySlug('nope'), undefined);

console.log(failures === 0 ? '\nAll unit checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
