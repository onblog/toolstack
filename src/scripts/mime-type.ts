import { findMime, mimeCount, searchMime } from '../lib/mime-types';

const root = document.querySelector<HTMLElement>('[data-mime]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const input = root.querySelector<HTMLInputElement>('[data-mime-input]');
  const match = root.querySelector<HTMLElement>('[data-mime-match]');
  const summary = root.querySelector<HTMLElement>('[data-mime-summary]');
  const rows = Array.from(root.querySelectorAll<HTMLTableRowElement>('tr[data-type]'));
  const groups = Array.from(root.querySelectorAll<HTMLElement>('[data-group]'));
  const navLinks = Array.from(root.querySelectorAll<HTMLElement>('[data-nav]'));
  const toast = document.querySelector<HTMLElement>('.toast');

  const notify = (message: string) => {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = 'visible';
    window.setTimeout(() => { toast.dataset.state = ''; }, 2000);
  };

  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  /** The highlighted card: exact extension hit first, then the first partial match. */
  const renderMatch = (term: string) => {
    if (!match) return;
    const trimmed = term.trim();
    if (trimmed === '') {
      match.hidden = true;
      match.textContent = '';
      return;
    }
    const exact = findMime(trimmed);
    const entry = exact ?? searchMime(trimmed)[0];
    if (!entry) {
      match.textContent = '';
      match.hidden = true;
      return;
    }
    match.textContent = '';
    const head = element('div', 'mime-match-head');
    head.append(
      element('code', 'mime-match-type', entry.type),
      element('span', 'mime-match-badge', exact ? (zh ? '精确匹配' : 'exact match') : zh ? '部分匹配' : 'partial match')
    );
    if (entry.unofficial) head.append(element('span', 'mime-flag', zh ? '非标准' : 'unofficial'));
    const extensions = element('p', 'mime-match-ext', entry.extensions.length > 0
      ? entry.extensions.map((extension) => `.${extension}`).join('  ')
      : zh ? '该类型不对应文件扩展名' : 'This type has no file extension');
    const note = entry.note ? element('p', 'mime-match-note', entry.note[zh ? 'zh' : 'en']) : null;
    const copy = element('button', 'mime-match-copy', zh ? '复制 MIME 类型' : 'Copy MIME type');
    copy.type = 'button';
    copy.dataset.copy = entry.type;
    match.append(head, extensions);
    if (note) match.append(note);
    match.append(copy);
    match.hidden = false;
  };

  /** Filters the full table down to the matching rows and hides empty groups. */
  const filterTable = (term: string) => {
    const matches = new Set(searchMime(term).map((entry) => entry.type));
    for (const row of rows) row.hidden = !matches.has(row.dataset.type ?? '');
    let visible = 0;
    for (const group of groups) {
      const shown = Array.from(group.querySelectorAll<HTMLTableRowElement>('tr[data-type]')).filter((row) => !row.hidden).length;
      group.hidden = shown === 0;
      visible += shown;
      const link = navLinks.find((item) => item.dataset.nav === group.dataset.group);
      if (link) link.hidden = shown === 0;
    }
    if (summary) {
      summary.textContent = term.trim() === ''
        ? zh ? `共 ${mimeCount} 条，按类别分组` : `${mimeCount} entries grouped by category`
        : zh ? `匹配 ${visible} / ${mimeCount} 条` : `${visible} of ${mimeCount} entries match`;
      summary.dataset.tone = term.trim() !== '' && visible === 0 ? 'empty' : 'ok';
    }
  };

  const update = (term: string) => {
    renderMatch(term);
    filterTable(term);
    input?.setAttribute('aria-invalid', String(term.trim() !== '' && searchMime(term).length === 0));
  };

  let debounce = 0;
  input?.addEventListener('input', () => {
    window.clearTimeout(debounce);
    debounce = window.setTimeout(() => update(input.value), 120);
  });

  root.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-copy]');
    if (!button) return;
    void navigator.clipboard.writeText(button.dataset.copy ?? '').then(() => notify(zh ? '已复制' : 'Copied'));
  });

  update('');
}
