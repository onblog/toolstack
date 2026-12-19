import { canvasToBlob, downloadBlob, formatBytes } from '../lib/image';
import { dropWhiteBackground, inkBounds, interpolate, midpoint, scaleWidth, signatureFileName, type Point } from '../lib/signature';

const root = document.querySelector<HTMLElement>('[data-signature]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const pad = root.querySelector<HTMLCanvasElement>('[data-pad]');
  const preview = root.querySelector<HTMLImageElement>('[data-preview]');
  const previewEmpty = root.querySelector<HTMLElement>('[data-preview-empty]');
  const summary = root.querySelector<HTMLElement>('[data-summary]');
  const widthInput = root.querySelector<HTMLInputElement>('[data-width]');
  const widthLabel = root.querySelector<HTMLElement>('[data-width-value]');
  const colorInput = root.querySelector<HTMLInputElement>('[data-color]');
  const backgroundSelect = root.querySelector<HTMLSelectElement>('[data-background]');
  const trimWhite = root.querySelector<HTMLInputElement>('[data-trim-white]');
  const downloadButton = root.querySelector<HTMLButtonElement>('[data-download]');
  const undoButton = root.querySelector<HTMLButtonElement>('[data-undo]');
  const clearButton = root.querySelector<HTMLButtonElement>('[data-clear]');

  /** Finished strokes, kept so undo can replay them. */
  const strokes: Point[][] = [];
  let active: Point[] = [];
  let drawing = false;
  let last: Point | null = null;
  let result: Blob | null = null;
  let previewUrl: string | null = null;

  const ratio = () => window.devicePixelRatio || 1;

  const context = () => pad?.getContext('2d') ?? null;

  const applyBrush = (ctx: CanvasRenderingContext2D) => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = colorInput?.value ?? '#101723';
    ctx.lineWidth = scaleWidth(Number(widthInput?.value ?? 3), ratio(), 1);
  };

  const traceStroke = (ctx: CanvasRenderingContext2D, points: Point[]) => {
    if (points.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    // Quadratic segments through midpoints: a straight lineTo per sample shows corners.
    for (let i = 1; i < points.length - 1; i += 1) {
      const middle = midpoint(points[i], points[i + 1]);
      ctx.quadraticCurveTo(points[i].x, points[i].y, middle.x, middle.y);
    }
    const final = points[points.length - 1];
    ctx.lineTo(final.x, final.y);
    ctx.stroke();
  };

  const redraw = () => {
    const ctx = context();
    if (!ctx || !pad) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pad.width, pad.height);
    applyBrush(ctx);
    for (const stroke of strokes) traceStroke(ctx, stroke);
    if (active.length > 1) traceStroke(ctx, active);
  };

  const toLocal = (event: PointerEvent): Point => {
    const rect = pad!.getBoundingClientRect();
    const scale = ratio();
    return { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * scale };
  };

  /** Returns false when the pad has not been laid out yet, so the caller can retry. */
  const resize = (): boolean => {
    if (!pad) return true;
    const rect = pad.getBoundingClientRect();
    if (rect.width === 0) return false;
    // Resizing a canvas clears it, so re-apply the stored strokes afterwards.
    pad.width = Math.round(rect.width * ratio());
    pad.height = Math.round(rect.height * ratio());
    redraw();
    void refresh();
    return true;
  };

  const setActions = () => {
    const hasInk = strokes.length > 0 || active.length > 0;
    if (undoButton) undoButton.disabled = !hasInk;
    if (clearButton) clearButton.disabled = !hasInk;
  };

  const exportCanvas = (): HTMLCanvasElement | null => {
    const ctx = context();
    if (!ctx || !pad) return null;
    const image = ctx.getImageData(0, 0, pad.width, pad.height);
    if (trimWhite?.checked) dropWhiteBackground(image.data);

    const bounds = inkBounds(image.data, pad.width, pad.height);
    if (!bounds) return null;

    const padding = Math.max(4, Math.round(Math.max(bounds.width, bounds.height) * 0.04));
    const output = document.createElement('canvas');
    output.width = bounds.width + padding * 2;
    output.height = bounds.height + padding * 2;
    const outCtx = output.getContext('2d');
    if (!outCtx) return null;

    if ((backgroundSelect?.value ?? 'transparent') === 'white') {
      outCtx.fillStyle = '#ffffff';
      outCtx.fillRect(0, 0, output.width, output.height);
    }

    const staging = document.createElement('canvas');
    staging.width = pad.width;
    staging.height = pad.height;
    staging.getContext('2d')?.putImageData(image, 0, 0);
    outCtx.drawImage(
      staging,
      bounds.left,
      bounds.top,
      bounds.width,
      bounds.height,
      padding,
      padding,
      bounds.width,
      bounds.height
    );
    return output;
  };

  const refresh = async () => {
    setActions();
    const output = exportCanvas();
    if (!output) {
      result = null;
      if (downloadButton) downloadButton.disabled = true;
      if (preview) preview.hidden = true;
      if (previewEmpty) previewEmpty.hidden = false;
      if (summary) {
        summary.textContent = '';
        const row = document.createElement('div');
        row.className = 'ip-summary-row';
        const label = document.createElement('span');
        label.textContent = zh ? '状态' : 'Status';
        const code = document.createElement('code');
        code.textContent = zh ? '请在左侧签名' : 'Sign on the left';
        row.append(label, code);
        summary.append(row);
      }
      return;
    }

    try {
      result = await canvasToBlob(output, 'image/png');
    } catch {
      result = null;
      return;
    }

    if (preview) {
      // An <img> backed by a blob URL: no canvas sizing dance, and the checkerboard
      // behind it shows the transparency directly.
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(result);
      preview.src = previewUrl;
      preview.hidden = false;
      if (previewEmpty) previewEmpty.hidden = true;
    }
    if (downloadButton) downloadButton.disabled = false;

    if (summary) {
      const rows: Array<[string, string]> = [
        [zh ? '导出尺寸' : 'Export size', `${output.width} × ${output.height}`],
        [zh ? '底板' : 'Background', (backgroundSelect?.value ?? 'transparent') === 'white' ? (zh ? '白色' : 'white') : zh ? '透明' : 'transparent'],
        [zh ? '文件大小' : 'File size', formatBytes(result.size)],
        [zh ? '笔迹数' : 'Strokes', String(strokes.length)]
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

  pad?.addEventListener('pointerdown', (event) => {
    if (!pad) return;
    event.preventDefault();
    try {
      pad.setPointerCapture(event.pointerId);
    } catch {
      /* capture is best-effort */
    }
    drawing = true;
    last = toLocal(event);
    active = [last];
  });

  pad?.addEventListener('pointermove', (event) => {
    if (!drawing || !pad) return;
    const point = toLocal(event);
    const ctx = context();
    if (!ctx || !last) return;
    // Subdivide so a fast flick does not turn into a dashed line.
    const filler = interpolate(last, point, 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    applyBrush(ctx);
    const segment = [last, ...filler];
    traceStroke(ctx, segment);
    active.push(...filler);
    last = point;
  });

  const finish = (event: PointerEvent) => {
    if (!drawing) return;
    drawing = false;
    if (pad?.hasPointerCapture(event.pointerId)) pad.releasePointerCapture(event.pointerId);
    if (active.length > 0) strokes.push(active);
    active = [];
    last = null;
    redraw();
    void refresh();
  };

  pad?.addEventListener('pointerup', finish);
  pad?.addEventListener('pointercancel', finish);
  pad?.addEventListener('pointerleave', finish);

  undoButton?.addEventListener('click', () => {
    strokes.pop();
    redraw();
    void refresh();
  });

  clearButton?.addEventListener('click', () => {
    strokes.length = 0;
    active = [];
    redraw();
    void refresh();
  });

  widthInput?.addEventListener('input', () => {
    if (widthLabel) widthLabel.textContent = `${widthInput.value} px`;
    redraw();
  });
  colorInput?.addEventListener('input', redraw);
  backgroundSelect?.addEventListener('change', () => void refresh());
  trimWhite?.addEventListener('change', () => void refresh());

  downloadButton?.addEventListener('click', () => {
    if (!result) return;
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    downloadBlob(result, signatureFileName(stamp));
  });

  // Measure straight away, then keep watching. ResizeObserver is the reliable signal:
  // a single requestAnimationFrame never fires in a background tab or in headless
  // Chrome, which left the canvas at its 300x150 default and every export empty.
  if (!resize()) requestAnimationFrame(() => resize());
  if (pad && typeof ResizeObserver !== 'undefined') new ResizeObserver(() => resize()).observe(pad);
  window.addEventListener('resize', () => resize());
}

export {};
