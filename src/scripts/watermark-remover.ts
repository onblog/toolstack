import { canvasToBlob, downloadBlob, formatBytes, loadImageFile, type LoadedImage } from '../lib/image';
import { inpaint, maskBounds, paintMask, paintMaskLine } from '../lib/inpaint';

const root = document.querySelector<HTMLElement>('[data-watermark-remover]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const stage = root.querySelector<HTMLElement>('[data-stage]');
  const placeholder = root.querySelector<HTMLElement>('[data-placeholder]');
  const source = root.querySelector<HTMLImageElement>('[data-source]');
  const overlay = root.querySelector<HTMLCanvasElement>('[data-overlay]');
  const resultCanvas = root.querySelector<HTMLCanvasElement>('[data-result-canvas]');
  const caption = root.querySelector<HTMLElement>('[data-caption]');
  const summary = root.querySelector<HTMLElement>('[data-summary]');
  const error = root.querySelector<HTMLElement>('[data-error]');
  const compareWrap = root.querySelector<HTMLElement>('[data-compare-wrap]');
  const toggleView = root.querySelector<HTMLButtonElement>('[data-toggle-view]');
  const viewHint = root.querySelector<HTMLElement>('[data-view-hint]');
  const brushInput = root.querySelector<HTMLInputElement>('[data-brush]');
  const brushLabel = root.querySelector<HTMLElement>('[data-brush-value]');
  const radiusInput = root.querySelector<HTMLInputElement>('[data-radius]');
  const radiusLabel = root.querySelector<HTMLElement>('[data-radius-value]');
  const showMask = root.querySelector<HTMLInputElement>('[data-show-mask]');
  const processButton = root.querySelector<HTMLButtonElement>('[data-process]');
  const downloadButton = root.querySelector<HTMLButtonElement>('[data-download]');
  const undoButton = root.querySelector<HTMLButtonElement>('[data-undo]');
  const clearButton = root.querySelector<HTMLButtonElement>('[data-clear]');

  interface Point {
    x: number;
    y: number;
  }

  let loaded: LoadedImage | null = null;
  let mask: Uint8Array | null = null;
  /** Each entry is one drag, so undo can replay the earlier ones. */
  const strokes: Point[][] = [];
  let active: Point[] = [];
  let drawing = false;
  let last: Point | null = null;
  let result: Blob | null = null;
  /** True while the original is being shown for comparison. */
  let showingOriginal = false;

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

  const brushRadius = () => Math.max(1, Number(brushInput?.value ?? 24) / 2);
  const fillRadius = () => Math.max(1, Number(radiusInput?.value ?? 5));

  /** Pointer position in source pixels, independent of how the canvas is displayed. */
  const toImageCoords = (event: PointerEvent): Point => {
    if (!overlay) return { x: 0, y: 0 };
    const rect = overlay.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * overlay.width,
      y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * overlay.height
    };
  };

  const repaintOverlay = () => {
    if (!overlay || !mask) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    if (!showMask?.checked) return;

    // Redraw from the strokes rather than the mask bitmap: far cheaper than pushing a
    // full-size ImageData every pointer move.
    ctx.fillStyle = 'rgba(255, 64, 64, 0.42)';
    const paintPoint = (point: Point) => {
      ctx.beginPath();
      ctx.arc(point.x, point.y, brushRadius(), 0, Math.PI * 2);
      ctx.fill();
    };
    for (const stroke of strokes) for (const point of stroke) paintPoint(point);
    for (const point of active) paintPoint(point);
  };

  const syncButtons = () => {
    const hasMask = strokes.length > 0 || active.length > 0;
    if (undoButton) undoButton.disabled = !hasMask;
    if (clearButton) clearButton.disabled = !hasMask;
    if (processButton) processButton.disabled = !loaded || !hasMask;
  };

  const describe = (extra?: Array<[string, string]>) => {
    if (!summary || !loaded || !mask) return;
    const bounds = maskBounds(mask, loaded.width, loaded.height);
    const rows: Array<[string, string]> = [
      [zh ? '图片尺寸' : 'Image', `${loaded.width} × ${loaded.height}`],
      [zh ? '涂抹区域' : 'Brushed area', bounds ? `${bounds.right - bounds.left + 1} × ${bounds.bottom - bounds.top + 1}` : zh ? '还没有涂抹' : 'nothing yet'],
      [zh ? '修复半径' : 'Fill radius', String(fillRadius())]
    ];
    if (extra) rows.push(...extra);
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
  };

  const syncView = () => {
    if (resultCanvas) resultCanvas.hidden = showingOriginal || result === null;
    if (toggleView) {
      toggleView.disabled = result === null;
      toggleView.textContent = showingOriginal
        ? zh ? '查看修复后' : 'Show filled'
        : zh ? '查看原图' : 'Show original';
      toggleView.setAttribute('aria-pressed', String(showingOriginal));
    }
    if (viewHint) {
      viewHint.textContent = result === null
        ? ''
        : showingOriginal
          ? zh ? '当前显示：原图' : 'Showing: original'
          : zh ? '当前显示：修复后' : 'Showing: filled';
    }
  };

  const resetResult = () => {
    result = null;
    showingOriginal = false;
    if (downloadButton) downloadButton.disabled = true;
    if (resultCanvas) resultCanvas.hidden = true;
    if (compareWrap) compareWrap.hidden = true;
    syncView();
  };

  const runFill = async () => {
    if (!loaded || !mask || !overlay || !resultCanvas) return;
    const bounds = maskBounds(mask, loaded.width, loaded.height);
    if (!bounds) return;

    clearError();
    const previousLabel = processButton?.textContent ?? '';
    if (processButton) {
      processButton.disabled = true;
      processButton.textContent = zh ? '修复中…' : 'Filling…';
    }

    try {
      // Work on the source pixels once, then reuse them for both display and export.
      const working = document.createElement('canvas');
      working.width = loaded.width;
      working.height = loaded.height;
      const context = working.getContext('2d');
      if (!context) throw new Error('no 2d context');
      context.drawImage(loaded.element, 0, 0, loaded.width, loaded.height);
      const image = context.getImageData(0, 0, loaded.width, loaded.height);

      const filled = inpaint(image.data, loaded.width, loaded.height, mask, fillRadius());
      image.data.set(filled);
      context.putImageData(image, 0, 0);

      resultCanvas.width = loaded.width;
      resultCanvas.height = loaded.height;
      resultCanvas.getContext('2d')?.drawImage(working, 0, 0);

      result = await canvasToBlob(working, 'image/png');
      // Land on the filled result, which is what the user just asked for.
      showingOriginal = false;
      if (compareWrap) compareWrap.hidden = false;
      syncView();
      if (downloadButton) downloadButton.disabled = false;

      // Get the brushed overlay out of the way: leaving it on top hides the very result
      // the user just asked for. Brushing again turns it back on.
      if (showMask) showMask.checked = false;
      repaintOverlay();
      describe([
        [zh ? '结果大小' : 'Result size', formatBytes(result.size)],
        [zh ? '状态' : 'Status', zh ? '已修复，可切换查看原图' : 'filled — toggle to compare']
      ]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      showError(zh ? `修复失败：${message}` : `Fill failed: ${message}`);
    } finally {
      if (processButton) {
        processButton.disabled = false;
        processButton.textContent = previousLabel;
      }
      syncButtons();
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
      if (placeholder) placeholder.hidden = true;
      if (stage) stage.hidden = false;
      // The canvas works at source resolution; CSS scales it onto the displayed image.
      if (overlay) {
        overlay.width = loaded.width;
        overlay.height = loaded.height;
      }
      mask = new Uint8Array(loaded.width * loaded.height);
      strokes.length = 0;
      active = [];
      resetResult();
      repaintOverlay();
      if (caption) caption.textContent = `${file.name} · ${loaded.width} × ${loaded.height} · ${formatBytes(file.size)}`;
      describe();
      syncButtons();
    } catch {
      showError(zh ? '无法读取这张图片。' : 'That image could not be read.');
    }
  };

  overlay?.addEventListener('pointerdown', (event) => {
    if (!mask || !overlay) return;
    event.preventDefault();
    try {
      overlay.setPointerCapture(event.pointerId);
    } catch {
      /* best-effort */
    }
    drawing = true;
    // Show the original while brushing: you need to see the watermark you are covering.
    if (result && !showingOriginal) {
      showingOriginal = true;
      syncView();
    }
    // Resume showing the overlay, otherwise the brush marks would be invisible.
    if (showMask && !showMask.checked) {
      showMask.checked = true;
      repaintOverlay();
    }
    last = toImageCoords(event);
    active = [last];
    paintMask(mask, overlay.width, overlay.height, last.x, last.y, brushRadius());
    repaintOverlay();
    resetResult();
    syncButtons();
  });

  overlay?.addEventListener('pointermove', (event) => {
    if (!drawing || !mask || !overlay || !last) return;
    const point = toImageCoords(event);
    paintMaskLine(mask, overlay.width, overlay.height, last.x, last.y, point.x, point.y, brushRadius());
    active.push(point);
    last = point;
    repaintOverlay();
  });

  const finishStroke = (event: PointerEvent) => {
    if (!drawing) return;
    drawing = false;
    if (overlay?.hasPointerCapture(event.pointerId)) overlay.releasePointerCapture(event.pointerId);
    if (active.length > 0) strokes.push(active);
    active = [];
    last = null;
    describe();
    syncButtons();
  };

  overlay?.addEventListener('pointerup', finishStroke);
  overlay?.addEventListener('pointercancel', finishStroke);

  const rebuildMask = () => {
    if (!loaded || !mask || !overlay) return;
    mask.fill(0);
    for (const stroke of strokes) {
      for (let i = 0; i < stroke.length; i += 1) {
        const point = stroke[i];
        const next = stroke[i + 1];
        if (next) paintMaskLine(mask, overlay.width, overlay.height, point.x, point.y, next.x, next.y, brushRadius());
        else paintMask(mask, overlay.width, overlay.height, point.x, point.y, brushRadius());
      }
    }
    repaintOverlay();
    resetResult();
    describe();
    syncButtons();
  };

  undoButton?.addEventListener('click', () => {
    strokes.pop();
    rebuildMask();
  });
  clearButton?.addEventListener('click', () => {
    strokes.length = 0;
    active = [];
    rebuildMask();
  });
  processButton?.addEventListener('click', () => void runFill());

  brushInput?.addEventListener('input', () => {
    if (brushLabel) brushLabel.textContent = `${brushInput.value} px`;
  });
  radiusInput?.addEventListener('input', () => {
    if (radiusLabel) radiusLabel.textContent = radiusInput.value;
    describe();
  });
  showMask?.addEventListener('change', repaintOverlay);

  toggleView?.addEventListener('click', () => {
    showingOriginal = !showingOriginal;
    syncView();
  });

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

  downloadButton?.addEventListener('click', () => {
    if (!result || !loaded) return;
    const base = loaded.name.replace(/\.[^.]+$/, '');
    downloadBlob(result, `${base}-cleaned.png`);
  });

  window.addEventListener('resize', repaintOverlay);
}

export {};
