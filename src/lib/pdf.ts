/**
 * PDF 工具的纯逻辑层。
 *
 * 真正改写文档的是 `pdf-lib`（MIT），真正渲染与抽字的是 `pdfjs-dist`
 * （Apache-2.0），两者都在 `src/scripts/pdf.ts` 里按需动态导入 —— 只有确实要处理
 * 文件时才付这份体积。这里放可断言的部分：页码范围解析、拆分计划、页码定位、水印
 * 平铺、纸张与页边距换算、文档信息摘要。
 *
 * 两条贯穿全模块的约定：
 *
 * 1. 页码对外一律是 1 起算的整数，0 只出现在内部数组下标里。
 * 2. 错误不返回文案，只返回 `{ code, token }`，由组件按当前语言渲染 —— 这样
 *    这个文件不依赖 i18n，可以纯粹用 Node 断言。
 */

import { fitRect, type FitMode, type FitRect } from './image.ts';

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

/** 单个 PDF 的大小上限。再大，浏览器内存会很紧张。 */
export const MAX_PDF_BYTES = 100 * 1024 * 1024;
/** 一次最多处理多少个文件。 */
export const MAX_FILES = 20;
/** 一次最多放多少张图片进 PDF。 */
export const MAX_IMAGES = 60;

/* -------------------------------------------------------------------------- */
/* 页码范围                                                                    */
/* -------------------------------------------------------------------------- */

export type RangeIssueCode = 'syntax' | 'out-of-range' | 'reversed' | 'zero';

export interface RangeIssue {
  code: RangeIssueCode;
  /** 出问题的原始片段，用于在提示里回显。 */
  token: string;
}

export interface ParsedRanges {
  /** 展开、去重、按首次出现顺序排列的页码，1 起算。 */
  pages: number[];
  /** 解析中遇到的问题；有问题时 `pages` 仍然是可用的部分。 */
  issues: RangeIssue[];
  /** 输入为空、被当作「全部页面」处理。 */
  isEverything: boolean;
}

/**
 * 把 `1-3, 5, 8-` 这类写法解析成页码列表。
 *
 * 容忍中文逗号与空白；`a-` 表示到末页，`-b` 表示从首页，`*` 与 `all` 表示全部。
 * 越界的片段会被夹到有效范围并记一条 issue，而不是整段作废 —— 用户手写范围时
 * 更希望「能用」而不是「全错」。`5-2` 会交换端点并记 `reversed`。
 */
export const parsePageRanges = (input: string, pageCount: number): ParsedRanges => {
  const issues: RangeIssue[] = [];
  const pages: number[] = [];
  const total = Math.max(0, Math.floor(pageCount));
  const raw = (input ?? '').replace(/[，、;；]/g, ',').trim();

  if (total === 0) return { pages: [], issues, isEverything: false };
  if (raw === '') return { pages: allPages(total), issues, isEverything: true };
  if (raw === '*' || /^all$/i.test(raw)) return { pages: allPages(total), issues, isEverything: true };

  const add = (page: number) => {
    if (page >= 1 && page <= total && !pages.includes(page)) pages.push(page);
  };

  for (const token of raw.split(',').map((part) => part.trim()).filter((part) => part !== '')) {
    const range = /^(\d*)\s*[-–—~]\s*(\d*)$/.exec(token);

    if (range) {
      const hasStart = range[1] !== '';
      const hasEnd = range[2] !== '';
      if (!hasStart && !hasEnd) {
        issues.push({ code: 'syntax', token });
        continue;
      }
      let start = hasStart ? Number(range[1]) : 1;
      let end = hasEnd ? Number(range[2]) : total;

      if (start === 0 || end === 0) {
        issues.push({ code: 'zero', token });
        start = Math.max(1, start);
        end = Math.max(1, end);
      }
      if (start > end) {
        issues.push({ code: 'reversed', token });
        [start, end] = [end, start];
      }
      // 只要夹取真的改动了端点，就说明用户写了越界值，记一条 —— 部分越界（8-12
      // 而文档只有 10 页）同样要提示，否则用户会以为 12 页也被处理了。
      if (Math.max(1, start) !== start || Math.min(total, end) !== end) {
        issues.push({ code: 'out-of-range', token });
      }
      for (let page = Math.max(1, start); page <= Math.min(total, end); page += 1) add(page);
      continue;
    }

    if (/^\d+$/.test(token)) {
      const page = Number(token);
      if (page === 0) {
        issues.push({ code: 'zero', token });
        continue;
      }
      if (page > total) {
        issues.push({ code: 'out-of-range', token });
        continue;
      }
      add(page);
      continue;
    }

    issues.push({ code: 'syntax', token });
  }

  // 全部片段都无效时退回全选，免得用户面对一个空计划。
  if (pages.length === 0) return { pages: allPages(total), issues, isEverything: true };
  return { pages, issues, isEverything: false };
};

export const allPages = (pageCount: number): number[] =>
  Array.from({ length: Math.max(0, Math.floor(pageCount)) }, (_, index) => index + 1);

/** 把页码列表压成 `1-3,5,8-10`，用于文件名与摘要。 */
export const formatPageRanges = (pages: number[]): string => {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  if (sorted.length === 0) return '';

  const parts: string[] = [];
  let start = sorted[0];
  let previous = sorted[0];

  for (const page of sorted.slice(1)) {
    if (page === previous + 1) {
      previous = page;
      continue;
    }
    parts.push(start === previous ? `${start}` : `${start}-${previous}`);
    start = page;
    previous = page;
  }
  parts.push(start === previous ? `${start}` : `${start}-${previous}`);
  return parts.join(',');
};

/** 页码范围在文件名里不能带逗号，统一换成下划线。 */
export const rangeToken = (pages: number[]): string =>
  formatPageRanges(pages).replace(/,/g, '_') || 'pages';

/* -------------------------------------------------------------------------- */
/* 拆分                                                                        */
/* -------------------------------------------------------------------------- */

export type SplitMode = 'ranges' | 'every' | 'each' | 'extract';

export interface SplitModeMeta {
  id: SplitMode;
  label: { en: string; zh: string };
  note: { en: string; zh: string };
}

export const splitModes: SplitModeMeta[] = [
  {
    id: 'ranges',
    label: { en: 'One file per range', zh: '每个范围一个文件' },
    note: { en: '“1-3, 5” produces two files.', zh: '例如「1-3, 5」会拆成两个文件。' }
  },
  {
    id: 'every',
    label: { en: 'Every N pages', zh: '每 N 页一个文件' },
    note: { en: 'Splits the document into equal chunks.', zh: '把文档按固定页数切成若干份。' }
  },
  {
    id: 'each',
    label: { en: 'One file per page', zh: '每页一个文件' },
    note: { en: 'Produces as many files as the document has pages.', zh: '页数就是文件数。' }
  },
  {
    id: 'extract',
    label: { en: 'Extract into one file', zh: '提取为一个文件' },
    note: { en: 'Keeps only the pages you list, in the order you wrote them.', zh: '只保留列出的页面，顺序按你写的来。' }
  }
];

export interface SplitPlan {
  /** 从 0 开始的序号，用于生成文件名。 */
  index: number;
  /** 这一份包含的页码，顺序即输出顺序。 */
  pages: number[];
  /** 供界面显示的标签，例如 `1-3`。 */
  label: string;
}

export interface SplitResult {
  plans: SplitPlan[];
  issues: RangeIssue[];
}

const chunk = <T>(items: T[], size: number): T[][] => {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) groups.push(items.slice(index, index + size));
  return groups;
};

/**
 * 计算拆分计划。`every` 会被夹到 1..页数，所以「每 0 页」不会变成死循环，
 * 也不会产生空计划。
 */
export const planSplit = (input: {
  mode: SplitMode;
  pageCount: number;
  ranges?: string;
  every?: number;
}): SplitResult => {
  const total = Math.max(0, Math.floor(input.pageCount));
  if (total === 0) return { plans: [], issues: [] };

  if (input.mode === 'each') {
    return {
      plans: allPages(total).map((page, index) => ({ index, pages: [page], label: `${page}` })),
      issues: []
    };
  }

  if (input.mode === 'every') {
    const size = clamp(Math.floor(input.every ?? 1) || 1, 1, total);
    return {
      plans: chunk(allPages(total), size).map((pages, index) => ({
        index,
        pages,
        label: formatPageRanges(pages)
      })),
      issues: []
    };
  }

  const parsed = parsePageRanges(input.ranges ?? '', total);

  if (input.mode === 'extract') {
    return {
      plans: [{ index: 0, pages: parsed.pages, label: formatPageRanges(parsed.pages) }],
      issues: parsed.issues
    };
  }

  // ranges：每个逗号片段单独成一份，保留用户写的分组方式。
  const groups: number[][] = [];
  const raw = (input.ranges ?? '').replace(/[，、;；]/g, ',').trim();
  const tokens = raw === '' || raw === '*' ? [`1-${total}`] : raw.split(',').map((part) => part.trim()).filter(Boolean);

  for (const token of tokens) {
    const single = parsePageRanges(token, total);
    if (single.pages.length > 0) groups.push(single.pages);
  }

  return {
    plans: groups.map((pages, index) => ({ index, pages, label: formatPageRanges(pages) })),
    issues: parsed.issues
  };
};

/** 去掉路径分隔符与文件名非法字符，避免生成的下载名带出目录结构。 */
export const safeBaseName = (name: string): string => {
  const withoutExtension = name.replace(/\.pdf$/i, '');
  const cleaned = withoutExtension.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return cleaned === '' ? 'document' : cleaned.slice(0, 120);
};

export const splitFileName = (sourceName: string, plan: SplitPlan, mode: SplitMode): string => {
  const base = safeBaseName(sourceName);
  if (mode === 'each') return `${base}-p${plan.pages[0] ?? plan.index + 1}.pdf`;
  if (mode === 'every') return `${base}-part${plan.index + 1}.pdf`;
  return `${base}-${rangeToken(plan.pages)}.pdf`;
};

export const pdfFileName = (sourceName: string, suffix: string): string =>
  `${safeBaseName(sourceName)}-${suffix}.pdf`;

/* -------------------------------------------------------------------------- */
/* 整理页面                                                                    */
/* -------------------------------------------------------------------------- */

export interface PageItem {
  /** 稳定 id，React 式的 key 用不上，但拖拽与事件回查需要它。 */
  id: string;
  /** 源文档中的页码，1 起算。复制出来的项与原件同源。 */
  source: number;
  /** 附加旋转角，0 / 90 / 180 / 270。 */
  rotation: number;
}

export const pageItems = (pageCount: number): PageItem[] =>
  allPages(pageCount).map((page) => ({ id: `p${page}`, source: page, rotation: 0 }));

export const normaliseRotation = (rotation: number): number => (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;

export const rotateItem = (items: PageItem[], index: number, delta: number): PageItem[] =>
  items.map((item, position) =>
    position === index ? { ...item, rotation: normaliseRotation(item.rotation + delta) } : item
  );

export const rotateAll = (items: PageItem[], delta: number): PageItem[] =>
  items.map((item) => ({ ...item, rotation: normaliseRotation(item.rotation + delta) }));

export const resetRotations = (items: PageItem[]): PageItem[] =>
  items.map((item) => ({ ...item, rotation: 0 }));

export const moveItem = <T>(items: T[], from: number, to: number): T[] => {
  if (from === to || from < 0 || from >= items.length) return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(clamp(to, 0, next.length), 0, moved);
  return next;
};

export const removeItem = <T>(items: T[], index: number): T[] =>
  index < 0 || index >= items.length ? items : items.filter((_, position) => position !== index);

export const duplicateItem = (items: PageItem[], index: number): PageItem[] => {
  if (index < 0 || index >= items.length) return items;
  const copy = { ...items[index], id: `${items[index].id}-copy${items.length}` };
  const next = [...items];
  next.splice(index + 1, 0, copy);
  return next;
};

export const exceedsLimits = (items: PageItem[], max: number): boolean => items.length > max;

/* -------------------------------------------------------------------------- */
/* 页码                                                                        */
/* -------------------------------------------------------------------------- */

export type Anchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'middle-center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export const anchors: Array<{ id: Anchor; label: { en: string; zh: string } }> = [
  { id: 'top-left', label: { en: 'Top left', zh: '左上' } },
  { id: 'top-center', label: { en: 'Top centre', zh: '上中' } },
  { id: 'top-right', label: { en: 'Top right', zh: '右上' } },
  { id: 'middle-left', label: { en: 'Middle left', zh: '左中' } },
  { id: 'middle-center', label: { en: 'Centre', zh: '正中' } },
  { id: 'middle-right', label: { en: 'Middle right', zh: '右中' } },
  { id: 'bottom-left', label: { en: 'Bottom left', zh: '左下' } },
  { id: 'bottom-center', label: { en: 'Bottom centre', zh: '下中' } },
  { id: 'bottom-right', label: { en: 'Bottom right', zh: '右下' } }
];

export type PageNumberFormatId = 'plain' | 'page-n' | 'n-of-total' | 'n-slash-total' | 'dash-n-dash' | 'page-n-of-total';
export type StampLocale = 'en' | 'zh';

export interface PageNumberFormat {
  id: PageNumberFormatId;
  /** 选项文案。必须和 `render` 的输出一致，否则用户选的是「第 1 页」却印出 Page 1。 */
  label: { en: string; zh: string };
  render: (page: number, total: number, locale: StampLocale) => string;
}

export const pageNumberFormats: PageNumberFormat[] = [
  { id: 'plain', label: { en: '1', zh: '1' }, render: (page) => `${page}` },
  {
    id: 'page-n',
    label: { en: 'Page 1', zh: '第 1 页' },
    render: (page, _total, locale) => (locale === 'zh' ? `第 ${page} 页` : `Page ${page}`)
  },
  {
    id: 'n-of-total',
    label: { en: '1 of 10', zh: '第 1 页，共 10 页' },
    render: (page, total, locale) => (locale === 'zh' ? `第 ${page} 页，共 ${total} 页` : `${page} of ${total}`)
  },
  {
    id: 'n-slash-total',
    label: { en: '1 / 10', zh: '1 / 10' },
    render: (page, total) => `${page} / ${total}`
  },
  {
    id: 'dash-n-dash',
    label: { en: '- 1 -', zh: '— 1 —' },
    render: (page, _total, locale) => (locale === 'zh' ? `— ${page} —` : `- ${page} -`)
  },
  {
    id: 'page-n-of-total',
    label: { en: 'Page 1 of 10', zh: '第 1 页 / 共 10 页' },
    render: (page, total, locale) => (locale === 'zh' ? `第 ${page} 页 / 共 ${total} 页` : `Page ${page} of ${total}`)
  }
];

export const formatPageNumber = (
  id: PageNumberFormatId,
  page: number,
  total: number,
  locale: StampLocale = 'en'
): string => {
  const format = pageNumberFormats.find((entry) => entry.id === id) ?? pageNumberFormats[0];
  return format.render(page, total, locale);
};

export type NumberScope = 'all' | 'odd' | 'even';

export const numberScopes: Array<{ id: NumberScope; label: { en: string; zh: string } }> = [
  { id: 'all', label: { en: 'Every page', zh: '所有页面' } },
  { id: 'odd', label: { en: 'Odd pages', zh: '奇数页' } },
  { id: 'even', label: { en: 'Even pages', zh: '偶数页' } }
];

export const pagesInScope = (scope: NumberScope, pageCount: number): number[] =>
  allPages(pageCount).filter((page) => {
    if (scope === 'odd') return page % 2 === 1;
    if (scope === 'even') return page % 2 === 0;
    return true;
  });

export const PAGE_NUMBER_MARGIN = { min: 6, max: 90, default: 28 };
export const PAGE_NUMBER_SIZE = { min: 6, max: 36, default: 11 };
/** 页码从第几页开始显示；第 1 页是封面、不想编号时用得上。 */
export const PAGE_NUMBER_START = { min: 1, max: 500, default: 1 };

/**
 * 锚点换算成文本框左下角坐标（pdf-lib 的原点在左下）。返回的是「盒子」而不是
 * 基线：调用方用同一个 y 画所有锚点，视觉上就是一致的底部对齐。
 */
export const anchorPoint = (
  anchor: Anchor,
  pageWidth: number,
  pageHeight: number,
  margin: number,
  boxWidth: number,
  boxHeight: number
): { x: number; y: number } => {
  const [vertical, horizontal] = anchor.split('-') as ['top' | 'middle' | 'bottom', 'left' | 'center' | 'right'];

  const x =
    horizontal === 'left' ? margin : horizontal === 'right' ? pageWidth - margin - boxWidth : (pageWidth - boxWidth) / 2;
  const y =
    vertical === 'bottom' ? margin : vertical === 'top' ? pageHeight - margin - boxHeight : (pageHeight - boxHeight) / 2;

  return { x, y };
};

/* -------------------------------------------------------------------------- */
/* 水印                                                                        */
/* -------------------------------------------------------------------------- */

export type WatermarkLayout = 'single' | 'tile';

export const watermarkLayouts: Array<{ id: WatermarkLayout; label: { en: string; zh: string } }> = [
  { id: 'single', label: { en: 'One stamp', zh: '单个水印' } },
  { id: 'tile', label: { en: 'Tiled', zh: '平铺' } }
];

export const WATERMARK = {
  opacity: { min: 0.02, max: 1, default: 0.18 },
  rotation: { min: -90, max: 90, default: -32 },
  size: { min: 8, max: 220, default: 52 },
  gapX: { min: 20, max: 400, default: 150 },
  gapY: { min: 20, max: 400, default: 120 },
  scale: { min: 0.05, max: 1, default: 0.35 },
  /** 水印文字默认值：中英文各一份，由组件按语言取用。 */
  text: { en: 'CONFIDENTIAL', zh: '内部资料' },
  colour: { default: '#888888' }
};

export const clampOpacity = (value: number): number => clamp(value, WATERMARK.opacity.min, WATERMARK.opacity.max);

/** `#rgb` / `#rrggbb` 转 pdf-lib 需要的 0..1 三通道；非法值退回中灰。 */
export const hexToRgb01 = (hex: string): { r: number; g: number; b: number } => {
  const fallback = { r: 0.5, g: 0.5, b: 0.5 };
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex ?? '').trim());
  if (!match) return fallback;

  let body = match[1];
  if (body.length === 3) body = body.split('').map((char) => char + char).join('');

  return {
    r: parseInt(body.slice(0, 2), 16) / 255,
    g: parseInt(body.slice(2, 4), 16) / 255,
    b: parseInt(body.slice(4, 6), 16) / 255
  };
};

/**
 * 平铺坐标：先把整张纸铺满，再整体居中，这样上下左右留边的宽窄一致，不会出现
 * 右下角半格残缺的视觉偏差。返回每个格子的左下角。
 */
export const tileOrigins = (
  pageWidth: number,
  pageHeight: number,
  cellWidth: number,
  cellHeight: number,
  gapX: number,
  gapY: number
): Array<{ x: number; y: number }> => {
  if (cellWidth <= 0 || cellHeight <= 0 || pageWidth <= 0 || pageHeight <= 0) return [];

  const stepX = cellWidth + Math.max(0, gapX);
  const stepY = cellHeight + Math.max(0, gapY);
  const columns = Math.max(1, Math.ceil((pageWidth + Math.max(0, gapX)) / stepX));
  const rows = Math.max(1, Math.ceil((pageHeight + Math.max(0, gapY)) / stepY));

  const usedWidth = columns * cellWidth + (columns - 1) * Math.max(0, gapX);
  const usedHeight = rows * cellHeight + (rows - 1) * Math.max(0, gapY);
  const startX = (pageWidth - usedWidth) / 2;
  const startY = (pageHeight - usedHeight) / 2;

  const points: Array<{ x: number; y: number }> = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      points.push({ x: startX + column * stepX, y: startY + row * stepY });
    }
  }
  return points;
};

/* -------------------------------------------------------------------------- */
/* 纸张与图片排版                                                              */
/* -------------------------------------------------------------------------- */

/** pt 与 mm 的互转：1 pt = 1/72 inch。 */
export const mmToPt = (mm: number): number => (mm * 72) / 25.4;
export const ptToMm = (pt: number): number => (pt * 25.4) / 72;
/** 图片像素按 96 dpi 折算成 pt，这是 CSS 像素与物理尺寸的通行换算。 */
export const pxToPt = (px: number): number => (px * 72) / 96;

export interface PageSizePreset {
  id: string;
  label: { en: string; zh: string };
  /** 纵向尺寸，单位 pt；为 0 表示跟随图片。 */
  width: number;
  height: number;
}

export const pageSizePresets: PageSizePreset[] = [
  { id: 'a4', label: { en: 'A4', zh: 'A4' }, width: 595.28, height: 841.89 },
  { id: 'letter', label: { en: 'Letter', zh: 'Letter' }, width: 612, height: 792 },
  { id: 'a3', label: { en: 'A3', zh: 'A3' }, width: 841.89, height: 1190.55 },
  { id: 'a5', label: { en: 'A5', zh: 'A5' }, width: 419.53, height: 595.28 },
  { id: 'image', label: { en: 'Match each image', zh: '跟图片一样大' }, width: 0, height: 0 }
];

export type PageOrientation = 'auto' | 'portrait' | 'landscape';

export const pageOrientations: Array<{ id: PageOrientation; label: { en: string; zh: string } }> = [
  { id: 'auto', label: { en: 'Auto', zh: '自动' } },
  { id: 'portrait', label: { en: 'Portrait', zh: '纵向' } },
  { id: 'landscape', label: { en: 'Landscape', zh: '横向' } }
];

export const MARGIN_MM = { min: 0, max: 60, default: 10 };

export const findPageSize = (id: string): PageSizePreset =>
  pageSizePresets.find((preset) => preset.id === id) ?? pageSizePresets[0];

/**
 * 决定一页的尺寸。
 *
 * `auto` 只有在纸张已知时才跟随图片：A4 是固定尺寸，横竖由图片决定；而
 * 「跟图片一样大」这一档没有固有方向，横竖无从谈起，所以按图片原始比例输出。
 */
export const resolvePageBox = (input: {
  presetId: string;
  orientation: PageOrientation;
  imageWidthPx: number;
  imageHeightPx: number;
}): { width: number; height: number } => {
  const preset = findPageSize(input.presetId);
  const imageWidth = Math.max(1, input.imageWidthPx);
  const imageHeight = Math.max(1, input.imageHeightPx);
  const imageIsLandscape = imageWidth > imageHeight;

  if (preset.width === 0) {
    return { width: pxToPt(imageWidth), height: pxToPt(imageHeight) };
  }

  const landscape = input.orientation === 'landscape' || (input.orientation === 'auto' && imageIsLandscape);
  return landscape ? { width: preset.height, height: preset.width } : { width: preset.width, height: preset.height };
};

/**
 * 图片在一页里贴在哪。复用 GIF 那套 contain / cover 几何，避免两份实现走偏。
 * `contain` 会在页边距内居中留边，`cover` 会溢出页面，这里按页面裁掉溢出部分。
 */
export const fitImageOnPage = (input: {
  imageWidthPx: number;
  imageHeightPx: number;
  pageWidth: number;
  pageHeight: number;
  marginPt: number;
  mode: FitMode;
}): FitRect => {
  const margin = clamp(input.marginPt, 0, Math.min(input.pageWidth, input.pageHeight) / 2 - 1);
  const contentWidth = Math.max(1, input.pageWidth - margin * 2);
  const contentHeight = Math.max(1, input.pageHeight - margin * 2);

  const rect = fitRect(input.imageWidthPx, input.imageHeightPx, contentWidth, contentHeight, input.mode);
  return { ...rect, x: rect.x + margin, y: rect.y + margin };
};

/* -------------------------------------------------------------------------- */
/* 文档信息                                                                    */
/* -------------------------------------------------------------------------- */

/** 甲/乙/丙…… 用不到，但把常见纸张认出来对用户很实用。 */
const KNOWN_PAGE_SIZES: Array<{ id: string; width: number; height: number }> = [
  { id: 'A3', width: 841.89, height: 1190.55 },
  { id: 'A4', width: 595.28, height: 841.89 },
  { id: 'A5', width: 419.53, height: 595.28 },
  { id: 'A6', width: 297.64, height: 419.53 },
  { id: 'Letter', width: 612, height: 792 },
  { id: 'Legal', width: 612, height: 1008 },
  { id: 'Tabloid', width: 792, height: 1224 }
];

/** 容差取 3 pt，约 1 mm：够容纳生成器的小数误差，又不会把 A4 认成 Letter。 */
export const identifyPageSize = (width: number, height: number): string | null => {
  const matches = (a: number, b: number) => Math.abs(a - b) <= 3;
  for (const known of KNOWN_PAGE_SIZES) {
    if ((matches(width, known.width) && matches(height, known.height)) || (matches(width, known.height) && matches(height, known.width))) {
      return known.id;
    }
  }
  return null;
};

export const pageOrientationOf = (width: number, height: number): 'portrait' | 'landscape' | 'square' => {
  if (Math.abs(width - height) <= 1) return 'square';
  return width > height ? 'landscape' : 'portrait';
};

export interface PageSummary {
  count: number;
  /** 每种「宽 × 高」出现多少次，按首次出现顺序。 */
  sizes: Array<{ label: string; name: string | null; count: number }>;
  orientations: Array<{ id: 'portrait' | 'landscape' | 'square'; count: number }>;
  hasRotation: boolean;
  uniform: boolean;
}

export const summarisePages = (pages: Array<{ width: number; height: number; rotation?: number }>): PageSummary => {
  const sizes: PageSummary['sizes'] = [];
  const orientations: PageSummary['orientations'] = [];

  for (const page of pages) {
    const label = `${page.width.toFixed(1)} × ${page.height.toFixed(1)}`;
    const existing = sizes.find((entry) => entry.label === label);
    if (existing) existing.count += 1;
    else sizes.push({ label, name: identifyPageSize(page.width, page.height), count: 1 });

    const orientation = pageOrientationOf(page.width, page.height);
    const seen = orientations.find((entry) => entry.id === orientation);
    if (seen) seen.count += 1;
    else orientations.push({ id: orientation, count: 1 });
  }

  return {
    count: pages.length,
    sizes,
    orientations,
    hasRotation: pages.some((page) => normaliseRotation(page.rotation ?? 0) !== 0),
    uniform: sizes.length <= 1
  };
};

/* -------------------------------------------------------------------------- */
/* 输出预览                                                                    */
/* -------------------------------------------------------------------------- */

/** 页面缩略图的渲染比例：长边固定像素，避免大页面把小页面挤没。 */
export const THUMB_LONG_EDGE = 180;

export const thumbScale = (width: number, height: number, longEdge = THUMB_LONG_EDGE): number =>
  longEdge / Math.max(1, Math.max(width, height));

/** 目标 DPI 换算成 pdfjs 的 viewport scale：scale = dpi / 72。 */
export const dpiToScale = (dpi: number): number => clamp(dpi, 36, 600) / 72;

export const PDF_DPI = { min: 36, max: 600, default: 150 };

/* -------------------------------------------------------------------------- */
/* 文字层                                                                      */
/* -------------------------------------------------------------------------- */

export interface PdfTextItem {
  text: string;
  /** 该片段左端在页面上的 pt 坐标。 */
  x: number;
  /** 该片段基线在页面上的 pt 坐标，越大越靠上。 */
  y: number;
  width: number;
  fontSize: number;
}

export interface PdfTextLine {
  text: string;
  y: number;
  /** 行内最大的字号，用来猜标题层级。 */
  fontSize: number;
}

/**
 * 把 pdfjs 吐出的片段拼回「行」。
 *
 * pdfjs 的粒度是「片」不是「行」：同一行的文字可能被拆成十几段，位置靠 `y` 对齐。
 * 所以先按 `y` 从上到下聚类（容差默认 2 pt，够容纳同一行里上下浮动的基线），行内再
 * 按 `x` 排序。片段间距超过 0.25 个字号时补一个空格 —— 西文分词靠它，中文里因为
 * 间距小不会被误加空格。
 */
export const groupTextLines = (items: PdfTextItem[], tolerance = 2): PdfTextLine[] => {
  const usable = items.filter((item) => item.text !== '');
  if (usable.length === 0) return [];

  const sorted = [...usable].sort((a, b) => (Math.abs(a.y - b.y) > tolerance ? b.y - a.y : a.x - b.x));
  const lines: Array<{ y: number; fontSize: number; parts: Array<{ x: number; text: string; width: number; fontSize: number }> }> = [];

  for (const item of sorted) {
    // 就近合并：只跟「最近一行」比，避免链式漂移把两个真实行并成一行。
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - item.y) <= tolerance) {
      last.parts.push({ x: item.x, text: item.text, width: item.width, fontSize: item.fontSize });
      last.y = (last.y * (last.parts.length - 1) + item.y) / last.parts.length;
      last.fontSize = Math.max(last.fontSize, item.fontSize);
      continue;
    }
    lines.push({ y: item.y, fontSize: item.fontSize, parts: [{ x: item.x, text: item.text, width: item.width, fontSize: item.fontSize }] });
  }

  return lines.map((line) => {
    const parts = [...line.parts].sort((a, b) => a.x - b.x);
    let text = '';
    let cursor: number | null = null;
    for (const part of parts) {
      if (cursor !== null && part.x - cursor > part.fontSize * 0.25) text += ' ';
      text += part.text;
      cursor = part.x + part.width;
    }
    return { text: text.replace(/\s+$/g, ''), y: line.y, fontSize: line.fontSize };
  }).filter((line) => line.text !== '');
};

export const linesToPlainText = (lines: PdfTextLine[]): string =>
  lines.map((line) => line.text).join('\n');

/**
 * 猜一份 Markdown —— 只认字号相对大小，不认字体、字重与列表符。
 *
 * 所以它产出的是「结构大体对」的草稿，不是还原版式：原文档的表格、分栏、页眉页脚
 * 都会退化成普通行。
 *
 * 基准字号取「出现次数最多的字号」而不是中位数：正文行总是占多数，所以众数就是正文
 * 字号；中位数在行数很少时会跳到标题那一档（两行文字时中位数直接等于较大值），把
 * 整篇的标题判断带偏。
 */
export const linesToMarkdown = (lines: PdfTextLine[]): string => {
  if (lines.length === 0) return '';

  const counts = new Map<number, number>();
  for (const line of lines) counts.set(line.fontSize, (counts.get(line.fontSize) ?? 0) + 1);
  let bodySize = lines[0].fontSize;
  let bestCount = 0;
  for (const [size, count] of counts) {
    // 并列时取更小的字号，仍然偏向正文而不是标题。
    if (count > bestCount || (count === bestCount && size < bodySize)) {
      bestCount = count;
      bodySize = size;
    }
  }
  const median = bodySize || 1;
  // 行距基准取 25 分位而不是中位数：段内行距总是最密的那一档，分位数在样本很少时
  // （只有两三行）同样会跳到段间的大间距上，于是该分段的地方分不出来。取偏低的分位
  // 等价于「用最密的行距当基准」，对长短文档都稳。
  const gaps = lines.slice(1).map((line, index) => lines[index].y - line.y).filter((gap) => gap > 0);
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  const bodyGap = sortedGaps.length > 0 ? sortedGaps[Math.floor(sortedGaps.length * 0.25)] : 0;

  const blocks: string[] = [];
  let paragraph: string[] = [];

  const flush = () => {
    if (paragraph.length > 0) blocks.push(paragraph.join('\n'));
    paragraph = [];
  };

  lines.forEach((line, index) => {
    const ratio = line.fontSize / median;
    const heading = ratio >= 1.6 ? '#' : ratio >= 1.35 ? '##' : ratio >= 1.15 ? '###' : null;

    if (heading) {
      flush();
      blocks.push(`${heading} ${line.text}`);
      return;
    }

    // 行距明显大于常态时，说明这里本来就是一个新段落（或标题后的第一段）。
    const previous = lines[index - 1];
    if (previous && bodyGap > 0 && previous.y - line.y > bodyGap * 1.6) flush();
    paragraph.push(line.text);
  });

  flush();
  return blocks.join('\n\n');
};

/* -------------------------------------------------------------------------- */
/* 旋转贴图                                                                    */
/* -------------------------------------------------------------------------- */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 算出「绕自身中心旋转」时该把原点放在哪。
 *
 * pdf-lib 的旋转是绕绘制原点（文本框左下角）转的，直接给左下角会让文字在旋转后
 * 整体甩出去。所以先按目标中心反推原点：origin = 中心 - R(θ)·(w/2, h/2)。
 * 角度沿用 CSS/PDF 习惯，正值逆时针。
 */
export const centredOrigin = (box: Box, angleDeg: number): { x: number; y: number; cx: number; cy: number } => {
  const theta = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  return {
    x: cx - (box.width / 2) * cos + (box.height / 2) * sin,
    y: cy - (box.width / 2) * sin - (box.height / 2) * cos,
    cx,
    cy
  };
};
