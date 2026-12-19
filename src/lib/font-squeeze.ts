/**
 * 字体按需压缩（WebFont 子集化）的纯逻辑层。
 *
 * 这里只放不碰 DOM 与 WASM 的函数：文件头格式探测、字符集归一化、统计、
 * `@font-face` 片段、STORE 模式的 zip 打包。harfbuzz / woff2 的 WASM 封装
 * 在 `font-squeeze-engine.ts`，页面交互在 `scripts/font-squeeze.ts`。
 *
 * 拆开的理由是 `scripts/verify-font-subset.mts` 能直接在 Node 里断言这些规则 ——
 * 尤其是「空白字符不进字符集」与「子集必须带上空格字形」这两条，改错了很难在
 * 界面上看出来，但会让产出的 webfont 在真实页面里排错版。
 */

export type FontFormat = 'sfnt' | 'woff' | 'woff2';
export type OutputFormat = 'ttf' | 'woff2';

export const FORMAT_LABEL: Record<FontFormat, string> = {
  sfnt: 'ttf/otf',
  woff: 'woff',
  woff2: 'woff2'
};

export interface CharStats {
  total: number;
  cjk: number;
  latin: number;
  punct: number;
}

/**
 * 通过文件头魔数识别字体格式。
 *
 * sfnt 有三种合法开头：`true`（老式 TrueType）、`OTTO`（含 CFF 轮廓的 OpenType）
 * 与 0x00010000（现代 TrueType）。woff / woff2 各有自己的四字节签名。
 */
export const detectFormat = (bytes: Uint8Array): FontFormat | null => {
  if (!bytes || bytes.length < 4) return null;
  const [a, b, c, d] = bytes;
  if (a === 0x77 && b === 0x4f && c === 0x46 && d === 0x46) return 'woff';
  if (a === 0x77 && b === 0x4f && c === 0x46 && d === 0x32) return 'woff2';
  if (a === 0x74 && b === 0x72 && c === 0x75 && d === 0x65) return 'sfnt';
  if (a === 0x4f && b === 0x54 && c === 0x54 && d === 0x4f) return 'sfnt';
  if (a === 0x00 && b === 0x01 && c === 0x00 && d === 0x00) return 'sfnt';
  return null;
};

/**
 * 字符集归一化：去重、去控制字符与空白，保留标点。
 *
 * 空白字符（含普通空格）不占可见字形，所以不计入用户用字；真正需要保留的
 * 空格字形由 `charsForSubset` 单独补上。
 */
export const normalizeChars = (text: string): string => {
  const seen = new Set<string>();
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    // 控制字符（不含常规空格间隔符）
    if (code < 0x20 || code === 0x7f) continue;
    // 空白字符不占字形，统一去掉
    if (/\s/.test(ch)) continue;
    if (seen.has(ch)) continue;
    seen.add(ch);
    out += ch;
  }
  return out;
};

/** 统计字符集构成，用于界面展示。 */
export const describeChars = (chars: string): CharStats => {
  let cjk = 0;
  let latin = 0;
  let punct = 0;
  for (const ch of chars) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x4e00 && code <= 0x9fff) cjk += 1;
    else if (/[A-Za-z0-9]/.test(ch)) latin += 1;
    else punct += 1;
  }
  return { total: chars.length, cjk, latin, punct };
};

/**
 * 真正送进 harfbuzz 的字符集。
 *
 * 用户输入的字符集里没有空白（`normalizeChars` 会去掉），但子集字体仍然要能
 * 渲染词与词之间的空格 —— 否则浏览器只能从回退字体借一个空格字形，宽度与
 * 设计字体的空格不一致。这里统一补上 U+0020；它只影响输出字形表，不计入
 * 界面上的「保留 N 个字符」。
 */
export const charsForSubset = (chars: string): string => {
  const set = new Set<string>([...chars]);
  set.add(' ');
  return [...set].join('');
};

/** 从文件名猜一个 `@font-face` 里可用的 family 名。 */
export const familyFromFilename = (name: string): string => {
  const base = name.replace(/\.[^.]+$/, '');
  return (
    base
      .replace(/[_-]+/g, ' ')
      .replace(/[^\w\u4e00-\u9fff ]+/g, '')
      .trim() || 'MyFont'
  );
};

/** 体积减少百分比（0–100），输入非法时回 0。 */
export const savedPercent = (originalSize: number, outputSize: number): number => {
  if (!(originalSize > 0) || !(outputSize >= 0)) return 0;
  return Math.max(0, (1 - outputSize / originalSize) * 100);
};

/**
 * 生成 `@font-face` 片段。
 *
 * `base` 是下载文件名去掉扩展名后的前缀。调用方传进来的顺序可能是
 * `['ttf', 'woff2']`（引擎先写 ttf），这里固定把体积更小的 woff2 排到前面 ——
 * 浏览器按 `src` 顺序挑第一个能用的格式，顺序反了就等于优先选大的那个。
 */
export const buildCssSnippet = (family: string, base: string, formats: OutputFormat[]): string => {
  if (formats.length === 0) return '';
  const ordered = [...formats].sort((a, b) => (a === b ? 0 : a === 'woff2' ? -1 : 1));
  const src = ordered
    .map((format) => {
      const mime = format === 'woff2' ? 'woff2' : 'truetype';
      return `    url('./${base}-subset.${format}') format('${mime}')`;
    })
    .join(',\n');
  return `@font-face {\n  font-family: '${family}';\n  src:\n${src};\n  font-display: swap;\n}`;
};

/* ------------------------------------------------------------------ */
/* 抓字                                                                */
/* ------------------------------------------------------------------ */

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'svg',
  'iframe',
  'object',
  'canvas',
  'video',
  'audio'
]);

/** CSS 里 pseudo-element 的 `content: "..."` / `content: '...'`。 */
const RE_CONTENT_STRING = /content\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/gi;

export interface ExtractStats {
  nodes: number;
  placeholders: number;
  pseudo: number;
  attrs: number;
}

export interface ExtractResult {
  text: string;
  stats: ExtractStats;
}

const walkTextNodes = (root: Element, sink: (value: string) => void) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = (node as Text).parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  let current = walker.nextNode();
  while (current) {
    sink(current.nodeValue ?? '');
    current = walker.nextNode();
  }
};

/**
 * 从 HTML 源码里提取全部可见文字。
 *
 * 复刻 font-spider 的抓字模型，但把「PhantomJS 渲染页面」换成「让浏览器自己
 * 解析 HTML」：遍历文本节点，再补齐 font-spider 单独处理的三类来源 ——
 * placeholder、伪元素 content 与 alt/title/value 属性。
 */
export const extractTextFromHtml = (html: string): ExtractResult => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const root = doc.body || doc.documentElement;
  const parts: string[] = [];
  const stats: ExtractStats = { nodes: 0, placeholders: 0, pseudo: 0, attrs: 0 };

  if (!root) return { text: '', stats };

  walkTextNodes(root, (value) => {
    parts.push(value);
    stats.nodes += 1;
  });

  for (const el of root.querySelectorAll('[placeholder]')) {
    const value = el.getAttribute('placeholder');
    if (value) {
      parts.push(value);
      stats.placeholders += 1;
    }
  }

  // `<style>` 通常写在 `<head>` 里，所以从整份文档取，而不是只看 body。
  for (const styleEl of doc.querySelectorAll('style')) {
    const css = styleEl.textContent || '';
    // 每次重置 lastIndex：这个正则带 g 标志，跨调用复用会从上次的位置开始。
    RE_CONTENT_STRING.lastIndex = 0;
    let match = RE_CONTENT_STRING.exec(css);
    while (match) {
      const value = match[1] ?? match[2] ?? '';
      if (value) {
        parts.push(value.replace(/\\(["'\\])/g, '$1'));
        stats.pseudo += 1;
      }
      match = RE_CONTENT_STRING.exec(css);
    }
  }

  for (const el of root.querySelectorAll('[alt], [title], [value]')) {
    for (const attr of ['alt', 'title', 'value']) {
      const value = el.getAttribute(attr);
      if (value && value.trim()) {
        parts.push(value);
        stats.attrs += 1;
      }
    }
  }

  return { text: parts.join(''), stats };
};

/**
 * 抓取远端页面并提取文字。浏览器同源策略会拦下大部分站点，失败时由调用方
 * 引导用户改用「粘贴 HTML」。
 */
export const fetchAndExtract = async (url: string): Promise<ExtractResult & { url: string }> => {
  const target = new URL(url, location.href);
  if (!/^https?:$/.test(target.protocol)) {
    throw new Error('Only http and https URLs are supported');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  let response: Response;
  try {
    response = await fetch(target.href, { signal: controller.signal, mode: 'cors' });
  } catch {
    throw new Error('The browser blocked this cross-origin request (the site does not send CORS headers); paste the HTML instead');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    throw new Error(`Fetch failed: HTTP ${response.status}`);
  }
  const html = await response.text();
  return { ...extractTextFromHtml(html), url: target.href };
};

/* ------------------------------------------------------------------ */
/* ZIP（STORE）                                                        */
/* ------------------------------------------------------------------ */

/**
 * 极简 ZIP 打包（STORE / 不压缩）。
 *
 * zip 里装的是已经压缩过的 woff2 与二进制 ttf，再 deflate 收益极低，所以只写
 * 最朴素的 local header + central directory + EOCD。
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export const crc32 = (bytes: Uint8Array): number => {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = (CRC_TABLE[(c ^ bytes[i]) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
};

const zipDateTime = (date = new Date()) => {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time: time & 0xffff, date: day & 0xffff };
};

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

export const makeZip = (files: ZipEntry[]): Uint8Array => {
  const { time, date } = zipDateTime();
  const parts: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  const encoder = new TextEncoder();

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const { data } = file;
    const crc = crc32(data);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    parts.push(local, data);
    centrals.push(central);
    offset += local.length + data.length;
  }

  const centralSize = centrals.reduce((sum, entry) => sum + entry.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const all = [...parts, ...centrals, eocd];
  const total = all.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let position = 0;
  for (const part of all) {
    out.set(part, position);
    position += part.length;
  }
  return out;
};
