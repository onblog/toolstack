import {
  baseByRadix,
  describeMagnitude,
  formatBinaryPadded,
  formatInBase,
  groupBinary,
  parseInBase,
  type NumberBaseLocale
} from '../lib/number-base';

const root = document.querySelector<HTMLElement>('[data-number-base]');

if (root) {
  const locale: NumberBaseLocale = root.dataset.locale === 'zh' ? 'zh' : 'en';
  const zh = locale === 'zh';
  const inputs = Array.from(root.querySelectorAll<HTMLInputElement>('[data-base]'));
  const widthSelect = root.querySelector<HTMLSelectElement>('[data-nb-width]');
  const paddedOutput = root.querySelector<HTMLElement>('[data-nb-padded]');
  const magnitudeOutput = root.querySelector<HTMLElement>('[data-nb-magnitude]');
  const clearButton = root.querySelector<HTMLButtonElement>('[data-nb-clear]');
  const hint = root.querySelector<HTMLElement>('.nb-hint');

  const defaultHint = hint?.textContent ?? '';
  let currentValue: bigint | null = null;

  const setHint = (message?: string) => {
    if (!hint) return;
    hint.textContent = message ?? defaultHint;
    hint.dataset.tone = message ? 'error' : 'ok';
  };

  /** Paints the padded binary line and the magnitude summary. */
  const renderExtras = () => {
    const width = Number(widthSelect?.value ?? '0');
    if (paddedOutput) {
      if (currentValue === null) {
        paddedOutput.textContent = '';
      } else {
        const digits = width > 0 ? formatBinaryPadded(currentValue, width) : formatInBase(currentValue, baseByRadix(2)!);
        paddedOutput.textContent = groupBinary(digits);
      }
    }
    if (magnitudeOutput) {
      magnitudeOutput.textContent = currentValue === null ? '' : describeMagnitude(currentValue, locale);
    }
  };

  /**
   * Recomputes every other row from the edited one. The edited input keeps the
   * user's own text so typing is never reformatted under the cursor.
   */
  const convertFrom = (sourceRadix: number, raw: string) => {
    const sourceBase = baseByRadix(sourceRadix);
    if (!sourceBase) return;
    const { value, error, prefixRadix } = parseInBase(raw, sourceBase);

    if (error) {
      currentValue = null;
      for (const input of inputs) {
        if (Number(input.dataset.base) === sourceRadix) continue;
        input.value = '';
        input.removeAttribute('aria-invalid');
      }
      const targetBase = prefixRadix ? baseByRadix(prefixRadix) : sourceBase;
      setHint(error === 'empty'
        ? undefined
        : zh
          ? `${targetBase?.name.zh ?? sourceBase.name.zh}只接受${targetBase?.note.zh ?? sourceBase.note.zh}。`
          : `${targetBase?.name.en ?? sourceBase.name.en} accepts ${(targetBase?.note.en ?? sourceBase.note.en).toLowerCase()} only.`);
      if (error !== 'empty') root.querySelector<HTMLInputElement>(`[data-base="${sourceRadix}"]`)?.setAttribute('aria-invalid', 'true');
      renderExtras();
      return;
    }

    currentValue = value ?? null;
    setHint();
    for (const input of inputs) {
      const radix = Number(input.dataset.base);
      if (radix === sourceRadix) {
        input.removeAttribute('aria-invalid');
        continue;
      }
      const base = baseByRadix(radix);
      input.value = !base || value === undefined ? '' : formatInBase(value, base);
      input.removeAttribute('aria-invalid');
    }
    renderExtras();
  };

  for (const input of inputs) {
    input.addEventListener('input', () => {
      const radix = Number(input.dataset.base);
      if (Number.isFinite(radix)) convertFrom(radix, input.value);
    });
  }

  widthSelect?.addEventListener('change', () => renderExtras());

  clearButton?.addEventListener('click', () => {
    for (const input of inputs) {
      input.value = '';
      input.removeAttribute('aria-invalid');
    }
    currentValue = null;
    setHint();
    renderExtras();
    inputs[0]?.focus();
  });

  // Seed the decimal row so the panel opens with a worked example.
  const seed = inputs.find((input) => input.dataset.base === '10') ?? inputs[0];
  if (seed) {
    seed.value = '255';
    const radix = Number(seed.dataset.base);
    if (Number.isFinite(radix)) convertFrom(radix, seed.value);
  }
}
