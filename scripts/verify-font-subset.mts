import {
  FORMAT_LABEL,
  buildCssSnippet,
  charsForSubset,
  crc32,
  describeChars,
  detectFormat,
  familyFromFilename,
  makeZip,
  normalizeChars,
  savedPercent,
  type FontFormat
} from '../src/lib/font-squeeze.ts';

/**
 * Guards the pure half of the font-subset workspace.
 *
 * The WASM engine itself is exercised in the browser (the bundled FontAwesome
 * sample is subset to 48 icon code points and the result is downloaded), so this
 * file covers the deterministic rules that are easy to get subtly wrong:
 *
 * - file-header sniffing, including the three different sfnt signatures;
 * - dropping whitespace from the user character list while still asking harfbuzz
 *   for the space glyph — without U+0020 the subset font renders spaces with the
 *   fallback font's metrics;
 * - the `@font-face` snippet and the STORE-mode zip container.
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

const close = (label: string, actual: number, expected: number, tolerance = 1e-6) => {
  if (Math.abs(actual - expected) <= tolerance) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ~${expected}\n       actual   ${actual}`);
  }
};

const section = (title: string) => console.log(`\n${title}`);

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

section('format sniffing');
const expectFormat = (label: string, bytes: Uint8Array, expected: FontFormat | null) =>
  check(label, detectFormat(bytes), expected);

expectFormat('a TrueType sfnt', bytesOf('true'), 'sfnt');
expectFormat('an OpenType/CFF sfnt', bytesOf('OTTO'), 'sfnt');
expectFormat('a 0x00010000 sfnt', new Uint8Array([0x00, 0x01, 0x00, 0x00]), 'sfnt');
expectFormat('a woff container', bytesOf('wOFF'), 'woff');
expectFormat('a woff2 container', bytesOf('wOF2'), 'woff2');
expectFormat('an empty file', new Uint8Array(), null);
expectFormat('a three-byte file', bytesOf('tru'), null);
expectFormat('unrelated bytes', bytesOf('PNG!'), null);
check('format labels stay human readable', FORMAT_LABEL, { sfnt: 'ttf/otf', woff: 'woff', woff2: 'woff2' });

section('character normalisation');
check('duplicates collapse', normalizeChars('你好你好'), '你好');
check('regular spaces are dropped', normalizeChars('a b c'), 'abc');
check('tabs and newlines are dropped', normalizeChars('a\tb\nc\r\nd'), 'abcd');
check('control characters are dropped', normalizeChars('a\u0000b\u007fc'), 'abc');
check('the ideographic space is dropped', normalizeChars('你\u3000好'), '你好');
check('punctuation survives', normalizeChars('你好，世界！'), '你好，世界！');
check('astral characters count as one', normalizeChars('😀😀😁'), '😀😁');
check('the first occurrence keeps its original order', normalizeChars('baab'), 'ba');
check('an empty string stays empty', normalizeChars(''), '');

section('character statistics');
const stats = describeChars('你好abc，');
check('total', stats.total, 6);
check('CJK', stats.cjk, 2);
check('latin letters and digits', stats.latin, 3);
check('punctuation', stats.punct, 1);
check('an empty set has no counts', describeChars(''), { total: 0, cjk: 0, latin: 0, punct: 0 });
check('digits count as latin', describeChars('123').latin, 3);
check('emoji counts as punctuation-like', describeChars('😀').punct, 1);
check('extension-A ideographs are not counted as CJK', describeChars('\u3400').cjk, 0);

section('the subset character set');
check('the space glyph is added', charsForSubset('你好'), '你好 ');
check('the space is present exactly once', charsForSubset('a b').split(' ').length, 2);
check('an empty list still asks for a space', charsForSubset(''), ' ');
check('user order is preserved', charsForSubset('ba'), 'ba ');
check('duplicates are removed', charsForSubset('aa'), 'a ');

section('family names from filenames');
check('hyphens become spaces', familyFromFilename('SourceHanSans-Regular.otf'), 'SourceHanSans Regular');
check('underscores become spaces', familyFromFilename('思源黑体_Regular.ttf'), '思源黑体 Regular');
check('parentheses are stripped', familyFromFilename('My Font (Bold).woff2'), 'My Font Bold');
check('a bare extension falls back', familyFromFilename('.ttf'), 'MyFont');
check('punctuation-only names fall back', familyFromFilename('___'), 'MyFont');
check('a name without an extension survives', familyFromFilename('Noto Sans SC'), 'Noto Sans SC');

section('saved percentage');
close('a normal reduction', savedPercent(1000, 100), 90);
close('no reduction', savedPercent(1000, 1000), 0);
close('growth is clamped to zero', savedPercent(1000, 1200), 0);
close('an empty original is zero', savedPercent(0, 0), 0);
close('a negative output is zero', savedPercent(1000, -1), 0);
close('half the size', savedPercent(200, 100), 50);

section('@font-face snippet');
check(
  'woff2 first, then ttf',
  buildCssSnippet('Noto Sans SC', 'Noto-Sans-SC', ['woff2', 'ttf']),
  [
    '@font-face {',
    "  font-family: 'Noto Sans SC';",
    '  src:',
    "    url('./Noto-Sans-SC-subset.woff2') format('woff2'),",
    "    url('./Noto-Sans-SC-subset.ttf') format('truetype');",
    '  font-display: swap;',
    '}'
  ].join('\n')
);
check(
  'a single format has no trailing comma',
  buildCssSnippet('MyFont', 'base', ['woff2']),
  ["@font-face {", "  font-family: 'MyFont';", '  src:', "    url('./base-subset.woff2') format('woff2');", '  font-display: swap;', '}'].join('\n')
);
check(
  'the output order is normalised so woff2 leads',
  buildCssSnippet('MyFont', 'base', ['ttf', 'woff2']).split('\n').slice(3, 5),
  ["    url('./base-subset.woff2') format('woff2'),", "    url('./base-subset.ttf') format('truetype');"]
);
check('no formats means no snippet', buildCssSnippet('MyFont', 'base', []), '');

section('CRC32');
check('the standard check value', crc32(bytesOf('123456789')), 0xcbf43926);
check('empty input is zero', crc32(new Uint8Array()), 0);
check('a single byte', crc32(new Uint8Array([0x00])), 0xd202ef8d);

section('STORE-mode zip');
const oneEntry = makeZip([{ name: 'a.woff2', data: new Uint8Array([1, 2, 3, 4]) }]);
const oneView = new DataView(oneEntry.buffer, oneEntry.byteOffset, oneEntry.byteLength);
check('the local header signature', oneView.getUint32(0, true), 0x04034b50);
check('the UTF-8 name flag', oneView.getUint16(6, true), 0x0800);
check('the stored size', oneView.getUint32(18, true), 4);
check('the uncompressed size', oneView.getUint32(22, true), 4);
check('the CRC is the data CRC', oneView.getUint32(14, true), crc32(new Uint8Array([1, 2, 3, 4])));
check('the filename at offset 30', new TextDecoder().decode(oneEntry.subarray(30, 37)), 'a.woff2');
const eocdOffset = oneEntry.length - 22;
check('the EOCD signature', oneView.getUint32(eocdOffset, true), 0x06054b50);
check('one entry in the EOCD', oneView.getUint16(eocdOffset + 8, true), 1);
check('the central directory starts at the EOCD offset', oneView.getUint32(eocdOffset + 16, true), 30 + 7 + 4);
check(
  'two entries are counted',
  (() => {
    const zip = makeZip([
      { name: 'a.woff2', data: new Uint8Array([1]) },
      { name: 'b.ttf', data: new Uint8Array([2, 3]) }
    ]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    return view.getUint16(zip.length - 22 + 10, true);
  })(),
  2
);
check('an empty archive is just an EOCD', makeZip([]).length, 22);
check(
  'an empty archive has zero entries',
  (() => {
    const zip = makeZip([]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    return view.getUint16(8, true);
  })(),
  0
);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
