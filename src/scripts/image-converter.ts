import { canvasToBlob, downloadBlob, formatBytes, loadImageFile, type LoadedImage } from '../lib/image';

const root = document.querySelector<HTMLElement>('[data-image-converter]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const preview = root.querySelector<HTMLElement>('[data-preview]');
  const sourceCaption = root.querySelector<HTMLElement>('[data-source-caption]');
  const formatSelect = root.querySelector<HTMLSelectElement>('[data-format]');
  const qualityNote = root.querySelector<HTMLElement>('[data-quality-note]');
  const quality = root.querySelector<HTMLInputElement>('[data-quality]');
  const qualityLabel = root.querySelector<HTMLElement>('[data-quality-value]');
  const background = root.querySelector<HTMLInputElement>('[data-background]');
  const summary = root.querySelector<HTMLElement>('[data-summary]');
  const downloadButton = root.querySelector<HTMLButtonElement>('[data-download]');
  const error = root.querySelector<HTMLElement>('[data-error]');

  let loaded: LoadedImage | null = null;
  let result: Blob | null = null;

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

  /** PNG is lossless: the encoder ignores the quality argument entirely. */
  const isLossless = (type: string) => type === 'image/png' || type === 'image/*';

  const outputType = () => {
    const selected = formatSelect?.value ?? 'same';
    return selected === 'same' ? loaded?.type ?? '' : selected;
  };

  const syncQualityControl = () => {
    const lossless = isLossless(outputType());
    const current = quality?.value ?? '';
    if (quality) quality.disabled = lossless;
    if (qualityLabel) qualityLabel.textContent = lossless ? (zh ? '不适用' : 'n/a') : `${current}%`;
    if (qualityNote) {
      qualityNote.hidden = !lossless;
      qualityNote.textContent = lossless ? (zh ? 'PNG 无损编码，质量参数不生效' : 'PNG is lossless, so quality has no effect') : '';
    }
  };

  const extensionFor = (type: string) => (type === 'image/jpeg' ? 'jpg' : type === 'image/webp' ? 'webp' : 'png');

  const convert = async () => {
    if (!loaded) return;
    syncQualityControl();
    const type = formatSelect?.value ?? 'image/png';
    const ratio = Number(quality?.value ?? '92') / 100;

    const canvas = document.createElement('canvas');
    canvas.width = loaded.width;
    canvas.height = loaded.height;
    const context = canvas.getContext('2d');
    if (!context) return showError(zh ? '无法创建画布。' : 'Could not create a canvas.');
    if (type === 'image/jpeg') {
      context.fillStyle = background?.value ?? '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(loaded.element, 0, 0);

    try {
      result = await canvasToBlob(canvas, type, type === 'image/png' ? undefined : ratio);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      return showError(zh ? `该浏览器不支持导出此格式：${message}` : `This browser cannot export that format: ${message}`);
    }

    clearError();
    if (downloadButton) downloadButton.disabled = false;
    if (summary) {
      const rows: Array<[string, string]> = [
        [zh ? '源格式' : 'Source format', loaded.type || (zh ? '未知' : 'unknown')],
        [zh ? '目标格式' : 'Target format', type],
        [zh ? '尺寸' : 'Dimensions', `${loaded.width} × ${loaded.height}`],
        [zh ? '源大小' : 'Source size', formatBytes(loaded.size)],
        [zh ? '输出大小' : 'Output size', formatBytes(result.size)],
        [zh ? '是否支持' : 'Browser support', document.createElement('canvas').toDataURL(type).startsWith(`data:${type}`) ? (zh ? '支持' : 'supported') : (zh ? '不支持' : 'not supported')]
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
    }
  };

  const handle = async (file: File) => {
    clearError();
    if (!file.type.startsWith('image/')) return showError(zh ? '请选择图片文件。' : 'Choose an image file.');
    try {
      loaded = await loadImageFile(file);
      if (preview) {
        const image = document.createElement('img');
        image.src = loaded.dataUrl;
        image.alt = file.name;
        preview.replaceChildren(image);
      }
      if (sourceCaption) {
        sourceCaption.textContent = `${file.name} · ${loaded.width} × ${loaded.height} · ${formatBytes(file.size)}`;
      }
      await convert();
    } catch {
      showError(zh ? '无法读取这张图片。' : 'That image could not be read.');
    }
  };

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void handle(file);
  });
  for (const type of ['dragenter', 'dragover'] as const) {
    drop?.addEventListener(type, (event) => {
      event.preventDefault();
      drop.dataset.dragging = 'true';
    });
  }
  for (const type of ['dragleave', 'drop'] as const) {
    drop?.addEventListener(type, (event) => {
      event.preventDefault();
      delete drop.dataset.dragging;
    });
  }
  drop?.addEventListener('drop', (event) => {
    const file = (event as DragEvent).dataTransfer?.files?.[0];
    if (file) void handle(file);
  });

  quality?.addEventListener('input', () => {
    if (qualityLabel) qualityLabel.textContent = `${quality.value}%`;
    void convert();
  });
  formatSelect?.addEventListener('change', () => {
    syncQualityControl();
    void convert();
  });
  background?.addEventListener('input', () => { void convert(); });

  downloadButton?.addEventListener('click', () => {
    if (!result || !loaded) return;
    const base = loaded.name.replace(/\.[^.]+$/, '');
    downloadBlob(result, `${base}.${extensionFor(result.type)}`);
  });
}

export {};
