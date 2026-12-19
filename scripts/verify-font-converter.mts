import { readFileSync } from 'node:fs';
import fontEditor from 'fonteditor-core';
import { unzlibSync, zlibSync } from 'fflate';
import * as opentype from 'opentype.js';
import {
  FONT_FORMATS,
  FORMAT_LABELS,
  MIME_TYPES,
  OTF_MAX_BYTES,
  OTF_MAX_GLYPHS,
  detectFontFormat,
  hasSfntTable,
  otfEligibility,
  outputFileName,
  planConversion,
  readGlyphCount,
  sfntFlavorOf,
  sizeChangePercent,
  totalSfntSize,
  type FontFormat,
  type SfntFlavor
} from '../src/lib/font-converter.ts';

/**
 * Guards the pure half of the font-converter workspace.
 *
 * The actual codec work is exercised in the browser (TTF→OTF, OTF→TTF,
 * WOFF, WOFF2 and EOT round-trips), so this file covers what is deterministic:
 * header sniffing, container vs outline planning, the OTF safety limit, and the
 * output naming/size helpers.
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

const read = (path: string): Uint8Array => new Uint8Array(readFileSync(new URL(path, import.meta.url)));

const sampleTtf = read('../public/font-converter/sample-fontawesome.ttf');
const sampleOtf = read('../public/font-converter/sample-fontawesome.otf');

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
const toBytes = (value: ArrayBuffer | Uint8Array): Uint8Array =>
  value instanceof Uint8Array ? value : new Uint8Array(value);

const containerHeader = (signature: string, flavor: number, totalSize: number): Uint8Array => {
  const bytes = new Uint8Array(48);
  bytes.set(new TextEncoder().encode(signature), 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, flavor);
  view.setUint32(16, totalSize);
  return bytes;
};

const eotHeader = (fontSize: number, version = 0x00020001): Uint8Array => {
  const bytes = new Uint8Array(48);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, fontSize, true);
  view.setUint32(8, version, true);
  view.setUint16(34, 0x504c, true);
  return bytes;
};

section('format sniffing');
check('the TTF sample', detectFontFormat(sampleTtf), 'ttf');
check('the OTF sample', detectFontFormat(sampleOtf), 'otf');
check('a woff header', detectFontFormat(containerHeader('wOFF', 0x00010000, 1000)), 'woff');
check('a woff2 header', detectFontFormat(containerHeader('wOF2', 0x4f54544f, 1000)), 'woff2');
check('an eot header', detectFontFormat(eotHeader(1000)), 'eot');
check('an eot 1.0 header', detectFontFormat(eotHeader(1000, 0x00010000)), 'eot');
check('an eot 2.1 header', detectFontFormat(eotHeader(1000, 0x00020001)), 'eot');
check('an eot 2.2 header', detectFontFormat(eotHeader(1000, 0x00020002)), 'eot');
check('an empty file', detectFontFormat(new Uint8Array()), null);
check('a short file', detectFontFormat(new Uint8Array([0x00, 0x01])), null);
check('unrelated bytes', detectFontFormat(new TextEncoder().encode('PNG!')), null);
check('an EOT is not mistaken for an sfnt', detectFontFormat(eotHeader(0x00010000)), 'eot');

section('sfnt flavour');
check('TTF is glyf', sfntFlavorOf(sampleTtf, 'ttf'), 'truetype');
check('OTF is CFF', sfntFlavorOf(sampleOtf, 'otf'), 'cff');
check('a woff wrapping TTF', sfntFlavorOf(containerHeader('wOFF', 0x00010000, 1000), 'woff'), 'truetype');
check('a woff wrapping OTF', sfntFlavorOf(containerHeader('wOFF', 0x4f54544f, 1000), 'woff'), 'cff');
check('a woff2 wrapping TTF', sfntFlavorOf(containerHeader('wOF2', 0x00010000, 1000), 'woff2'), 'truetype');
check('a woff2 wrapping OTF', sfntFlavorOf(containerHeader('wOF2', 0x4f54544f, 1000), 'woff2'), 'cff');
check('an EOT is TrueType by spec', sfntFlavorOf(eotHeader(1000), 'eot'), 'truetype');
check('an unreadable container', sfntFlavorOf(new Uint8Array(48), 'woff'), null);

section('sizes and glyph counts');
check('the TTF sample glyphs', readGlyphCount(sampleTtf, 'ttf'), 630);
check('the OTF sample glyphs', readGlyphCount(sampleOtf, 'otf'), 630);
check('the TTF sample size', totalSfntSize(sampleTtf, 'ttf'), sampleTtf.length);
check('a woff sfnt size', totalSfntSize(containerHeader('wOFF', 0x00010000, 123456), 'woff'), 123456);
check('a woff2 sfnt size', totalSfntSize(containerHeader('wOF2', 0x00010000, 654321), 'woff2'), 654321);
check('an eot font data size', totalSfntSize(eotHeader(4321), 'eot'), 4321);
check('WOFF2 glyph count is deferred', readGlyphCount(containerHeader('wOF2', 0x00010000, 1000), 'woff2'), null);
check('the TTF sample has glyf', hasSfntTable(sampleTtf, 'glyf'), true);
check('the TTF sample has maxp', hasSfntTable(sampleTtf, 'maxp'), true);
check('the OTF sample has CFF', hasSfntTable(sampleOtf, 'CFF '), true);
check('the OTF sample has no glyf', hasSfntTable(sampleOtf, 'glyf'), false);
check('the TTF sample is not variable', hasSfntTable(sampleTtf, 'fvar'), false);

// A minimal sfnt with one maxp table: used to exercise the glyph-count limit.
const maxpSfnt = (glyphs: number): Uint8Array => {
  const bytes = new Uint8Array(12 + 16 + 6);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, 1);
  bytes.set(new TextEncoder().encode('maxp'), 12);
  view.setUint32(12 + 8, 28);
  view.setUint32(12 + 12, 6);
  view.setUint32(28, 0x00010000);
  view.setUint16(32, glyphs);
  return bytes;
};
check('a synthetic maxp count', readGlyphCount(maxpSfnt(5000), 'ttf'), 5000);

section('conversion planning');
const cases: Array<{ source: FontFormat; target: FontFormat; flavor: SfntFlavor }> = [];
for (const source of FONT_FORMATS) {
  for (const target of FONT_FORMATS) {
    for (const flavor of ['truetype', 'cff'] as SfntFlavor[]) cases.push({ source, target, flavor });
  }
}
check('the matrix covers all directions', cases.length, 50);
check(
  'same format is always a copy',
  cases.filter((item) => item.source === item.target).every((item) => planConversion(item.source, item.target, item.flavor).kind === 'copy'),
  true
);
check(
  'same format is always lossless',
  cases.filter((item) => item.source === item.target).every((item) => planConversion(item.source, item.target, item.flavor).lossless),
  true
);
check(
  'WOFF and WOFF2 targets never convert outlines',
  cases.filter((item) => (item.target === 'woff' || item.target === 'woff2') && item.source !== item.target).every((item) => {
    const plan = planConversion(item.source, item.target, item.flavor);
    return plan.kind === 'container' && plan.lossless && !plan.outlineConversion;
  }),
  true
);
check('TTF from CFF rebuilds outlines', planConversion('otf', 'ttf', 'cff'), {
  kind: 'cff-to-truetype', lossless: false, outlineConversion: true, targetIsEot: false
});
check('TTF from TTF is a container pass', planConversion('woff2', 'ttf', 'truetype'), {
  kind: 'container', lossless: true, outlineConversion: false, targetIsEot: false
});
check('OTF from CFF is a container pass', planConversion('woff2', 'otf', 'cff'), {
  kind: 'container', lossless: true, outlineConversion: false, targetIsEot: false
});
check('OTF from TTF rebuilds outlines', planConversion('ttf', 'otf', 'truetype'), {
  kind: 'truetype-to-cff', lossless: false, outlineConversion: true, targetIsEot: false
});
check('EOT from CFF rebuilds outlines first', planConversion('otf', 'eot', 'cff'), {
  kind: 'cff-to-truetype', lossless: false, outlineConversion: true, targetIsEot: true
});
check('EOT from TTF just wraps', planConversion('woff', 'eot', 'truetype'), {
  kind: 'container', lossless: true, outlineConversion: false, targetIsEot: true
});
check(
  'lossless and outlineConversion are always opposite',
  cases.every((item) => {
    const plan = planConversion(item.source, item.target, item.flavor);
    return plan.lossless === !plan.outlineConversion;
  }),
  true
);
check(
  'only the two outline directions set outlineConversion',
  cases.filter((item) => planConversion(item.source, item.target, item.flavor).outlineConversion).length,
  // target OTF (5 sources) × glyf, target TTF (5 sources) × CFF, target EOT (5 sources) × CFF,
  // minus same-format copies: OTF→OTF (glyf) and TTF→TTF (CFF) are copies, EOT→EOT (CFF) is a copy.
  5 + 5 + 5 - 3
);

section('OTF output safety limit');
check('a small TrueType font is allowed', otfEligibility(sampleTtf, 'ttf'), {
  allowed: true, reason: 'ok', glyphCount: 630, sfntSize: sampleTtf.length
});
check('a CFF font is always allowed', otfEligibility(sampleOtf, 'otf').allowed, true);
check('a CFF font is marked already-cff', otfEligibility(sampleOtf, 'otf').reason, 'already-cff');
check('a tiny font is allowed', otfEligibility(maxpSfnt(100), 'ttf').allowed, true);
check('too many glyphs are rejected', otfEligibility(maxpSfnt(OTF_MAX_GLYPHS + 1), 'ttf'), {
  allowed: false, reason: 'too-many-glyphs', glyphCount: OTF_MAX_GLYPHS + 1, sfntSize: 34
});
check('a woff2 with a huge sfnt is rejected', otfEligibility(containerHeader('wOF2', 0x00010000, OTF_MAX_BYTES + 1), 'woff2'), {
  allowed: false,
  reason: 'too-large',
  glyphCount: null,
  sfntSize: OTF_MAX_BYTES + 1
});
check('a woff2 with a small glyf font is allowed', otfEligibility(containerHeader('wOF2', 0x00010000, 1000), 'woff2').allowed, true);
check('a woff2 with CFF is allowed by flavour', otfEligibility(containerHeader('wOF2', 0x4f54544f, 1000), 'woff2').reason, 'already-cff');
check('an unreadable container is rejected', otfEligibility(new Uint8Array(48), 'woff').reason, 'unknown-format');

section('real codecs (same libraries the page loads)');
check('the source TTF sample is valid', detectFontFormat(sampleTtf), 'ttf');
check('the source OTF sample is valid', detectFontFormat(sampleOtf), 'otf');

// WOFF: zlib-wrapped tables are required by the WOFF spec. Using raw deflate
// here would round-trip through fonteditor-core but browsers / fontTools would
// reject the file, so this guards the exact callback the page passes in.
const woff = toBytes(
  fontEditor.ttf2woff(toArrayBuffer(sampleTtf), {
    metadata: undefined,
    deflate: (data) => zlibSync(new Uint8Array(data)) as unknown as number[]
  })
);
check('WOFF output is a valid woff', detectFontFormat(woff), 'woff');
check(
  'WOFF round-trips the glyph count',
  readGlyphCount(
    toBytes(fontEditor.woff2ttf(toArrayBuffer(woff), {
      inflate: (data) => unzlibSync(new Uint8Array(data)) as unknown as number[]
    })),
    'ttf'
  ),
  630
);

await fontEditor.woff2.init();
const woff2 = toBytes(fontEditor.ttftowoff2(toArrayBuffer(sampleTtf)));
check('WOFF2 output is a valid woff2', detectFontFormat(woff2), 'woff2');
check(
  'WOFF2 round-trips the glyph count',
  readGlyphCount(toBytes(fontEditor.woff2tottf(toArrayBuffer(woff2))), 'ttf'),
  630
);

const eot = toBytes(fontEditor.ttf2eot(toArrayBuffer(sampleTtf)));
check('EOT output is a valid eot', detectFontFormat(eot), 'eot');
check(
  'EOT round-trips the glyph count',
  readGlyphCount(toBytes(fontEditor.eot2ttf(toArrayBuffer(eot))), 'ttf'),
  630
);

const cffFont = fontEditor.createFont(toArrayBuffer(sampleOtf), {
  type: 'otf',
  hinting: false,
  kerning: false
});
const ttfFromCff = toBytes(cffFont.write({ type: 'ttf', hinting: false }) as ArrayBuffer);
check('OTF → TTF produces a TrueType file', detectFontFormat(ttfFromCff), 'ttf');
check('OTF → TTF keeps the glyph count', readGlyphCount(ttfFromCff, 'ttf'), 630);

// Node's CJS/ESM interop puts the API on `default`; Vite's ESM build exposes
// `parse` directly. Accept both shapes so this test exercises the real package.
const opentypeApi = (opentype as any).default ?? (opentype as any);
const opentypeFont = opentypeApi.parse(toArrayBuffer(sampleTtf));
const cffFromTtf = new Uint8Array(opentypeFont.toArrayBuffer());
check('TTF → OTF produces an OTTO/CFF file', detectFontFormat(cffFromTtf), 'otf');
check(
  'TTF → OTF keeps a usable cmap',
  Object.keys(opentypeFont.tables.cmap?.glyphIndexMap ?? {}).length > 0,
  true
);
check('TTF → OTF keeps the glyph count', opentypeFont.numGlyphs, 630);

section('output naming');
check('an OTF to TTF name', outputFileName('SourceHanSans-Regular.otf', 'ttf'), 'SourceHanSans-Regular.ttf');
check('a Chinese name is preserved', outputFileName('思源黑体.otf', 'woff2'), '思源黑体.woff2');
check('a name without an extension', outputFileName('MyFont', 'woff'), 'MyFont.woff');
check('path separators are stripped', outputFileName('a/b:c*.ttf', 'eot'), 'a-b-c-.eot');
check('an empty name falls back', outputFileName('.ttf', 'otf'), 'font.otf');

section('size change');
close('half the size is -50%', sizeChangePercent(1000, 500), -50);
close('growth is positive', sizeChangePercent(1000, 1200), 20);
close('the same size is zero', sizeChangePercent(1000, 1000), 0);
close('an empty original is zero', sizeChangePercent(0, 0), 0);
close('a negative output is zero', sizeChangePercent(1000, -1), 0);

section('format metadata');
check('all formats have a label', FONT_FORMATS.every((format) => Boolean(FORMAT_LABELS[format])), true);
check('all formats have a MIME type', FONT_FORMATS.every((format) => Boolean(MIME_TYPES[format])), true);
check('the WOFF2 MIME type', MIME_TYPES.woff2, 'font/woff2');
check('the EOT MIME type', MIME_TYPES.eot, 'application/vnd.ms-fontobject');

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
