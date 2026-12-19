/**
 * Per-character encoding facts.
 *
 * Free of the DOM so the byte-level details can be verified with plain Node
 * (see `scripts/verify-char-info.mts`). Iteration is by code point, not by UTF-16
 * unit, so an emoji is one row rather than two broken halves.
 */

export interface CharInfo {
  /** The character itself, or a visible stand-in for whitespace/controls. */
  display: string;
  /** Raw character, used for the named-entity lookup. */
  character: string;
  codePoint: number;
  /** `U+597D`, padded to at least four digits. */
  codePointLabel: string;
  decimal: string;
  /** Lowercase hex bytes, space separated. */
  utf8: string;
  /** UTF-16 code units as hex, space separated (two units for astral planes). */
  utf16: string;
  byteLength: number;
  /** Numeric entity, always available. */
  numericEntity: string;
  /** Named entity such as `&amp;`, when one exists. */
  namedEntity: string | null;
  url: string;
  /** True when the code point is outside the BMP and needs a surrogate pair. */
  astral: boolean;
}

/** Named entities worth showing. Far from exhaustive, but covers what people look up. */
export const NAMED_ENTITIES: Record<number, string> = {
  0x09: '&Tab;',
  0x0a: '&NewLine;',
  0x20: '&nbsp;',
  0x21: '&excl;',
  0x22: '&quot;',
  0x26: '&amp;',
  0x27: '&apos;',
  0x28: '&lpar;',
  0x29: '&rpar;',
  0x2a: '&ast;',
  0x2b: '&plus;',
  0x2c: '&comma;',
  0x2d: '&hyphen;',
  0x2e: '&period;',
  0x2f: '&sol;',
  0x3a: '&colon;',
  0x3b: '&semi;',
  0x3c: '&lt;',
  0x3d: '&equals;',
  0x3e: '&gt;',
  0x3f: '&quest;',
  0x40: '&commat;',
  0x5b: '&lsqb;',
  0x5c: '&bsol;',
  0x5d: '&rsqb;',
  0x5e: '&Hat;',
  0x5f: '&lowbar;',
  0x60: '&grave;',
  0x7b: '&lcub;',
  0x7c: '&verbar;',
  0x7d: '&rcub;',
  0x7e: '&tilde;',
  0xa0: '&nbsp;',
  0xa9: '&copy;',
  0xae: '&reg;',
  0xb0: '&deg;',
  0xb1: '&plusmn;',
  0xb5: '&micro;',
  0xb6: '&para;',
  0xb7: '&middot;',
  0xd7: '&times;',
  0xf7: '&divide;',
  0x2013: '&ndash;',
  0x2014: '&mdash;',
  0x2018: '&lsquo;',
  0x2019: '&rsquo;',
  0x201c: '&ldquo;',
  0x201d: '&rdquo;',
  0x2022: '&bull;',
  0x2026: '&hellip;',
  0x20ac: '&euro;',
  0x2122: '&trade;',
  0x2190: '&larr;',
  0x2192: '&rarr;',
  0x2194: '&harr;',
  0x2260: '&ne;',
  0x2264: '&le;',
  0x2265: '&ge;',
  0x2605: '&starf;',
  0x2713: '&check;',
  0x2717: '&cross;'
};

const WHITESPACE_LABELS: Record<number, string> = {
  0x09: '⇥',
  0x0a: '⏎',
  0x0d: '␍',
  0x20: '␠',
  0xa0: '␣'
};

const CONTROL_LABELS: Record<number, string> = {
  0x00: '␀',
  0x07: '␇',
  0x08: '⌫',
  0x0b: '␋',
  0x0c: '␌',
  0x1b: '␛',
  0x7f: '␡'
};

/** A printable stand-in so a space or newline row is not blank. */
export const displayFor = (character: string, codePoint: number): string => {
  if (WHITESPACE_LABELS[codePoint]) return WHITESPACE_LABELS[codePoint];
  if (CONTROL_LABELS[codePoint]) return CONTROL_LABELS[codePoint];
  // Other C0/C1 controls have no glyph of their own.
  if (codePoint < 0x20 || (codePoint >= 0x7f && codePoint <= 0x9f)) return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
  return character;
};

export const hex = (value: number, width: number): string => value.toString(16).toLowerCase().padStart(width, '0');

export const describeChar = (character: string): CharInfo => {
  const codePoint = character.codePointAt(0) ?? 0;
  const bytes = new TextEncoder().encode(character);
  const utf8 = Array.from(bytes, (byte) => hex(byte, 2)).join(' ');
  const utf16 = Array.from({ length: character.length }, (_, index) => hex(character.charCodeAt(index), 4)).join(' ');
  return {
    display: displayFor(character, codePoint),
    character,
    codePoint,
    codePointLabel: `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`,
    decimal: String(codePoint),
    utf8,
    utf16,
    byteLength: bytes.length,
    numericEntity: `&#${codePoint};`,
    namedEntity: NAMED_ENTITIES[codePoint] ?? null,
    url: encodeURIComponent(character),
    astral: codePoint > 0xffff
  };
};

/** Splits by code point, so astral characters stay whole. */
export const describeText = (text: string, limit = 200): CharInfo[] =>
  Array.from(text).slice(0, limit).map(describeChar);

export interface TextSummary {
  characters: number;
  utf8Bytes: number;
  utf16Units: number;
  astralCount: number;
}

export const summarise = (infos: CharInfo[]): TextSummary => ({
  characters: infos.length,
  utf8Bytes: infos.reduce((total, info) => total + info.byteLength, 0),
  utf16Units: infos.reduce((total, info) => total + info.character.length, 0),
  astralCount: infos.filter((info) => info.astral).length
});

/** Tab-separated rows, ready to paste into a spreadsheet. */
export const toTsv = (infos: CharInfo[]): string =>
  infos
    .map((info) => [info.display, info.codePointLabel, info.decimal, info.utf8, info.utf16, info.namedEntity ?? info.numericEntity, info.url].join('\t'))
    .join('\n');
