import { buildGitignore, countLines, findTemplate, unknownKeys } from '../lib/gitignore';
import type { Locale } from '../data/tools';

const root = document.querySelector<HTMLElement>('[data-gitignore]');

if (root) {
  const locale = (root.dataset.locale ?? 'en') as Locale;
  const zh = locale === 'zh';
  const chosenHost = root.querySelector<HTMLElement>('[data-chosen]');
  const output = root.querySelector<HTMLElement>('[data-output]');
  const summary = root.querySelector<HTMLElement>('[data-summary]');
  const copyButton = root.querySelector<HTMLButtonElement>('[data-copy]');
  const downloadButton = root.querySelector<HTMLButtonElement>('[data-download]');
  const clearButton = root.querySelector<HTMLButtonElement>('[data-clear]');
  const selects = [...root.querySelectorAll<HTMLSelectElement>('[data-add-group]')];
  const toast = document.querySelector<HTMLElement>('.toast');

  const number = new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US');

  /** Ordered selection: the output keeps the order the user picked. */
  let keys: string[] = [];

  const notify = (message: string) => {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = 'visible';
    window.setTimeout(() => {
      toast.dataset.state = '';
    }, 2000);
  };

  const renderChips = () => {
    if (!chosenHost) return;
    chosenHost.textContent = '';
    chosenHost.dataset.empty = zh ? '还没有选择模板' : 'nothing picked yet';
    for (const key of keys) {
      const template = findTemplate(key);
      if (!template) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'gi-chip';
      chip.title = zh ? '点击移除' : 'Click to remove';
      const label = document.createElement('span');
      label.textContent = template.label[locale];
      const cross = document.createElement('b');
      cross.textContent = '×';
      chip.append(label, cross);
      chip.addEventListener('click', () => {
        keys = keys.filter((entry) => entry !== key);
        render();
      });
      chosenHost.append(chip);
    }
  };

  const renderSummary = () => {
    if (!summary) return;
    const text = buildGitignore(keys);
    const rows: Array<[string, string]> = [
      [zh ? '模板数' : 'Templates', number.format(keys.length)],
      [zh ? '规则行数' : 'Rule lines', number.format(countLines(keys))],
      [zh ? '文件大小' : 'File size', `${number.format(new TextEncoder().encode(text).length)} B`]
    ];
    summary.textContent = '';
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
  };

  const render = () => {
    const text = buildGitignore(keys);
    if (output) {
      output.textContent = text;
      output.dataset.empty = zh ? '选择上方的模板后，这里会生成 .gitignore 内容。' : 'Pick templates above and the .gitignore appears here.';
    }
    renderChips();
    renderSummary();
    const has = text !== '';
    if (copyButton) copyButton.disabled = !has;
    if (downloadButton) downloadButton.disabled = !has;
    if (clearButton) clearButton.disabled = keys.length === 0;
  };

  for (const select of selects) {
    select.addEventListener('change', () => {
      const key = select.value;
      // Reset immediately so the same option can be picked again after removal.
      select.value = '';
      if (key === '' || keys.includes(key)) return;
      keys = [...keys, key];
      render();
    });
  }

  copyButton?.addEventListener('click', () => {
    const text = buildGitignore(keys);
    if (text === '') return;
    void navigator.clipboard.writeText(text).then(() => notify(zh ? '已复制' : 'Copied'));
  });

  downloadButton?.addEventListener('click', () => {
    const text = buildGitignore(keys);
    if (text === '') return;
    // The file has no extension: the name itself is the whole point.
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = '.gitignore';
    link.click();
    URL.revokeObjectURL(url);
  });

  clearButton?.addEventListener('click', () => {
    keys = [];
    render();
  });

  // The server passes its starting selection explicitly, so the chips and the rendered
  // file can never disagree about what is selected.
  try {
    const parsed: unknown = JSON.parse(root.dataset.initial ?? '[]');
    keys = Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string') : [];
  } catch {
    keys = [];
  }
  // Unknown keys should never reach the output, but guard anyway.
  if (unknownKeys(keys).length > 0) keys = keys.filter((key) => findTemplate(key) !== undefined);
  if (keys.length === 0) keys = ['node', 'macos', 'visualstudiocode'];

  render();
}

export {};
