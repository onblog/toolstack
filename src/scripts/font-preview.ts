import { detectFontFormat, MAX_INPUT_BYTES, totalSfntSize } from '../lib/font-converter';
import { copyValue, filterGlyphs, specimen, type GlyphEntry } from '../lib/font-preview';
import { formatBytes } from '../lib/image';

const root = document.querySelector<HTMLElement>('[data-font-preview]')!;
const find = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
const zh = root.dataset.locale === 'zh';
const t = (cn: string, en: string) => (zh ? cn : en);
const drop = find('[data-drop]');
const file = find<HTMLInputElement>('[data-file]');
const url = find<HTMLInputElement>('#fp-url');
const info = find('[data-info]');
const text = find<HTMLTextAreaElement>('textarea');
const slider = find<HTMLInputElement>('[data-size]');
const grid = find('[data-grid]');
const tile = find<HTMLTemplateElement>('template').content.firstElementChild!;
const search = find<HTMLInputElement>('input[type=search]');
const mode = find<HTMLSelectElement>('select');
const duplicates = find<HTMLInputElement>('[data-duplicates]');
const prev = find<HTMLButtonElement>('[data-prev]');
const next = find<HTMLButtonElement>('[data-next]');
const pageSize = 96;
let face: FontFace | undefined;
let entries: GlyphEntry[] = [];
let supported = new Set<number>();
let visible: GlyphEntry[] = [];
let page = 0;
let request: AbortController | undefined;
let serial = 0;
let noticeTimer = 0;
let customText = false;

function missing() {
  const absent = [...new Set([...text.value].filter((c) => c.trim() && !supported.has(c.codePointAt(0)!)))];
  find('[data-missing]').textContent = absent.length
    ? t(
        `以下 ${absent.length} 个字符不在字体映射中，可能使用系统字体显示：`,
        `${absent.length} unmapped characters may use a fallback font: `
      ) +
      absent.slice(0, 24).join(' ') +
      (absent.length > 24 ? '…' : '')
    : '';
}

function showPage() {
  const pages = Math.ceil(visible.length / pageSize);
  const fragment = document.createDocumentFragment();
  for (const glyph of visible.slice(page * pageSize, (page + 1) * pageSize)) {
    const button = tile.cloneNode(true) as HTMLButtonElement;
    const code = copyValue(glyph.point, 'unicode');
    const name = glyph.name || 'GID ' + glyph.id;
    button.dataset.point = String(glyph.point);
    button.title = name + ' · ' + code;
    button.querySelector('span')!.textContent = String.fromCodePoint(glyph.point);
    button.querySelector('code')!.textContent = code;
    button.querySelector('small')!.textContent = name;
    fragment.append(button);
  }
  grid.replaceChildren(fragment);
  find('[data-count]').textContent = visible.length.toLocaleString();
  find('[data-page]').textContent = (pages ? page + 1 : 0) + ' / ' + pages;
  prev.disabled = page === 0;
  next.disabled = page + 1 >= pages;
  find('[data-empty]').hidden = !!pages;
}
function filter() {
  visible = filterGlyphs(entries, search.value, duplicates.checked);
  page = 0;
  showPage();
}
prev.onclick = () => {
  page--;
  showPage();
};
next.onclick = () => {
  page++;
  showPage();
};
search.oninput = filter;
duplicates.onchange = filter;
text.oninput = () => {
  customText = true;
  missing();
};
slider.oninput = () => {
  root.style.setProperty('--fp-size', slider.value + 'px');
  find('output').textContent = slider.value + ' px';
};
find('[data-background]').onclick = () => {
  find('[data-background]').setAttribute('aria-pressed', String(root.classList.toggle('dark')));
};
grid.onclick = async (event) => {
  const item = (event.target as Element).closest<HTMLButtonElement>('button[data-point]');
  if (!item) return;
  const point = Number(item.dataset.point);
  const value = copyValue(point, mode.value);
  const notice = find('[data-notice]');
  try {
    await navigator.clipboard.writeText(value);
    notice.textContent = t('已复制 ', 'Copied ') + (mode.value === 'character' ? copyValue(point, 'unicode') : value);
  } catch {
    window.prompt(t('请手动复制', 'Copy manually'), value);
    return;
  }
  window.clearTimeout(noticeTimer);
  notice.hidden = false;
  noticeTimer = window.setTimeout(() => {
    notice.hidden = true;
  }, 1700);
};

const tooLarge = t('字体文件或解压后大小超过 64 MB。', 'Font exceeds 64 MB before or after decompression.');
async function fetchFont(source: URL, signal: AbortSignal) {
  if (!['http:', 'https:'].includes(source.protocol)) throw new Error();
  const response = await fetch(source, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok || !response.body) throw new Error();
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_INPUT_BYTES) {
      await reader.cancel();
      throw new Error(tooLarge);
    }
    chunks.push(value);
  }
  return new Blob(chunks).arrayBuffer();
}

interface FontInfo {
  label: string;
  numGlyphs: number;
  index: GlyphEntry[];
}

async function inspect(buffer: ArrayBuffer, signal: AbortSignal) {
  const worker = new Worker(new URL('./font-preview-worker.ts', import.meta.url), { type: 'module' });
  const cancel = () => worker.terminate();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await new Promise<FontInfo>((resolve, reject) => {
      worker.onmessage = event => resolve(event.data);
      worker.onerror = event => { event.preventDefault(); reject(new Error('Font parsing failed')); };
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      worker.postMessage(buffer, [buffer]);
    });
  } finally {
    signal.removeEventListener('abort', cancel);
    worker.terminate();
  }
}

async function load(source: File | URL, sample = false) {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  const id = ++serial;
  const remote = source instanceof URL;
  info.classList.remove('error');
  info.textContent = t('正在读取字体…', 'Reading font…');
  let error = remote
    ? t(
        '链接读取失败，请检查地址和跨域权限，或下载后选择本地文件。',
        'Could not load URL. Check CORS permissions or select a local file.'
      )
    : t('无法读取文件。', 'Cannot read file.');
  try {
    if (!remote && source.size > MAX_INPUT_BYTES) throw new Error(tooLarge);
    const buffer = remote ? await fetchFont(source, controller.signal) : await source.arrayBuffer();
    if (controller.signal.aborted) return;
    const bufferSize = buffer.byteLength;
    const bytes = new Uint8Array(buffer);
    const format = detectFontFormat(bytes);
    error = t(
      '无法解析，请使用有效的 TTF、OTF、WOFF 或 WOFF2 字体文件。',
      'Choose a valid TTF, OTF, WOFF or WOFF2 font.'
    );
    if (!format || format === 'eot') throw new Error();
    if ((totalSfntSize(bytes, format) ?? 0) > MAX_INPUT_BYTES) throw new Error(tooLarge);
    const family = 'ToolstackPreview' + id;
    const loaded = await new FontFace(family, buffer).load();
    if (controller.signal.aborted) return;
    const { label, numGlyphs, index } = await inspect(buffer, controller.signal);
    if (controller.signal.aborted) return;
    if (!index.length) throw new Error();
    document.fonts.add(loaded);
    if (face) document.fonts.delete(face);
    face = loaded;
    root.style.setProperty('--fp-family', family);
    entries = index;
    supported = new Set(entries.map((e) => e.point));
    if (!customText || !text.value) {
      text.value = specimen(entries, supported, zh);
      customText = false;
    }
    missing();
    const filename = remote ? source.pathname.split('/').pop() : source.name;
    find('[data-name]').textContent = label;
    find('[data-meta]').textContent = [
      sample ? t('示例', 'Sample') : filename,
      format.toUpperCase(),
      formatBytes(bufferSize),
      numGlyphs + t(' 个字形', ' glyphs')
    ].join(' · ');
    search.value = '';
    filter();
    info.textContent = '';
    find('[data-result]').hidden = false;
  } catch (cause) {
    if (controller.signal.aborted) return;
    info.classList.add('error');
    info.textContent =
      (cause instanceof Error && cause.message === tooLarge ? tooLarge : error) +
      (face ? t(' 仍显示上一个字体。', ' Still showing the previous font.') : '');
  }
}
drop.onclick = () => file.click();
file.onchange = () => {
  const chosen = file.files?.[0];
  file.value = '';
  if (chosen) void load(chosen);
};
drop.ondragover = (event) => {
  event.preventDefault();
  drop.classList.add('active');
};
drop.ondragleave = () => drop.classList.remove('active');
drop.ondrop = (event) => {
  event.preventDefault();
  drop.classList.remove('active');
  const chosen = event.dataTransfer?.files[0];
  if (chosen) void load(chosen);
};
find<HTMLFormElement>('form').onsubmit = (event) => {
  event.preventDefault();
  void load(new URL(url.value));
};
const showSample = () => load(new URL('/font-converter/sample-fontawesome.otf', location.origin), true);
find('[data-sample]').onclick = showSample;
void showSample();
