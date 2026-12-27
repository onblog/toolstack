/**
 * Markdown resume builder — the pure parts.
 *
 * Ported from the standalone `markdown-resume-html` project (a jQuery-free but
 * still 2015-flavoured page that pasted a `<style>` blob into `document.head`
 * on every change). Here the configurable values are computed once as CSS
 * custom properties, so preview and print read exactly the same source and the
 * print path needs no separate stylesheet.
 *
 * Two things were changed rather than copied:
 *
 * 1. The original shipped five woff2 files, including Microsoft YaHei (10 MB)
 *    and PingFang (6.8 MB each) — both commercial, neither redistributable. It
 *    also declared "Source Han Sans/Serif" faces backed by 3 KB files, so
 *    choosing them silently fell back to the system font. Everything now comes
 *    from system stacks, the jsDelivr @fontsource mirrors, or the 中文网字计划
 *    chunked packages — every family here is open-licensed.
 * 2. Its `font preload` block called `$('body')` while jQuery was never
 *    loaded, so that code threw on every page load.
 */

import { industryTemplates, portraitTemplates, templateClasses, typography, type ResumeTheme } from './resume-templates.ts';
export type { ResumeTheme } from './resume-templates.ts';

export type ResumeFontKind = 'system' | 'webfont';

/**
 * `universal` fonts are fetched from a CDN, so every visitor sees the same
 * glyphs; `local` fonts rely on whatever the device already has. The split is
 * surfaced in the picker because it is the difference between a PDF that looks
 * identical everywhere and one that quietly falls back.
 */
export type ResumeFontScope = 'universal' | 'local';

export interface ResumeFont {
  id: string;
  kind: ResumeFontKind;
  scope: ResumeFontScope;
  label: { en: string; zh: string };
  /** CSS `font-family` stack for the preview and the print output. */
  stack: string;
  /** Stylesheets to pull in when this font is selected (webfonts only). */
  stylesheets?: string[];
  /** The family name to probe with `document.fonts.load`. */
  family?: string;
  license?: string;
  note?: { en: string; zh: string };
}

const CDNJS = 'https://cdn.jsdelivr.net/npm';
const FONTSOURCE = `${CDNJS}/@fontsource`;
/** Regular plus a real bold face — resume headings need both. */
const notoStylesheets = (pkg: string, version: string): string[] => [
  `${FONTSOURCE}/${pkg}@${version}/400.css`,
  `${FONTSOURCE}/${pkg}@${version}/700.css`
];
/**
 * The 中文网字计划 (Chinese Webfont Project) slices each font into ~90 woff2
 * chunks behind one `result.css`, served from npm through jsDelivr like the
 * @fontsource mirrors. Same idea — the browser downloads only the slices needed
 * for the characters actually used — but weight and family metadata come from a
 * single file, and these fonts ship Regular only.
 */
const chineseWebfont = (pkg: string, version: string, folder: string): string[] => [
  `${CDNJS}/@chinese-fonts/${pkg}@${version}/dist/${folder}/result.css`
];

export const resumeFonts: ResumeFont[] = [
  {
    id: 'system',
    kind: 'system',
    scope: 'local',
    label: { en: 'System default', zh: '系统默认' },
    stack:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
    note: { en: 'No download at all.', zh: '零下载，用本机字体。' }
  },
  {
    id: 'source-han-sans',
    kind: 'webfont',
    scope: 'universal',
    label: { en: 'Source Han Sans', zh: '思源黑体' },
    stack: '"Noto Sans SC", -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
    family: 'Noto Sans SC',
    stylesheets: notoStylesheets('noto-sans-sc', '5.3.0'),
    license: 'SIL OFL 1.1',
    note: { en: 'Neutral and screen-friendly — the safest resume body.', zh: '中性耐看，最适合做简历正文。' }
  },
  {
    id: 'source-han-serif',
    kind: 'webfont',
    scope: 'universal',
    label: { en: 'Source Han Serif', zh: '思源宋体' },
    stack: '"Noto Serif SC", "Songti SC", SimSun, "Source Han Serif SC", serif',
    family: 'Noto Serif SC',
    stylesheets: notoStylesheets('noto-serif-sc', '5.3.0'),
    license: 'SIL OFL 1.1',
    note: { en: 'Print-like and formal — good for traditional industries.', zh: '接近印刷体，适合传统行业。' }
  },
  {
    id: 'lxgw-wenkai',
    kind: 'webfont',
    scope: 'universal',
    label: { en: 'LXGW WenKai (kai)', zh: '霞鹜文楷（楷体）' },
    stack: '"LXGW WenKai", KaiTi, STKaiti, "Noto Serif SC", serif',
    family: 'LXGW WenKai',
    // This one is a standalone npm package, not a @fontsource scope, and it
    // names its entry points after the weight rather than 400.css / 700.css.
    stylesheets: [
      `${CDNJS}/lxgw-wenkai-webfont@1.7.0/lxgwwenkai-regular.css`,
      `${CDNJS}/lxgw-wenkai-webfont@1.7.0/lxgwwenkai-bold.css`
    ],
    license: 'SIL OFL 1.1',
    note: {
      en: 'An open kai (regular script) face — the cross-platform stand-in for the system KaiTi.',
      zh: '开源楷体，用来跨系统替代系统楷体。'
    }
  },
  {
    id: 'lxgw-neo-zhisong',
    kind: 'webfont',
    scope: 'universal',
    label: { en: 'LXGW Neo ZhiSong (song)', zh: '霞鹜新致宋（宋体）' },
    stack: '"LXGW Neo ZhiSong", "Songti SC", SimSun, "Noto Serif SC", serif',
    family: 'LXGW Neo ZhiSong',
    stylesheets: chineseWebfont('lxgw-neo-zhi-song', '2.0.0', 'LXGWNeoZhiSong'),
    license: 'IPA Font License 1.0',
    note: {
      en: 'A modern song serif derived from IPAmj Mincho — heavier and easier on the eye than SimSun.',
      zh: '源自 IPAmj 明朝体的现代宋体，比系统宋体更饱满、屏幕可读性更好。仅 Regular 一个字重。'
    }
  },
  {
    id: 'zhuque-fangsong',
    kind: 'webfont',
    scope: 'universal',
    label: { en: 'Zhuque Fangsong', zh: '朱雀仿宋' },
    stack: '"Zhuque Fangsong (technical preview)", FangSong, STFangsong, "Noto Serif SC", serif',
    family: 'Zhuque Fangsong (technical preview)',
    stylesheets: chineseWebfont('zqfs', '3.0.0', 'ZhuqueFangsong-Regular'),
    license: 'SIL OFL 1.1',
    note: {
      en: 'The first open-source fangsong — official-document feel without needing the system face.',
      zh: '第一个开源仿宋，不装系统字体也能有公文气质。仍是技术预览版，只有 Regular 字重。'
    }
  },
  {
    id: 'pingfang',
    kind: 'system',
    scope: 'local',
    label: { en: 'PingFang SC (macOS)', zh: '苹方（macOS）' },
    stack: '"PingFang SC", "Hiragino Sans GB", "Heiti SC", "Noto Sans SC", sans-serif',
    note: { en: 'Ships with macOS only — falls back elsewhere.', zh: '仅 macOS 自带，其它系统会回退。' }
  },
  {
    id: 'yahei',
    kind: 'system',
    scope: 'local',
    label: { en: 'Microsoft YaHei (Windows)', zh: '微软雅黑（Windows）' },
    stack: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif',
    note: { en: 'Ships with Windows only — falls back elsewhere.', zh: '仅 Windows 自带，其它系统会回退。' }
  },
  {
    id: 'songti',
    kind: 'system',
    scope: 'local',
    label: { en: 'Songti / SimSun', zh: '宋体' },
    stack: '"Songti SC", SimSun, "Noto Serif SC", serif',
    note: { en: 'The classic Chinese serif.', zh: '最经典的中文衬线体。' }
  },
  {
    id: 'heiti',
    kind: 'system',
    scope: 'local',
    label: { en: 'Heiti / SimHei', zh: '黑体' },
    stack: 'SimHei, "Heiti SC", "Heiti TC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
    note: {
      en: 'The plain, uniform gothic. Windows has SimHei; macOS substitutes Heiti SC.',
      zh: '笔画均匀、无衬线的黑体。Windows 是 SimHei，macOS 回退到 Heiti SC。'
    }
  },
  {
    id: 'kaiti',
    kind: 'system',
    scope: 'local',
    label: { en: 'Kaiti (regular script)', zh: '楷体' },
    stack: 'KaiTi, "Kaiti SC", "Kaiti TC", STKaiti, "TW-Kai", "Noto Serif SC", serif',
    note: {
      en: 'Handwritten-brush regular script — warm, but the least formal for a resume.',
      zh: '毛笔楷书底子的手写感，亲切但正式度最低，适合设计/教育类岗位。'
    }
  },
  {
    id: 'fangsong',
    kind: 'system',
    scope: 'local',
    label: { en: 'Fangsong', zh: '仿宋' },
    stack: 'FangSong, "Fangsong SC", STFangsong, "Noto Serif SC", serif',
    note: {
      en: 'Between song and kai — the standard body face for Chinese official documents.',
      zh: '介于宋楷之间的仿宋，是中文公文的标准正文字体。'
    }
  }
];

export const resumeFontGroups: Array<{ id: ResumeFontScope; label: { en: string; zh: string } }> = [
  { id: 'universal', label: { en: 'Same on every device (loaded from a CDN)', zh: '跨系统一致（在线加载）' } },
  { id: 'local', label: { en: 'Uses this device’s own font', zh: '仅本机字体（换设备可能回退）' } }
];

export const DEFAULT_RESUME_FONT_ID = 'system';

export const findResumeFont = (id: string): ResumeFont =>
  resumeFonts.find((font) => font.id === id) ?? resumeFonts.find((font) => font.id === DEFAULT_RESUME_FONT_ID)!;

export const resumeThemes: ResumeTheme[] = [
  {
    id: 'default', layout: 'paper', accent: '#2c3e50', label: { en: 'Default', zh: '默认' },
    typography: typography('system', 14, 26, 18, 16, 1.5, 0.5),
    note: { en: 'Left-aligned name and fine dividers.', zh: '左对齐姓名与细分隔线。' }
  },
  {
    id: 'modern', layout: 'aside', accent: '#175d94', label: { en: 'Bay', zh: '海湾蓝' },
    typography: typography('system', 13, 21, 17, 15, 1.5, 0.25),
    note: { en: 'Full-height blue profile rail.', zh: '深蓝信息侧栏。' }
  },
  {
    id: 'classic', layout: 'paper', accent: '#25282e', label: { en: 'Press', zh: '墨印' },
    typography: typography('songti', 15, 28, 20, 17, 1.5, 0.5),
    note: { en: 'Centred name and fine rules.', zh: '姓名居中，单线分隔章节。' }
  },
  {
    id: 'minimal', layout: 'path', accent: '#12685d', label: { en: 'Mint', zh: '薄荷' },
    typography: typography('system', 14, 26, 19, 16, 1.6, 0.5),
    note: { en: 'Connected milestone dots.', zh: '圆点串联各段经历。' }
  },
  {
    id: 'elegant', layout: 'studio', accent: '#92425d', label: { en: 'Rose', zh: '蔷薇' },
    typography: typography('songti', 15, 29, 20, 17, 1.6, 0.5),
    note: { en: 'Centred portrait and editorial headings.', zh: '居中肖像与杂志式章节。' }
  },
  {
    id: 'professional', layout: 'panel', accent: '#213c61', label: { en: 'Navy', zh: '深海' },
    typography: typography('system', 14, 27, 19, 16, 1.5, 0.25),
    note: { en: 'Dark masthead and framed sections.', zh: '深色页首与独立章节。' }
  },
  {
    id: 'plum', layout: 'columns', accent: '#62429b', label: { en: 'Wisteria', zh: '紫藤' },
    typography: typography('system', 14, 27, 18, 16, 1.5, 0.5),
    note: { en: 'Paired summaries above full-width experience.', zh: '双栏摘要与通栏经历。' }
  },
  {
    id: 'amber', layout: 'number', accent: '#99500c', label: { en: 'Amber', zh: '琥珀' },
    typography: typography('system', 14, 26, 19, 16, 1.5, 0.5),
    note: { en: 'Large chapter numbers.', zh: '左侧大号章节索引。' }
  },
  {
    id: 'forest', layout: 'record', accent: '#215440', label: { en: 'Pine', zh: '松林' },
    typography: typography('system', 14, 25, 17, 15, 1.4, 0.25),
    note: { en: 'Profile table with row labels.', zh: '标准履历表与侧边表头。' }
  },
  {
    id: 'slate', layout: 'margin', accent: '#475569', label: { en: 'Type', zh: '铅字' },
    typography: typography('system', 14, 26, 17, 15, 1.5, 0.5),
    note: { en: 'Right margin labels.', zh: '右侧标题与左侧正文。' }
  },
  ...portraitTemplates,
  ...industryTemplates
];

export const DEFAULT_RESUME_THEME_ID = 'default';

export const findResumeTheme = (id: string): ResumeTheme =>
  resumeThemes.find((theme) => theme.id === id) ?? resumeThemes[0];

export interface TitleColor {
  id: string;
  label: { en: string; zh: string };
  /** Heading text colour. */
  title: string;
  /** Colour of the H2 rule and horizontal rules. */
  line: string;
}

export const titleColors: TitleColor[] = [
  { id: 'default', label: { en: 'Ink', zh: '默认' }, title: '#2c3e50', line: '#2c3e50' },
  { id: 'black', label: { en: 'Black', zh: '黑色' }, title: '#000000', line: '#000000' },
  { id: 'slate', label: { en: 'Slate', zh: '石板灰' }, title: '#475569', line: '#64748b' },
  { id: 'navy', label: { en: 'Navy', zh: '藏青蓝' }, title: '#1e3a5f', line: '#365a86' },
  { id: 'royal', label: { en: 'Royal blue', zh: '宝蓝' }, title: '#1d4ed8', line: '#3565de' },
  { id: 'blue', label: { en: 'Blue', zh: '蓝色' }, title: '#2980b9', line: '#3498db' },
  { id: 'teal', label: { en: 'Teal', zh: '青绿' }, title: '#0f766e', line: '#0d9488' },
  { id: 'forest', label: { en: 'Forest green', zh: '墨绿' }, title: '#166044', line: '#238561' },
  { id: 'green', label: { en: 'Green', zh: '绿色' }, title: '#27ae60', line: '#2ecc71' },
  { id: 'brown', label: { en: 'Coffee brown', zh: '咖啡棕' }, title: '#754c35', line: '#976c51' },
  { id: 'gold', label: { en: 'Antique gold', zh: '古铜金' }, title: '#87600e', line: '#ad8128' },
  { id: 'orange', label: { en: 'Orange', zh: '橙色' }, title: '#d35400', line: '#e67e22' },
  { id: 'purple', label: { en: 'Purple', zh: '紫色' }, title: '#8e44ad', line: '#9b59b6' },
  { id: 'rose', label: { en: 'Rose', zh: '玫瑰粉' }, title: '#b83265', line: '#d64e7d' },
  { id: 'burgundy', label: { en: 'Burgundy', zh: '酒红' }, title: '#88213e', line: '#ac3654' },
  { id: 'red', label: { en: 'Red', zh: '红色' }, title: '#c0392b', line: '#e74c3c' }
];

export const DEFAULT_TITLE_COLOR_ID = 'default';

export const findTitleColor = (id: string): TitleColor =>
  titleColors.find((color) => color.id === id) ?? titleColors[0];

export const RESUME_FONT_SIZE_MIN = 10;
export const RESUME_FONT_SIZE_MAX = 30;

export const fontSizes: number[] = Array.from(
  { length: RESUME_FONT_SIZE_MAX - RESUME_FONT_SIZE_MIN + 1 },
  (_, index) => RESUME_FONT_SIZE_MIN + index
);

export const lineHeights = [1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2];
export const paragraphSpacings = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

/** A4 at 96 dpi, and the 15 mm page margin the original printed with. */
export const A4 = {
  widthMm: 210,
  heightMm: 297,
  marginMm: 15,
  /** 210 mm at 96 dpi. */
  widthPx: 794,
  /** 297 mm at 96 dpi. */
  heightPx: 1123,
  /** 180 mm of usable width at 96 dpi. */
  contentPx: 680
} as const;

export const pageMargins = [8, 10, 12, 15, 18, 20, 22, 25];
export const letterSpacings = [-0.5, -0.25, 0, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3];
export const bodyWeights = [400, 500, 700];
export const headingWeights = [400, 500, 700, 800];
type TemplateValue = number | 'default';

export interface ResumeConfig {
  pageMargin: number;
  letterSpacing: TemplateValue;
  headingBefore: TemplateValue;
  headingAfter: TemplateValue;
  bodyWeight: TemplateValue;
  headingWeight: TemplateValue;
  fontId: string;
  globalFontSize: number;
  h1FontSize: number;
  h2FontSize: number;
  h3FontSize: number;
  lineHeight: number;
  paragraphSpacing: number;
  listLineHeight: number;
  titleColorId: string;
  bodyColorId: string;
  themeId: string;
}

/** A fresh copy on every selection, even when reselecting the active template. */
export function templateDefaults(themeId: string): ResumeConfig {
  const theme = findResumeTheme(themeId);
  return {
    pageMargin: A4.marginMm,
    letterSpacing: 'default',
    headingBefore: 'default',
    headingAfter: 'default',
    bodyWeight: 'default',
    headingWeight: 'default',
    ...theme.typography,
    listLineHeight: theme.typography.lineHeight,
    titleColorId: DEFAULT_TITLE_COLOR_ID,
    bodyColorId: DEFAULT_TITLE_COLOR_ID,
    themeId: theme.id
  };
}

export function resumeClasses(config: ResumeConfig): string {
  const base = `rs-preview ${templateClasses(findResumeTheme(config.themeId))}`;
  return [
    base,
    config.bodyColorId !== DEFAULT_TITLE_COLOR_ID && 'rs-custom-body',
    config.letterSpacing !== 'default' && 'rs-tracking',
    config.headingBefore !== 'default' && 'rs-heading-before',
    config.headingAfter !== 'default' && 'rs-heading-after',
    config.bodyWeight !== 'default' && 'rs-body-weight',
    config.headingWeight !== 'default' && 'rs-heading-weight'
  ].filter(Boolean).join(' ');
}

export const DEFAULT_RESUME_CONFIG = templateDefaults(DEFAULT_RESUME_THEME_ID);

export const clamp = (value: number | string, min: number, max: number): number => {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? Math.min(max, Math.max(min, numeric)) : min;
};

/** Snaps an arbitrary number onto the nearest allowed step of a picker. */
export const snapTo = (value: number | string, allowed: number[], fallback: number): number => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return allowed.reduce(
    (best, candidate) => (Math.abs(candidate - numeric) < Math.abs(best - numeric) ? candidate : best),
    fallback
  );
};

export const normalizeResumeConfig = (input: Partial<ResumeConfig>): ResumeConfig => {
  const defaults = templateDefaults(input.themeId ?? DEFAULT_RESUME_THEME_ID);
  const lineHeight = snapTo(input.lineHeight ?? defaults.lineHeight, lineHeights, defaults.lineHeight);
  const size = (value: number) => Math.round(clamp(value, RESUME_FONT_SIZE_MIN, RESUME_FONT_SIZE_MAX));
  const optional = (value: unknown, allowed: number[]): TemplateValue =>
    allowed.some(step => String(step) === String(value)) ? Number(value) : 'default';
  return {
    pageMargin: snapTo(input.pageMargin ?? defaults.pageMargin, pageMargins, defaults.pageMargin),
    letterSpacing: optional(input.letterSpacing, letterSpacings),
    headingBefore: optional(input.headingBefore, paragraphSpacings),
    headingAfter: optional(input.headingAfter, paragraphSpacings),
    bodyWeight: optional(input.bodyWeight, bodyWeights),
    headingWeight: optional(input.headingWeight, headingWeights),
    fontId: findResumeFont(input.fontId ?? defaults.fontId).id,
    globalFontSize: size(input.globalFontSize ?? defaults.globalFontSize),
    h1FontSize: size(input.h1FontSize ?? defaults.h1FontSize),
    h2FontSize: size(input.h2FontSize ?? defaults.h2FontSize),
    h3FontSize: size(input.h3FontSize ?? defaults.h3FontSize),
    lineHeight,
    paragraphSpacing: snapTo(input.paragraphSpacing ?? defaults.paragraphSpacing, paragraphSpacings, defaults.paragraphSpacing),
    // Older drafts used the body line height for lists.
    listLineHeight: snapTo(input.listLineHeight ?? lineHeight, lineHeights, lineHeight),
    titleColorId: findTitleColor(input.titleColorId ?? defaults.titleColorId).id,
    bodyColorId: findTitleColor(input.bodyColorId ?? defaults.bodyColorId).id,
    themeId: defaults.themeId
  };
};

/**
 * The config as CSS custom properties. Preview and print share one element, so
 * a single set of variables covers both — which is what the original tried to
 * do by regenerating a `@media print` block on every keystroke.
 */
export const resumeVariables = (config: ResumeConfig): Record<string, string> => {
  const color = findTitleColor(config.titleColorId);
  const theme = findResumeTheme(config.themeId);
  const accent = config.titleColorId === DEFAULT_TITLE_COLOR_ID ? theme.accent : null;
  // Reset every custom property when switching back to the template palette.
  // "initial" makes var() use its original, template-specific fallback.
  const mix = (weight: number, base = 'white') =>
    accent ? 'initial' : `color-mix(in srgb, ${color.title} ${weight}%, ${base})`;
  const font = findResumeFont(config.fontId);
  return {
    '--rs-margin': config.pageMargin + 'mm',
    '--rs-tracking': config.letterSpacing === 'default' ? 'initial' : config.letterSpacing + 'px',
    '--rs-before': config.headingBefore === 'default' ? 'initial' : config.headingBefore + 'em',
    '--rs-after': config.headingAfter === 'default' ? 'initial' : config.headingAfter + 'em',
    '--rs-body-weight': config.bodyWeight === 'default' ? 'initial' : String(config.bodyWeight),
    '--rs-heading-weight': config.headingWeight === 'default' ? 'initial' : String(config.headingWeight),
    '--rs-font-family': font.stack,
    '--rs-font-size': `${config.globalFontSize}px`,
    '--rs-h1-size': `${config.h1FontSize}px`,
    '--rs-h2-size': `${config.h2FontSize}px`,
    '--rs-h3-size': `${config.h3FontSize}px`,
    '--rs-line-height': String(config.lineHeight),
    '--rs-list-line-height': String(config.listLineHeight),
    '--rs-paragraph': `${config.paragraphSpacing}em`,
    '--rs-body-color': config.bodyColorId === DEFAULT_TITLE_COLOR_ID ? 'initial' : findTitleColor(config.bodyColorId).title,
    '--rs-title-color': accent ?? color.title,
    '--rs-line-color': accent ?? color.line,
    ...(theme.layout === 'portrait' && {
      '--rs-pale': mix(5),
      '--rs-tint': mix(11),
      '--rs-band': mix(19),
      '--rs-detail': mix(48),
      '--rs-solid': mix(75, 'black'),
      '--rs-deep': mix(58, 'black')
    })
  };
};

/* ------------------------------------------------------------- file naming */

const stripInlineMarkup = (value: string): string =>
  value
    .replace(/\bicon:[a-z-]+\s+/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Pulls a name out of the resume for the exported file name. A heading wins,
 * then a bold run; anything else returns an empty string so the caller can fall
 * back to a generic name rather than printing a paragraph into the file name.
 */
export const resumeName = (markdown: string): string => {
  const lines = (markdown ?? '').replace(/\r\n?/g, '\n').split('\n');

  for (const line of lines) {
    const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    if (!heading) continue;
    const text = stripInlineMarkup(heading[1]);
    if (text !== '') return trimName(text);
  }

  for (const line of lines) {
    const bold = /\*\*([^*]+)\*\*/.exec(line);
    if (!bold) continue;
    const text = stripInlineMarkup(bold[1]);
    if (text !== '') return trimName(text);
  }

  return '';
};

/**
 * Keeps a name usable as a file name: the bracketed romanisation the sample
 * resumes use is dropped, and an over-long heading is cut rather than rejected.
 */
export const trimName = (value: string): string => {
  const withoutParens = value.replace(/[（(][^）)]*[）)]/g, ' ').replace(/\s+/g, ' ').trim();
  const base = withoutParens === '' ? value : withoutParens;
  const cleaned = base
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 20 ? cleaned.slice(0, 20).trim() : cleaned;
};

export const pad2 = (value: number): string => String(value).padStart(2, '0');

/** `2026-02-13`, or `20260213` when separators are not wanted. */
export const stampFor = (now: Date, separator = '-'): string =>
  [now.getFullYear(), pad2(now.getMonth() + 1), pad2(now.getDate())].join(separator);

export const DEFAULT_RESUME_NAME = '简历';

export const resumeFileName = (markdown: string, now: Date): string => {
  const name = resumeName(markdown);
  const stamp = stampFor(now);
  return name === '' ? `${DEFAULT_RESUME_NAME}_${stamp}` : `${DEFAULT_RESUME_NAME}_${name}_${stamp}`;
};

/* --------------------------------------------------------------- sample doc */

export const SAMPLE_RESUME = `# 张三 (San Zhang)

icon:phone 13800000000　 icon:email zhangsan@example.com　 icon:location 上海

**求职意向**：后端工程师（架构设计 / 工程研发方向）

## icon:user 个人总结

5 年后端系统设计与开发经验，熟悉 Java 技术栈、微服务架构与分布式系统。负责过日订单量百万级的交易链路，擅长定位性能瓶颈与推进工程规范落地。

## icon:skills 专业技能

- **编程语言**：Java（精通）、Python（熟练）、SQL（熟练）
- **核心框架**：Spring Boot、Spring Cloud、MyBatis
- **中间件**：Kafka、RabbitMQ、Redis Cluster、Elasticsearch
- **基础设施**：Docker、Kubernetes、Nginx、Jenkins
- **数据库**：MySQL（精通）、PostgreSQL、MongoDB

## icon:work 工作经历

**高级后端工程师** | 某某科技有限公司 | 上海
*2021 年 3 月 - 至今*

- 主导订单处理微服务的重构，日处理订单超百万，系统可用性 99.99%。
- 通过引入分布式缓存与异步处理，将平均响应时间从 500ms 降至 150ms。
- 参与搭建基于 Kubernetes 的 CI/CD 流水线，实现自动化部署与弹性伸缩。
- 负责代码评审与技术攻关，指导初级工程师成长。

**后端工程师** | 某某信息技术有限公司 | 北京
*2019 年 7 月 - 2021 年 2 月*

- 参与企业级 CRM 系统开发，负责客户管理与销售机会模块。
- 设计并实现跨系统数据同步模块，保证多源数据一致性。
- 编写单元测试与集成测试，保障代码质量。

## icon:project 项目经验

**智能推荐引擎**

技术栈：Java、Spring Boot、Spark MLlib、Kafka、Elasticsearch
2022 年 5 月 - 2022 年 12 月

- **项目描述**：为电商平台构建实时个性化商品推荐引擎。
- **我的职责**：负责用户行为数据的实时处理，设计并实现混合推荐算法。
- **项目成果**：点击转化率提升 15%，平均停留时长增加 10%。

## icon:school 教育背景

**计算机科学与技术 硕士** | 某某邮电大学 | 北京
*2016 年 9 月 - 2019 年 6 月*

- 主修课程：高级算法设计、分布式计算、机器学习、数据挖掘

**计算机科学与技术 学士** | 某某理工大学 | 武汉
*2012 年 9 月 - 2016 年 6 月*

- 荣誉：国家奖学金、省级优秀学生干部

## icon:code 开源贡献

- **GitHub**：[github.com/example](https://github.com/example)（某开源项目的贡献者）
- **技术博客**：[blog.example.com](https://blog.example.com)（后端与微服务方向）
`;

/* ---------------------------------------------------------- standalone html */

/**
 * Escapes text for a text node or a double-quoted attribute. `&` has to go
 * first, otherwise the escapes introduced below would be escaped again.
 */
export const escapeHtml = (value: string): string =>
  (value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export interface StandaloneResumeInput {
  /** Document title; also what a browser suggests as the saved file name. */
  title: string;
  /** Preview markup, already sanitised by the workspace script. */
  bodyHtml: string;
  config: ResumeConfig;
  /** The contents of resume-document.css, inlined verbatim. */
  documentCss: string;
  lang: string;
}

/**
 * Builds a self-contained HTML resume: one file, no build step, printable
 * straight from the browser. The config becomes `:root` custom properties and
 * the document CSS is inlined, so the file keeps looking the same even though
 * it no longer has the tool page around it.
 */
export const buildStandaloneHtml = (input: StandaloneResumeInput): string => {
  const font = findResumeFont(input.config.fontId);
  const declared = Object.entries(resumeVariables(input.config))
    .map(([name, value]) => `      ${name}: ${value};`)
    .join('\n');
  const links = (font.stylesheets ?? [])
    .map((href) => `    <link rel="stylesheet" href="${escapeHtml(href)}" />`)
    .join('\n');

  return [
    '<!doctype html>',
    `<html lang="${escapeHtml(input.lang)}">`,
    '  <head>',
    '    <meta charset="utf-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
    `    <title>${escapeHtml(input.title)}</title>`,
    links,
    '    <style>',
    '      :root {',
    declared,
    '      }',
    '',
    '      body {',
    '        margin: 0;',
    '        padding: 24px 12px;',
    '        background: #eef2f7;',
    '      }',
    '',
    '      @media print {',
    '        body { padding: 0; background: #fff; }',
    '      }',
    '',
    input.documentCss,
    '    </style>',
    '  </head>',
    '  <body>',
    '    <div class="rs-paper">',
    `      <article class="${resumeClasses(input.config)}">`,
    input.bodyHtml,
    '      </article>',
    '    </div>',
    '  </body>',
    '</html>',
    ''
  ].join('\n');
};

export const STANDALONE_HTML_MIME = 'text/html;charset=utf-8';

/* ----------------------------------------------------------------- resume photo */

export interface ResumePhoto {
  /** Data URL, already downscaled before it reaches storage. */
  src: string;
}

export const buildPhotoMarkup = (photo: ResumePhoto | null): string => {
  if (!photo || photo.src === '') return '';
  return (
    `<figure class="rs-photo">` +
    `<img src="${escapeHtml(photo.src)}" alt="" decoding="async" />` +
    '</figure>'
  );
};

const promptInstructions = {
  zh: `请根据我提供的真实经历和目标岗位，写一份简洁的中文 Markdown 简历。信息不足时先向我提问，不编造经历或数据。定稿只输出 Markdown 正文，不要代码围栏。
- 第一行写「# 姓名」，只用一次。下一行写联系方式，例如「icon:phone 电话 | icon:email 邮箱 | icon:location 城市」。
- 用「## icon:work 工作经历」这样的二级标题分区，模板自动设置标题样式和分隔线，无需再写 ---。图标代码后留一个空格。
- 用「### 公司或项目名称」写小标题。经历按时间倒序，用「- 」列出行动和成果，关键词用 **加粗**。段落间空一行，不用 HTML。`,
  en: `Write a concise Markdown resume based on my experience and target role. Ask for missing details first. Never invent facts or metrics. Return only the finished Markdown without code fences.
- Use one # Name heading, then contact details such as icon:phone Phone | icon:email Email | icon:location City.
- Use ## icon:work Experience for sections. The template styles section dividers automatically, so omit ---. Leave a space after each icon code.
- Use ### Company or project for subheadings. List recent roles first. Use - bullets for actions and results, **bold** for key terms and blank lines between paragraphs. Avoid HTML.`
};

export function resumePrompt(locale: 'zh' | 'en', icons: readonly { id: string; zh: string; en: string }[]) {
  const guide = locale === 'zh'
    ? '可用图标如下，按需选用，保留英文代码，每个标题最多用一个图标。'
    : 'Choose only relevant icons from this list. Keep the codes unchanged and use at most one per heading.';
  const list = icons.map(icon => `icon:${icon.id} ${icon[locale]}`).join(locale === 'zh' ? '、' : ', ');
  return `${promptInstructions[locale]}\n\n${guide}\n${list}`;
}

// In a resume, leading spaces align text. Keep Markdown nesting and fenced
// code intact, and leave one separator after each heading or list marker.
export function prepareResumeMarkdown(source: string): string {
  let fence = '';
  const spaces = (n: number) => '&#160;'.repeat(n);
  return source.split('\n').map(line => {
    const delimiter = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (delimiter && delimiter[1][0] === fence[0] && delimiter[1].length >= fence.length && !delimiter[2].trim()) fence = '';
      return line;
    }
    if (delimiter) {
      fence = delimiter[1];
      return line;
    }
    const marker = /^( *(?:#{1,6}|[-+*]|\d+[.)]|>))( +)(?=\S)/.exec(line);
    if (marker) return marker[1] + ' ' + spaces(marker[2].length - 1) + line.slice(marker[0].length);
    return line.replace(/^ {2,}(?=[^\s`~|<>])/, indent => spaces(indent.length));
  }).join('\n');
}

// Try mild spacing changes before reducing type, then use the remaining
// spacing range only as a last resort. Never enlarge a manual setting.
export function* onePageCandidates(original: ResumeConfig): Generator<ResumeConfig> {
  const current = { ...original };
  function* tighten(line: number, gap: number) {
    while (current.lineHeight > line || current.listLineHeight > line || current.paragraphSpacing > gap) {
      if (current.paragraphSpacing > gap) {
        current.paragraphSpacing = paragraphSpacings[paragraphSpacings.indexOf(current.paragraphSpacing) - 1];
        yield { ...current };
      }
      for (const key of ['listLineHeight', 'lineHeight'] as const) {
        if (current[key] <= line) continue;
        current[key] = lineHeights[lineHeights.indexOf(current[key]) - 1];
        yield { ...current };
      }
    }
  }
  // Keep the template's native spacing unless the user explicitly expanded it.
  for (const key of ['letterSpacing', 'headingBefore', 'headingAfter'] as const) {
    const value = current[key];
    const target = key === 'letterSpacing' ? 0 : .25;
    if (value !== 'default' && value > target) {
      current[key] = target;
      yield { ...current };
    }
  }
  for (const margin of [15, 12, 10]) {
    if (current.pageMargin > margin) {
      current.pageMargin = margin;
      yield { ...current };
    }
  }
  yield* tighten(1.3, .25);
  const sizes = ['globalFontSize', 'h1FontSize', 'h2FontSize', 'h3FontSize'] as const;
  const floors = [10, 18, 14, 12];
  while (sizes.some((key, i) => current[key] > floors[i])) {
    sizes.forEach((key, i) => {
      if (current[key] > floors[i]) current[key] = Math.max(floors[i], Math.round(current[key] * .93));
    });
    yield { ...current };
  }
  if (current.pageMargin > pageMargins[0]) {
    current.pageMargin = pageMargins[0];
    yield { ...current };
  }
  yield* tighten(1.1, 0);
}

/** Stop at the first one-page layout, or keep the tightest supported settings. */
export function fitResume(original: ResumeConfig, fits: (candidate: ResumeConfig) => boolean): ResumeConfig {
  let result = original;
  for (const candidate of onePageCandidates(original)) {
    result = candidate;
    if (fits(candidate)) break;
  }
  return result;
}
