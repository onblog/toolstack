import { canvasToBlob, cropToCanvas, downloadBlob, formatBytes, loadImageFile, type LoadedImage } from '../lib/image';
import { computeGrid, sliceFileName, type SliceRect } from '../lib/slice';

const root = document.querySelector<HTMLElement>('[data-image-slicer]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const stage = root.querySelector<HTMLElement>('[data-stage]');
  const placeholder = root.querySelector<HTMLElement>('[data-placeholder]');
  const source = root.querySelector<HTMLImageElement>('[data-source]');
  const lines = root.querySelector<HTMLElement>('[data-lines]');
  const caption = root.querySelector<HTMLElement>('[data-caption]');
  const summary = root.querySelector<HTMLElement>('[data-summary]');
  const error = root.querySelector<HTMLElement>('[data-error]');
  const slicesHost = root.querySelector<HTMLElement>('[data-slices]');
  const rowsInput = root.querySelector<HTMLInputElement>('[data-rows]');
  const columnsInput = root.querySelector<HTMLInputElement>('[data-columns]');
  const gapInput = root.querySelector<HTMLInputElement>('[data-gap]');
  const gapLabel = root.querySelector<HTMLElement>('[data-gap-value]');
  const formatSelect = root.querySelector<HTMLSelectElement>('[data-format]');
  const quality = root.querySelector<HTMLInputElement>('[data-quality]');
  const qualityLabel = root.querySelector<HTMLElement>('[data-quality-value]');
  const qualityNote = root.querySelector<HTMLElement>('[data-quality-note]');
  const presetButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-preset]')];
  const downloadAll = root.querySelector<HTMLButtonElement>('[data-download-all]');

  let loaded: LoadedImage | null = null;
  let slices: SliceRect[] = [];
  let blobs: Blob[] = [];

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

  /** PNG is lossless, so the quality slider would silently do nothing. */
  const isLossless = (type: string) => type === 'image/png' || type === 'image/*';

  const outputType = () => formatSelect?.value ?? 'image/png';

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

  const spec = () => ({
    rows: Math.max(1, Number(rowsInput?.value ?? 3) || 3),
    columns: Math.max(1, Number(columnsInput?.value ?? 3) || 3),
    gap: Math.max(0, Number(gapInput?.value ?? 0) || 0)
  });

  const displayScale = () => {
    if (!loaded || !source) return 1;
    const displayed = source.clientWidth;
    return displayed > 0 ? displayed / loaded.width : 1;
  };

  const renderLines = () => {
    if (!lines) return;
    const scale = displayScale();
    lines.textContent = '';
    for (const slice of slices) {
      const box = document.createElement('i');
      box.style.left = `${slice.x * scale}px`;
      box.style.top = `${slice.y * scale}px`;
      box.style.width = `${slice.width * scale}px`;
      box.style.height = `${slice.height * scale}px`;
      lines.append(box);
    }
  };

  const syncPresetButtons = (rows: number, columns: number) => {
    for (const button of presetButtons) {
      const match = Number(button.dataset.rows) === rows && Number(button.dataset.columns) === columns;
      button.setAttribute('aria-pressed', String(match));
    }
  };

  const build = async () => {
    if (!loaded || !slicesHost) return;
    const { rows, columns, gap } = spec();
    slices = computeGrid(loaded.width, loaded.height, { rows, columns, gap });
    syncPresetButtons(slices.length > 0 ? rows : rows, columns);
    renderLines();
    clearError();

    const type = outputType();
    const ratio = Number(quality?.value ?? '92') / 100;
    blobs = [];
    slicesHost.textContent = '';

    for (const slice of slices) {
      let blob: Blob;
      try {
        const canvas = cropToCanvas(loaded.element, slice, undefined, type === 'image/jpeg' ? '#ffffff' : undefined);
        blob = await canvasToBlob(canvas, type, isLossless(type) ? undefined : ratio);
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        showError(zh ? `无法导出此格式：${message}` : `This browser cannot export that format: ${message}`);
        return;
      }
      blobs.push(blob);

      const tile = document.createElement('div');
      tile.className = 'ip-size';

      const image = document.createElement('img');
      image.src = URL.createObjectURL(blob);
      image.alt = `${zh ? '第' : 'tile '}${slice.index + 1}`;

      const captionText = document.createElement('span');
      captionText.textContent = `${zh ? '第' : 'Tile '}${slice.index + 1}${zh ? ' 块' : ''}`;

      const detail = document.createElement('span');
      detail.textContent = `${slice.width}×${slice.height} · ${formatBytes(blob.size)}`;

      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = zh ? '下载' : 'Save';
      button.addEventListener('click', () => {
        if (!loaded) return;
        const base = loaded.name.replace(/\.[^.]+$/, '');
        downloadBlob(blob, sliceFileName(base, slice, slices.length).replace(/\.png$/, `.${extensionFor(blob.type)}`));
      });

      tile.append(image, captionText, detail, button);
      slicesHost.append(tile);
    }

    if (summary) {
      const totalBytes = blobs.reduce((sum, blob) => sum + blob.size, 0);
      const width = slices[0]?.width ?? 0;
      const height = slices[0]?.height ?? 0;
      const rowsData: Array<[string, string, string]> = [
        [zh ? '切分' : 'Grid', `${rows} × ${columns} = ${slices.length} ${zh ? '块' : 'tiles'}`, ''],
        [zh ? '单块尺寸' : 'Tile size', `${width} × ${height}`, ''],
        [zh ? '输出格式' : 'Output format', isLossless(type) ? 'PNG' : type === 'image/jpeg' ? 'JPEG' : 'WebP', ''],
        [zh ? '总大小' : 'Total size', formatBytes(totalBytes), '']
      ];
      summary.textContent = '';
      for (const [label, value, tone] of rowsData) {
        const row = document.createElement('div');
        row.className = 'ip-summary-row';
        if (tone) row.dataset.tone = tone;
        const name = document.createElement('span');
        name.textContent = label;
        const code = document.createElement('code');
        code.textContent = value;
        row.append(name, code);
        summary.append(row);
      }
    }

    if (downloadAll) {
      downloadAll.disabled = false;
      downloadAll.textContent = zh ? `下载全部 ${slices.length} 张` : `Download all ${slices.length} tiles`;
    }
    if (caption) {
      caption.textContent = `${loaded.name} · ${loaded.width} × ${loaded.height}${gap > 0 ? ` · ${zh ? '间隙' : 'gutter'} ${gap}px` : ''}`;
    }
  };

  const load = async (file: File) => {
    clearError();
    if (!file.type.startsWith('image/')) {
      showError(zh ? '请选择图片文件。' : 'Choose an image file.');
      return;
    }
    try {
      loaded = await loadImageFile(file);
      if (source) {
        source.src = loaded.dataUrl;
        source.alt = file.name;
      }
      // Swap the placeholder for the stage before measuring, or clientWidth is 0.
      if (placeholder) placeholder.hidden = true;
      if (stage) stage.hidden = false;
      await new Promise<void>((resolve) => {
        if (!source || source.complete) resolve();
        else source.addEventListener('load', () => resolve(), { once: true });
      });
      await build();
    } catch {
      showError(zh ? '无法读取这张图片。' : 'That image could not be read.');
    }
  };

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void load(file);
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
    if (file) void load(file);
  });

  for (const button of presetButtons) {
    button.addEventListener('click', () => {
      if (rowsInput) rowsInput.value = String(button.dataset.rows ?? '3');
      if (columnsInput) columnsInput.value = String(button.dataset.columns ?? '3');
      void build();
    });
  }

  rowsInput?.addEventListener('change', () => void build());
  columnsInput?.addEventListener('change', () => void build());
  gapInput?.addEventListener('input', () => {
    if (gapLabel) gapLabel.textContent = `${gapInput.value} px`;
    void build();
  });
  formatSelect?.addEventListener('change', () => {
    syncQualityControl();
    void build();
  });
  quality?.addEventListener('input', () => {
    if (qualityLabel) qualityLabel.textContent = `${quality.value}%`;
    void build();
  });

  window.addEventListener('resize', renderLines);

  downloadAll?.addEventListener('click', () => {
    if (!loaded) return;
    const base = loaded.name.replace(/\.[^.]+$/, '');
    slices.forEach((slice, index) => {
      const blob = blobs[index];
      if (blob) downloadBlob(blob, sliceFileName(base, slice, slices.length).replace(/\.png$/, `.${extensionFor(blob.type)}`));
    });
  });

  syncQualityControl();
}

export {};
