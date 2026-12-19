import { fitRatio, moveRect, normalizeRect, resizeRect, type CropDriver, type CropHandle } from '../lib/crop';
import {
  canvasToBlob,
  cropToCanvas,
  downloadBlob,
  formatBytes,
  loadImageFile,
  type CropRect,
  type LoadedImage
} from '../lib/image';

const root = document.querySelector<HTMLElement>('[data-image-cropper]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const stage = root.querySelector<HTMLElement>('[data-stage]');
  const placeholder = root.querySelector<HTMLElement>('[data-placeholder]');
  const source = root.querySelector<HTMLImageElement>('[data-source]');
  const box = root.querySelector<HTMLElement>('[data-box]');
  const caption = root.querySelector<HTMLElement>('[data-caption]');
  const summary = root.querySelector<HTMLElement>('[data-summary]');
  const error = root.querySelector<HTMLElement>('[data-error]');
  const downloadButton = root.querySelector<HTMLButtonElement>('[data-download]');
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]');
  const formatSelect = root.querySelector<HTMLSelectElement>('[data-format]');
  const quality = root.querySelector<HTMLInputElement>('[data-quality]');
  const qualityLabel = root.querySelector<HTMLElement>('[data-quality-value]');
  const qualityNote = root.querySelector<HTMLElement>('[data-quality-note]');
  const ratioButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-ratio]')];
  const fields: Record<CropDriver, HTMLInputElement | null> = {
    x: root.querySelector<HTMLInputElement>('[data-field="x"]'),
    y: root.querySelector<HTMLInputElement>('[data-field="y"]'),
    width: root.querySelector<HTMLInputElement>('[data-field="width"]'),
    height: root.querySelector<HTMLInputElement>('[data-field="height"]')
  };

  type Mode = CropHandle | 'move';

  let loaded: LoadedImage | null = null;
  let rect: CropRect = { x: 0, y: 0, width: 0, height: 0 };
  let lockedRatio: number | null = null;
  let drag: { mode: Mode; startX: number; startY: number; origin: CropRect } | null = null;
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

  /** PNG is lossless, so the quality slider would silently do nothing. */
  const isLossless = (type: string) => type === 'image/png' || type === 'image/*';

  const syncQualityControl = () => {
    const lossless = isLossless(formatSelect?.value ?? 'image/png');
    const current = quality?.value ?? '';
    if (quality) quality.disabled = lossless;
    if (qualityLabel) qualityLabel.textContent = lossless ? (zh ? '不适用' : 'n/a') : `${current}%`;
    if (qualityNote) {
      qualityNote.hidden = !lossless;
      qualityNote.textContent = lossless ? (zh ? 'PNG 无损编码，质量参数不生效' : 'PNG is lossless, so quality has no effect') : '';
    }
  };

  const formatLabel = (type: string) => {
    if (type === 'image/jpeg') return 'JPEG';
    if (type === 'image/webp') return 'WebP';
    if (isLossless(type)) return 'PNG';
    return type || (zh ? '未知' : 'unknown');
  };

  const extensionFor = (type: string) => (type === 'image/jpeg' ? 'jpg' : type === 'image/webp' ? 'webp' : 'png');

  /** Source pixels -> displayed pixels, so the box can be positioned with CSS. */
  const displayScale = () => {
    if (!loaded || !source) return 1;
    const displayed = source.clientWidth;
    return displayed > 0 ? displayed / loaded.width : 1;
  };

  const setFieldValue = (input: HTMLInputElement | null, value: number) => {
    // Never fight the user for the field they are typing into.
    if (input && document.activeElement !== input) input.value = String(Math.round(value));
  };

  const renderFields = () => {
    setFieldValue(fields.x, rect.x);
    setFieldValue(fields.y, rect.y);
    setFieldValue(fields.width, rect.width);
    setFieldValue(fields.height, rect.height);
  };

  const renderBox = () => {
    if (!box) return;
    const scale = displayScale();
    box.style.left = `${rect.x * scale}px`;
    box.style.top = `${rect.y * scale}px`;
    box.style.width = `${rect.width * scale}px`;
    box.style.height = `${rect.height * scale}px`;
    box.dataset.locked = lockedRatio ? 'true' : 'false';
  };

  const syncRatioButtons = () => {
    for (const button of ratioButtons) {
      const raw = button.dataset.ratio ?? '';
      const active = lockedRatio === null ? raw === '' : raw !== '' && Math.abs(Number(raw) - lockedRatio) < 1e-4;
      button.setAttribute('aria-pressed', String(active));
    }
  };

  const refreshOutput = async () => {
    if (!loaded || !summary) return;
    const type = formatSelect?.value ?? 'image/png';
    const ratio = Number(quality?.value ?? '92') / 100;
    let blob: Blob;
    try {
      const canvas = cropToCanvas(loaded.element, rect, undefined, type === 'image/jpeg' ? '#ffffff' : undefined);
      blob = await canvasToBlob(canvas, type, isLossless(type) ? undefined : ratio);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      showError(zh ? `该浏览器不支持导出此格式：${message}` : `This browser cannot export that format: ${message}`);
      return;
    }
    clearError();
    result = blob;
    if (downloadButton) downloadButton.disabled = false;

    const rows: Array<[string, string, string]> = [
      [zh ? '原始尺寸' : 'Original', `${loaded.width} × ${loaded.height}`, ''],
      [zh ? '裁剪尺寸' : 'Cropped', `${Math.round(rect.width)} × ${Math.round(rect.height)}`, ''],
      [zh ? '输出格式' : 'Output format', formatLabel(type), ''],
      [zh ? '文件大小' : 'File size', formatBytes(blob.size), '']
    ];
    summary.textContent = '';
    for (const [label, value, tone] of rows) {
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
  };

  const beginDrag = (event: PointerEvent) => {
    if (!loaded || !stage || !box) return;
    const target = event.target as HTMLElement;
    const handle = target.dataset.handle as CropHandle | undefined;
    const mode: Mode | null = handle ?? (box.contains(target) ? 'move' : null);
    if (!mode) return;
    event.preventDefault();
    // Capture is best-effort: without it the drag still works, it just stops
    // following the pointer once it leaves the stage.
    try {
      stage.setPointerCapture(event.pointerId);
    } catch {
      /* no capture available */
    }
    drag = { mode, startX: event.clientX, startY: event.clientY, origin: { ...rect } };
  };

  const moveDrag = (event: PointerEvent) => {
    if (!drag || !loaded) return;
    const scale = displayScale() || 1;
    const dx = (event.clientX - drag.startX) / scale;
    const dy = (event.clientY - drag.startY) / scale;
    rect =
      drag.mode === 'move'
        ? moveRect(drag.origin, dx, dy, loaded.width, loaded.height)
        : resizeRect(drag.mode, drag.origin, dx, dy, loaded.width, loaded.height, lockedRatio);
    renderBox();
    renderFields();
  };

  const endDrag = (event: PointerEvent) => {
    if (!drag) return;
    drag = null;
    if (stage?.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
    void refreshOutput();
  };

  const applyFields = (driver: CropDriver) => {
    if (!loaded) return;
    rect = normalizeRect(
      {
        x: Number(fields.x?.value ?? 0),
        y: Number(fields.y?.value ?? 0),
        width: Number(fields.width?.value ?? 0),
        height: Number(fields.height?.value ?? 0)
      },
      loaded.width,
      loaded.height,
      lockedRatio,
      driver
    );
    renderBox();
    renderFields();
    void refreshOutput();
  };

  const selectRatio = (value: number | null) => {
    lockedRatio = value;
    syncRatioButtons();
    if (!loaded) return;
    rect = value === null ? rect : fitRatio(rect, loaded.width, loaded.height, value);
    renderBox();
    renderFields();
    void refreshOutput();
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
      if (caption) caption.textContent = `${file.name} · ${loaded.width} × ${loaded.height} · ${formatBytes(file.size)}`;
      rect = { x: 0, y: 0, width: loaded.width, height: loaded.height };
      lockedRatio = null;
      syncRatioButtons();
      if (resetButton) resetButton.disabled = false;
      // The stage is sized by the rendered <img>, so wait for it before measuring.
      await new Promise<void>((resolve) => {
        if (!source || source.complete) resolve();
        else source.addEventListener('load', () => resolve(), { once: true });
      });
      renderBox();
      renderFields();
      await refreshOutput();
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

  stage?.addEventListener('pointerdown', beginDrag);
  stage?.addEventListener('pointermove', moveDrag);
  stage?.addEventListener('pointerup', endDrag);
  stage?.addEventListener('pointercancel', endDrag);

  (Object.keys(fields) as CropDriver[]).forEach((key) => {
    fields[key]?.addEventListener('change', () => applyFields(key));
  });

  for (const button of ratioButtons) {
    button.addEventListener('click', () => {
      const raw = button.dataset.ratio ?? '';
      selectRatio(raw === '' ? null : Number(raw));
    });
  }

  resetButton?.addEventListener('click', () => {
    if (!loaded) return;
    rect = { x: 0, y: 0, width: loaded.width, height: loaded.height };
    lockedRatio = null;
    syncRatioButtons();
    renderBox();
    renderFields();
    void refreshOutput();
  });

  formatSelect?.addEventListener('change', () => {
    syncQualityControl();
    void refreshOutput();
  });

  quality?.addEventListener('input', () => {
    if (qualityLabel) qualityLabel.textContent = `${quality.value}%`;
    void refreshOutput();
  });

  // The stage follows the rendered image size, so the box has to be re-measured.
  window.addEventListener('resize', renderBox);

  downloadButton?.addEventListener('click', () => {
    if (!result || !loaded) return;
    const base = loaded.name.replace(/\.[^.]+$/, '');
    downloadBlob(result, `${base}-cropped.${extensionFor(result.type)}`);
  });

  syncQualityControl();
}

export {};
