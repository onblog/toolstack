type BarcodeRenderer = (element: Element | string, value: string, options: Record<string, unknown>) => void;

const root = document.querySelector<HTMLElement>('[data-barcode]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const value = root.querySelector<HTMLInputElement>('[data-value]');
  const format = root.querySelector<HTMLSelectElement>('[data-format]');
  const width = root.querySelector<HTMLSelectElement>('[data-width]');
  const height = root.querySelector<HTMLSelectElement>('[data-height]');
  const displayValue = root.querySelector<HTMLSelectElement>('[data-text]');
  const preview = root.querySelector<HTMLElement>('[data-preview]');
  const download = root.querySelector<HTMLButtonElement>('[data-download]');

  const showError = (message: string) => {
    if (!preview) return;
    preview.textContent = message;
  };

  const generate = async () => {
    if (!preview) return;
    const content = value?.value.trim() ?? '';
    if (content === '') return showError(zh ? '请输入条码内容。' : 'Enter a barcode value.');
    try {
      const JsBarcode = (await import('jsbarcode')).default as unknown as BarcodeRenderer;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      JsBarcode(svg, content, {
        format: format?.value ?? 'CODE128',
        width: Number(width?.value ?? '2'),
        height: Number(height?.value ?? '90'),
        displayValue: displayValue?.value === '1',
        margin: 8,
        background: '#ffffff',
        lineColor: '#000000',
        font: 'monospace',
        fontSize: 16
      });
      preview.replaceChildren(svg);
      if (download) download.disabled = false;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showError(zh ? `生成失败：${message}` : `Could not generate: ${message}`);
      if (download) download.disabled = true;
    }
  };

  const svgMarkup = () => {
    const svg = preview?.querySelector('svg');
    if (!svg) return '';
    const clone = svg.cloneNode(true) as SVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return new XMLSerializer().serializeToString(clone);
  };

  root.querySelector('[data-generate]')?.addEventListener('click', () => { void generate(); });
  for (const control of [format, width, height, displayValue]) {
    control?.addEventListener('change', () => { void generate(); });
  }
  value?.addEventListener('input', () => {
    window.clearTimeout(Number(value.dataset.timer ?? '0'));
    const timer = window.setTimeout(() => { void generate(); }, 250);
    value.dataset.timer = String(timer);
  });
  download?.addEventListener('click', () => {
    const markup = svgMarkup();
    if (markup === '') return;
    const blob = new Blob([markup], { type: 'image/svg+xml' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'toolstack-barcode.svg';
    link.click();
    URL.revokeObjectURL(link.href);
  });

  void generate();
}

export {};
