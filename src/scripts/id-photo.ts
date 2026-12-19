import { moveRect, resizeRect, type CropHandle } from '../lib/crop';
import { canvasToBlob, cropToCanvas, downloadBlob, formatBytes, loadImageFile, type CropRect, type LoadedImage } from '../lib/image';
import {
  DEFAULT_DPI,
  coverRect,
  findSpec,
  parseHex,
  photoTarget,
  replaceBackdrop,
  sampleBackdrop,
  type PhotoSpec
} from '../lib/photo-spec';

const root = document.querySelector<HTMLElement>('[data-id-photo]');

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
  const specSelect = root.querySelector<HTMLSelectElement>('[data-spec]');
  const customBox = root.querySelector<HTMLElement>('[data-custom]');
  const mmWidth = root.querySelector<HTMLInputElement>('[data-mm-width]');
  const mmHeight = root.querySelector<HTMLInputElement>('[data-mm-height]');
  const dpiSelect = root.querySelector<HTMLSelectElement>('[data-dpi]');
  const limitSelect = root.querySelector<HTMLSelectElement>('[data-limit]');
  const backdropButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-backdrop]')];
  const downloadButton = root.querySelector<HTMLButtonElement>('[data-download]');
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]');

  let loaded: LoadedImage | null = null;
  let rect: CropRect = { x: 0, y: 0, width: 0, height: 0 };
  let drag: { mode: CropHandle | 'move'; startX: number; startY: number; origin: CropRect } | null = null;
  let result: Blob | null = null;
  let backdropId = 'keep';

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

  const currentSpec = (): PhotoSpec => {
    const id = specSelect?.value ?? 'one-inch';
    if (id === 'custom') {
      const width = Math.max(5, Math.min(200, Number(mmWidth?.value ?? 35) || 35));
      const height = Math.max(5, Math.min(200, Number(mmHeight?.value ?? 49) || 49));
      return { id: 'custom', label: { en: 'Custom', zh: '自定义' }, widthMm: width, heightMm: height };
    }
    return findSpec(id);
  };

  const target = () => photoTarget(currentSpec(), Number(dpiSelect?.value ?? DEFAULT_DPI) || DEFAULT_DPI);

  const aspect = () => {
    const t = target();
    return t.width / t.height;
  };

  const displayScale = () => {
    if (!loaded || !source) return 1;
    const displayed = source.clientWidth;
    return displayed > 0 ? displayed / loaded.width : 1;
  };

  const renderBox = () => {
    if (!box) return;
    const scale = displayScale();
    box.style.left = `${rect.x * scale}px`;
    box.style.top = `${rect.y * scale}px`;
    box.style.width = `${rect.width * scale}px`;
    box.style.height = `${rect.height * scale}px`;
    box.dataset.locked = 'true';
  };

  /** Re-frames the selection for the current spec, centred and as large as it fits. */
  const reframe = () => {
    if (!loaded) return;
    const t = target();
    rect = coverRect(loaded.width, loaded.height, t.width, t.height);
    renderBox();
    void refresh();
  };

  const renderCanvas = (): HTMLCanvasElement | null => {
    if (!loaded) return null;
    const t = target();
    const canvas = cropToCanvas(loaded.element, rect, { width: t.width, height: t.height });
    if (backdropId === 'keep') return canvas;

    const chosen = [...root.querySelectorAll<HTMLButtonElement>('[data-backdrop]')].find((b) => b.dataset.backdrop === backdropId);
    const color = parseHex(backdropColor(backdropId));
    const context = canvas.getContext('2d');
    if (!context || !chosen) return canvas;

    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const from = sampleBackdrop(image.data, canvas.width, canvas.height);
    replaceBackdrop(image.data, from, color, 70, 26);
    context.putImageData(image, 0, 0);
    return canvas;
  };

  /** Binary search for the highest JPEG quality that still fits the byte budget. */
  const encode = async (canvas: HTMLCanvasElement, limitKb: number): Promise<{ blob: Blob; quality: number; withinLimit: boolean }> => {
    if (limitKb <= 0) {
      return { blob: await canvasToBlob(canvas, 'image/jpeg', 0.92), quality: 0.92, withinLimit: true };
    }
    const budget = limitKb * 1024;
    let low = 0.15;
    let high = 0.95;
    let best: Blob | null = null;
    let bestQuality = 0;
    for (let i = 0; i < 8 && high - low > 0.015; i += 1) {
      const mid = (low + high) / 2;
      const blob = await canvasToBlob(canvas, 'image/jpeg', mid);
      if (blob.size <= budget) {
        best = blob;
        bestQuality = mid;
        low = mid;
      } else {
        high = mid;
      }
    }
    if (!best) {
      const floor = await canvasToBlob(canvas, 'image/jpeg', 0.15);
      return { blob: floor, quality: 0.15, withinLimit: floor.size <= budget };
    }
    return { blob: best, quality: bestQuality, withinLimit: true };
  };

  const refresh = async () => {
    if (!loaded || !summary) return;
    const t = target();
    const canvas = renderCanvas();
    if (!canvas) return;

    const limitKb = Number(limitSelect?.value ?? 0) || 0;
    const { blob, quality, withinLimit } = await encode(canvas, limitKb);
    result = blob;
    if (downloadButton) downloadButton.disabled = false;

    const rows: Array<[string, string, string]> = [
      [zh ? '规格' : 'Size', `${t.spec.label[zh ? 'zh' : 'en']} · ${t.spec.widthMm} × ${t.spec.heightMm} mm`, ''],
      [zh ? '输出像素' : 'Output pixels', `${t.width} × ${t.height} @ ${t.dpi} DPI`, ''],
      [zh ? '背景' : 'Backdrop', backdropId === 'keep' ? (zh ? '保留原背景' : 'original') : backdropName(backdropId), ''],
      [zh ? '文件大小' : 'File size', formatBytes(blob.size), limitKb > 0 ? (withinLimit ? 'good' : 'warn') : ''],
      [zh ? 'JPEG 质量' : 'JPEG quality', `${Math.round(quality * 100)}%`, '']
    ];
    if (limitKb > 0) {
      rows.push([
        zh ? '是否满足上限' : 'Fits the limit',
        withinLimit ? (zh ? `已压到 ${limitKb} KB 以内` : `under ${limitKb} KB`) : zh ? '最低质量仍超出，请减小尺寸' : 'still over at minimum quality — reduce the size',
        withinLimit ? 'good' : 'warn'
      ]);
    }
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

  const backdropColor = (id: string): string => {
    if (id === 'white') return '#ffffff';
    if (id === 'blue') return '#438edb';
    if (id === 'red') return '#d90000';
    return '#ffffff';
  };
  const backdropName = (id: string) => (id === 'white' ? (zh ? '白底' : 'white') : id === 'blue' ? (zh ? '蓝底' : 'blue') : zh ? '红底' : 'red');

  const beginDrag = (event: PointerEvent) => {
    if (!loaded || !stage || !box) return;
    const target_ = event.target as HTMLElement;
    const handle = target_.dataset.handle as CropHandle | undefined;
    const mode = handle ?? (box.contains(target_) ? 'move' : null);
    if (!mode) return;
    event.preventDefault();
    try {
      stage.setPointerCapture(event.pointerId);
    } catch {
      /* best-effort */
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
        : resizeRect(drag.mode, drag.origin, dx, dy, loaded.width, loaded.height, aspect());
    renderBox();
  };

  const endDrag = (event: PointerEvent) => {
    if (!drag) return;
    drag = null;
    if (stage?.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
    void refresh();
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
      if (placeholder) placeholder.hidden = true;
      if (stage) stage.hidden = false;
      if (resetButton) resetButton.disabled = false;
      await new Promise<void>((resolve) => {
        if (!source || source.complete) resolve();
        else source.addEventListener('load', () => resolve(), { once: true });
      });
      if (caption) caption.textContent = `${file.name} · ${loaded.width} × ${loaded.height} · ${formatBytes(file.size)}`;
      reframe();
    } catch {
      showError(zh ? '无法读取这张图片。' : 'That image could not be read.');
    }
  };

  const syncCustomVisibility = () => {
    if (customBox) customBox.hidden = (specSelect?.value ?? '') !== 'custom';
  };

  const syncBackdropButtons = () => {
    for (const button of backdropButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.backdrop === backdropId));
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

  specSelect?.addEventListener('change', () => {
    syncCustomVisibility();
    reframe();
  });
  for (const input of [mmWidth, mmHeight]) {
    input?.addEventListener('change', reframe);
  }
  dpiSelect?.addEventListener('change', reframe);
  limitSelect?.addEventListener('change', () => void refresh());
  for (const button of backdropButtons) {
    button.addEventListener('click', () => {
      backdropId = button.dataset.backdrop ?? 'keep';
      syncBackdropButtons();
      void refresh();
    });
  }

  resetButton?.addEventListener('click', reframe);

  downloadButton?.addEventListener('click', () => {
    if (!result || !loaded) return;
    const base = loaded.name.replace(/\.[^.]+$/, '');
    const spec = currentSpec();
    downloadBlob(result, `${base}-${spec.widthMm}x${spec.heightMm}mm.jpg`);
  });

  window.addEventListener('resize', renderBox);

  syncCustomVisibility();
  syncBackdropButtons();
}

export {};
