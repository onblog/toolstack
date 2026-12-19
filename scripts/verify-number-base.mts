import {
  baseByRadix,
  baseDefinitions,
  binaryWidths,
  describeMagnitude,
  formatBinaryPadded,
  formatInBase,
  groupBinary,
  parseInBase,
  type BaseDefinition
} from '../src/lib/number-base.ts';

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
  const a = JSON.stringify(actual, (_key, value) => (typeof value === 'bigint' ? `${value}n` : value));
  const e = JSON.stringify(expected, (_key, value) => (typeof value === 'bigint' ? `${value}n` : value));
  if (a === e) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ${e}\n       actual   ${a}`);
  }
};

const binary = baseByRadix(2)!;
const decimal = baseByRadix(10)!;
const base58 = baseByRadix(58)!;
const base32 = baseByRadix(32)!;
const base62 = baseByRadix(62)!;

console.log('alphabets');
check('radixes offered', baseDefinitions.map((base) => base.radix), [2, 8, 10, 16, 32, 36, 58, 62]);
check('every alphabet matches its radix', baseDefinitions.filter((base) => base.alphabet.length !== base.radix).map((base) => base.radix), []);
check('no duplicate digits', baseDefinitions.filter((base) => new Set(base.alphabet).size !== base.alphabet.length).map((base) => base.radix), []);
check('Crockford excludes look-alikes', ['I', 'L', 'O', 'U'].filter((char) => base32.alphabet.includes(char)), []);
check('Base58 excludes look-alikes', ['0', 'O', 'I', 'l'].filter((char) => base58.alphabet.includes(char)), []);
check('Base62 length', base62.alphabet.length, 62);

console.log('cross-check against Number.toString (radix 2/8/10/16/36)');
const crossCheck: string[] = [];
for (const radix of [2, 8, 10, 16, 36]) {
  const base = baseByRadix(radix)!;
  for (const value of [0, 1, 7, 8, 15, 16, 255, 256, 1000, 99999, 123456789]) {
    const mine = formatInBase(BigInt(value), base).toUpperCase();
    const native = value.toString(radix).toUpperCase();
    if (mine !== native) crossCheck.push(`${value} radix ${radix}: ${mine} vs ${native}`);
  }
}
check('matches the platform implementation', crossCheck, []);

console.log('parsing');
check('plain decimal', parseInBase('255', decimal).value, 255n);
check('negative', parseInBase('-42', decimal).value, -42n);
check('binary literal', parseInBase('0b11111111', binary).value, 255n);
check('hex literal in hex row', parseInBase('0xFF', baseByRadix(16)!).value, 255n);
check('underscore grouping', parseInBase('1111_0000', binary).value, 240n);
check('spaces allowed', parseInBase('1111 0000', binary).value, 240n);
check('prefix is reported', parseInBase('0xFF', decimal).prefixRadix, 16);
check('rejects invalid digit', parseInBase('2', binary).error, 'digit');
check('rejects empty', parseInBase('   ', binary).error, 'empty');
check('rejects letters in decimal', parseInBase('12a', decimal).error, 'digit');
check('Base58 is case sensitive', parseInBase('a', base58).value, 33n);
check('Base32 ignores case', parseInBase('z', base32).value, parseInBase('Z', base32).value);

console.log('rendering');
check('zero is the first alphabet digit', formatInBase(0n, base58), '1');
check('zero in decimal', formatInBase(0n, decimal), '0');
check('Base58 value 57', formatInBase(57n, base58), 'z');
check('Base58 value 58', formatInBase(58n, base58), '21');
check('negative hex', formatInBase(-255n, baseByRadix(16)!), '-FF');
check('Base62 keeps case', formatInBase(61n, base62), 'z');
check('Base32 255', formatInBase(255n, base32), '7Z');

console.log('big integers beyond Number.MAX_SAFE_INTEGER');
const huge = 9007199254740993n;
check('parses exactly', parseInBase('9007199254740993', decimal).value, huge);
check('renders exactly', formatInBase(huge, decimal), '9007199254740993');
check('hex of huge', formatInBase(huge, baseByRadix(16)!), (9007199254740993n).toString(16).toUpperCase());
const astronomicallyLarge = 123456789012345678901234567890n;
check('round trips a 30 digit number', parseInBase(formatInBase(astronomicallyLarge, base62), base62).value, astronomicallyLarge);

console.log('round trip every base');
const roundTrip: string[] = [];
const samples = [0n, 1n, 61n, 255n, 65535n, 123456789n, 9007199254740993n];
for (const base of baseDefinitions) {
  for (const value of samples) {
    const rendered = formatInBase(value, base);
    const parsed = parseInBase(rendered, base).value;
    if (parsed !== value) roundTrip.push(`${base.radix}: ${value} -> ${rendered} -> ${parsed}`);
  }
}
check('every base round trips', roundTrip, []);

console.log('binary padding');
check('default width is plain', formatBinaryPadded(10n, 0), '1010');
check('8 bit padding', formatBinaryPadded(10n, 8), '00001010');
check('16 bit padding', formatBinaryPadded(255n, 16), '0000000011111111');
check('32 bit padding', formatBinaryPadded(1n, 32), '0'.repeat(31) + '1');
check('64 bit padding', formatBinaryPadded(1n, 64).length, 64);
check("negative uses two's complement", formatBinaryPadded(-1n, 8), '11111111');
check('negative -2 in 8 bits', formatBinaryPadded(-2n, 8), '11111110');
check('negative -128 in 8 bits', formatBinaryPadded(-128n, 8), '10000000');
check('widths offered', binaryWidths, [0, 8, 16, 32, 64]);

console.log('grouping and magnitude');
check('nibble grouping', groupBinary('11110000'), '1111 0000');
check('keeps short values', groupBinary('101'), '101');
check('keeps unaligned values', groupBinary('10101'), '10101');
check('groups negative', groupBinary('-11110000'), '-1111 0000');
check('magnitude of 255', describeMagnitude(255n, 'en'), '8 bits · 1 byte');
check('magnitude in chinese', describeMagnitude(255n, 'zh'), '8 位 · 1 字节');
check('magnitude of 0', describeMagnitude(0n, 'zh'), '0 位');

console.log('definition lookup');
check('lookup by radix', baseByRadix(16)?.name.en, 'Hexadecimal');
check('unknown radix', baseByRadix(7), undefined);
const allHaveNotes: BaseDefinition[] = baseDefinitions.filter((base) => !base.note.en || !base.note.zh || !base.name.en || !base.name.zh);
check('every base is documented in both locales', allHaveNotes.length, 0);

console.log(failures === 0 ? '\nAll number base checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
