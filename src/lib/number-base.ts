/**
 * Number base conversion engine.
 *
 * Uses `BigInt` throughout so any precision works, not just 53-bit safe
 * integers. Non-standard radixes follow named alphabets so the digits are
 * unambiguous: Crockford Base32 and Bitcoin Base58 both exclude look-alike
 * characters, and the exact alphabet is surfaced in the interface.
 */

export type NumberBaseLocale = 'en' | 'zh';

export interface Bi {
  en: string;
  zh: string;
}

export interface BaseDefinition {
  radix: number;
  /** Digit characters in value order, most significant first. */
  alphabet: string;
  name: Bi;
  /** Short description of the character set, shown next to the field. */
  note: Bi;
  /** Optional literal prefix accepted on input, e.g. 0b. */
  prefix?: string;
  /** Whether letters may be typed in either case. */
  caseInsensitive: boolean;
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export const baseDefinitions: BaseDefinition[] = [
  {
    radix: 2,
    alphabet: '01',
    name: { en: 'Binary', zh: '二进制' },
    note: { en: 'Digits 0-1', zh: '数字 0-1' },
    prefix: '0b',
    caseInsensitive: true
  },
  {
    radix: 8,
    alphabet: '01234567',
    name: { en: 'Octal', zh: '八进制' },
    note: { en: 'Digits 0-7', zh: '数字 0-7' },
    prefix: '0o',
    caseInsensitive: true
  },
  {
    radix: 10,
    alphabet: '0123456789',
    name: { en: 'Decimal', zh: '十进制' },
    note: { en: 'Digits 0-9', zh: '数字 0-9' },
    caseInsensitive: true
  },
  {
    radix: 16,
    alphabet: '0123456789ABCDEF',
    name: { en: 'Hexadecimal', zh: '十六进制' },
    note: { en: 'Digits 0-9 and letters A-F', zh: '数字 0-9 与字母 A-F' },
    prefix: '0x',
    caseInsensitive: true
  },
  {
    radix: 32,
    alphabet: CROCKFORD,
    name: { en: 'Base32', zh: '32 进制' },
    note: { en: 'Crockford alphabet, letters I, L, O, U excluded', zh: 'Crockford 字符集，不含字母 I、L、O、U' },
    caseInsensitive: true
  },
  {
    radix: 36,
    alphabet: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    name: { en: 'Base36', zh: '36 进制' },
    note: { en: 'Digits 0-9 and letters A-Z', zh: '数字 0-9 与字母 A-Z' },
    caseInsensitive: true
  },
  {
    radix: 58,
    alphabet: BASE58,
    name: { en: 'Base58', zh: '58 进制' },
    note: { en: 'Bitcoin alphabet, characters 0, O, I, l excluded', zh: '比特币字符集，不含字符 0、O、I、l' },
    caseInsensitive: false
  },
  {
    radix: 62,
    alphabet: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
    name: { en: 'Base62', zh: '62 进制' },
    note: { en: 'Digits, then uppercase, then lowercase', zh: '数字、大写字母、小写字母依次排列' },
    caseInsensitive: false
  }
];

export const baseByRadix = (radix: number): BaseDefinition | undefined =>
  baseDefinitions.find((base) => base.radix === radix);

/** Binary widths offered by the zero-padding control. */
export const binaryWidths = [0, 8, 16, 32, 64];

export type ParseFailure = 'empty' | 'digit' | 'prefix';

export interface ParseResult {
  value?: bigint;
  error?: ParseFailure;
  /** Radix implied by a literal prefix, when the input carried one. */
  prefixRadix?: number;
}

/**
 * Parses digits in the given base. Accepts an optional sign, `_`/space grouping,
 * and a `0b` / `0o` / `0x` prefix (which is reported back so the caller can point
 * the value at the right row).
 */
export const parseInBase = (input: string, base: BaseDefinition): ParseResult => {
  const cleaned = input.trim().replace(/[\s_]/g, '');
  if (cleaned === '') return { error: 'empty' };
  const negative = cleaned.startsWith('-');
  let digits = negative ? cleaned.slice(1) : cleaned;
  let prefixRadix: number | undefined;
  const lowered = digits.toLowerCase();
  for (const candidate of baseDefinitions) {
    if (!candidate.prefix) continue;
    if (lowered.startsWith(candidate.prefix)) {
      // Only treat it as a prefix when the remaining digits are valid for that base.
      const rest = digits.slice(candidate.prefix.length);
      if (rest !== '' && [...rest.toUpperCase()].every((char) => candidate.alphabet.includes(char))) {
        digits = rest;
        prefixRadix = candidate.radix;
        break;
      }
    }
  }
  if (digits === '') return { error: 'empty', prefixRadix };
  const alphabet = base.caseInsensitive ? base.alphabet.toUpperCase() : base.alphabet;
  const source = base.caseInsensitive ? digits.toUpperCase() : digits;
  const size = BigInt(base.radix);
  let value = 0n;
  for (const char of source) {
    const index = alphabet.indexOf(char);
    if (index < 0) return { error: 'digit', prefixRadix };
    value = value * size + BigInt(index);
  }
  return { value: negative ? -value : value, prefixRadix };
};

/** Renders a value in the given base, negative values with a leading minus. */
export const formatInBase = (value: bigint, base: BaseDefinition): string => {
  // Zero is the first digit of the alphabet, which is not always "0": Base58
  // starts at "1" because it excludes the look-alike character.
  if (value === 0n) return base.alphabet[0];
  const negative = value < 0n;
  const size = BigInt(base.radix);
  let remaining = negative ? -value : value;
  let output = '';
  while (remaining > 0n) {
    output = base.alphabet[Number(remaining % size)] + output;
    remaining /= size;
  }
  return negative ? `-${output}` : output;
};

/**
 * Zero-padded binary. Width 0 returns the plain representation; wider widths
 * show the two's complement form, which is how the value sits in a register.
 */
export const formatBinaryPadded = (value: bigint, width: number): string => {
  if (width <= 0) return formatInBase(value, baseByRadix(2)!);
  const unsigned = BigInt.asUintN(width, value);
  return unsigned.toString(2).padStart(width, '0');
};

/**
 * Renders the same digits grouped in 4-bit nibbles, e.g. `1111 0000`.
 * Returns the input unchanged when it is not binary-length divisible.
 */
export const groupBinary = (digits: string): string => {
  const sign = digits.startsWith('-') ? '-' : '';
  const body = sign ? digits.slice(1) : digits;
  if (body.length <= 4 || body.length % 4 !== 0) return digits;
  return sign + (body.match(/.{4}/g) ?? []).join(' ');
};

/** Human readable magnitude hint, e.g. "8 bits · 1 byte". */
export const describeMagnitude = (value: bigint, locale: NumberBaseLocale): string => {
  const magnitude = value < 0n ? -value : value;
  if (magnitude === 0n) return locale === 'zh' ? '0 位' : '0 bits';
  const bits = magnitude.toString(2).length;
  const bytes = Math.ceil(bits / 8);
  return locale === 'zh'
    ? `${bits} 位 · ${bytes} 字节`
    : `${bits} ${bits === 1 ? 'bit' : 'bits'} · ${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
};
