import { pageCapacity, previewColumns, splitPages } from '../src/lib/resume-pagination.ts';
import { layouts, templateClasses, templateOutline } from '../src/lib/resume-templates.ts';
import {
  A4,
  DEFAULT_RESUME_CONFIG,
  DEFAULT_RESUME_FONT_ID,
  STANDALONE_HTML_MIME,
  buildStandaloneHtml,
  escapeHtml,
  entryDates,
  DEFAULT_TITLE_COLOR_ID,
  RESUME_FONT_SIZE_MAX,
  RESUME_FONT_SIZE_MIN,
  SAMPLE_RESUME,
  clamp,
  findResumeFont,
  findResumeTheme,
  findTitleColor,
  fontSizes,
  lineHeights,
  normalizeResumeConfig,
  fitResume,
  onePageCandidates,
  paragraphSpacings,
  buildPhotoMarkup,
  resumeFileName,
  resumeFontGroups,
  resumeFonts,
  resumeName,
  resumeThemes,
  prepareResumeMarkdown,
  resumePrompt,
  resumeVariables,
  templateDefaults,
  snapTo,
  stampFor,
  titleColors,
  trimName
} from '../src/lib/resume.ts';

/**
 * Guards the resume builder's pure layer.
 *
 * The canvas-free parts worth asserting are the config normalisation (a
 * `<select>` hands back strings, and every value has to land on an allowed
 * step), the CSS variable mapping shared by preview and print, and the name
 * extraction that decides the exported PDF's file name.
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

section('A4 pagination and fitting');
check('spread keeps one column below the two-sheet threshold', previewColumns(1607, 1, 7), 1);
check('spread includes the scaled gutter', previewColumns(1608, 1, 7), 2);
check('spread adds columns when zooming out', previewColumns(1608, .5, 7), 3);
check('spread does not reserve empty columns', previewColumns(2400, .4, 2), 2);
check('spread permits horizontal scrolling on narrow screens', previewColumns(340, 1, 3), 1);
check('8mm margins use the printable area', pageCapacity(776, 8), 1124);
check('25mm margins use the printable area', pageCapacity(640, 25), 988);
check('A4 content aspect ratio', pageCapacity(680.625), 1009);
check('empty draft has a sheet', splitPages(0, 100, []), [{ top: 0, bottom: 0 }]);
check('exact fit has no trailing sheet', splitPages(100, 100, []), [{ top: 0, bottom: 100 }]);
check('move overlapping heading and first line together', splitPages(180, 100, [
  { top: 80, bottom: 96 }, { top: 95, bottom: 108 }
]), [{ top: 0, bottom: 80 }, { top: 80, bottom: 180 }]);
check('oversize block still advances', splitPages(125, 100, [{ top: 0, bottom: 125 }]),
  [{ top: 0, bottom: 100 }, { top: 100, bottom: 125 }]);
check('fit keeps every template readable and uses valid controls', resumeThemes.every(theme => {
  const original = Object.freeze(templateDefaults(theme.id));
  return [...onePageCandidates(original)].every(step => {
    const normalized = normalizeResumeConfig(step);
    return (Object.keys(step) as (keyof typeof step)[]).every(key => normalized[key] === step[key]) &&
      step.globalFontSize >= 14 && step.h1FontSize >= 16 && step.h2FontSize >= 15 && step.h3FontSize >= 14 &&
      step.lineHeight >= 1.4 && step.listLineHeight >= 1.4 && step.paragraphSpacing >= .25 && step.pageMargin >= 10;
  });
}), true);

section('clamp and snap');
check('string coerces', clamp('20', 10, 30), 20);
check('above max', clamp(99, 10, 30), 30);
check('below min', clamp(-1, 10, 30), 10);
check('NaN falls back to min', clamp(Number.NaN, 10, 30), 10);
check('snap to an exact step', snapTo(1.7, lineHeights, 1.5), 1.7);
check('snap from a string', snapTo('1.3', lineHeights, 1.5), 1.3);
// 1.55 is equidistant from 1.5 and 1.6; the first hit wins.
check('tie keeps the lower step', snapTo(1.55, lineHeights, 1.5), 1.5);
check('snap rounds up near the top', snapTo(1.99, lineHeights, 1.5), 2);
check('snap on a spacing scale', snapTo(0.3, paragraphSpacings, 0.5), 0.25);
check('snap falls back on junk', snapTo('abc', lineHeights, 1.5), 1.5);

section('name extraction');
check('heading wins', resumeName('## 张三 (San Zhang)\n\n**联系方式**：138'), '张三');
check('h1 also works', resumeName('# 李四\n\n正文'), '李四');
check('bold run is the fallback', resumeName('**王五** | 13800000000'), '王五');
check('bracketed romanisation is dropped', resumeName('## 张三 (San Zhang)'), '张三');
check('markdown link keeps its text', resumeName('## [张三](https://example.com)'), '张三');
check('emphasis is stripped', resumeName('## **张三**'), '张三');
check('no name in plain text', resumeName('这是一段没有标题的文字\n第二行'), '');
check('empty input', resumeName(''), '');
check('long heading is cut to 20 chars', resumeName('## 一二三四五六七八九十一二三四五六七八九十一二'), '一二三四五六七八九十一二三四五六七八九十');
check('trimName removes path separators', trimName('张三/李四'), '张三李四');
check('trimName collapses spaces', trimName('张  三'), '张 三');

section('file naming');
check('stamp pads to two digits', stampFor(new Date(2026, 1, 13)), '2026-02-13');
check('stamp separator is optional', stampFor(new Date(2026, 1, 13), ''), '20260213');
check('name plus date', resumeFileName('## 张三 (San Zhang)', new Date(2026, 1, 13)), '简历_张三_2026-02-13');
check('date only when unnamed', resumeFileName('没有标题', new Date(2026, 1, 13)), '简历_2026-02-13');
check('single digit month is padded', resumeFileName('', new Date(2026, 8, 5)), '简历_2026-09-05');

section('config normalisation');
check('defaults', normalizeResumeConfig({}), DEFAULT_RESUME_CONFIG);
const advanced = normalizeResumeConfig({
  pageMargin: 25, letterSpacing: -0.25, headingBefore: 0, headingAfter: 1.25, bodyWeight: 500, headingWeight: 800
});
const advancedVars = resumeVariables(advanced);
check('advanced typography uses the selected units',
  ['margin', 'tracking', 'before', 'after', 'body-weight', 'heading-weight'].map(key => advancedVars['--rs-' + key]),
  ['25mm', '-0.25px', '0em', '1.25em', '500', '800']);
check('bad weight restores the template', normalizeResumeConfig({ bodyWeight: 999 }).bodyWeight, 'default');
check('page margin is bounded', normalizeResumeConfig({ pageMargin: 120 }).pageMargin, 25);
const fits = [...onePageCandidates(advanced)];
check('fit stops at the first single-page layout', fitResume(advanced, () => true), fits[0]);
const compact = fitResume(advanced, () => false);
const oldFit = normalizeResumeConfig({
  globalFontSize: 12, h1FontSize: 18, h2FontSize: 14, h3FontSize: 12,
  lineHeight: 1.1, listLineHeight: 1.1, paragraphSpacing: 0, pageMargin: 8
});
const repaired = fitResume(oldFit, () => false);
check('old cramped drafts recover on fit',
  [repaired.globalFontSize, repaired.h1FontSize, repaired.h2FontSize, repaired.h3FontSize,
    repaired.lineHeight, repaired.listLineHeight, repaired.paragraphSpacing, repaired.pageMargin],
  [14, 16, 15, 14, 1.4, 1.4, .25, 10]);
check('custom heading gaps tighten to a quarter em', [compact.headingBefore, compact.headingAfter], [.25, .25]);
check('manual settings remain available', oldFit.globalFontSize, 12);
check('overflow retains the most compact layout', compact, fits[fits.length - 1]);
check('repeating fit at the limit preserves settings', fitResume(compact, () => false), compact);
check('fit tries smaller margins before shrinking text',
  fits.some(c => c.pageMargin === 10 && c.globalFontSize === advanced.globalFontSize), true);
check('fit preserves weights and restores readable gaps',
  fits.every(c => c.bodyWeight === 500 && c.headingWeight === 800 && c.headingBefore === .25 && c.letterSpacing === 0), true);
check('font size clamped up', normalizeResumeConfig({ globalFontSize: 99 }).globalFontSize, RESUME_FONT_SIZE_MAX);
check('font size clamped down', normalizeResumeConfig({ globalFontSize: 1 }).globalFontSize, RESUME_FONT_SIZE_MIN);
check('font size rounded', normalizeResumeConfig({ globalFontSize: 14.6 }).globalFontSize, 15);
check('unknown font falls back', normalizeResumeConfig({ fontId: 'nope' }).fontId, DEFAULT_RESUME_FONT_ID);
check('unknown theme falls back', normalizeResumeConfig({ themeId: 'nope' }).themeId, 'default');
check('unknown colour falls back', normalizeResumeConfig({ titleColorId: 'nope' }).titleColorId, DEFAULT_TITLE_COLOR_ID);
check('legacy lists keep their former line height', normalizeResumeConfig({ lineHeight: 1.8 }).listLineHeight, 1.8);
const independent = normalizeResumeConfig({ lineHeight: 1, listLineHeight: 1.9 });
const independentVars = resumeVariables(independent);
check('independent list spacing', independentVars['--rs-list-line-height'], '1.9');
check('list spacing leaves paragraphs unchanged', independentVars['--rs-line-height'], '1');
const compactLists = fitResume(independent, () => false);
check('fitting protects both paragraphs and lists', [compactLists.lineHeight, compactLists.listLineHeight], [1.4, 1.4]);
check('line height snaps onto the scale', normalizeResumeConfig({ lineHeight: '1.9' }).lineHeight, 1.9);
check('spacing snaps onto the scale', normalizeResumeConfig({ paragraphSpacing: '0.75' }).paragraphSpacing, 0.75);

section('css variables');
const vars = resumeVariables(DEFAULT_RESUME_CONFIG);
check('existing drafts retain template text colours', normalizeResumeConfig({}).bodyColorId, 'default');
check('unknown body colour falls back', normalizeResumeConfig({ bodyColorId: 'missing' }).bodyColorId, 'default');
check('default body colour clears the override', vars['--rs-body-color'], 'initial');
check('font size', vars['--rs-font-size'], '16px');
check('h1 size', vars['--rs-h1-size'], '26px');
check('h2 size', vars['--rs-h2-size'], '20px');
check('h3 size', vars['--rs-h3-size'], '18px');
check('line height', vars['--rs-line-height'], '1.7');
check('paragraph spacing', vars['--rs-paragraph'], '0.5em');
check('title colour', vars['--rs-title-color'], '#171717');
check('rule colour follows the ink colour by default', vars['--rs-line-color'], '#171717');
check('font family comes from the font entry', vars['--rs-font-family'], findResumeFont('system').stack);
const blueVars = resumeVariables({ ...DEFAULT_RESUME_CONFIG, titleColorId: 'blue', paragraphSpacing: 1.25 });
check('blue heading', blueVars['--rs-title-color'], '#2980b9');
check('blue rule', blueVars['--rs-line-color'], '#3498db');
check('wider paragraph spacing', blueVars['--rs-paragraph'], '1.25em');
check('every variable is a non-empty string', Object.values(vars).every((value) => typeof value === 'string' && value !== ''), true);

section('catalogue');
check('font ids are unique', new Set(resumeFonts.map((font) => font.id)).size, resumeFonts.length);
check('theme ids are unique', new Set(resumeThemes.map((theme) => theme.id)).size, resumeThemes.length);
check('colour ids are unique', new Set(titleColors.map((color) => color.id)).size, titleColors.length);
check('61 templates', resumeThemes.length, 61);
check('multi-page CV is a separate paper template', findResumeTheme('dossier').layout, 'paper');
check('multi-page CV aligns dates', findResumeTheme('dossier').alignDates, true);
check('multi-page CV uses 12mm margins', templateDefaults('dossier').pageMargin, 12);
const industry = resumeThemes.filter(t => t.group);
check('eight industry categories', new Set(industry.map(t => t.group)).size, 8);
for (const layout of Object.keys(layouts)) {
  check(layout + ' template count', resumeThemes.filter(t => t.layout === layout).length, layout === 'portrait' ? 10 : layout === 'paper' ? 6 : 5);
}
check('all templates have unique document classes', new Set(resumeThemes.map(templateClasses)).size, resumeThemes.length);
for (const theme of resumeThemes.filter(t => t.layout === 'portrait')) {
  const defaults = resumeVariables(templateDefaults(theme.id));
  const palette = ['pale', 'tint', 'band', 'detail', 'solid', 'deep'].map(tone => '--rs-' + tone);
  check(theme.id + ' restores original fills', palette.every(key => defaults[key] === 'initial'), true);
  for (const color of titleColors.filter(c => c.id !== DEFAULT_TITLE_COLOR_ID)) {
    const vars = resumeVariables({ ...templateDefaults(theme.id), titleColorId: color.id });
    check(theme.id + ' uses ' + color.id + ' for fills', palette.every(key => vars[key].includes(color.title)), true);
  }
}
check('role outlines in both languages', industry.every(t => t.outline?.zh && t.outline.en), true);
check('outline includes the selected role', templateOutline(findResumeTheme('backend'), 'zh').includes('icon:target 后端开发'), true);
check('all templates provide four sections', resumeThemes.every(t => (templateOutline(t, 'en').match(/^## /gm) ?? []).length === 4), true);
check('leading spaces align a paragraph', prepareResumeMarkdown('    A'), '&#160;'.repeat(4) + 'A');
check('extra heading spaces', prepareResumeMarkdown('##   A'), '## &#160;&#160;A');
check('nested lists stay nested', prepareResumeMarkdown('- one\n    - two'), '- one\n    - two');
check('preserve fenced code', prepareResumeMarkdown('~~~\n    code\n~~~'), '~~~\n    code\n~~~');
for (const color of titleColors) {
  const config = normalizeResumeConfig({ titleColorId: color.id });
  const custom = normalizeResumeConfig({ themeId: 'sakura', titleColorId: 'blue', bodyColorId: color.id });
  const original = resumeVariables({ ...custom, bodyColorId: 'default' });
  check(color.id + ' only changes body text', resumeVariables(custom), {
    ...original, '--rs-body-color': color.id === 'default' ? 'initial' : color.title
  });
  check(color.id + ' heading colour survives reload', config.titleColorId, color.id);
  const vars = resumeVariables(config);
  check(color.id + ' heading and rule', [vars['--rs-title-color'], vars['--rs-line-color']], color.id === 'default' ? ['#171717', '#171717'] : [color.title, color.line]);
}
const black = resumeVariables(normalizeResumeConfig({ themeId: 'plum', titleColorId: 'black' }));
check('pure black heading', black['--rs-title-color'], '#000000');
check('pure black rule', black['--rs-line-color'], '#000000');
check('webfont count', resumeFonts.filter((font) => font.kind === 'webfont').length, 5);
check('system font count', resumeFonts.filter((font) => font.kind === 'system').length, 7);
check('unknown font id falls back', findResumeFont('missing').id, DEFAULT_RESUME_FONT_ID);
check('unknown theme id falls back', findResumeTheme('missing').id, 'default');
check('unknown colour id falls back', findTitleColor('missing').id, DEFAULT_TITLE_COLOR_ID);
check('font sizes are 10 through 30', [fontSizes[0], fontSizes[fontSizes.length - 1], fontSizes.length], [10, 30, 21]);
check('line height scale', [lineHeights[0], lineHeights[lineHeights.length - 1], lineHeights.length], [1, 2, 11]);
check('spacing scale', [paragraphSpacings[0], paragraphSpacings[paragraphSpacings.length - 1], paragraphSpacings.length], [0, 2, 9]);

section('font sourcing');
// The original project shipped 23 MB of commercial woff2 files; nothing here
// may reference a bundled font binary.
check(
  'webfonts all come from jsDelivr',
  resumeFonts
    .filter((font) => font.kind === 'webfont')
    .every(
      (font) =>
        font.stylesheets?.every((href) => href.startsWith('https://cdn.jsdelivr.net/npm/')) === true &&
        font.family !== undefined &&
        font.license !== undefined
    ),
  true
);
// A prefix check is not enough: an earlier version built
// `@fontsource/lxgw-wenkai-webfont@1.7.0/...`, which matched the prefix, 404'd,
// and left the family unregistered while every assertion still passed.
check('the noto stylesheets point at their @fontsource scope', findResumeFont('source-han-sans').stylesheets, [
  'https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-sc@5.3.0/400.css',
  'https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-sc@5.3.0/700.css'
]);
check('the serif stylesheets point at their @fontsource scope', findResumeFont('source-han-serif').stylesheets, [
  'https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-sc@5.3.0/400.css',
  'https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-sc@5.3.0/700.css'
]);
check('the kai stylesheets point at its own package, not a @fontsource scope', findResumeFont('lxgw-wenkai').stylesheets, [
  'https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.7.0/lxgwwenkai-regular.css',
  'https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.7.0/lxgwwenkai-bold.css'
]);
// The 中文网字计划 packages hide ~90 woff2 slices behind one `result.css`, so the
// `400.css` / `700.css` shape below cannot be assumed — but the exact path must
// still be pinned, because a wrong folder name 404s and silently falls back.
check('the neo-zhisong stylesheet points at its chunked package', findResumeFont('lxgw-neo-zhisong').stylesheets, [
  'https://cdn.jsdelivr.net/npm/@chinese-fonts/lxgw-neo-zhi-song@2.0.0/dist/LXGWNeoZhiSong/result.css'
]);
check('the zhuque fangsong stylesheet points at its chunked package', findResumeFont('zhuque-fangsong').stylesheets, [
  'https://cdn.jsdelivr.net/npm/@chinese-fonts/zqfs@3.0.0/dist/ZhuqueFangsong-Regular/result.css'
]);
check('the neo-zhisong family matches what its CSS declares', findResumeFont('lxgw-neo-zhisong').family, 'LXGW Neo ZhiSong');
check(
  'the zhuque family matches what its CSS declares, parentheses included',
  findResumeFont('zhuque-fangsong').family,
  'Zhuque Fangsong (technical preview)'
);
check('the neo-zhisong stack starts with that family', findResumeFont('lxgw-neo-zhisong').stack.startsWith('"LXGW Neo ZhiSong"'), true);
check(
  'the zhuque stack starts with that family, quoted',
  findResumeFont('zhuque-fangsong').stack.startsWith('"Zhuque Fangsong (technical preview)"'),
  true
);
check('a font that ships without a bold face still declares one stylesheet', findResumeFont('zhuque-fangsong').stylesheets?.length, 1);
check('the IPA-derived font records the IPA licence', findResumeFont('lxgw-neo-zhisong').license, 'IPA Font License 1.0');
check(
  'every webfont either has per-weight stylesheets or one chunked stylesheet',
  resumeFonts
    .filter((font) => font.kind === 'webfont')
    .every((font) => {
      const hrefs = font.stylesheets ?? [];
      const perWeight = hrefs.length === 2 && hrefs.every((href) => /(400|700|regular|bold)\.css$/.test(href));
      const chunked = hrefs.length === 1 && hrefs[0].endsWith('/result.css');
      return perWeight || chunked;
    }),
  true
);
check(
  'every chunked webfont really comes from the @chinese-fonts scope',
  resumeFonts
    .filter((font) => (font.stylesheets ?? []).some((href) => href.endsWith('/result.css')))
    .every((font) => font.stylesheets?.every((href) => href.includes('/@chinese-fonts/')) === true),
  true
);
check('no font stack points at a local file', resumeFonts.every((font) => !font.stack.includes('fonts/')), true);
// The intent is "nothing is served from this site". A substring test for
// `fonts/` used to express that, but the 中文网字计划 scope is literally named
// `@chinese-fonts`, so it misfired on a perfectly valid CDN URL. Test for a
// relative path instead.
check(
  'no stylesheet is a relative path',
  resumeFonts.every((font) => (font.stylesheets ?? []).every((href) => /^https:\/\//.test(href))),
  true
);
check('system fonts declare no stylesheet', resumeFonts.filter((font) => font.kind === 'system').every((font) => font.stylesheets === undefined), true);
check(
  'commercial families are only reached through a system stack',
  resumeFonts.every((font) => !/PingFangCustom|MicrosoftYaheiCuctom|SourceHanSansCustom/.test(font.stack)),
  true
);

section('a4 metrics');
check('width', A4.widthPx, 794);
check('height', A4.heightPx, 1123);
check('usable width accounts for both 15 mm margins', A4.widthPx - Math.round((A4.marginMm / 25.4) * 96) * 2, A4.contentPx);

section('sample document');
check('default paper margin', vars['--rs-margin'], '10mm');
check('other templates keep the previous margin', templateDefaults('classic').pageMargin, 15);
for (const value of ['2020-09 ~ 2024-07', '2019 年 7 月 - 2021 年 2 月', '2021.03 ~ 至今', '2020 — Present']) {
  check('entry date ' + value, entryDates.exec('Experience  ' + value)?.[1], value);
}
check('a single year is not a date range', entryDates.test('Class of 2024'), false);
check('preserve prose about dates', entryDates.test('2021-2023 项目回顾'), false);
check('sample starts with the name heading', SAMPLE_RESUME.startsWith('# 张三'), true);
check('sample name is extracted', resumeName(SAMPLE_RESUME), '张三');
check('one name heading', SAMPLE_RESUME.match(/^#\s/gm)?.length, 1);
for (const locale of ['zh', 'en'] as const) {
  const icons = [{ id: 'target', zh: '求职意向', en: 'Objective' }, { id: 'star', zh: '亮点', en: 'Highlights' }];
  const prompt = resumePrompt(locale, icons);
  check(locale + ' prompt demonstrates equal fields and right alignment',
    [' || ', ' >> '].every(marker => [...prompt.matchAll(/(?<!#)## [^\n"」]+/g)].some(match => match[0].includes(marker))), true);
  check('prompt includes every supplied icon and label', icons.every(icon => prompt.includes(`icon:${icon.id} ${icon[locale]}`)), true);
  check('prompt explains headings and icons', ['# ', '## icon:work', '### ', 'icon:phone', 'icon:email'].every(part => prompt.includes(part)), true);
}
check('sample demonstrates icons', SAMPLE_RESUME.includes('icon:work '), true);
check('icon does not enter the filename', resumeName('# icon:user 张三'), '张三');
for (const theme of resumeThemes) {
  const preset = templateDefaults(theme.id);
  check(theme.id + ' uses supported values', normalizeResumeConfig(preset), preset);
  check(theme.id + ' partial draft', normalizeResumeConfig({ themeId: theme.id }), preset);
  check(theme.id + ' heading hierarchy', preset.h1FontSize > preset.h2FontSize &&
    preset.h2FontSize > preset.h3FontSize && preset.h3FontSize > preset.globalFontSize, true);
  const edited = { ...preset, h2FontSize: 23, lineHeight: 1.9, listLineHeight: 1.2, titleColorId: 'black', bodyColorId: 'forest' };
  check(theme.id + ' keeps manual draft settings', normalizeResumeConfig(edited), edited);
  check(theme.id + ' resets on selection', templateDefaults(edited.themeId), preset);
  check(theme.id + ' accent', resumeVariables(normalizeResumeConfig({ themeId: theme.id }))['--rs-title-color'], theme.accent);
  check(theme.id + ' colour override', resumeVariables(normalizeResumeConfig({ themeId: theme.id, titleColorId: 'blue' }))['--rs-title-color'], '#2980b9');
}
check('sample has no horizontal rule', /^-{3,}\s*$/m.test(SAMPLE_RESUME), false);

section('escaping');
check('angle brackets', escapeHtml('<script>'), '&lt;script&gt;');
check('ampersand is escaped first', escapeHtml('a & b'), 'a &amp; b');
check('double quotes', escapeHtml('say "hi"'), 'say &quot;hi&quot;');
check('single quotes', escapeHtml("it's"), 'it&#39;s');
check('existing escapes are not double-escaped', escapeHtml('&lt;'), '&amp;lt;');
check('empty input', escapeHtml(''), '');

section('font scopes');
check('universal fonts always carry stylesheets', resumeFonts.filter((font) => font.scope === 'universal').every((font) => (font.stylesheets ?? []).length > 0), true);
check('local fonts never carry a stylesheet', resumeFonts.filter((font) => font.scope === 'local').every((font) => font.stylesheets === undefined), true);
check('every scope is a known group', resumeFonts.every((font) => resumeFontGroups.some((group) => group.id === font.scope)), true);
check('kinds line up with scopes', resumeFonts.every((font) => (font.scope === 'universal') === (font.kind === 'webfont')), true);
check('five cross-platform fonts', resumeFonts.filter((font) => font.scope === 'universal').length, 5);
check('seven device fonts', resumeFonts.filter((font) => font.scope === 'local').length, 7);
check('the system hei, kai and fangsong faces are all offered', ['heiti', 'kaiti', 'fangsong'].every((id) => resumeFonts.some((font) => font.id === id)), true);
check('the three system faces rely on the device, not the network', ['heiti', 'kaiti', 'fangsong'].every((id) => findResumeFont(id).kind === 'system' && findResumeFont(id).scope === 'local'), true);
check('no two fonts share a stack', new Set(resumeFonts.map((font) => font.stack)).size, resumeFonts.length);
check('kai is available cross-platform', findResumeFont('lxgw-wenkai').scope, 'universal');
check('kai family name', findResumeFont('lxgw-wenkai').family, 'LXGW WenKai');
check('kai pulls regular and bold', findResumeFont('lxgw-wenkai').stylesheets?.length, 2);
check('kai is OFL licensed', findResumeFont('lxgw-wenkai').license, 'SIL OFL 1.1');

section('standalone html');
const standaloneInput = {
  title: '简历_张三',
  bodyHtml: '<h2>张三</h2>',
  config: normalizeResumeConfig({ fontId: 'source-han-sans', themeId: 'classic' }),
  documentCss: '/* doc */\n@page { size: A4; margin: 15mm; }',
  lang: 'zh-CN'
};
const standalone = buildStandaloneHtml(standaloneInput);
check('starts with a doctype', standalone.startsWith('<!doctype html>'), true);
check('declares the language', standalone.includes('<html lang="zh-CN">'), true);
check('carries the title', standalone.includes('<title>简历_张三</title>'), true);
check('inlines the body markup', standalone.includes('<h2>张三</h2>'), true);
check('applies the theme class', standalone.includes('class="rs-preview theme-classic layout-paper"'), true);
check('wraps the body in the paper', standalone.includes('<div class="rs-paper">'), true);
check('inlines the document css', standalone.includes('@page { size: A4; margin: 15mm; }'), true);
check('classic uses its 15px body in HTML', standalone.includes('--rs-font-size: 15px;'), true);
check('links both weights of the webfont', (standalone.match(/<link rel="stylesheet"/g) ?? []).length, 2);
// A chunked 中文网字计划 font needs one link, not two — and the link must be the
// exact folder that exists on the CDN.
const zhuqueHtml = buildStandaloneHtml({
  ...standaloneInput,
  config: normalizeResumeConfig({ fontId: 'zhuque-fangsong' })
});
check('a chunked webfont adds exactly one link', (zhuqueHtml.match(/<link rel="stylesheet"/g) ?? []).length, 1);
check(
  'that link is the verified CDN path',
  zhuqueHtml.includes(
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@chinese-fonts/zqfs@3.0.0/dist/ZhuqueFangsong-Regular/result.css" />'
  ),
  true
);
check('and the exported document uses its family as the css variable', zhuqueHtml.includes('--rs-font-family: "Zhuque Fangsong (technical preview)", FangSong'), true);
check(
  'a system font adds no link at all',
  (buildStandaloneHtml({ ...standaloneInput, config: normalizeResumeConfig({ fontId: 'system' }) }).match(/<link rel="stylesheet"/g) ?? []).length,
  0
);
check(
  'the title is escaped',
  buildStandaloneHtml({ ...standaloneInput, title: '<script>x</script>' }).includes('<title>&lt;script&gt;x&lt;/script&gt;</title>'),
  true
);
check('it closes the document', standalone.trimEnd().endsWith('</html>'), true);
check('standalone mime type', STANDALONE_HTML_MIME, 'text/html;charset=utf-8');

section('resume photo');
check('no photo yields no markup', buildPhotoMarkup(null), '');
check('a blank src yields no markup', buildPhotoMarkup({ src: '' }), '');
const photoMarkup = buildPhotoMarkup({ src: 'data:image/png;base64,AAA' });
check('markup is a figure', photoMarkup.startsWith('<figure class="rs-photo"'), true);
check('the theme controls the photo frame', photoMarkup.includes('style='), false);
check('markup embeds the data url', photoMarkup.includes('src="data:image/png;base64,AAA"'), true);
check('markup closes the figure', photoMarkup.endsWith('</figure>'), true);
check(
  'a quote inside the src is escaped',
  buildPhotoMarkup({ src: 'x" onerror="alert(1)' }).includes('&quot;'),
  true
);
check('markup never contains a script tag', photoMarkup.includes('<script'), false);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
