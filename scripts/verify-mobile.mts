import { readFileSync } from 'node:fs';
import {
  CARRIER_DETAIL,
  CARRIER_LABELS,
  DEFAULT_MOBILE,
  MOBILE_INDEX_ENTRY_SIZE,
  describeRegion,
  formatMobile,
  lookupMobile,
  lookupPrefix,
  normaliseMobile,
  parseRegions,
  prefixOf,
  readIndexHeader
} from '../src/lib/mobile.ts';

/**
 * Guards the mobile attribution layer.
 *
 * The real `public/phone.dat` is loaded rather than a fixture: the whole risk
 * here is that the binary layout is read wrong, and a hand-made buffer would
 * happily agree with a wrong reader. Carrier assertions are kept loose (they
 * survive data refreshes), while prefix and parsing assertions are exact.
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

section('input normalisation');
check('bare number', normaliseMobile('13800138000'), '13800138000');
check('spaces', normaliseMobile('138 0013 8000'), '13800138000');
check('dashes', normaliseMobile('138-0013-8000'), '13800138000');
check('plus 86', normaliseMobile('+86 138 0013 8000'), '13800138000');
check('bare 86 country code', normaliseMobile('8613800138000'), '13800138000');
check('landline rejected', normaliseMobile('010-12345678'), null);
check('10 digits rejected', normaliseMobile('1380013800'), null);
check('12 digits rejected', normaliseMobile('138001380000'), null);
check('second digit 2 rejected', normaliseMobile('12800138000'), null);
check('second digit 0 rejected', normaliseMobile('10800138000'), null);
check('empty rejected', normaliseMobile(''), null);
check('letters rejected', normaliseMobile('abcdefghijk'), null);
check('second digit 9 accepted', normaliseMobile('19912345678'), '19912345678');
check('second digit 3 accepted', normaliseMobile('13312345678'), '13312345678');
check('prefix is the first seven digits', prefixOf('13800138000'), 1380013);
check('formatted in carrier groups', formatMobile('13800138000'), '138 0013 8000');
check('short input formats unchanged', formatMobile('138'), '138');

section('info string parsing');
check('single region', parseRegions('北京|北京|100000|010'), [
  { province: '北京', city: '北京', postcode: '100000', areaCode: '010' }
]);
check('two candidates split on NUL', parseRegions('北京|北京|100000|010\u0000吉林|吉林|132000|0432').length, 2);
check('empty string yields nothing', parseRegions(''), []);
check('trailing separator ignored', parseRegions('北京|北京|100000|010\u0000').length, 1);
check('missing fields default to empty', parseRegions('广东|深圳'), [
  { province: '广东', city: '深圳', postcode: '', areaCode: '' }
]);

section('region display');
check(
  'province repeated in city is collapsed',
  describeRegion({ province: '北京', city: '北京', postcode: '100000', areaCode: '010' }),
  '北京 · 100000 / 010'
);
check(
  'distinct province and city are both shown',
  describeRegion({ province: '贵州', city: '遵义', postcode: '563000', areaCode: '0851' }),
  '贵州 遵义 · 563000 / 0851'
);
check(
  'no extras leaves just the place',
  describeRegion({ province: '广东', city: '深圳', postcode: '', areaCode: '' }),
  '广东 深圳'
);

section('header guard');
check('buffer too small', readIndexHeader(new ArrayBuffer(4)), { indexOffset: 0, count: 0 });
const bogus = new ArrayBuffer(64);
new DataView(bogus).setInt32(4, 9999, true);
check('offset past the end is rejected', readIndexHeader(bogus), { indexOffset: 0, count: 0 });

section('against the real phone.dat');
const raw = readFileSync('public/phone.dat');
const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
const header = readIndexHeader(buffer);
console.log(`       (loaded ${(buffer.byteLength / 1048576).toFixed(2)} MB, ${header.count} prefixes)`);
check('index offset is positive', header.indexOffset > 0, true);
check('more than 400k prefixes', header.count > 400_000, true);
check('index fits inside the file', header.indexOffset + header.count * MOBILE_INDEX_ENTRY_SIZE <= buffer.byteLength, true);
check('entry size matches the format', MOBILE_INDEX_ENTRY_SIZE, 9);

const mobile = lookupMobile(buffer, '13800138000');
check('13800138000 is a China Mobile number', mobile?.carrier, '移动');
check('it resolves to at least one region', (mobile?.regions.length ?? 0) > 0, true);
check('every region has a province', mobile?.regions.every((region) => region.province !== ''), true);
check('prefix recorded', mobile?.prefix, 1380013);

check('18612345678 is China Unicom', lookupMobile(buffer, '18612345678')?.carrier, '联通');
check('13312345678 is China Telecom', lookupMobile(buffer, '13312345678')?.carrier, '电信');
check('16512345678 is a Mobile MVNO', lookupMobile(buffer, '16512345678')?.carrier, '移动虚拟运营商');
check('an unassigned prefix misses instead of guessing', lookupMobile(buffer, '12345678901'), null);
check('lookupPrefix agrees with lookupMobile', lookupPrefix(buffer, 1380013)?.raw, mobile?.raw);
// The 100-byte cap cuts a record mid-field when a prefix spans many cities;
// the last candidate must be dropped rather than shown with a broken area code.
check(
  'no candidate carries a half-written area code',
  (mobile?.regions ?? []).every((region) => region.areaCode === '' || region.areaCode.length >= 3),
  true
);
check(
  'every candidate has all four fields or is dropped',
  (mobile?.regions ?? []).every((region) => region.province !== '' && region.city !== '' && region.postcode !== '' && region.areaCode !== ''),
  true
);

// The candidate-list property is what the UI is built around, so assert it
// rather than trusting the comment: at least one common prefix must be
// ambiguous, otherwise the region list would always be a single entry.
const multi = ['13800138000', '18612345678', '13312345678', '19912345678', '14712345678']
  .map((number) => lookupMobile(buffer, number)?.regions.length ?? 0);
check('common prefixes carry several candidates', multi.some((count) => count > 1), true);

check('unknown carrier id would fall back to its number', CARRIER_LABELS[99] ?? '99', '99');
check('carrier labels cover ids 0-6', CARRIER_LABELS.length, 7);
check('every real carrier has a detail entry', ['移动', '联通', '电信'].every((name) => name in CARRIER_DETAIL), true);
check('default sample is valid', normaliseMobile(DEFAULT_MOBILE), DEFAULT_MOBILE);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
