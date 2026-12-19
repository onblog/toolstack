/**
 * Text-to-image ("字图生成器") geometry and colour maths.
 *
 * Ported from the standalone `font2image` project, which rendered a
 * contenteditable surface with html2canvas and then threw the bitmap away
 * behind a modal. This version draws straight onto a canvas instead, so the
 * export is the real thing rather than a screenshot of the DOM.
 *
 * Everything in this module is deterministic: line breaking, alignment,
 * canvas sizing and gradient endpoints are computed from numbers only, and the
 * per-character widths are injected as a callback. The canvas calls themselves
 * live in `src/scripts/text-image.ts`, which keeps this file assertable from
 * Node with `npm run verify:text-image`.
 */

export type TextAlign = 'left' | 'center' | 'right';
export type ImageFormat = 'png' | 'jpeg' | 'webp';
export type BackgroundMode = 'solid' | 'gradient' | 'transparent';
export type CanvasMode = 'auto' | 'preset' | 'custom';
export type FontKind = 'system' | 'webfont';
export type FontGroup = 'system' | 'display' | 'hand';

/**
 * The @fontsource packages below are the only webfont source this tool uses.
 * Each one ships ~92 `unicode-range` slices, so the browser downloads just the
 * few 25 KB slices covering the characters actually typed — nothing is bundled
 * with the site, and no font binary lives in this repository.
 */
const FONTSOURCE = 'https://cdn.jsdelivr.net/npm/@fontsource';
const stylesheet = (pkg: string, version: string): string => `${FONTSOURCE}/${pkg}@${version}/index.css`;

export interface FontEntry {
  id: string;
  kind: FontKind;
  group: FontGroup;
  label: { en: string; zh: string };
  /** CSS `font-family` stack, quoted where needed, ready for `ctx.font`. */
  stack: string;
  /** Stylesheet that declares the family. Absent for system fonts. */
  stylesheet?: string;
  /** The single family name to wait on with `document.fonts.load`. */
  family?: string;
  license?: string;
  note?: { en: string; zh: string };
}

export const textImageFonts: FontEntry[] = [
  {
    id: 'system-sans',
    kind: 'system',
    group: 'system',
    label: { en: 'System sans', zh: '系统黑体' },
    stack: 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
    note: { en: 'Whatever the reader already has — no download.', zh: '用系统自带字体，无需下载。' }
  },
  {
    id: 'system-serif',
    kind: 'system',
    group: 'system',
    label: { en: 'System serif (Songti)', zh: '系统宋体' },
    stack: '"Songti SC", SimSun, "Noto Serif SC", "Source Han Serif SC", serif'
  },
  {
    id: 'system-kai',
    kind: 'system',
    group: 'system',
    label: { en: 'System Kai (brush regular)', zh: '系统楷体' },
    stack: 'KaiTi, "Kaiti SC", STKaiti, "TW-Kai", cursive'
  },
  {
    id: 'system-fangsong',
    kind: 'system',
    group: 'system',
    label: { en: 'System Fangsong', zh: '系统仿宋' },
    stack: 'FangSong, STFangsong, "Fangsong SC", "Noto Serif SC", serif'
  },
  {
    id: 'zcool-kuaile',
    kind: 'webfont',
    group: 'display',
    label: { en: 'ZCOOL KuaiLe', zh: '站酷快乐体' },
    stack: '"ZCOOL KuaiLe", system-ui, sans-serif',
    family: 'ZCOOL KuaiLe',
    stylesheet: stylesheet('zcool-kuaile', '5.3.0'),
    license: 'SIL OFL 1.1',
    note: { en: 'Rounded and playful — the safest pick for a title.', zh: '圆润活泼，标题首选。' }
  },
  {
    id: 'zcool-qingke-huangyou',
    kind: 'webfont',
    group: 'display',
    label: { en: 'ZCOOL QingKe HuangYou', zh: '站酷庆科黄油体' },
    stack: '"ZCOOL QingKe HuangYou", system-ui, sans-serif',
    family: 'ZCOOL QingKe HuangYou',
    stylesheet: stylesheet('zcool-qingke-huangyou', '5.3.0'),
    license: 'SIL OFL 1.1',
    note: { en: 'Heavy and blocky, in the spirit of the old Zongyiti.', zh: '厚重方正，对应原来的综艺体。' }
  },
  {
    id: 'zcool-xiaowei',
    kind: 'webfont',
    group: 'display',
    label: { en: 'ZCOOL XiaoWei', zh: '站酷小薇体' },
    stack: '"ZCOOL XiaoWei", system-ui, serif',
    family: 'ZCOOL XiaoWei',
    stylesheet: stylesheet('zcool-xiaowei', '5.3.0'),
    license: 'SIL OFL 1.1',
    note: { en: 'Tall and literary — good for long lines.', zh: '瘦长文艺，适合长句。' }
  },
  {
    id: 'ma-shan-zheng',
    kind: 'webfont',
    group: 'hand',
    label: { en: 'Ma Shan Zheng', zh: '马善政毛笔楷书' },
    stack: '"Ma Shan Zheng", cursive',
    family: 'Ma Shan Zheng',
    stylesheet: stylesheet('ma-shan-zheng', '5.3.1'),
    license: 'SIL OFL 1.1',
    note: { en: 'Brush regular, standing in for the old JianWeiTi.', zh: '毛笔楷书，对应原来的文鼎尖魏体。' }
  },
  {
    id: 'zhi-mang-xing',
    kind: 'webfont',
    group: 'hand',
    label: { en: 'Zhi Mang Xing', zh: '志莽行书' },
    stack: '"Zhi Mang Xing", cursive',
    family: 'Zhi Mang Xing',
    stylesheet: stylesheet('zhi-mang-xing', '5.3.0'),
    license: 'SIL OFL 1.1',
    note: { en: 'Running script, standing in for the old GangBiTi.', zh: '行书，对应原来的钢笔体。' }
  },
  {
    id: 'long-cang',
    kind: 'webfont',
    group: 'hand',
    label: { en: 'Long Cang', zh: '龙藏体' },
    stack: '"Long Cang", cursive',
    family: 'Long Cang',
    stylesheet: stylesheet('long-cang', '5.3.0'),
    license: 'SIL OFL 1.1',
    note: { en: 'Loose handwriting, standing in for the old ShengShengDi.', zh: '随性手写，对应原来的声声滴。' }
  },
  {
    id: 'liu-jian-mao-cao',
    kind: 'webfont',
    group: 'hand',
    label: { en: 'Liu Jian Mao Cao', zh: '刘建毛草' },
    stack: '"Liu Jian Mao Cao", cursive',
    family: 'Liu Jian Mao Cao',
    stylesheet: stylesheet('liu-jian-mao-cao', '5.3.0'),
    license: 'SIL OFL 1.1',
    note: { en: 'Wild cursive — striking but hard to read.', zh: '狂草，视觉冲击强但辨识度低。' }
  }
];

export const DEFAULT_FONT_ID = 'zcool-kuaile';

export const fontGroups: Array<{ id: FontGroup; label: { en: string; zh: string } }> = [
  { id: 'system', label: { en: 'System fonts', zh: '系统字体' } },
  { id: 'display', label: { en: 'Display webfonts', zh: '在线显示字体' } },
  { id: 'hand', label: { en: 'Handwriting webfonts', zh: '在线手写字体' } }
];

/**
 * How the fonts of the original project map onto what is available under a
 * permissive licence. The two originals without a free equivalent are noted
 * rather than quietly dropped, and CaiYunTi is reproduced by the outline
 * controls instead of by a font.
 */
export const legacyFontMap: Array<{ from: string; to: string; repro?: { en: string; zh: string } }> = [
  { from: '微软雅黑', to: 'system-sans' },
  { from: '楷体', to: 'system-kai' },
  { from: '宋体', to: 'system-serif' },
  { from: '文鼎黄阳尖魏体', to: 'ma-shan-zheng' },
  { from: '声声滴', to: 'long-cang' },
  { from: '综艺体', to: 'zcool-qingke-huangyou' },
  { from: '钢笔体', to: 'zhi-mang-xing' },
  {
    from: '彩云体',
    to: 'system-sans',
    repro: { en: 'Outline: set fill to transparent and raise the stroke width.', zh: '用轮廓参数还原：填充设为透明，再把描边调粗。' }
  },
  {
    from: '拼音体',
    to: 'system-sans',
    repro: { en: 'No free lookalike — switch to any font you like.', zh: '没有开源等价字体，可换成任意其它字体。' }
  }
];

export const findFont = (id: string): FontEntry =>
  textImageFonts.find((font) => font.id === id) ?? textImageFonts.find((font) => font.id === DEFAULT_FONT_ID)!;

export interface TextImageSpec {
  text: string;
  fontId: string;
  fontSize: number;
  /** Multiple of the font size. */
  lineHeight: number;
  letterSpacing: number;
  align: TextAlign;
  color: string;
  /** When true the fill is skipped, which is how the outline look is made. */
  outlineOnly: boolean;
  strokeWidth: number;
  strokeColor: string;
  /** Extra width of a same-colour stroke, used to fake a bolder weight. */
  bold: number;
  padding: number;
  background: BackgroundMode;
  backgroundFrom: string;
  backgroundTo: string;
  gradientAngle: number;
  canvasMode: CanvasMode;
  /** Used when `canvasMode` is `preset`. */
  presetId: string;
  canvasWidth: number;
  canvasHeight: number;
  /** Export multiplier; the preview always renders at 1. */
  scale: number;
  format: ImageFormat;
  quality: number;
  filename: string;
}

export interface CanvasPreset {
  id: string;
  label: { en: string; zh: string };
  width: number;
  height: number;
}

export const canvasPresets: CanvasPreset[] = [
  { id: 'square', label: { en: 'Square 1080 × 1080', zh: '方形 1080 × 1080' }, width: 1080, height: 1080 },
  { id: 'portrait', label: { en: 'Portrait 1080 × 1440', zh: '竖版 1080 × 1440' }, width: 1080, height: 1440 },
  { id: 'story', label: { en: 'Tall 1080 × 1920', zh: '长图 1080 × 1920' }, width: 1080, height: 1920 },
  { id: 'wide', label: { en: 'Wide 1920 × 1080', zh: '横版 1920 × 1080' }, width: 1920, height: 1080 },
  { id: 'wechat', label: { en: 'Cover 900 × 383', zh: '封面 900 × 383' }, width: 900, height: 383 }
];

export const DEFAULT_PRESET_ID = 'square';

/** Hard bounds for every numeric control, so a hostile value cannot wedge the canvas. */
export const LIMITS = {
  fontSize: [8, 400],
  lineHeight: [0.6, 4],
  letterSpacing: [-40, 120],
  strokeWidth: [0, 24],
  bold: [0, 10],
  padding: [0, 600],
  gradientAngle: [0, 360],
  canvasWidth: [64, 4096],
  canvasHeight: [64, 4096],
  quality: [0.1, 1],
  scale: [1, 4]
} as const;

/**
 * Coerces before clamping. Values arrive from DOM controls, where a `<select>`
 * hands back a string: without the coercion `Number.isFinite('2')` is false and
 * every dropdown-backed number would silently collapse to its minimum.
 */
export const clamp = (value: number | string, min: number, max: number): number => {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? Math.min(max, Math.max(min, numeric)) : min;
};

export const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Falls back rather than throwing when a colour is empty or malformed. */
export const normaliseHex = (value: string, fallback: string): string => {
  const trimmed = (value ?? '').trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  if (trimmed === 'transparent') return 'transparent';
  return fallback;
};

export const DEFAULT_FILENAME = 'text-image';

/** Strips path separators and characters that break a download on some platforms. */
export const safeFilename = (value: string, fallback = DEFAULT_FILENAME): string => {
  const cleaned = (value ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 80)
    .trim();
  return cleaned === '' ? fallback : cleaned;
};

export const mimeFor = (format: ImageFormat): string =>
  format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';

export const extensionFor = (format: ImageFormat): string => (format === 'jpeg' ? 'jpg' : format);

/** JPEG has no alpha channel, so a transparent background has to be filled. */
export const needsOpaqueBackground = (format: ImageFormat): boolean => format === 'jpeg';

export const filenameFor = (spec: Pick<TextImageSpec, 'filename' | 'format'>): string =>
  `${safeFilename(spec.filename)}.${extensionFor(spec.format)}`;

/**
 * Splits on newlines only. Long lines are *not* wrapped implicitly: the canvas
 * grows with the text, which is what the original tool did and what makes a
 * predictable export possible. Explicit line breaks stay in charge.
 */
export const splitLines = (text: string): string[] => (text ?? '').replace(/\r\n?/g, '\n').split('\n');

/** Splits into glyphs so surrogate pairs (emoji) count as one cell. */
export const glyphs = (line: string): string[] => [...line];

export const alignOffset = (lineWidth: number, contentWidth: number, align: TextAlign): number => {
  if (align === 'center') return (contentWidth - lineWidth) / 2;
  if (align === 'right') return contentWidth - lineWidth;
  return 0;
};

export interface GlyphLayout {
  /** Left edge of each glyph, relative to the start of the line. */
  offsets: number[];
  /** Total advance width, trailing letter spacing excluded. */
  width: number;
}

/**
 * Places each glyph by hand. Canvas `letterSpacing` is unevenly supported and
 * would make the preview and the export disagree, so spacing is applied here
 * instead — which also means ligatures are dropped as soon as spacing is set,
 * exactly as a designer would expect.
 */
export const glyphLayout = (line: string, widthOf: (glyph: string) => number, letterSpacing: number): GlyphLayout => {
  const parts = glyphs(line);
  const offsets: number[] = [];
  let cursor = 0;
  parts.forEach((glyph, index) => {
    offsets.push(cursor);
    cursor += widthOf(glyph);
    if (index < parts.length - 1) cursor += letterSpacing;
  });
  return { offsets, width: parts.length === 0 ? 0 : cursor };
};

export interface TextLine {
  text: string;
  width: number;
  /** Left edge inside the content box. */
  x: number;
  /** Vertical centre inside the content box — the draw call uses `textBaseline: 'middle'`. */
  centerY: number;
}

export interface TextLayout {
  lines: TextLine[];
  contentWidth: number;
  contentHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  /** Top-left of the content box inside the canvas. */
  originX: number;
  originY: number;
  lineHeightPx: number;
}

export const presetById = (id: string): CanvasPreset =>
  canvasPresets.find((preset) => preset.id === id) ?? canvasPresets[0];

/**
 * Resolves the canvas box from the spec plus the measured content.
 *
 * `auto` hugs the text with the padding on all four sides; `preset` and
 * `custom` keep a fixed frame and centre the content inside it, which is what
 * you want when the image has to drop into a slide or a cover slot.
 */
export const layoutText = (spec: TextImageSpec, widthOf: (glyph: string) => number): TextLayout => {
  const fontSize = clamp(spec.fontSize, LIMITS.fontSize[0], LIMITS.fontSize[1]);
  const letterSpacing = clamp(spec.letterSpacing, LIMITS.letterSpacing[0], LIMITS.letterSpacing[1]);
  const padding = Math.round(clamp(spec.padding, LIMITS.padding[0], LIMITS.padding[1]));
  const lineHeightPx = fontSize * clamp(spec.lineHeight, LIMITS.lineHeight[0], LIMITS.lineHeight[1]);

  const raw = splitLines(spec.text);
  const measured = raw.map((line) => glyphLayout(line, widthOf, letterSpacing));
  const contentWidth = measured.reduce((max, line) => Math.max(max, line.width), 0);
  const contentHeight = lineHeightPx * raw.length;

  let canvasWidth: number;
  let canvasHeight: number;
  let originX: number;
  let originY: number;

  if (spec.canvasMode === 'auto') {
    canvasWidth = Math.max(1, Math.ceil(contentWidth + padding * 2));
    canvasHeight = Math.max(1, Math.ceil(contentHeight + padding * 2));
    originX = padding;
    originY = padding;
  } else {
    canvasWidth = Math.round(
      spec.canvasMode === 'preset'
        ? presetById(spec.presetId ?? DEFAULT_PRESET_ID).width
        : clamp(spec.canvasWidth, LIMITS.canvasWidth[0], LIMITS.canvasWidth[1])
    );
    canvasHeight = Math.round(
      spec.canvasMode === 'preset'
        ? presetById(spec.presetId ?? DEFAULT_PRESET_ID).height
        : clamp(spec.canvasHeight, LIMITS.canvasHeight[0], LIMITS.canvasHeight[1])
    );
    originX = (canvasWidth - contentWidth) / 2;
    originY = (canvasHeight - contentHeight) / 2;
  }

  const lines: TextLine[] = raw.map((text, index) => ({
    text,
    width: measured[index].width,
    x: originX + alignOffset(measured[index].width, contentWidth, spec.align),
    centerY: originY + lineHeightPx * (index + 0.5)
  }));

  return {
    lines,
    contentWidth,
    contentHeight,
    canvasWidth,
    canvasHeight,
    originX,
    originY,
    lineHeightPx
  };
};

/**
 * Linear gradient endpoints in canvas space for a CSS-style angle, where 0deg
 * points up and 90deg points right. The projection length is the CSS formula,
 * so a gradient at a given angle covers the box the same way a CSS one would.
 */
export const gradientEndpoints = (
  width: number,
  height: number,
  angleDeg: number
): { x0: number; y0: number; x1: number; y1: number } => {
  const rad = (clamp(angleDeg, LIMITS.gradientAngle[0], LIMITS.gradientAngle[1]) * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const length = Math.abs(width * dx) + Math.abs(height * dy);
  const cx = width / 2;
  const cy = height / 2;
  return {
    x0: round2(cx - (dx * length) / 2),
    y0: round2(cy - (dy * length) / 2),
    x1: round2(cx + (dx * length) / 2),
    y1: round2(cy + (dy * length) / 2)
  };
};

export const fontShorthand = (spec: TextImageSpec): string =>
  `${clamp(spec.fontSize, LIMITS.fontSize[0], LIMITS.fontSize[1])}px ${findFont(spec.fontId).stack}`;

/** Everything the canvas needs, already clamped. */
export const normalizeSpec = (input: Partial<TextImageSpec> & { presetId?: string }): TextImageSpec => ({
  text: input.text ?? '',
  fontId: findFont(input.fontId ?? DEFAULT_FONT_ID).id,
  fontSize: clamp(input.fontSize ?? 72, LIMITS.fontSize[0], LIMITS.fontSize[1]),
  lineHeight: clamp(input.lineHeight ?? 1.35, LIMITS.lineHeight[0], LIMITS.lineHeight[1]),
  letterSpacing: clamp(input.letterSpacing ?? 0, LIMITS.letterSpacing[0], LIMITS.letterSpacing[1]),
  align: input.align ?? 'center',
  color: normaliseHex(input.color ?? '#ffffff', '#ffffff'),
  outlineOnly: input.outlineOnly ?? false,
  strokeWidth: clamp(input.strokeWidth ?? 0, LIMITS.strokeWidth[0], LIMITS.strokeWidth[1]),
  strokeColor: normaliseHex(input.strokeColor ?? '#111111', '#111111'),
  bold: clamp(input.bold ?? 0, LIMITS.bold[0], LIMITS.bold[1]),
  padding: Math.round(clamp(input.padding ?? 64, LIMITS.padding[0], LIMITS.padding[1])),
  background: input.background ?? 'gradient',
  backgroundFrom: normaliseHex(input.backgroundFrom ?? '#2563eb', '#2563eb'),
  backgroundTo: normaliseHex(input.backgroundTo ?? '#7c3aed', '#7c3aed'),
  gradientAngle: clamp(input.gradientAngle ?? 135, LIMITS.gradientAngle[0], LIMITS.gradientAngle[1]),
  canvasMode: input.canvasMode ?? 'auto',
  presetId: presetById(input.presetId ?? DEFAULT_PRESET_ID).id,
  canvasWidth: Math.round(clamp(input.canvasWidth ?? 1080, LIMITS.canvasWidth[0], LIMITS.canvasWidth[1])),
  canvasHeight: Math.round(clamp(input.canvasHeight ?? 1080, LIMITS.canvasHeight[0], LIMITS.canvasHeight[1])),
  scale: clamp(input.scale ?? 2, LIMITS.scale[0], LIMITS.scale[1]),
  format: input.format ?? 'png',
  quality: clamp(input.quality ?? 0.92, LIMITS.quality[0], LIMITS.quality[1]),
  filename: input.filename ?? DEFAULT_FILENAME
});

/** Physical pixel size of the exported file. */
export const exportSize = (
  layout: Pick<TextLayout, 'canvasWidth' | 'canvasHeight'>,
  scale: number
): { width: number; height: number } => {
  const factor = clamp(scale, LIMITS.scale[0], LIMITS.scale[1]);
  return {
    width: Math.max(1, Math.round(layout.canvasWidth * factor)),
    height: Math.max(1, Math.round(layout.canvasHeight * factor))
  };
};

/**
 * Browsers cap the size of a single canvas (Chrome bails out past ~16384 px on
 * one edge, and every engine caps total pixels). Used to warn before the user
 * picks a combination that would fail silently at export time.
 */
export const MAX_CANVAS_EDGE = 16384;
export const MAX_CANVAS_PIXELS = 67_000_000;

export const exceedsCanvasLimit = (
  layout: Pick<TextLayout, 'canvasWidth' | 'canvasHeight'>,
  scale: number
): boolean => {
  const size = exportSize(layout, scale);
  return (
    size.width > MAX_CANVAS_EDGE ||
    size.height > MAX_CANVAS_EDGE ||
    size.width * size.height > MAX_CANVAS_PIXELS
  );
};

export const SAMPLE_TEXT = '字图生成器\n一键文字转图片';
