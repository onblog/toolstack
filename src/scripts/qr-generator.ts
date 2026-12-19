import type { QRCodeToDataURLOptions } from 'qrcode';

const root = document.querySelector<HTMLElement>('[data-qr-generator]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const content = root.querySelector<HTMLTextAreaElement>('[data-content]');
  const size = root.querySelector<HTMLSelectElement>('[data-size]');
  const level = root.querySelector<HTMLSelectElement>('[data-level]');
  const foreground = root.querySelector<HTMLInputElement>('[data-fg]');
  const background = root.querySelector<HTMLInputElement>('[data-bg]');
  const generateButton = root.querySelector<HTMLButtonElement>('[data-generate]');
  const downloadButton = root.querySelector<HTMLButtonElement>('[data-download]');
  const preview = root.querySelector<HTMLElement>('[data-preview]');
  const caption = root.querySelector<HTMLElement>('[data-caption]');
  const error = root.querySelector<HTMLElement>('[data-error]');

  let currentDataUrl = '';

  const showError = (message: string) => {
    if (!error) return;
    error.textContent = message;
    error.hidden = false;
  };
  const clearError = () => {
    if (error) {
      error.textContent = '';
      error.hidden = true;
    }
  };

  const generate = async () => {
    const value = content?.value.trim() ?? '';
    if (value === '') {
      showError(zh ? '请先输入要生成二维码的内容。' : 'Enter the content to encode first.');
      return;
    }
    clearError();
    try {
      const QRCode = (await import('qrcode')).default;
      const options: QRCodeToDataURLOptions = {
        width: Number(size?.value ?? 512),
        margin: 1,
        errorCorrectionLevel: (level?.value ?? 'M').toLowerCase() as QRCodeToDataURLOptions['errorCorrectionLevel'],
        color: {
          dark: foreground?.value ?? '#000000',
          light: background?.value ?? '#ffffff'
        }
      };
      currentDataUrl = await QRCode.toDataURL(value, options);
      if (preview) {
        const image = document.createElement('img');
        image.src = currentDataUrl;
        image.alt = zh ? '生成的二维码' : 'Generated QR code';
        preview.replaceChildren(image);
      }
      if (caption) {
        const bytes = new TextEncoder().encode(value).length;
        caption.textContent = zh
          ? `${bytes} 字节内容 · ${options.width} px · 容错 ${(level?.value ?? 'M')}`
          : `${bytes} bytes encoded · ${options.width} px · level ${level?.value ?? 'M'}`;
      }
      if (downloadButton) downloadButton.disabled = false;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      showError(zh ? `生成失败：${message}` : `Could not generate: ${message}`);
    }
  };

  generateButton?.addEventListener('click', () => { void generate(); });

  downloadButton?.addEventListener('click', () => {
    if (!currentDataUrl) return;
    const link = document.createElement('a');
    link.href = currentDataUrl;
    link.download = 'toolstack-qrcode.png';
    link.click();
  });

  // Options take effect immediately; the text itself waits for the button so
  // long content is not re-encoded on every keystroke.
  for (const control of [size, level, foreground, background]) {
    control?.addEventListener('change', () => { if (currentDataUrl) void generate(); });
  }

  void generate();
}
