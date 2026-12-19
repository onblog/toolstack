import type { Locale } from '../data/tools';
import {
  DEFAULT_MODE,
  DEFAULT_SEPARATOR,
  detailRows,
  findMode,
  optionsFor,
  polyphonicItems,
  tidySpacing,
  type PinyinItem,
  type PinyinMode
} from '../lib/pinyin';

const root = document.querySelector<HTMLElement>('[data-pinyin]');

if (root) {
  const locale = (root.dataset.locale ?? 'en') as Locale;
  const zh = locale === 'zh';
  const input = root.querySelector<HTMLTextAreaElement>('[data-input]');
  const output = root.querySelector<HTMLElement>('[data-output]');
  const rowsHost = root.querySelector<HTMLElement>('[data-rows]');
  const summary = root.querySelector<HTMLElement>('[data-summary]');
  const status = root.querySelector<HTMLElement>('[data-status]');
  const modeButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-mode]')];
  const separatorSelect = root.querySelector<HTMLSelectElement>('[data-separator]');
  const onlyPolyphonic = root.querySelector<HTMLInputElement>('[data-only-polyphonic]');
  const copyButton = root.querySelector<HTMLButtonElement>('[data-copy]');
  const clearButton = root.querySelector<HTMLButtonElement>('[data-clear]');

  type PinyinFn = (text: string, options: unknown) => unknown;
  let engine: PinyinFn | null = null;
  let mode: PinyinMode = DEFAULT_MODE;
  let result = '';
  let timer: number | undefined;

  const number = new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US');

  const setStatus = (message: string) => {
    if (status) status.textContent = message;
  };

  /** The dictionary is about 1 MB, so it is only fetched once something is typed. */
  const loadEngine = async (): Promise<PinyinFn> => {
    if (engine) return engine;
    setStatus(zh ? '加载词典…' : 'loading dictionary…');
    const module = await import('pinyin-pro');
    engine = (module.pinyin ?? (module as { default?: { pinyin: PinyinFn } }).default?.pinyin) as PinyinFn;
    return engine;
  };

  const writeRows = (items: PinyinItem[]) => {
    if (!rowsHost) return;
    rowsHost.textContent = '';
    const filtered = onlyPolyphonic?.checked ? polyphonicItems(items) : items;
    for (const row of detailRows(filtered)) {
      const tr = document.createElement('tr');
      if (row.polyphonic) tr.dataset.polyphonic = 'true';
      if (row.polyphonic) tr.title = zh ? '多音字' : 'polyphonic';
      for (const value of [row.origin, row.pinyin || '—', row.initial || '—', row.final || '—', row.tone || '—', row.first || '—']) {
        const td = document.createElement('td');
        td.textContent = value;
        if (value === '—') td.className = 'py-empty';
        tr.append(td);
      }
      rowsHost.append(tr);
    }
    if (filtered.length === 0 && onlyPolyphonic?.checked && output) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.className = 'py-empty';
      td.textContent = zh ? '这段文本里没有多音字。' : 'No polyphonic characters in this text.';
      tr.append(td);
      rowsHost.append(tr);
    }
  };

  const render = async () => {
    const text = input?.value ?? '';
    const separator = separatorSelect?.value ?? DEFAULT_SEPARATOR;

    if (text.trim() === '') {
      result = '';
      if (output) output.textContent = '';
      if (rowsHost) rowsHost.textContent = '';
      if (summary) summary.textContent = '';
      setStatus('');
      if (copyButton) copyButton.disabled = true;
      return;
    }

    let convert: PinyinFn;
    try {
      convert = await loadEngine();
    } catch {
      setStatus(zh ? '词典加载失败' : 'dictionary failed to load');
      return;
    }

    const readings = convert(text, optionsFor(mode, separator)) as string[];
    result = tidySpacing(readings.join(separator));
    if (output) {
      output.textContent = result;
      output.dataset.empty = zh ? '输入中文后这里显示拼音。' : 'Pinyin appears here.';
    }

    const items = convert(text, { type: 'all', nonZh: 'consecutive' }) as PinyinItem[];
    writeRows(items);

    const polyphonic = polyphonicItems(items);
    if (summary) {
      summary.textContent = '';
      const rows: Array<[string, string]> = [
        [zh ? '输出方式' : 'Mode', findMode(mode).label[locale]],
        [zh ? '汉字数' : 'Chinese characters', number.format(items.filter((item) => item.isZh).length)],
        [zh ? '多音字' : 'Polyphonic', number.format(polyphonic.length)],
        [zh ? '字符数' : 'Characters', number.format(items.length)]
      ];
      for (const [label, value] of rows) {
        const row = document.createElement('div');
        row.className = 'ip-summary-row';
        const name = document.createElement('span');
        name.textContent = label;
        const code = document.createElement('code');
        code.textContent = value;
        row.append(name, code);
        summary.append(row);
      }
    }
    setStatus(zh ? '已转换' : 'converted');
    if (copyButton) copyButton.disabled = result === '';
  };

  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void render(), 200);
  };

  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      mode = (button.dataset.mode ?? DEFAULT_MODE) as PinyinMode;
      for (const other of modeButtons) other.setAttribute('aria-pressed', String(other === button));
      void render();
    });
  }

  separatorSelect?.addEventListener('change', () => void render());
  onlyPolyphonic?.addEventListener('change', () => void render());
  input?.addEventListener('input', schedule);

  clearButton?.addEventListener('click', () => {
    if (input) input.value = '';
    void render();
  });
  copyButton?.addEventListener('click', () => {
    if (result === '') return;
    void navigator.clipboard.writeText(result);
  });

  void render();
}

export {};
