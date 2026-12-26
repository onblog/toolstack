import TurndownService from 'turndown';
import { articleThemes, type Theme } from '../lib/article-themes';
import { renderArticle, cleanArticle } from '../lib/article-render';
import { downloadBlob, readAsDataUrl, loadImageFile, fitWithin, drawToCanvas } from '../lib/image';

const root = document.querySelector<HTMLElement>('[data-article]')!;
const get = <T extends HTMLElement = HTMLButtonElement>(key: string) => root.querySelector<T>('[data-' + key + ']')!;
const zh = root.dataset.lang === 'zh';
const t = (cn: string, en: string) => (zh ? cn : en);
const editor = root.querySelector('textarea')!;
const output = get<HTMLDivElement>('output');
const status = root.querySelector<HTMLElement>('[role=status]')!;
const color = get<HTMLInputElement>('color');
const size = get<HTMLSelectElement>('size');
const leading = get<HTMLSelectElement>('leading');
const bg = get<HTMLInputElement>('bg');
const file = get<HTMLInputElement>('file');
const dialog = root.querySelector('dialog')!;
const themes = root.querySelector<HTMLElement>('.art-themes')!;
const storage = 'toolstack-article-' + root.dataset.lang;
let theme: Theme = articleThemes[0];
let rendered: ReturnType<typeof renderArticle>;
const snapshot = () => ({
  source: editor.value,
  id: theme[0],
  color: color.value,
  size: size.value,
  leading: leading.value,
  background: bg.checked,
  time: Date.now()
});
type Draft = ReturnType<typeof snapshot>;

function store(key: string, data: unknown) {
  try {
    localStorage.setItem(storage + key, JSON.stringify(data));
  } catch {
    status.textContent = t(
      '本地存储空间不足或不可用，请下载 MD 备份。',
      'Browser storage unavailable or full. Download an MD backup.'
    );
  }
}
function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(storage + key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
type Preferences = Pick<Draft, 'color' | 'size' | 'leading' | 'background'>;
const preferences = read<Partial<Record<Theme[0], Preferences>>>('-themes', {});
let history = read<Draft[]>('-history', []);
function remember() {
  const entry = snapshot();
  if (!entry.source.trim()) return;
  history = [entry, ...history.filter((item) => item.source !== entry.source)].slice(0, 20);
  store('-history', history);
}
function render() {
  status.textContent = '';
  rendered = renderArticle(editor.value, {
    theme,
    color: color.value,
    size: Number(size.value),
    leading: Number(leading.value),
    background: bg.checked
  });
  output.replaceChildren(rendered.page);
  get('count').textContent =
    editor.value.replace(/data:image\/[^)]+/g, '').replace(/\s/g, '').length + t(' 字', ' chars');
  store('-draft', snapshot());
}
function selectTheme(next: Theme, draft?: Draft) {
  theme = next;
  for (const button of themes.querySelectorAll<HTMLElement>('[data-skin]')) {
    button.setAttribute('aria-pressed', String(button.dataset.skin === theme[0]));
  }
  const values = draft ?? preferences[theme[0]];
  color.value = values?.color ?? theme[3];
  size.value = values?.size ?? String(theme[6]);
  leading.value = values?.leading ?? String(theme[7]);
  bg.checked = values?.background ?? true;
  if (draft) editor.value = draft.source;
  render();
}
function restore(draft?: Draft) {
  selectTheme(articleThemes.find((item) => item[0] === draft?.id) ?? articleThemes[0], draft);
  const selected = themes.querySelector<HTMLElement>('[aria-pressed=true]')!;
  themes.scrollLeft = selected.offsetLeft - themes.offsetLeft;
}
restore(read<Draft | undefined>('-draft', undefined));
for (const entry of articleThemes) {
  themes.querySelector<HTMLButtonElement>(`[data-skin="${entry[0]}"]`)!.onclick = () => selectTheme(entry);
}
const more = get('more');
const original = more.textContent;
more.onclick = () => {
  const expanded = themes.classList.toggle('expanded');
  more.setAttribute('aria-expanded', String(expanded));
  more.textContent = expanded ? more.dataset.expanded! : original;
  if (!expanded)
    themes.scrollLeft = themes.querySelector<HTMLElement>('[aria-pressed=true]')!.offsetLeft - themes.offsetLeft;
};
for (const field of [color, size, leading, bg, editor]) field.addEventListener('input', render);
get('keep').onclick = () => {
  const { color, size, leading, background } = snapshot();
  preferences[theme[0]] = { color, size, leading, background };
  status.textContent = t('已保存，再次选择此主题时自动套用。', 'Settings saved for this theme.');
  store('-themes', preferences);
};
get('restore').onclick = () => {
  delete preferences[theme[0]];
  selectTheme(theme);
  store('-themes', preferences);
};
get('mobile').onclick = () => get('mobile').setAttribute('aria-pressed', String(output.classList.toggle('mobile')));

function title(source: string) {
  return (
    source
      .trim()
      .split('\n')[0]
      .replace(/^#+\s*/, '')
      .replace(/[\\/:*?"<>|]/g, '')
      .slice(0, 50) || 'Markdown'
  );
}
function showHistory() {
  const list = get<HTMLElement>('list');
  list.textContent = history.length
    ? ''
    : t('暂无记录，保存或复制后会自动记录。', 'Save or copy an article to add it here.');
  for (const item of history) {
    const row = document.createElement('div');
    const load = document.createElement('button');
    load.textContent = title(item.source) + ' · ' + new Date(item.time).toLocaleString();
    load.onclick = () => {
      remember();
      restore(item);
      dialog.close();
    };
    const remove = document.createElement('button');
    remove.textContent = t('删除', 'Delete');
    remove.onclick = () => {
      history = history.filter((entry) => entry !== item);
      store('-history', history);
      showHistory();
    };
    row.append(load, remove);
    list.append(row);
  }
}
get('history').onclick = () => {
  showHistory();
  dialog.showModal();
};
get('close').onclick = () => dialog.close();
get('import').onclick = () => file.click();
file.onchange = async () => {
  const selected = file.files?.[0];
  file.value = '';
  if (!selected) return;
  try {
    const source = await selected.text();
    remember();
    editor.value = source;
    render();
  } catch {
    status.textContent = t('文件读取失败', 'Could not read file');
  }
};
get('save').onclick = () => {
  downloadBlob(new Blob([editor.value], { type: 'text/markdown;charset=utf-8' }), title(editor.value) + '.md');
  remember();
};
get('html').onclick = async () => {
  const current = rendered;
  await current.ready;
  if (current !== rendered) return;
  const html =
    '<!doctype html><html lang="' +
    root.dataset.lang +
    '"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Markdown</title><body style="margin:auto;max-width:720px">' +
    current.page.outerHTML +
    '</body></html>';
  downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), title(editor.value) + '.html');
  remember();
};
get('copy').onclick = async () => {
  if (!editor.value.trim()) {
    status.textContent = t('请先输入文章内容', 'Enter an article first');
    return;
  }
  const current = rendered;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': current.ready.then(() => new Blob([current.page.outerHTML], { type: 'text/html' })),
        'text/plain': new Blob([current.page.innerText], { type: 'text/plain' })
      })
    ]);
    if (current !== rendered) return;
    status.textContent = t('已复制排版，可粘贴到公众号编辑器。', 'Copied with formatting.');
    remember();
  } catch {
    const selection = window.getSelection();
    selection?.selectAllChildren(output);
    status.textContent = t('已选中预览，请按 Ctrl/Cmd+C 复制。', 'Preview selected. Press Ctrl/Cmd+C to copy.');
  }
};

const converter = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
converter.addRule('table', {
  filter: 'table',
  replacement: (_, node) => {
    const rows = Array.from((node as HTMLTableElement).rows);
    if (!rows.length) return '';
    const width = Math.max(...rows.map((row) => row.cells.length));
    const lines = rows.map((row) => {
      const cells = Array.from({ length: width }, (_, index) =>
        (row.cells[index]?.textContent ?? '').trim().replace(/\s+/g, ' ').replace(/\|/g, '\\|')
      );
      return '| ' + cells.join(' | ') + ' |';
    });
    lines.splice(1, 0, '|' + ' --- |'.repeat(width));
    return '\n\n' + lines.join('\n') + '\n\n';
  }
});
function insert(text: string) {
  editor.setRangeText(text, editor.selectionStart, editor.selectionEnd, 'end');
  editor.focus();
  render();
}
async function inlineImage(file: File) {
  if (file.type === 'image/gif' || file.size < 300_000) return readAsDataUrl(file);
  const image = await loadImageFile(file);
  const { width, height } = fitWithin(image.width, image.height, 1800);
  const canvas = drawToCanvas(image.element, width, height);
  const compressed = canvas.toDataURL('image/webp', 0.88);
  return compressed.length < image.dataUrl.length ? compressed : image.dataUrl;
}
function addImages(files: FileList) {
  const images = Array.from(files).filter((item) => /^image\/(png|jpeg|webp|gif|avif)$/.test(item.type));
  if (!images.length) return false;
  Promise.all(images.map(inlineImage))
    .then((urls) => {
      insert('\n\n' + urls.map((url) => '![](' + url + ')').join('\n\n') + '\n\n');
    })
    .catch(() => {
      status.textContent = t('图片读取失败', 'Could not read image');
    });
  return true;
}
editor.addEventListener('paste', (event) => {
  const data = event.clipboardData;
  if (!data) return;
  const html = data.getData('text/html');
  if (html && (!data.files.length || data.getData('text/plain').trim())) {
    const clean = document.createElement('div');
    clean.append(cleanArticle(html));
    if (!clean.querySelector('p,h1,h2,h3,h4,h5,h6,a,li,blockquote,strong,b,em,i,pre,img,table')) return;
    const text = converter.turndown(clean);
    if (text) {
      event.preventDefault();
      insert(text);
    }
  } else if (addImages(data.files)) event.preventDefault();
});
editor.addEventListener('dragover', (event) => {
  if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
});
editor.addEventListener('drop', (event) => {
  if (event.dataTransfer?.files.length) {
    event.preventDefault();
    addImages(event.dataTransfer.files);
  }
});
