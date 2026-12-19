import {
  DEFAULT_FONT_ID,
  DEFAULT_PRESET_ID,
  LIMITS,
  canvasPresets,
  clamp,
  exceedsCanvasLimit,
  exportSize,
  extensionFor,
  filenameFor,
  findFont,
  fontGroups,
  fontShorthand,
  glyphLayout,
  glyphs,
  gradientEndpoints,
  layoutText,
  legacyFontMap,
  mimeFor,
  needsOpaqueBackground,
  normaliseHex,
  normalizeSpec,
  presetById,
  safeFilename,
  splitLines,
  textImageFonts,
  type TextImageSpec
} from '../src/lib/text-image.ts';

/**
 * Guards the text-to-image geometry.
 *
 * The whole point of keeping the maths in a pure module is that the canvas
 * cannot be asserted from Node — but line positions, gradient endpoints and
 * clamping can be, and those are where a silently wrong export comes from. The
 * per-glyph widths are injected, so a fake metric (full width for CJK, half
 * width for Latin) pins the layout to hand-computed numbers.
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

/** CJK and fullwidth forms are one em wide, everything else half an em. */
const WIDE = /[\u2e80-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]/;
const metricFor = (fontSize: number) => (glyph: string) => (WIDE.test(glyph) ? fontSize : fontSize * 0.5);

const specOf = (input: Partial<TextImageSpec> = {}): TextImageSpec =>
  normalizeSpec({ fontSize: 100, lineHeight: 1.2, padding: 50, canvasMode: 'auto', text: '你好\nabc', ...input });

section('line splitting');
check('CRLF normalised', splitLines('a\r\nb'), ['a', 'b']);
check('lone CR normalised', splitLines('a\rb'), ['a', 'b']);
check('trailing newline keeps an empty line', splitLines('a\n'), ['a', '']);
check('empty text is one empty line', splitLines(''), ['']);
check('three lines', splitLines('一\n二\n三'), ['一', '二', '三']);

section('glyph splitting');
check('surrogate pair counts once', glyphs('a🎉b').length, 3);
check('emoji is the middle glyph', glyphs('a🎉b')[1], '🎉');
check('BMP check mark splits normally', glyphs('✅x').length, 2);

section('clamp');
check('above max', clamp(999, 0, 10), 10);
check('below min', clamp(-5, 0, 10), 0);
check('NaN falls back to min', clamp(Number.NaN, 3, 10), 3);
check('infinity falls back to min', clamp(Number.POSITIVE_INFINITY, 3, 10), 3);

section('colour normalisation');
check('expands bare hex', normaliseHex('fff', '#000000'), '#fff');
check('lowercases', normaliseHex('#AABBCC', '#000000'), '#aabbcc');
check('keeps alpha hex', normaliseHex('#11223344', '#000000'), '#11223344');
check('keeps transparent', normaliseHex('transparent', '#000000'), 'transparent');
check('rejects a named colour', normaliseHex('red', '#000000'), '#000000');
check('rejects junk', normaliseHex('not a colour', '#abcdef'), '#abcdef');
check('trims whitespace', normaliseHex('  #FFF  ', '#000000'), '#fff');

section('filenames');
check('strips separators', safeFilename('a/b:c*?'), 'a-b-c--');
check('collapses spaces', safeFilename('a   b'), 'a b');
check('strips leading and trailing dots', safeFilename('...abc...'), 'abc');
check('blank falls back', safeFilename('   '), 'text-image');
check('keeps CJK', safeFilename('字图'), '字图');
check('jpeg uses the jpg extension', filenameFor({ filename: '字图', format: 'jpeg' }), '字图.jpg');
check('png keeps its extension', filenameFor({ filename: '字图', format: 'png' }), '字图.png');
check('webp extension', extensionFor('webp'), 'webp');
check('jpeg mime', mimeFor('jpeg'), 'image/jpeg');
check('jpeg needs an opaque background', needsOpaqueBackground('jpeg'), true);
check('png keeps transparency', needsOpaqueBackground('png'), false);

section('glyph layout (fontSize 10, letterSpacing 0)');
check('three glyphs', glyphLayout('abc', () => 10, 0), { offsets: [0, 10, 20], width: 30 });
check('empty line has no advance', glyphLayout('', () => 10, 0), { offsets: [], width: 0 });
check('single glyph ignores spacing', glyphLayout('a', () => 10, 5), { offsets: [0], width: 10 });

section('glyph layout (fontSize 10, letterSpacing 5)');
// 0 -> 10 + 5 -> 15 -> 25 + 5 -> 30, then the last glyph adds 10 with no trailing gap.
check('two gaps between three glyphs', glyphLayout('abc', () => 10, 5), { offsets: [0, 15, 30], width: 40 });
check('negative spacing tightens', glyphLayout('abc', () => 10, -2), { offsets: [0, 8, 16], width: 26 });

section('gradient endpoints on a 100 x 100 box');
check('0deg runs bottom to top', gradientEndpoints(100, 100, 0), { x0: 50, y0: 100, x1: 50, y1: 0 });
check('90deg runs left to right', gradientEndpoints(100, 100, 90), { x0: 0, y0: 50, x1: 100, y1: 50 });
check('180deg runs top to bottom', gradientEndpoints(100, 100, 180), { x0: 50, y0: 0, x1: 50, y1: 100 });
check('45deg runs corner to corner', gradientEndpoints(100, 100, 45), { x0: 0, y0: 100, x1: 100, y1: 0 });
check('270deg runs right to left', gradientEndpoints(100, 100, 270), { x0: 100, y0: 50, x1: 0, y1: 50 });
check('non-square box projects on the long edge', gradientEndpoints(100, 40, 90), { x0: 0, y0: 20, x1: 100, y1: 20 });
check('zero box collapses', gradientEndpoints(0, 0, 135), { x0: 0, y0: 0, x1: 0, y1: 0 });

section('auto canvas layout');
// Lines: 你好 = 200 wide, abc = 150 wide. Content 200 x 240, padding 50.
const auto = layoutText(specOf(), metricFor(100));
check('canvas hugs the text', [auto.canvasWidth, auto.canvasHeight], [300, 340]);
check('content width', auto.contentWidth, 200);
check('content height', auto.contentHeight, 240);
check('line height in pixels', auto.lineHeightPx, 120);
check('origin at the padding', [auto.originX, auto.originY], [50, 50]);
check('centred short line', auto.lines[1].x, 75);
check('first line centres at origin + half a line', auto.lines[0].centerY, 110);
check('second line centres one line lower', auto.lines[1].centerY, 230);
check('line widths', auto.lines.map((line) => line.width), [200, 150]);

section('alignment');
check('left aligns to the origin', layoutText(specOf({ align: 'left' }), metricFor(100)).lines[1].x, 50);
check('centre aligns around the middle', layoutText(specOf({ align: 'center' }), metricFor(100)).lines[1].x, 75);
check('right aligns to the far edge', layoutText(specOf({ align: 'right' }), metricFor(100)).lines[1].x, 100);

section('letter spacing widens the line');
// 你好 with 20px spacing: 100 + 20 + 100 = 220.
const spaced = layoutText(specOf({ text: '你好', letterSpacing: 20 }), metricFor(100));
check('one gap between two glyphs', spaced.contentWidth, 220);
check('canvas follows the content', spaced.canvasWidth, 320);

section('preset canvas centres the content');
const preset = layoutText(specOf({ canvasMode: 'preset', presetId: 'square' }), metricFor(100));
check('square preset size', [preset.canvasWidth, preset.canvasHeight], [1080, 1080]);
check('content centred horizontally', preset.originX, 440);
check('content centred vertically', preset.originY, 420);
check('first line follows the origin', preset.lines[0].centerY, 480);
check('centre alignment inside the box', preset.lines[1].x, 440 + 25);

section('custom canvas is clamped');
const custom = layoutText(specOf({ canvasMode: 'custom', canvasWidth: 10, canvasHeight: 99999 }), metricFor(100));
check('width clamped up to the minimum', custom.canvasWidth, LIMITS.canvasWidth[0]);
check('height clamped down to the maximum', custom.canvasHeight, LIMITS.canvasHeight[1]);

section('empty and blank text');
const empty = layoutText(specOf({ text: '' }), metricFor(100));
check('a blank line still has height', empty.contentHeight, 120);
check('a blank line has no width', empty.contentWidth, 0);
check('canvas never collapses to zero', empty.canvasWidth, 100);
const blankLine = layoutText(specOf({ text: 'a\n\nb' }), metricFor(100));
check('blank line kept in the middle', blankLine.lines.length, 3);
check('three lines of height', blankLine.contentHeight, 360);
check('middle line is empty', blankLine.lines[1].width, 0);

section('normalisation');
const clamped = normalizeSpec({ fontSize: 5000, lineHeight: 99, letterSpacing: -900, padding: 100000, scale: 42 });
check('font size clamped', clamped.fontSize, LIMITS.fontSize[1]);
check('line height clamped', clamped.lineHeight, LIMITS.lineHeight[1]);
check('letter spacing clamped', clamped.letterSpacing, LIMITS.letterSpacing[0]);
check('padding clamped', clamped.padding, LIMITS.padding[1]);
check('scale clamped', clamped.scale, LIMITS.scale[1]);
check('unknown font falls back', normalizeSpec({ fontId: 'nope' }).fontId, DEFAULT_FONT_ID);
check('unknown preset falls back', normalizeSpec({ presetId: 'nope' }).presetId, DEFAULT_PRESET_ID);
check('defaults are sane', normalizeSpec({}), {
  text: '',
  fontId: DEFAULT_FONT_ID,
  fontSize: 72,
  lineHeight: 1.35,
  letterSpacing: 0,
  align: 'center',
  color: '#ffffff',
  outlineOnly: false,
  strokeWidth: 0,
  strokeColor: '#111111',
  bold: 0,
  padding: 64,
  background: 'gradient',
  backgroundFrom: '#2563eb',
  backgroundTo: '#7c3aed',
  gradientAngle: 135,
  canvasMode: 'auto',
  presetId: DEFAULT_PRESET_ID,
  canvasWidth: 1080,
  canvasHeight: 1080,
  scale: 2,
  format: 'png',
  quality: 0.92,
  filename: 'text-image'
});

section('export sizing');
check('2x doubles both edges', exportSize({ canvasWidth: 1800, canvasHeight: 900 }, 2), { width: 3600, height: 1800 });
check('fractional scale is clamped up', exportSize({ canvasWidth: 1080, canvasHeight: 1080 }, 0.5), { width: 1080, height: 1080 });
check('excessive scale is clamped down', exportSize({ canvasWidth: 1080, canvasHeight: 1080 }, 99), { width: 4320, height: 4320 });
check('square 1080 at 4x is allowed', exceedsCanvasLimit({ canvasWidth: 1080, canvasHeight: 1080 }, 4), false);
check('square 4096 at 4x is rejected', exceedsCanvasLimit({ canvasWidth: 4096, canvasHeight: 4096 }, 4), true);
// 1920 * 4 = 7680, 1080 * 4 = 4320 -> 33.2M pixels, still inside the 67M budget.
check('wide 1920 at 4x still fits the pixel budget', exceedsCanvasLimit({ canvasWidth: 1920, canvasHeight: 1080 }, 4), false);
// 4096 * 2 = 8192 -> 67.1M pixels, which is just over the budget.
check('square 4096 at 2x tips over the budget', exceedsCanvasLimit({ canvasWidth: 4096, canvasHeight: 4096 }, 2), true);

section('font shorthand');
check(
  'webfont shorthand quotes the family',
  fontShorthand(specOf({ fontSize: 72, fontId: 'zcool-kuaile' })),
  '72px "ZCOOL KuaiLe", system-ui, sans-serif'
);
check(
  'system shorthand avoids quotes in the first family',
  fontShorthand(specOf({ fontSize: 48, fontId: 'system-sans' })),
  '48px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif'
);

section('font catalogue');
check('default font exists', findFont(DEFAULT_FONT_ID).id, DEFAULT_FONT_ID);
check('unknown id falls back to the default', findFont('missing').id, DEFAULT_FONT_ID);
check('ids are unique', new Set(textImageFonts.map((font) => font.id)).size, textImageFonts.length);
check('preset ids are unique', new Set(canvasPresets.map((preset) => preset.id)).size, canvasPresets.length);
check('unknown preset falls back to the first', presetById('missing').id, canvasPresets[0].id);
check('every font belongs to a known group', textImageFonts.every((font) => fontGroups.some((group) => group.id === font.group)), true);
// No font binary may live in this repository: every webfont must be fetched
// from the CDN, and the stylesheet is the only way it is allowed to arrive.
check(
  'webfonts all load from the jsDelivr @fontsource CDN',
  textImageFonts
    .filter((font) => font.kind === 'webfont')
    .every(
      (font) =>
        font.stylesheet?.startsWith('https://cdn.jsdelivr.net/npm/@fontsource/') === true &&
        font.stylesheet.endsWith('/index.css') &&
        font.family !== undefined &&
        font.license !== undefined
    ),
  true
);
check('no font references a local asset path', textImageFonts.every((font) => !font.stack.includes('/font/')), true);
check(
  'system fonts declare no stylesheet',
  textImageFonts.filter((font) => font.kind === 'system').every((font) => font.stylesheet === undefined),
  true
);
check('webfont count', textImageFonts.filter((font) => font.kind === 'webfont').length, 7);
check('system font count', textImageFonts.filter((font) => font.kind === 'system').length, 4);
check(
  'every legacy font maps onto a real entry',
  legacyFontMap.every((entry) => textImageFonts.some((font) => font.id === entry.to)),
  true
);
check('legacy map covers the nine original fonts', legacyFontMap.length, 9);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
