import {
  MAX_FILES,
  MAX_IMAGES,
  MAX_PDF_BYTES,
  MARGIN_MM,
  PAGE_NUMBER_MARGIN,
  PDF_DPI,
  THUMB_LONG_EDGE,
  WATERMARK,
  allPages,
  anchorPoint,
  anchors,
  centredOrigin,
  clampOpacity,
  dpiToScale,
  duplicateItem,
  exceedsLimits,
  fitImageOnPage,
  formatPageNumber,
  formatPageRanges,
  groupTextLines,
  hexToRgb01,
  identifyPageSize,
  mmToPt,
  linesToMarkdown,
  linesToPlainText,
  moveItem,
  normaliseRotation,
  numberScopes,
  pageItems,
  pageNumberFormats,
  pageOrientationOf,
  pageSizePresets,
  pagesInScope,
  parsePageRanges,
  pdfFileName,
  planSplit,
  ptToMm,
  pxToPt,
  rangeToken,
  removeItem,
  resetRotations,
  resolvePageBox,
  rotateAll,
  rotateItem,
  safeBaseName,
  splitFileName,
  splitModes,
  summarisePages,
  thumbScale,
  tileOrigins,
  watermarkLayouts
} from '../src/lib/pdf.ts';

/**
 * Guards the PDF tool logic that does not need a real document.
 *
 * The encoders themselves are exercised in the browser (a real PDF is merged,
 * split, stamped and reopened), so this file holds the arithmetic that is easy
 * to get plausibly wrong: 1-based page ranges, split plans, the nine page-number
 * anchors, tiling geometry and the pt/mm/px conversions.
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

const near = (actual: number, expected: number, tolerance = 0.01): boolean =>
  Math.abs(actual - expected) <= tolerance;

const checkNear = (label: string, actual: number, expected: number, tolerance = 0.01) => {
  if (near(actual, expected, tolerance)) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ≈${expected}\n       actual   ${actual}`);
  }
};

section('limits');
check('per-file size cap', MAX_PDF_BYTES, 104857600);
check('merge file cap', MAX_FILES, 20);
check('image cap', MAX_IMAGES, 60);
check('render dpi default', PDF_DPI.default, 150);
check('thumbnail long edge', THUMB_LONG_EDGE, 180);

section('page ranges');
check('plain list', parsePageRanges('1,3,5', 10).pages, [1, 3, 5]);
check('a range', parsePageRanges('2-4', 10).pages, [2, 3, 4]);
check('open ended range', parsePageRanges('8-', 10).pages, [8, 9, 10]);
check('open started range', parsePageRanges('-3', 10).pages, [1, 2, 3]);
check('asterisk means everything', parsePageRanges('*', 4).pages, [1, 2, 3, 4]);
check('all means everything', parsePageRanges('all', 4).pages, [1, 2, 3, 4]);
check('empty input falls back to everything', parsePageRanges('', 5).pages, [1, 2, 3, 4, 5]);
check('empty input is flagged', parsePageRanges('', 5).isEverything, true);
check('chinese commas are accepted', parsePageRanges('1，3、5', 10).pages, [1, 3, 5]);
check('semicolons are accepted', parsePageRanges('1;3', 10).pages, [1, 3]);
check('duplicates collapse', parsePageRanges('1,1,2,1', 10).pages, [1, 2]);
check('order is the order written, not sorted', parsePageRanges('5,2', 10).pages, [5, 2]);
check('en dash ranges work', parsePageRanges('2–4', 10).pages, [2, 3, 4]);
check('a lone dash is a syntax issue', parsePageRanges('-', 10).issues, [{ code: 'syntax', token: '-' }]);
check('words are a syntax issue', parsePageRanges('abc', 10).issues, [{ code: 'syntax', token: 'abc' }]);
check('page zero is reported', parsePageRanges('0,2', 10).issues, [{ code: 'zero', token: '0' }]);
check('zero does not add a page', parsePageRanges('0,2', 10).pages, [2]);
check('reversed range is swapped and reported', parsePageRanges('5-2', 10).pages, [2, 3, 4, 5]);
check('reversed range issues', parsePageRanges('5-2', 10).issues, [{ code: 'reversed', token: '5-2' }]);
check('out of range is reported', parsePageRanges('99', 10).issues, [{ code: 'out-of-range', token: '99' }]);
check('a partly valid range keeps the valid part', parsePageRanges('8-12', 10).pages, [8, 9, 10]);
check('a partly valid range is still reported', parsePageRanges('8-12', 10).issues, [{ code: 'out-of-range', token: '8-12' }]);
check('a range ending at the last page is not reported', parsePageRanges('8-', 10).issues, []);
check('a range starting at the first page is not reported', parsePageRanges('-3', 10).issues, []);
check('a fully invalid range still reports out-of-range', parsePageRanges('20-30', 10).issues, [{ code: 'out-of-range', token: '20-30' }]);
// 全是无效片段时退回全选，用户不会面对一个空计划
check('all-invalid input falls back to everything', parsePageRanges('20-30', 10).isEverything, true);
check('mixed valid and invalid keeps the valid pages', parsePageRanges('2, abc', 10).pages, [2]);
check('no pages at all yields nothing', parsePageRanges('1-3', 0).pages, []);

section('range formatting');
check('consecutive pages collapse', formatPageRanges([1, 2, 3, 5]), '1-3,5');
check('sparse pages stay separate', formatPageRanges([1, 3, 5]), '1,3,5');
check('input need not be sorted', formatPageRanges([5, 1, 2, 3]), '1-3,5');
check('duplicates collapse first', formatPageRanges([1, 1, 2]), '1-2');
check('a single page prints bare', formatPageRanges([7]), '7');
check('an empty list prints nothing', formatPageRanges([]), '');
check('a range that continues to the end', formatPageRanges([1, 2, 8, 9, 10]), '1-2,8-10');
check('file-name token replaces commas', rangeToken([1, 2, 5]), '1-2_5');
check('file-name token never empties', rangeToken([]), 'pages');

section('split plans');
check('four modes are offered', splitModes.map((mode) => mode.id), ['ranges', 'every', 'each', 'extract']);
check('one file per page', planSplit({ mode: 'each', pageCount: 3 }).plans.map((plan) => plan.pages), [[1], [2], [3]]);
check('one file per page labels', planSplit({ mode: 'each', pageCount: 3 }).plans.map((plan) => plan.label), ['1', '2', '3']);
check('every two pages', planSplit({ mode: 'every', pageCount: 5, every: 2 }).plans.map((plan) => plan.pages), [
  [1, 2],
  [3, 4],
  [5]
]);
check('every N clamps to at least one', planSplit({ mode: 'every', pageCount: 4, every: 0 }).plans.length, 4);
check('every N clamps to the page count', planSplit({ mode: 'every', pageCount: 4, every: 99 }).plans.length, 1);
check('ranges split one file per token', planSplit({ mode: 'ranges', pageCount: 10, ranges: '1-2, 5, 8-' }).plans.map((plan) => plan.pages), [
  [1, 2],
  [5],
  [8, 9, 10]
]);
check('an empty range list becomes one whole-document plan', planSplit({ mode: 'ranges', pageCount: 3, ranges: '' }).plans.map((plan) => plan.pages), [
  [1, 2, 3]
]);
check('extract keeps one file in the written order', planSplit({ mode: 'extract', pageCount: 10, ranges: '9,2' }).plans.map((plan) => plan.pages), [
  [9, 2]
]);
check('extract keeps the syntax issue', planSplit({ mode: 'extract', pageCount: 10, ranges: 'abc' }).issues.length, 1);
check('zero pages yields no plan', planSplit({ mode: 'each', pageCount: 0 }).plans, []);
check('plan indexes are sequential', planSplit({ mode: 'every', pageCount: 4, every: 1 }).plans.map((plan) => plan.index), [0, 1, 2, 3]);

section('file naming');
check('strips the extension', safeBaseName('report.pdf'), 'report');
check('keeps non-ascii names', safeBaseName('年报 2024.pdf'), '年报 2024');
check('replaces path separators', safeBaseName('a/b\\c.pdf'), 'a_b_c');
check('strips control characters', safeBaseName('a\u0001b.pdf'), 'a_b');
check('an empty name falls back to document', safeBaseName('.pdf'), 'document');
check('per-page file name', splitFileName('report.pdf', { index: 0, pages: [3], label: '3' }, 'each'), 'report-p3.pdf');
check('per-chunk file name', splitFileName('report.pdf', { index: 1, pages: [3, 4], label: '3-4' }, 'every'), 'report-part2.pdf');
check('per-range file name', splitFileName('report.pdf', { index: 0, pages: [1, 2, 5], label: '1-2,5' }, 'ranges'), 'report-1-2_5.pdf');
check('extract file name', splitFileName('report.pdf', { index: 0, pages: [2, 3], label: '2-3' }, 'extract'), 'report-2-3.pdf');
check('a suffix file name', pdfFileName('report.pdf', 'merged'), 'report-merged.pdf');

section('organize');
check('items are 1-based and unrotated', pageItems(3), [
  { id: 'p1', source: 1, rotation: 0 },
  { id: 'p2', source: 2, rotation: 0 },
  { id: 'p3', source: 3, rotation: 0 }
]);
check('rotation normalises negatives', normaliseRotation(-90), 270);
check('rotation wraps past 360', normaliseRotation(450), 90);
check('rotation rounds to the nearest quarter turn', normaliseRotation(100), 90);
check('rotation of a single item', rotateItem(pageItems(2), 1, 90).map((item) => item.rotation), [0, 90]);
check('rotating all', rotateAll(pageItems(2), 180).map((item) => item.rotation), [180, 180]);
check('resetting rotations', resetRotations(rotateAll(pageItems(2), 90)).map((item) => item.rotation), [0, 0]);
check('move backwards', moveItem([1, 2, 3, 4], 3, 0), [4, 1, 2, 3]);
check('move forwards', moveItem([1, 2, 3, 4], 0, 2), [2, 3, 1, 4]);
check('move to the same place is a no-op', moveItem([1, 2, 3], 1, 1), [1, 2, 3]);
check('move from out of range is a no-op', moveItem([1, 2, 3], 9, 0), [1, 2, 3]);
check('move past the end lands at the end', moveItem([1, 2, 3], 0, 99), [2, 3, 1]);
check('remove', removeItem([1, 2, 3], 1), [1, 3]);
check('remove out of range is a no-op', removeItem([1, 2, 3], 5), [1, 2, 3]);
check('duplicate inserts right after the original', duplicateItem(pageItems(2), 0).map((item) => item.source), [1, 1, 2]);
check('duplicate out of range is a no-op', duplicateItem(pageItems(2), 9).length, 2);
check('limit check is exclusive', exceedsLimits(pageItems(3), 3), false);
check('limit check trips above the cap', exceedsLimits(pageItems(4), 3), true);

section('page numbers');
check('nine anchors', anchors.length, 9);
check('anchor ids are unique', new Set(anchors.map((anchor) => anchor.id)).size, 9);
check('six formats', pageNumberFormats.length, 6);
check('plain format', formatPageNumber('plain', 3, 10), '3');
check('page n format', formatPageNumber('page-n', 3, 10), 'Page 3');
check('n of total', formatPageNumber('n-of-total', 3, 10), '3 of 10');
check('n slash total', formatPageNumber('n-slash-total', 3, 10), '3 / 10');
check('dashed format', formatPageNumber('dash-n-dash', 3, 10), '- 3 -');
check('page n of total', formatPageNumber('page-n-of-total', 3, 10), 'Page 3 of 10');
check('an unknown format falls back to plain', formatPageNumber('nope' as never, 3, 10), '3');
check('english is the default locale', formatPageNumber('page-n', 3, 10), 'Page 3');
check('chinese page label', formatPageNumber('page-n', 3, 10, 'zh'), '第 3 页');
check('chinese of-total label', formatPageNumber('n-of-total', 3, 10, 'zh'), '第 3 页，共 10 页');
check('chinese slash-of-total label', formatPageNumber('page-n-of-total', 3, 10, 'zh'), '第 3 页 / 共 10 页');
check('chinese dash label', formatPageNumber('dash-n-dash', 3, 10, 'zh'), '— 3 —');
check('plain is locale independent', formatPageNumber('plain', 3, 10, 'zh'), '3');
check('n slash total is locale independent', formatPageNumber('n-slash-total', 3, 10, 'zh'), '3 / 10');
// 选项文案就是用户会看到的成品，所以两者必须一致
check(
  'every label matches what it renders for the same locale',
  pageNumberFormats.every((format) => {
    const sample = format.render(1, 10, 'en');
    return format.id === 'plain' || format.id === 'n-slash-total' ? true : format.label.en === sample;
  }),
  true
);
check('scope all', pagesInScope('all', 4), [1, 2, 3, 4]);
check('scope odd', pagesInScope('odd', 5), [1, 3, 5]);
check('scope even', pagesInScope('even', 5), [2, 4]);
check('three scopes', numberScopes.map((scope) => scope.id), ['all', 'odd', 'even']);
check('margin defaults', PAGE_NUMBER_MARGIN.default, 28);

// 坐标原点在左下角，所以 top-* 的 y 最大、bottom-* 的 y 最小。
check('bottom-left puts the box at the margin', anchorPoint('bottom-left', 600, 800, 20, 10, 12), { x: 20, y: 20 });
check('bottom-right pulls in by margin and width', anchorPoint('bottom-right', 600, 800, 20, 10, 12), { x: 570, y: 20 });
check('top-left sits at the top margin', anchorPoint('top-left', 600, 800, 20, 10, 12), { x: 20, y: 768 });
check('bottom-centre centres horizontally', anchorPoint('bottom-center', 600, 800, 20, 10, 12), { x: 295, y: 20 });
check('centre is the middle of both axes', anchorPoint('middle-center', 600, 800, 20, 10, 12), { x: 295, y: 394 });
check('top-centre is the top margin', anchorPoint('top-center', 600, 800, 20, 10, 12), { x: 295, y: 768 });
check('mirrored anchors share a y', [
  anchorPoint('bottom-left', 600, 800, 20, 10, 12).y,
  anchorPoint('bottom-right', 600, 800, 20, 10, 12).y
], [20, 20]);

section('watermark');
check('two layouts', watermarkLayouts.map((layout) => layout.id), ['single', 'tile']);
check('opacity clamps low', clampOpacity(0), WATERMARK.opacity.min);
check('opacity clamps high', clampOpacity(5), WATERMARK.opacity.max);
check('opacity passes through', clampOpacity(0.4), 0.4);
check('six digit hex', hexToRgb01('#ff8000'), { r: 1, g: 128 / 255, b: 0 });
check('three digit hex expands', hexToRgb01('#f80'), { r: 1, g: 136 / 255, b: 0 });
check('hex without the hash', hexToRgb01('000000'), { r: 0, g: 0, b: 0 });
check('invalid hex falls back to mid grey', hexToRgb01('nope'), { r: 0.5, g: 0.5, b: 0.5 });
check('empty hex falls back', hexToRgb01(''), { r: 0.5, g: 0.5, b: 0.5 });

const tiles = tileOrigins(600, 800, 100, 40, 50, 60);
// 步长 = 格子 + 间隙，所以列数 = ceil((600+50)/150) = 5，行数 = ceil((800+60)/100) = 9
check('tile count covers the page', tiles.length, 45);
check('tiles are symmetric horizontally', near(tiles[0].x + tiles[tiles.length - 1].x, 600 - 100, 0.001), true);
check('tiles are symmetric vertically', near(tiles[0].y + tiles[tiles.length - 1].y, 800 - 40, 0.001), true);
check('a zero size yields no tiles', tileOrigins(600, 800, 0, 40, 50, 60), []);
check('a zero page yields no tiles', tileOrigins(0, 0, 100, 40, 50, 60), []);
check('one tile fits a page exactly', tileOrigins(100, 40, 100, 40, 0, 0), [{ x: 0, y: 0 }]);
// 平铺必须铺满整页，所以边缘的格子允许溢出去被页面裁掉
const tileBox = tileOrigins(600, 800, 100, 40, 50, 60);
check('tiles cover the left edge', tileBox[0].x <= 0, true);
check('tiles cover the bottom edge', tileBox[0].y <= 0, true);
check('tiles reach past the right edge', Math.max(...tileBox.map((t) => t.x)) + 100 >= 600, true);
check('tiles reach past the top edge', Math.max(...tileBox.map((t) => t.y)) + 40 >= 800, true);

section('units');
checkNear('mm to pt', mmToPt(25.4), 72);
checkNear('pt to mm', ptToMm(72), 25.4);
checkNear('px to pt at 96 dpi', pxToPt(96), 72);
checkNear('a4 width in mm', ptToMm(595.28), 210);
checkNear('a4 height in mm', ptToMm(841.89), 297);
checkNear('150 dpi is scale 2.0833', dpiToScale(150), 150 / 72);
check('dpi clamps low', dpiToScale(1), 36 / 72);
check('dpi clamps high', dpiToScale(9999), 600 / 72);
check('margin defaults', MARGIN_MM.default, 10);
check('five page presets', pageSizePresets.map((preset) => preset.id), ['a4', 'letter', 'a3', 'a5', 'image']);

section('page boxes');
check('a4 portrait', resolvePageBox({ presetId: 'a4', orientation: 'portrait', imageWidthPx: 1200, imageHeightPx: 800 }), {
  width: 595.28,
  height: 841.89
});
check('a4 landscape swaps', resolvePageBox({ presetId: 'a4', orientation: 'landscape', imageWidthPx: 1200, imageHeightPx: 800 }), {
  width: 841.89,
  height: 595.28
});
check('auto follows a landscape image', resolvePageBox({ presetId: 'a4', orientation: 'auto', imageWidthPx: 1200, imageHeightPx: 800 }), {
  width: 841.89,
  height: 595.28
});
check('auto follows a portrait image', resolvePageBox({ presetId: 'a4', orientation: 'auto', imageWidthPx: 800, imageHeightPx: 1200 }), {
  width: 595.28,
  height: 841.89
});
checkNear('match-image uses the pixel size at 96 dpi', resolvePageBox({ presetId: 'image', orientation: 'portrait', imageWidthPx: 960, imageHeightPx: 480 }).width, 720);
checkNear('match-image height', resolvePageBox({ presetId: 'image', orientation: 'auto', imageWidthPx: 960, imageHeightPx: 480 }).height, 360);
check('match-image ignores the orientation toggle', resolvePageBox({ presetId: 'image', orientation: 'landscape', imageWidthPx: 960, imageHeightPx: 480 }), {
  width: 720,
  height: 360
});
check('an unknown preset falls back to a4', resolvePageBox({ presetId: 'nope', orientation: 'portrait', imageWidthPx: 1, imageHeightPx: 1 }).width, 595.28);

section('image placement');
const placed = fitImageOnPage({ imageWidthPx: 1000, imageHeightPx: 500, pageWidth: 600, pageHeight: 800, marginPt: 20, mode: 'contain' });
checkNear('contain keeps the aspect ratio', placed.width / placed.height, 2);
checkNear('contain fits the content width', placed.width, 560);
checkNear('contain centres vertically', placed.y, (800 - 280) / 2);
checkNear('contain starts at the margin', placed.x, 20);
const covered = fitImageOnPage({ imageWidthPx: 1000, imageHeightPx: 500, pageWidth: 600, pageHeight: 800, marginPt: 20, mode: 'cover' });
checkNear('cover fills the content height', covered.height, 760);
check('cover overflows horizontally', covered.x < 20, true);
check('a huge margin cannot invert the box', fitImageOnPage({ imageWidthPx: 10, imageHeightPx: 10, pageWidth: 100, pageHeight: 100, marginPt: 500, mode: 'contain' }).width > 0, true);

section('document info');
check('identifies a4', identifyPageSize(595.28, 841.89), 'A4');
check('identifies a4 rotated', identifyPageSize(841.89, 595.28), 'A4');
check('identifies letter', identifyPageSize(612, 792), 'Letter');
check('tolerates a small drift', identifyPageSize(595, 842), 'A4');
check('rejects a size that is not standard', identifyPageSize(500, 700), null);
check('landscape orientation', pageOrientationOf(800, 600), 'landscape');
check('portrait orientation', pageOrientationOf(600, 800), 'portrait');
check('square orientation', pageOrientationOf(600, 600), 'square');
check('thumb scale fits the long edge', thumbScale(1200, 600), 180 / 1200);
check('thumb scale never divides by zero', thumbScale(0, 0), 180);

const summary = summarisePages([
  { width: 595.28, height: 841.89 },
  { width: 595.28, height: 841.89 },
  { width: 841.89, height: 595.28 }
]);
check('summary counts every page', summary.count, 3);
check('summary groups identical sizes', summary.sizes.length, 2);
check('summary counts a repeated size', summary.sizes[0].count, 2);
check('summary names a known size', summary.sizes[0].name, 'A4');
check('summary is not uniform', summary.uniform, false);
check('summary reports no rotation', summary.hasRotation, false);
check('summary spots rotation', summarisePages([{ width: 595.28, height: 841.89, rotation: 90 }]).hasRotation, true);
check('summary of a single size is uniform', summarisePages([{ width: 100, height: 200 }, { width: 100, height: 200 }]).uniform, true);
check('an empty document summarises to nothing', summarisePages([]).count, 0);
check('allPages is 1-based', allPages(3), [1, 2, 3]);
check('allPages of a negative count is empty', allPages(-2), []);

section('rotation origin');
// 不旋转时原点就是左下角，中心在盒子中心
const unrotated = centredOrigin({ x: 10, y: 20, width: 100, height: 40 }, 0);
check('no rotation keeps the bottom-left origin', { x: unrotated.x, y: unrotated.y }, { x: 10, y: 20 });
check('no rotation keeps the centre', { cx: unrotated.cx, cy: unrotated.cy }, { cx: 60, cy: 40 });
// 逆时针 90°：R(90)·(w/2, h/2) = (-h/2, w/2)，所以原点是 (cx + h/2, cy - w/2)
const quarter = centredOrigin({ x: 0, y: 0, width: 100, height: 40 }, 90);
checkNear('90 degrees moves the origin x', quarter.x, 50 + 20);
checkNear('90 degrees moves the origin y', quarter.y, 20 - 50);
checkNear('the centre never moves', quarter.cx, 50);
checkNear('the centre never moves vertically', quarter.cy, 20);
const half = centredOrigin({ x: 0, y: 0, width: 100, height: 40 }, 180);
checkNear('180 degrees flips the origin x', half.x, 50 + 50);
checkNear('180 degrees flips the origin y', half.y, 20 + 20);
checkNear('a negative angle is handled', centredOrigin({ x: 0, y: 0, width: 100, height: 40 }, -90).x, 50 - 20);


section('text layer');
const line = (y: number, ...parts: Array<[number, string, number, number]>) =>
  parts.map(([x, text, width, fontSize]) => ({ x, y, text, width, fontSize }));

// 同一行里被拆成三段，间距小，应当直接拼起来
const oneLine = groupTextLines(line(700, [10, '张', 12, 12], [22, '三', 12, 12], [34, '简历', 12, 12]));
check('one visual line becomes one entry', oneLine.length, 1);
check('chinese parts join without spaces', oneLine[0].text, '张三简历');
check('the line keeps its y', oneLine[0].y, 700);
check('the line keeps the largest font size', groupTextLines(line(700, [10, 'a', 5, 10], [16, 'b', 5, 20]))[0].fontSize, 20);

// 西文片段之间有明显间距，应当补空格
check('a wide gap becomes a space', groupTextLines(line(700, [10, 'Hello', 30, 10], [60, 'world', 30, 10]))[0].text, 'Hello world');
check('a narrow gap stays joined', groupTextLines(line(700, [10, 'a', 9, 10], [19, 'b', 9, 10]))[0].text, 'ab');

const twoLines = groupTextLines([...line(700, [10, '第一行', 30, 12]), ...line(680, [10, '第二行', 30, 12])]);
check('two visual lines stay two', twoLines.length, 2);
check('lines come out top to bottom', twoLines.map((entry) => entry.text), ['第一行', '第二行']);
check('lines inside the tolerance merge', groupTextLines([...line(700, [10, 'a', 5, 10]), ...line(699, [20, 'b', 5, 10])]).length, 1);
check('lines outside the tolerance split', groupTextLines([...line(700, [10, 'a', 5, 10]), ...line(690, [20, 'b', 5, 10])]).length, 2);
check('empty items produce no lines', groupTextLines([{ x: 0, y: 0, text: '', width: 0, fontSize: 10 }]), []);
check('plenty of empty items still produce no lines', groupTextLines([]), []);
check('blank lines are dropped', groupTextLines([...line(700, [10, '  ', 5, 10]), ...line(680, [10, 'real', 20, 10])]).length, 1);
check('trailing whitespace is trimmed', groupTextLines(line(700, [10, 'text  ', 20, 10]))[0].text, 'text');
check('plain text joins with newlines', linesToPlainText(twoLines), '第一行\n第二行');
check('plain text of nothing is empty', linesToPlainText([]), '');

// 真实文档的形状：正文 12pt 占多数，三级标题分别是 14 / 17 / 20pt
const mixedDoc = [
  { text: '大标题', y: 900, fontSize: 20 },
  { text: '小标题', y: 860, fontSize: 17 },
  { text: '更小标题', y: 830, fontSize: 14 },
  { text: '正文一', y: 800, fontSize: 12 },
  { text: '正文二', y: 780, fontSize: 12 },
  { text: '正文三', y: 760, fontSize: 12 }
];
const markdown = linesToMarkdown(mixedDoc);
check('the largest line becomes an h1', markdown.includes('# 大标题'), true);
check('the mid line becomes an h2', markdown.includes('## 小标题'), true);
check('the slightly larger line becomes an h3', markdown.includes('### 更小标题'), true);
check('body lines stay plain', /### 更小标题\n\n正文一/.test(markdown), true);
check('consecutive body lines form one paragraph', markdown.includes('正文一\n正文二\n正文三'), true);
check('blocks are separated by a blank line', markdown.split('\n\n').length, 4);
check('nothing in, nothing out', linesToMarkdown([]), '');
check(
  'a single size yields no headings',
  linesToMarkdown([{ text: 'a', y: 10, fontSize: 12 }, { text: 'b', y: 0, fontSize: 12 }]),
  'a\nb'
);
// 正文大多数是 15pt，一行 16pt 只是略大，不能被当成标题
const nearlySame = linesToMarkdown([
  { text: '一', y: 100, fontSize: 15 },
  { text: '二', y: 80, fontSize: 15 },
  { text: '三', y: 60, fontSize: 15 },
  { text: '略大', y: 40, fontSize: 16 }
]);
check('a slightly larger line is still body', nearlySame.includes('#'), false);
// 行距拉大是要分段的信号：中位行距 20，这里一口气空出 60
const spaced = linesToMarkdown([
  { text: '第一段', y: 300, fontSize: 12 },
  { text: '第二段', y: 280, fontSize: 12 },
  { text: '另起', y: 200, fontSize: 12 }
]);
check('a large vertical gap starts a new paragraph', spaced, '第一段\n第二段\n\n另起');
check('the mode picks body text, not the heading', linesToMarkdown([
  { text: 'H', y: 200, fontSize: 30 },
  { text: 'a', y: 180, fontSize: 12 },
  { text: 'b', y: 160, fontSize: 12 }
]).startsWith('# H'), true);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
