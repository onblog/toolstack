import { downloadBlob, formatBytes, loadImageFile, type LoadedImage } from '../lib/image';
import {
  DEFAULT_CUTOUT,
  composeCutout,
  cutoutFileName,
  featherMask,
  fitWithin,
  judgeMask,
  maskStats,
  type CutoutBackground,
  type CutoutOptions
} from '../lib/cutout';

/**
 * Portrait cutout workspace.
 *
 * MediaPipe does the segmentation; everything after that is local arithmetic.
 * Two things are worth knowing about the shape of this script:
 *
 * - The mask is computed once per image and cached. Threshold and feather only
 *   change how the mask is read, so dragging either slider re-composites the
 *   pixels without re-running the model — otherwise every slider tick would cost
 *   a full inference.
 * - The GPU delegate is tried first and falls back to CPU. On real hardware GPU
 *   is roughly an order of magnitude faster, but it needs a WebGL context, which
 *   is not always available (software rendering, some locked-down environments).
 */

const WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm';
const MODEL_URL = '/models/selfie_segmenter.tflite';

const root = document.querySelector<HTMLElement>('[data-cutout]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const errorBox = root.querySelector<HTMLElement>('[data-error]');
  const busy = root.querySelector<HTMLElement>('[data-busy]');
  const busyText = root.querySelector<HTMLElement>('[data-busy-text]');
  const workspace = root.querySelector<HTMLElement>('[data-workspace]');
  const preview = root.querySelector<HTMLElement>('[data-preview]');
  const meta = root.querySelector<HTMLElement>('[data-meta]');
  const verdictBox = root.querySelector<HTMLElement>('[data-verdict]');
  const backgroundSeg = root.querySelector<HTMLElement>('[data-background]');
  const colorField = root.querySelector<HTMLElement>('[data-color-field]');
  const colorInput = root.querySelector<HTMLInputElement>('[data-color]');
  const thresholdInput = root.querySelector<HTMLInputElement>('[data-threshold]');
  const thresholdOut = root.querySelector<HTMLOutputElement>('[data-threshold-out]');
  const featherInput = root.querySelector<HTMLInputElement>('[data-feather]');
  const featherOut = root.querySelector<HTMLOutputElement>('[data-feather-out]');
  const downloadButton = root.querySelector<HTMLButtonElement>('[data-download]');
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]');
  const summary = root.querySelector<HTMLElement>('[data-summary]');

  /** Loaded lazily so the page ships without MediaPipe in its initial bundle. */
  let segmenterPromise: Promise<{ segment: (input: HTMLCanvasElement) => unknown }> | null = null;

  let loaded: LoadedImage | null = null;
  /** The canvas the model sees, already clamped to MAX_EDGE. */
  let workCanvas: HTMLCanvasElement | null = null;
  let sourcePixels: Uint8ClampedArray | null = null;
  let mask: Float32Array | null = null;
  let outputBlob: Blob | null = null;

  const setError = (message: string) => {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.hidden = message === '';
  };

  const setBusy = (on: boolean, message = '') => {
    if (busy) busy.hidden = !on;
    if (on && busyText) busyText.textContent = message;
  };

  const options = (): CutoutOptions => ({
    ...DEFAULT_CUTOUT,
    background: (backgroundSeg?.querySelector<HTMLElement>('.is-active')?.dataset.value as CutoutBackground) ?? 'transparent',
    color: colorInput?.value ?? '#ffffff',
    threshold: Number(thresholdInput?.value ?? DEFAULT_CUTOUT.threshold),
    feather: Number(featherInput?.value ?? DEFAULT_CUTOUT.feather)
  });

  const getSegmenter = async () => {
    segmenterPromise ??= (async () => {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_BASE);
      const build = (delegate: 'GPU' | 'CPU') =>
        vision.ImageSegmenter.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate },
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false
        });
      try {
        return await build('GPU');
      } catch {
        // No WebGL context available — software rendering, for instance.
        return await build('CPU');
      }
    })();
    return segmenterPromise;
  };

  let renderTimer = 0;

  /**
   * Composites the cached mask into the preview. The maths is cheap but encoding
   * a PNG is not, so rapid slider movement is coalesced.
   */
  const renderNow = () => {
    if (!workCanvas || !sourcePixels || !mask || !preview) return;
    const width = workCanvas.width;
    const height = workCanvas.height;
    const config = options();
    const pixels = composeCutout(sourcePixels, mask, width, height, config);

    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const context = out.getContext('2d');
    if (!context) return;
    // createImageData + set avoids the ImageData constructor's strict
    // ArrayBuffer typing, which rejects a plain Uint8ClampedArray.
    const imageData = context.createImageData(width, height);
    imageData.data.set(pixels);
    context.putImageData(imageData, 0, 0);

    const image = document.createElement('img');
    image.src = out.toDataURL('image/png');
    image.alt = text('Cutout result', '抠图结果');
    preview.replaceChildren(image);

    void out.toBlob((blob) => {
      outputBlob = blob;
      if (downloadButton) downloadButton.disabled = blob === null;
      if (summary && blob) {
        summary.textContent = text(
          `${width} × ${height} · ${formatBytes(blob.size)}`,
          `${width} × ${height} · ${formatBytes(blob.size)}`
        );
      }
    }, 'image/png');
  };

  const render = () => {
    window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(renderNow, 60);
  };

  const analyse = async (file: File) => {
    setError('');
    if (!file.type.startsWith('image/')) {
      setError(text('Choose an image file.', '请选择图片文件。'));
      return;
    }

    try {
      loaded = await loadImageFile(file);
    } catch {
      setError(text('That image could not be read.', '无法读取这张图片。'));
      return;
    }

    const size = fitWithin(loaded.width, loaded.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
      setError(text('Could not create a canvas.', '无法创建画布。'));
      return;
    }
    context.drawImage(loaded.element, 0, 0, size.width, size.height);
    workCanvas = canvas;
    sourcePixels = context.getImageData(0, 0, size.width, size.height).data;

    setBusy(true, text('Loading the model…', '正在加载模型…'));
    try {
      const segmenter = await getSegmenter();
      if (busyText) busyText.textContent = text('Segmenting the portrait…', '正在分割人像…');

      const result = segmenter.segment(canvas) as { confidenceMasks?: Array<{ getAsFloat32Array: () => Float32Array }> };
      const raw = result.confidenceMasks?.[0];
      if (!raw) throw new Error('no mask');

      // Blur the raw mask by one pixel to take the staircase off its edge, then
      // cache it. The feather slider widens the *alpha transition* instead of
      // re-blurring, so dragging it never re-runs the model or the blur.
      const sharp = raw.getAsFloat32Array();
      mask = featherMask(sharp, size.width, size.height, 1);

      const stats = maskStats(mask, size.width, size.height, options().threshold);
      const verdict = judgeMask(stats);
      if (verdictBox) {
        verdictBox.hidden = verdict === 'ok';
        verdictBox.textContent =
          verdict === 'empty'
            ? text(
                'The model found no person in this image. Portrait photos work best.',
                '模型在这张图里没有找到人像。用人像照片效果最好。'
              )
            : verdict === 'everything'
              ? text(
                  'The mask covers almost the whole image, so there is little to cut out.',
                  '遮罩几乎覆盖了整张图，几乎没有可抠掉的部分。'
                )
              : '';
      }

      if (meta) {
        meta.textContent = text(
          `${loaded.name} · ${size.width} × ${size.height} · foreground ${(stats.ratio * 100).toFixed(1)}%`,
          `${loaded.name} · ${size.width} × ${size.height} · 前景占 ${(stats.ratio * 100).toFixed(1)}%`
        );
      }

      if (workspace) workspace.hidden = false;
      render();
    } catch (cause) {
      setError(
        text(
          `Segmentation failed: ${cause instanceof Error ? cause.message : String(cause)}. The runtime comes from jsDelivr, which may be unreachable.`,
          `分割失败：${cause instanceof Error ? cause.message : String(cause)}。运行时由 jsDelivr 分发，可能是网络无法访问。`
        )
      );
    } finally {
      setBusy(false);
    }
  };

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
    if (file) void analyse(file);
  });

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void analyse(file);
    fileInput.value = '';
  });

  resetButton?.addEventListener('click', () => {
    loaded = null;
    workCanvas = null;
    sourcePixels = null;
    mask = null;
    outputBlob = null;
    if (workspace) workspace.hidden = true;
    if (verdictBox) verdictBox.hidden = true;
    if (summary) summary.textContent = '';
    setError('');
    fileInput?.click();
  });

  backgroundSeg?.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-value]');
    if (!button || !backgroundSeg.contains(button)) return;
    for (const sibling of backgroundSeg.querySelectorAll<HTMLElement>('[data-value]')) {
      sibling.classList.toggle('is-active', sibling === button);
    }
    if (colorField) colorField.hidden = button.dataset.value !== 'color';
    render();
  });

  for (const control of [colorInput, thresholdInput, featherInput]) {
    control?.addEventListener('input', () => {
      if (thresholdOut) thresholdOut.textContent = Number(thresholdInput?.value ?? 0).toFixed(2);
      if (featherOut) featherOut.textContent = Number(featherInput?.value ?? 0).toFixed(2);
      render();
    });
  }

  downloadButton?.addEventListener('click', () => {
    if (!outputBlob) return;
    downloadBlob(outputBlob, cutoutFileName(loaded?.name ?? ''));
  });
}
