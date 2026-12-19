import {
  contrastAgainst,
  contrastGroups,
  describeColor,
  parseColor,
  toHex,
  type ColorLocale,
  type Rgba
} from '../lib/color';

const root = document.querySelector<HTMLElement>('[data-color]');

if (root) {
  const locale: ColorLocale = root.dataset.locale === 'zh' ? 'zh' : 'en';
  const zh = locale === 'zh';
  const input = root.querySelector<HTMLInputElement>('[data-color-input]');
  const picker = root.querySelector<HTMLInputElement>('[data-color-picker]');
  const preview = root.querySelector<HTMLElement>('[data-color-preview]');
  const previewText = root.querySelector<HTMLElement>('[data-color-preview-text]');
  const error = root.querySelector<HTMLElement>('[data-color-error]');
  const toast = document.querySelector<HTMLElement>('.toast');

  const notify = (message: string) => {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = 'visible';
    window.setTimeout(() => { toast.dataset.state = ''; }, 2000);
  };

  const showError = (message: string) => {
    if (!error) return;
    error.textContent = message;
    error.hidden = false;
    input?.setAttribute('aria-invalid', 'true');
  };

  const clearError = () => {
    if (error) {
      error.textContent = '';
      error.hidden = true;
    }
    input?.removeAttribute('aria-invalid');
  };

  /**
   * Rewrites the existing rows in place. The server already rendered every row
   * with the same keys, so no DOM needs to be rebuilt.
   */
  const paint = (rgba: Rgba) => {
    const groups = [...describeColor(rgba), ...contrastGroups(rgba, locale)];
    for (const group of groups) {
      group.rows.forEach((row, index) => {
        const cell = root.querySelector<HTMLElement>(`[data-value="${group.key}.${index}"]`);
        if (cell) cell.textContent = row.value;
      });
    }
    if (preview) preview.style.background = toHex(rgba, true, rgba.a);
    if (previewText) {
      // Show sample text in whichever of black or white reads better.
      const onWhite = contrastAgainst(rgba, { r: 255, g: 255, b: 255, a: 1 });
      const onBlack = contrastAgainst(rgba, { r: 0, g: 0, b: 0, a: 1 });
      previewText.style.color = onBlack.ratio >= onWhite.ratio ? '#0b1220' : '#ffffff';
    }
    if (picker) picker.value = toHex(rgba);
  };

  const update = (raw: string, updateInput: boolean) => {
    const rgba = parseColor(raw);
    if (!rgba) {
      showError(zh ? '无法识别这个颜色值，请检查写法。' : 'That colour value could not be parsed.');
      return;
    }
    clearError();
    if (updateInput && input) input.value = raw.trim();
    paint(rgba);
  };

  let debounce = 0;
  input?.addEventListener('input', () => {
    window.clearTimeout(debounce);
    debounce = window.setTimeout(() => update(input.value, false), 200);
  });

  picker?.addEventListener('input', () => {
    if (!picker) return;
    if (input) input.value = picker.value;
    update(picker.value, false);
  });

  root.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-copy]');
    if (!button) return;
    const cell = root.querySelector<HTMLElement>(`[data-value="${button.dataset.copy}"]`);
    if (!cell?.textContent) return;
    void navigator.clipboard.writeText(cell.textContent).then(() => notify(zh ? '已复制' : 'Copied'));
  });
}
