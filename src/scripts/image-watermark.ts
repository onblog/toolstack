import { canvasToBlob, downloadBlob, formatBytes, loadImageFile, type LoadedImage } from '../lib/image';

/**
 * Tiles the text across the whole canvas on a diagonal.
 *
 * The work is done in a rotated coordinate system: translate to the centre,
 * rotate, then fill a grid large enough to cover the canvas once rotated. The
 * grid is sized from the diagonal (the worst case for a rotated rectangle) so
 * no corner is ever left bare, and every other row is shifted by half a column
 * so the tiling does not read as straight vertical lines.
 */
const paintTiled = (
  context: CanvasRenderingContext2D,
  content: string,
  metrics: TextMetrics,
  width: number,
  height: number,
  fontSize: number,
  angle: number
) => {
  const diagonal = Math.hypot(width, height);
  const stepX = metrics.width + fontSize * 1.6;
  const stepY = fontSize * 3;
  const cols = Math.ceil(diagonal / 2 / stepX) + 1;
  const rows = Math.ceil(diagonal / 2 / stepY) + 1;

  context.save();
  context.translate(width / 2, height / 2);
  context.rotate((angle * Math.PI) / 180);
  for (let row = -rows; row <= rows; row += 1) {
    const offset = Math.abs(row % 2) === 1 ? stepX / 2 : 0;
    for (let col = -cols; col <= cols; col += 1) {
      context.fillText(content, col * stepX + offset, row * stepY);
    }
  }
  context.restore();
};

const root = document.querySelector<HTMLElement>('[data-image-watermark]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const preview = root.querySelector<HTMLElement>('[data-preview]');
  const sourceCaption = root.querySelector<HTMLElement>('[data-source-caption]');
  const text = root.querySelector<HTMLInputElement>('[data-text]');
  const position = root.querySelector<HTMLSelectElement>('[data-position]');
  const size = root.querySelector<HTMLInputElement>('[data-size]');
  const opacity = root.querySelector<HTMLInputElement>('[data-opacity]');
  const color = root.querySelector<HTMLInputElement>('[data-color]');
  const rotation = root.querySelector<HTMLInputElement>('[data-rotation]');
  const labels = {
    size: root.querySelector<HTMLElement>('[data-size-value]'),
    opacity: root.querySelector<HTMLElement>('[data-opacity-value]'),
    rotation: root.querySelector<HTMLElement>('[data-rotation-value]')
  };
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

  const paint = async () => {
    if (!loaded) return;
    const canvas = document.createElement('canvas');
    canvas.width = loaded.width;
    canvas.height = loaded.height;
    const context = canvas.getContext('2d');
    if (!context) return showError(zh ? '无法创建画布。' : 'Could not create a canvas.');
    context.drawImage(loaded.element, 0, 0);

    const content = text?.value ?? '';
    if (content !== '') {
      const fontSize = Math.max(10, Math.round((loaded.width * Number(size?.value ?? '5')) / 100));
      const margin = Math.round(fontSize * 0.8);
      context.save();
      context.globalAlpha = Number(opacity?.value ?? '60') / 100;
      context.fillStyle = color?.value ?? '#ffffff';
      context.font = `600 ${fontSize}px ${getComputedStyle(document.body).fontFamily}`;
      context.textBaseline = 'middle';
      const metrics = context.measureText(content);
      const blocks: Record<string, [number, number]> = {
        'top-left': [margin, margin + fontSize / 2],
        'top-center': [(loaded.width - metrics.width) / 2, margin + fontSize / 2],
        'top-right': [loaded.width - metrics.width - margin, margin + fontSize / 2],
        'middle-left': [margin, loaded.height / 2],
        center: [(loaded.width - metrics.width) / 2, loaded.height / 2],
        'middle-right': [loaded.width - metrics.width - margin, loaded.height / 2],
        'bottom-left': [margin, loaded.height - margin - fontSize / 2],
        'bottom-center': [(loaded.width - metrics.width) / 2, loaded.height - margin - fontSize / 2],
        'bottom-right': [loaded.width - metrics.width - margin, loaded.height - margin - fontSize / 2]
      };
      const chosen = position?.value ?? 'bottom-right';
      const angle = Number(rotation?.value ?? '0');

      if (chosen === 'tile') {
        paintTiled(context, content, metrics, loaded.width, loaded.height, fontSize, angle);
      } else {
        const [x, y] = blocks[chosen] ?? blocks['bottom-right'];
        if (angle !== 0) {
          context.translate(x + metrics.width / 2, y);
          context.rotate((angle * Math.PI) / 180);
          context.fillText(content, -metrics.width / 2, 0);
        } else {
          context.fillText(content, x, y);
        }
      }
      context.restore();
    }

    const type = loaded.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    result = await canvasToBlob(canvas, type, type === 'image/jpeg' ? 0.92 : undefined);
    clearError();
    if (downloadButton) downloadButton.disabled = false;

    if (preview) {
      const image = document.createElement('img');
      image.src = canvas.toDataURL('image/png');
      image.alt = zh ? '加水印预览' : 'Watermarked preview';
      preview.replaceChildren(image);
    }
  };

  const handle = async (file: File) => {
    clearError();
    if (!file.type.startsWith('image/')) return showError(zh ? '请选择图片文件。' : 'Choose an image file.');
    try {
      loaded = await loadImageFile(file);
      if (sourceCaption) sourceCaption.textContent = `${file.name} · ${loaded.width} × ${loaded.height} · ${formatBytes(file.size)}`;
      await paint();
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

  let timer = 0;
  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { void paint(); }, 150);
  };
  text?.addEventListener('input', schedule);
  for (const control of [position, size, opacity, color, rotation]) control?.addEventListener('input', schedule);
  // Tiling reads as noise when it is axis-aligned, so switching to it nudges a
  // still-horizontal watermark onto the diagonal. A deliberate angle is kept.
  position?.addEventListener('change', () => {
    if (position.value !== 'tile' || !rotation || rotation.value !== '0') return;
    rotation.value = '45';
    if (labels.rotation) labels.rotation.textContent = '45°';
    schedule();
  });
  size?.addEventListener('input', () => { if (labels.size) labels.size.textContent = `${size.value}%`; });
  opacity?.addEventListener('input', () => { if (labels.opacity) labels.opacity.textContent = `${opacity.value}%`; });
  rotation?.addEventListener('input', () => { if (labels.rotation) labels.rotation.textContent = `${rotation.value}°`; });

  downloadButton?.addEventListener('click', () => {
    if (!result || !loaded) return;
    const base = loaded.name.replace(/\.[^.]+$/, '');
    downloadBlob(result, `${base}-watermarked.${result.type === 'image/jpeg' ? 'jpg' : 'png'}`);
  });
}

export {};
