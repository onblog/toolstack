import {
  formatNumber,
  formatPercent,
  parseEntry,
  percentOf,
  summarizeChange,
  valueOfPercent,
  type PercentageLocale
} from '../lib/percentage';

const root = document.querySelector<HTMLElement>('[data-percentage]');

if (root) {
  const locale: PercentageLocale = root.dataset.locale === 'zh' ? 'zh' : 'en';
  const zh = locale === 'zh';
  const toast = document.querySelector<HTMLElement>('.toast');

  const notify = (message: string) => {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = 'visible';
    window.setTimeout(() => { toast.dataset.state = ''; }, 2000);
  };

  interface Outcome {
    text?: string;
    tone?: string;
    error?: string;
  }

  /** Evaluates one panel from its two field values. */
  const evaluate = (key: string, first: number | null, second: number | null): Outcome => {
    if (first === null || second === null) {
      return { error: zh ? '请输入两个数字。' : 'Enter two numbers.' };
    }
    if (key === 'portion') {
      const ratio = percentOf(first, second);
      if (ratio === null) return { error: zh ? '总量不能为 0。' : 'The whole cannot be zero.' };
      return { text: formatPercent(ratio) };
    }
    if (key === 'percent') {
      return { text: formatNumber(valueOfPercent(first, second)) };
    }
    const summary = summarizeChange(first, second);
    if (!summary) return { error: zh ? '起始值不能为 0。' : 'The starting value cannot be zero.' };
    return { text: summary.text, tone: summary.direction };
  };

  const render = (panel: HTMLElement) => {
    const key = panel.dataset.panel ?? '';
    const inputs = Array.from(panel.querySelectorAll<HTMLInputElement>('[data-field]'));
    const values = inputs.map((input) => parseEntry(input.value));
    const invalid = inputs.filter((input, index) => input.value.trim() !== '' && values[index] === null);
    for (const input of invalid) input.setAttribute('aria-invalid', 'true');
    for (const input of inputs) if (!invalid.includes(input)) input.removeAttribute('aria-invalid');

    const outcome = evaluate(key, values[0], values[1]);
    const result = panel.querySelector<HTMLElement>('[data-result]');
    const error = panel.querySelector<HTMLElement>('[data-error]');
    if (result) {
      result.textContent = outcome.text ?? '—';
      if (outcome.tone) result.dataset.tone = outcome.tone;
      else delete result.dataset.tone;
    }
    if (error) {
      error.textContent = outcome.error ?? '';
      error.hidden = !outcome.error;
    }
  };

  const panelList = Array.from(root.querySelectorAll<HTMLElement>('[data-panel]'));
  for (const panel of panelList) {
    panel.addEventListener('input', () => render(panel));
    render(panel);
  }

  root.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-copy-result]');
    if (!button) return;
    const panel = button.closest<HTMLElement>('[data-panel]');
    const value = panel?.querySelector<HTMLElement>('[data-result]')?.textContent ?? '';
    if (!value || value === '—') return;
    void navigator.clipboard.writeText(value).then(() => notify(zh ? '已复制' : 'Copied'));
  });
}
