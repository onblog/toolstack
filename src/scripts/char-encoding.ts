import { describeText, summarise, toTsv } from '../lib/char-info';

const root = document.querySelector<HTMLElement>('[data-char-encoding]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const input = root.querySelector<HTMLInputElement>('[data-input]');
  const rows = root.querySelector<HTMLElement>('[data-rows]');
  const summary = root.querySelector<HTMLElement>('[data-summary]');
  const copyButton = root.querySelector<HTMLButtonElement>('[data-copy-tsv]');
  const toast = document.querySelector<HTMLElement>('.toast');

  const notify = (message: string) => {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = 'visible';
    window.setTimeout(() => {
      toast.dataset.state = '';
    }, 2000);
  };

  /** One table row per character, so columns line up and can be compared downwards. */
  const render = () => {
    if (!rows) return;
    rows.textContent = '';
    const infos = describeText(input?.value ?? '');

    for (const info of infos) {
      const row = document.createElement('tr');

      const charCell = document.createElement('td');
      charCell.className = 'ce-char';
      charCell.textContent = info.display;
      // Mark astral characters: they cost two UTF-16 units and four UTF-8 bytes.
      if (info.astral) {
        charCell.dataset.astral = 'true';
        charCell.title = zh ? '增补平面字符（需要代理对）' : 'Astral plane character (needs a surrogate pair)';
      } else if (info.display !== info.character) {
        charCell.dataset.control = 'true';
      }
      row.append(charCell);

      // The entity cell shows the named form when one exists and keeps the numeric
      // form in its tooltip, since both are worth having on hand.
      const cells: Array<[string, string?]> = [
        [info.codePointLabel],
        [info.decimal],
        [info.utf8],
        [info.utf16],
        [info.namedEntity ?? info.numericEntity, info.namedEntity ? `${info.namedEntity} / ${info.numericEntity}` : undefined],
        [info.url]
      ];
      for (const [value, title] of cells) {
        const cell = document.createElement('td');
        cell.textContent = value;
        if (title) cell.title = title;
        if (value === '') cell.dataset.empty = 'true';
        row.append(cell);
      }
      rows.append(row);
    }

    if (summary) {
      if (infos.length === 0) {
        summary.textContent = '';
      } else {
        const stats = summarise(infos);
        const parts = [
          `${zh ? '字符' : 'Chars'} ${stats.characters}`,
          `UTF-8 ${stats.utf8Bytes} B`,
          `UTF-16 ${stats.utf16Units} ${zh ? '码元' : 'units'}`
        ];
        if (stats.astralCount > 0) parts.push(`${zh ? '增补字符' : 'Astral'} ${stats.astralCount}`);
        summary.textContent = parts.join(' · ');
      }
    }
    if (copyButton) copyButton.disabled = infos.length === 0;
  };

  input?.addEventListener('input', render);
  copyButton?.addEventListener('click', () => {
    const tsv = toTsv(describeText(input?.value ?? ''));
    if (tsv === '') return;
    void navigator.clipboard.writeText(tsv).then(() => notify(zh ? '已复制表格' : 'Table copied'));
  });

  render();
}

export {};
