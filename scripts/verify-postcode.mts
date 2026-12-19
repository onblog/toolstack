import {
  POSTCODE_LENGTH,
  citiesIn,
  countiesIn,
  entriesInCity,
  entriesInProvince,
  entryCount,
  isPostcodeQuery,
  knownNameCount,
  normalisePostcode,
  postcodeFor,
  provinceList,
  provinces,
  scoreEntry,
  searchByAddress,
  searchByPostcode,
  toEntry,
  tokenize,
  treeSize
} from '../src/lib/postcode.ts';
import { postcodes } from '../src/data/postcodes.ts';

/**
 * Guards the postcode layer.
 *
 * The data file is asserted directly — 2957 rows, all four fields, six-digit
 * postcodes — because a truncated or malformed data file would otherwise only
 * show up as a query that quietly returns nothing. Tokenising is the other risk
 * area: it decides what a pasted address is split into, and getting it wrong
 * makes a precise query return a whole province.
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

section('data file');
check('row count', entryCount, 2957);
check('matches the imported array', postcodes.length, entryCount);
check('every row has four fields', postcodes.every((row) => Array.isArray(row) && row.length === 4), true);
check('every postcode is six digits', postcodes.every((row) => /^\d{6}$/.test(row[3])), true);
check('postcode length constant', POSTCODE_LENGTH, 6);
check('no empty fields', postcodes.every((row) => row.every((field) => typeof field === 'string' && field.trim() !== '')), true);
check('31 province-level units', provinces().length, 31);
check('provinces are sorted', provinces().every((value, index) => index === 0 || value >= provinces()[index - 1]), true);
check('a Beijing row exists', postcodes.some((row) => row[0] === '北京' && row[2] === '海淀区' && row[3] === '100093'), true);

section('input normalisation');
check('plain six digits', normalisePostcode('100093'), '100093');
check('spaces are ignored', normalisePostcode('100 093'), '100093');
check('dashes are ignored', normalisePostcode('100-093'), '100093');
check('surrounding whitespace', normalisePostcode('  200000  '), '200000');
check('five digits rejected', normalisePostcode('10009'), null);
check('seven digits rejected', normalisePostcode('1000931'), null);
check('letters rejected', normalisePostcode('abcdef'), null);
check('empty rejected', normalisePostcode(''), null);
check('query detection', [isPostcodeQuery('100093'), isPostcodeQuery('北京')], [true, false]);

section('tokenising');
check('segments split on the space', tokenize('北京市 海淀区'), ['北京市', '海淀区']);
// No separator: the names have to be found inside the string.
check('unseparated address', tokenize('北京市朝阳区'), ['北京市', '朝阳区']);
check('an autonomous region stays whole', tokenize('内蒙古自治区'), ['内蒙古']);
check('three parts without separators', tokenize('广东深圳南山区').sort(), ['南山区', '广东', '深圳'].sort());
check('a short form is recognised', tokenize('海淀'), ['海淀']);
check('a prefix of a long name falls back', tokenize('靖州'), ['靖州']);
check('blank yields nothing', tokenize('   '), []);
check('empty yields nothing', tokenize(''), []);
check('juncture count is stable', knownNameCount > 5000, true);

section('lookup by postcode');
const haidian = searchByPostcode('100093');
check('one row for 100093', haidian.length, 1);
check('it is Haidian', [haidian[0].province, haidian[0].city, haidian[0].county], ['北京', '北京市', '海淀区']);
check('a postcode not in the table returns nothing', searchByPostcode('100020'), []);
check('a missing postcode returns nothing', searchByPostcode('999999'), []);
check('spaces are tolerated', searchByPostcode('100 093').length, 1);
check('short input returns nothing', searchByPostcode('10009'), []);
const chaoyang = searchByPostcode('100102');
check('100102 is Chaoyang', chaoyang[0]?.county, '朝阳区');
check('Shenzhen Nanshan', searchByPostcode('518052')[0]?.county, '南山区');

section('lookup by address');
check('province plus district', searchByAddress('北京 海淀').length, 1);
check('short form alone', searchByAddress('海淀')[0]?.entry.postcode, '100093');
// Before the data-driven tokeniser this matched every district in Beijing.
const chaoyangQuery = searchByAddress('北京市朝阳区');
check('unseparated address is precise', chaoyangQuery.length, 1);
check('and resolves to Chaoyang', chaoyangQuery[0]?.entry.county, '朝阳区');
check('three-part address', searchByAddress('广东深圳南山区')[0]?.entry.postcode, '518052');
check('a long-name prefix works', searchByAddress('靖州')[0]?.entry.county, '靖州苗族侗族自治县');
check('a whole province returns many rows', searchByAddress('内蒙古自治区').length, 50);
check('an unknown string returns nothing', searchByAddress('不存在的xyz'), []);
check('a blank query returns nothing', searchByAddress('   '), []);
check('results are capped', searchByAddress('广东', 5).length, 5);

section('scoring');
const entry = toEntry(['北京', '北京市', '海淀区', '100093']);
check('county beats province', (scoreEntry(entry, ['海淀'])?.score ?? 0) > (scoreEntry(entry, ['北京'])?.score ?? 0), true);
// 「北京」同时命中省与市（'北京市'.includes('北京')），所以是 1 + 2。
check('a token hitting both province and city adds up', scoreEntry(entry, ['北京'])?.score, 3);
check('county scores four', scoreEntry(entry, ['海淀'])?.score, 4);
check('city scores two', scoreEntry(entry, ['北京市'])?.score, 2);
check('city plus county accumulate', scoreEntry(entry, ['北京市', '海淀区'])?.score, 6);
check('a non-matching token yields null', scoreEntry(entry, ['上海']), null);
check('no tokens yields null', scoreEntry(entry, []), null);
check('matched levels are reported', scoreEntry(entry, ['海淀'])?.matchedOn, ['county']);
// Higher scores must come first.
const ranked = searchByAddress('北京市海淀区');
check('the best match is ranked first', ranked[0]?.entry.county, '海淀区');

section('three-level tree');
const size = treeSize();
check('31 provinces', size.provinces, 31);
check('344 cities', size.cities, 344);
check('2957 districts', size.counties, entryCount);
check('provinceList matches provinces()', provinceList(), provinces());
// Beijing is a municipality: exactly one "city" level entry.
check('Beijing has a single city entry', citiesIn('北京'), ['北京市']);
check('Beijing has 18 districts', countiesIn('北京', '北京市').length, 18);
check('Guangdong has 21 cities', citiesIn('广东').length, 21);
check('Shenzhen has 6 districts', countiesIn('广东', '深圳市').length, 6);
check('districts are sorted', (() => {
  const list = countiesIn('北京', '北京市').map((entry) => entry.county);
  return list.every((value, index) => index === 0 || value.localeCompare(list[index - 1], 'zh') >= 0);
})(), true);

section('three-level lookup');
check('Haidian resolves', postcodeFor('北京', '北京市', '海淀区'), '100093');
check('Chaoyang resolves', postcodeFor('北京', '北京市', '朝阳区'), '100102');
check('Nanshan resolves', postcodeFor('广东', '深圳市', '南山区'), '518052');
check('an unknown district returns null', postcodeFor('北京', '北京市', '不存在区'), null);
check('an unknown city returns null', postcodeFor('北京', '不存在市', '海淀区'), null);
check('an unknown province returns null', postcodeFor('不存在省', '北京市', '海淀区'), null);
check('an empty province returns null', postcodeFor('', '', ''), null);
check('unknown province has no cities', citiesIn('不存在省'), []);
check('unknown city has no districts', countiesIn('北京', '不存在市'), []);
check('unknown province has no entries', entriesInProvince('不存在省'), []);
check('Beijing overview has 18 rows', entriesInProvince('北京').length, 18);
check('Shenzhen overview has 6 rows', entriesInCity('广东', '深圳市').length, 6);

// Every dropdown option must lead somewhere: a district with no postcode would
// render an empty answer after the user made three selections.
let broken = 0;
let seen = 0;
for (const province of provinceList()) {
  for (const city of citiesIn(province)) {
    for (const entry of countiesIn(province, city)) {
      seen += 1;
      if (!/^\d{6}$/.test(entry.postcode)) broken += 1;
      if (postcodeFor(province, city, entry.county) !== entry.postcode) broken += 1;
    }
  }
}
check('every dropdown path reaches a postcode', [broken, seen], [0, 2957]);
// And the two directions must agree with each other.
check(
  'the tree agrees with the postcode search',
  postcodeFor('北京', '北京市', '海淀区') === searchByPostcode('100093')[0]?.postcode,
  true
);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
