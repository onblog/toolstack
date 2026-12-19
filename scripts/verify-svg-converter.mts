import {
  FORMAT_MIME,
  FORMATS,
  ICO_SIZES,
  MAX_EDGE,
  SIZE_PRESETS,
  attributeOf,
  aspectRatio,
  baseName,
  clampEdge,
  formatExtension,
  heightForWidth,
  intrinsicSize,
  isLossy,
  isSvgFormat,
  needsBackground,
  normaliseIcoSizes,
  normaliseSvg,
  parseLength,
  parseViewBox,
  rootTagOf
} from '../src/lib/svg-converter.ts';

/**
 * Guards the SVG → PNG / JPG / ICO conversion rules.
 *
 * The canvas work cannot be tested in Node, but everything that decides the
 * output — unit parsing, the viewBox fallback, the tag rewrite, the file name —
 * can be, and those are exactly the parts where a quiet regression would ship
 * wrong-sized or undecodable images.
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
const approx = (actual: number | null, expected: number) =>
  actual !== null && Math.abs(actual - expected) < 1e-6;

section('length units');
check('bare numbers are pixels', parseLength('24'), 24);
check('px is explicit', parseLength('24px'), 24);
check('whitespace is tolerated', parseLength('  24 px  '), 24);
check('points convert at 96/72', approx(parseLength('72pt'), 96), true);
check('picas are 16px', parseLength('2pc'), 32);
check('inches are 96px', parseLength('1in'), 96);
check('centimetres are 96/2.54px', approx(parseLength('2.54cm'), 96), true);
check('millimetres are 96/25.4px', approx(parseLength('25.4mm'), 96), true);
check('em assumes a 16px root', parseLength('2em'), 32);
check('ex assumes an 8px root', parseLength('2ex'), 16);
check('percentages cannot be resolved', parseLength('100%'), null);
check('keywords cannot be resolved', parseLength('auto'), null);
check('garbage cannot be resolved', parseLength('10 x'), null);
check('an empty value is null', parseLength(''), null);
check('a missing value is null', parseLength(undefined), null);
check('scientific notation is accepted', parseLength('1e2'), 100);
check('negative lengths parse (the caller rejects them)', parseLength('-5'), -5);

section('viewBox parsing');
check('four numbers', parseViewBox('0 0 24 24'), { width: 24, height: 24 });
check('comma separated', parseViewBox('0,0,24,24'), { width: 24, height: 24 });
check('mixed separators', parseViewBox('0, 0 24, 24'), { width: 24, height: 24 });
check('an offset viewBox still reports its size', parseViewBox('-10 -10 20 40'), { width: 20, height: 40 });
check('three numbers are invalid', parseViewBox('0 0 24'), null);
check('a zero width is rejected', parseViewBox('0 0 0 24'), null);
check('text is rejected', parseViewBox('0 0 a b'), null);
check('an empty viewBox is rejected', parseViewBox(''), null);

section('declared size');
const viewBoxOnly = '<svg viewBox="0 0 24 24"><path d="M0 0"/></svg>';
check('falls back to the viewBox', intrinsicSize(viewBoxOnly), { width: 24, height: 24 });
check(
  'width and height win over the viewBox',
  intrinsicSize('<svg width="48" height="32" viewBox="0 0 24 24"></svg>'),
  { width: 48, height: 32 }
);
check(
  'a percentage falls back to the viewBox',
  intrinsicSize('<svg width="100%" height="100%" viewBox="0 0 16 16"></svg>'),
  { width: 16, height: 16 }
);
check(
  'stroke-width is not mistaken for width',
  intrinsicSize('<svg stroke-width="2" viewBox="0 0 12 8"></svg>'),
  { width: 12, height: 8 }
);
check(
  'single quoted attributes work',
  intrinsicSize("<svg width='30' height='20'></svg>"),
  { width: 30, height: 20 }
);
check('no size at all is null', intrinsicSize('<svg><path/></svg>'), null);
check('non-svg text is null', intrinsicSize('<html></html>'), null);
check('aspect ratio comes from the declared size', aspectRatio('<svg viewBox="0 0 100 50"></svg>'), 0.5);
check('aspect ratio is null without a size', aspectRatio('<svg></svg>'), null);

section('tag helpers');
check('the root tag is quoted as written', rootTagOf('<svg a="1"><g/></svg>'), '<svg a="1">');
check('a double quoted attribute', attributeOf('<svg width="24">', 'width'), '24');
check('a single quoted attribute', attributeOf("<svg width='24'>", 'width'), '24');
check('a missing attribute is null', attributeOf('<svg>', 'width'), null);
check('a prefix is not an attribute match', attributeOf('<svg stroke-width="2">', 'width'), null);

section('rewriting the opening tag');
const rewritten = normaliseSvg(viewBoxOnly, { width: 128, height: 128 }) ?? '';
check('adds a missing xmlns', rewritten.includes('xmlns="http://www.w3.org/2000/svg"'), true);
check('keeps the existing viewBox', rewritten.includes('viewBox="0 0 24 24"'), true);
check('applies the requested width', rewritten.includes('width="128"'), true);
check('applies the requested height', rewritten.includes('height="128"'), true);
check('keeps the rest of the document', rewritten.includes('<path d="M0 0"/>'), true);
check('reports no change for non-svg text', normaliseSvg('<html></html>', { width: 2, height: 2 }), null);

const sized = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" stroke-width="2" viewBox="0 0 48 48"><circle/></svg>';
const resized = normaliseSvg(sized, { width: 64, height: 64 }) ?? '';
check('replaces the old width', resized.includes('width="48"'), false);
check('replaces the old height', resized.includes('height="48"'), false);
check('keeps stroke-width intact', resized.includes('stroke-width="2"'), true);
check('does not duplicate xmlns', resized.split('xmlns=').length, 2);

const noViewBox = normaliseSvg('<svg width="100" height="50"></svg>', { width: 200, height: 100 }) ?? '';
check('synthesises a viewBox from width/height', noViewBox.includes('viewBox="0 0 100 50"'), true);
check('then applies the new size', noViewBox.includes('width="200"'), true);

const selfClosing = normaliseSvg('<svg viewBox="0 0 8 8" />', { width: 16, height: 16 }) ?? '';
check('a self closing root stays self closing', /\/>$/.test(selfClosing), true);
check('a self closing root still gets a width', selfClosing.includes('width="16"'), true);

section('clamping and ratios');
check('zero becomes one', clampEdge(0), 1);
check('negative becomes one', clampEdge(-12), 1);
check('NaN becomes one', clampEdge(Number.NaN), 1);
check('fractions round', clampEdge(10.6), 11);
check('the default ceiling applies', clampEdge(99999), MAX_EDGE);
check('a custom ceiling applies', clampEdge(99999, 512), 512);
check('a locked ratio scales the height', heightForWidth(100, 0.5), 50);
check('a missing ratio stays square', heightForWidth(100, null), 100);
check('a zero ratio stays square', heightForWidth(100, 0), 100);
check('the scaled height is clamped too', heightForWidth(4000, 4), MAX_EDGE);

section('ico sizes');
check('invalid and duplicate sizes are dropped', normaliseIcoSizes([16, 256, 32, 32, 0, 300, 1.5]), [16, 32, 256]);
check('the result is ascending', normaliseIcoSizes([128, 16, 48]), [16, 48, 128]);
check('an empty selection stays empty', normaliseIcoSizes([]), []);
check('every offered size fits the container', ICO_SIZES.every((size) => size <= 256 && size > 0), true);
check('the offered sizes are ascending', ICO_SIZES, [...ICO_SIZES].sort((a, b) => a - b));
check('size presets are ascending', SIZE_PRESETS, [...SIZE_PRESETS].sort((a, b) => a - b));

section('format table');
check('three formats', FORMATS, ['png', 'jpg', 'ico']);
check('png is lossless', isLossy('png'), false);
check('jpg is lossy', isLossy('jpg'), true);
check('ico is lossless', isLossy('ico'), false);
check('jpg always paints a background', needsBackground('jpg'), true);
check('png may stay transparent', needsBackground('png'), false);
check('extensions match the ids', FORMATS.map(formatExtension), ['png', 'jpg', 'ico']);
check('mime types are explicit', FORMATS.map((format) => FORMAT_MIME[format]), ['image/png', 'image/jpeg', 'image/x-icon']);
check('format ids are recognised', ['png', 'jpg', 'ico'].every(isSvgFormat), true);
check('unknown formats are rejected', isSvgFormat('webp'), false);

section('download names');
check('the extension is stripped', baseName('logo.svg'), 'logo');
check('a directory path is discarded', baseName('assets/icons/logo.svg'), 'logo');
check('dots inside the stem survive', baseName('icon.v2.svg'), 'icon.v2');
check('spaces become dashes', baseName('my logo.svg'), 'my-logo');
check('cjk characters survive', baseName('我的图标.svg'), '我的图标');
check('an empty name falls back', baseName(''), 'svg-image');
check('a name without an extension is kept', baseName('logo'), 'logo');

console.log(failures === 0 ? '\nAll svg converter checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
