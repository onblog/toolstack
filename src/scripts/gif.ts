import { downloadBlob, formatBytes, loadImageFile, type LoadedImage } from '../lib/image';
import {
  DEFAULT_DELAY,
  MAX_FRAMES,
  canAddFrames,
  fitRect,
  formatDuration,
  frameId,
  gifFileName,
  moveFrame,
  placeholderSlots,
  quantiseDelay,
  removeFrame,
  resolveCanvasSize,
  totalDuration
} from '../lib/gif';

/**
 * GIF maker workspace.
 *
 * The encoder (`gifenc`, MIT, ~15 KB) is imported lazily on the first build so
 * the page itself stays light. Every frame is drawn into one shared canvas and
 * read back as RGBA, which is what the encoder wants — GIF frames cannot differ
 * in size, so a common canvas is not an optimisation but a requirement.
 */

const root = document.querySelector<HTMLElement>('[data-gif]');

/** Inline picture glyph for the blank slots — no icon request while empty. */
const PLACEHOLDER_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5L5 20"/></svg>';

interface Frame {
  id: string;
  name: string;
  delay: number;
  image: LoadedImage;
}

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const errorBox = root.querySelector<HTMLElement>('[data-error]');
  const count = root.querySelector<HTMLElement>('[data-count]');
  const framesHost = root.querySelector<HTMLElement>('[data-frames]');
  const framesHint = root.querySelector<HTMLElement>('[data-frames-hint]');
  const delayInput = root.querySelector<HTMLInputElement>('[data-delay]');
  const sizeSelect = root.querySelector<HTMLSelectElement>('[data-size]');
  const customSize = root.querySelector<HTMLElement>('[data-custom-size]');
  const widthInput = root.querySelector<HTMLInputElement>('[data-width]');
  const heightInput = root.querySelector<HTMLInputElement>('[data-height]');
  const fitSelect = root.querySelector<HTMLSelectElement>('[data-fit]');
  const backgroundInput = root.querySelector<HTMLInputElement>('[data-background]');
  const paletteSelect = root.querySelector<HTMLSelectElement>('[data-palette]');
  const loopSelect = root.querySelector<HTMLSelectElement>('[data-loop]');
  const generateButton = root.querySelector<HTMLButtonElement>('[data-generate]');
  const clearButton = root.querySelector<HTMLButtonElement>('[data-clear]');
  const summary = root.querySelector<HTMLElement>('[data-summary]');
  const busy = root.querySelector<HTMLElement>('[data-busy]');
  const busyText = root.querySelector<HTMLElement>('[data-busy-text]');
  const result = root.querySelector<HTMLElement>('[data-result]');
  const preview = root.querySelector<HTMLImageElement>('[data-preview]');
  const resultMeta = root.querySelector<HTMLElement>('[data-result-meta]');
  const downloadButton = root.querySelector<HTMLButtonElement>('[data-download]');

  let frames: Frame[] = [];
  let output: { blob: Blob; url: string; name: string } | null = null;

  const setError = (message: string) => {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.hidden = message === '';
  };

  const setBusy = (on: boolean, message = '') => {
    if (busy) busy.hidden = !on;
    if (on && busyText) busyText.textContent = message;
    // An empty workspace cannot encode anything, so the button stays dead until
    // a frame exists.
    if (generateButton) generateButton.disabled = on || frames.length === 0;
  };

  const releaseOutput = () => {
    if (output) URL.revokeObjectURL(output.url);
    output = null;
    if (preview) preview.removeAttribute('src');
    if (result) result.hidden = true;
  };

  const syncSummary = () => {
    const empty = frames.length === 0;
    if (count) count.textContent = empty ? '' : `(${frames.length})`;
    if (summary) {
      summary.textContent = empty
        ? ''
        : text(
            `${frames.length} frames · ${formatDuration(totalDuration(frames))} per loop`,
            `${frames.length} 帧 · 每轮 ${formatDuration(totalDuration(frames))}`
          );
    }
    // The workspace stays on screen while empty so the blank slots can show what
    // a frame sequence looks like; only the hint and the buttons change.
    if (framesHint) framesHint.hidden = !empty;
    if (generateButton) generateButton.disabled = empty;
    if (clearButton) clearButton.disabled = empty;
    if (customSize) customSize.hidden = sizeSelect?.value !== 'custom';
  };

  /**
   * Blank stand-ins for the frames that are not there yet. They live in the same
   * list as real frames, so the empty state already shows the final layout and
   * the user can click straight into the file picker.
   */
  const renderPlaceholders = () => {
    if (!framesHost) return;

    for (let index = 0; index < placeholderSlots(frames.length); index += 1) {
      const item = document.createElement('li');
      item.className = 'gif-frame is-placeholder';
      item.dataset.placeholderIndex = String(index);

      const blank = document.createElement('button');
      blank.type = 'button';
      blank.className = 'gif-frame-blank';
      blank.innerHTML = PLACEHOLDER_ICON;
      blank.setAttribute(
        'aria-label',
        text(`Pick images for frame ${index + 1}`, `为第 ${index + 1} 帧选择图片`)
      );

      const info = document.createElement('div');
      info.className = 'gif-frame-info';
      const order = document.createElement('span');
      order.className = 'gif-frame-order';
      order.textContent = `#${index + 1}`;
      const name = document.createElement('span');
      name.className = 'gif-frame-name';
      name.textContent = text('Empty frame', '空白占位帧');
      const meta = document.createElement('span');
      meta.className = 'gif-frame-meta';
      meta.textContent = text('waiting for an image', '等待添加图片');
      info.append(order, name, meta);

      const delayLabel = document.createElement('label');
      delayLabel.className = 'gif-frame-delay';
      const delayCaption = document.createElement('span');
      delayCaption.textContent = text(
        `${DEFAULT_DELAY} ms per frame`,
        `每帧 ${DEFAULT_DELAY} 毫秒`
      );
      delayLabel.append(delayCaption);

      const actions = document.createElement('div');
      actions.className = 'gif-frame-actions';

      item.append(blank, info, delayLabel, actions);
      framesHost.append(item);
    }
  };

  const renderFrames = () => {
    if (!framesHost) return;
    framesHost.textContent = '';

    frames.forEach((frame, index) => {
      const item = document.createElement('li');
      item.className = 'gif-frame';
      item.dataset.frameIndex = String(index);

      const thumb = document.createElement('img');
      thumb.src = frame.image.dataUrl;
      thumb.alt = frame.name;
      thumb.loading = 'lazy';

      const info = document.createElement('div');
      info.className = 'gif-frame-info';
      const order = document.createElement('span');
      order.className = 'gif-frame-order';
      order.textContent = `#${index + 1}`;
      const name = document.createElement('span');
      name.className = 'gif-frame-name';
      name.textContent = frame.name;
      const meta = document.createElement('span');
      meta.className = 'gif-frame-meta';
      meta.textContent = `${frame.image.width} × ${frame.image.height}`;
      info.append(order, name, meta);

      const delayLabel = document.createElement('label');
      delayLabel.className = 'gif-frame-delay';
      const delayCaption = document.createElement('span');
      delayCaption.textContent = text('ms', '毫秒');
      const delayField = document.createElement('input');
      delayField.type = 'number';
      delayField.min = '20';
      delayField.max = '10000';
      delayField.step = '10';
      delayField.value = String(frame.delay);
      delayField.addEventListener('input', () => {
        frame.delay = quantiseDelay(Number(delayField.value));
        syncSummary();
      });
      delayField.addEventListener('blur', () => {
        delayField.value = String(frame.delay);
      });
      delayLabel.append(delayField, delayCaption);

      const actions = document.createElement('div');
      actions.className = 'gif-frame-actions';
      const make = (label: string, action: string, disabled: boolean) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'text-button';
        button.textContent = label;
        button.dataset.frameAction = action;
        button.disabled = disabled;
        return button;
      };
      actions.append(
        make('↑', 'up', index === 0),
        make('↓', 'down', index === frames.length - 1),
        make(text('Remove', '移除'), 'remove', frames.length <= 1)
      );

      item.append(thumb, info, delayLabel, actions);
      framesHost.append(item);
    });

    renderPlaceholders();
    syncSummary();
  };

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((file) => file.type.startsWith('image/'));
    if (list.length === 0) {
      setError(text('Those files are not images.', '这些文件不是图片。'));
      return;
    }
    if (!canAddFrames(frames.length, list.length)) {
      setError(
        text(
          `Up to ${MAX_FRAMES} frames — some files were skipped.`,
          `最多 ${MAX_FRAMES} 帧，超出部分已跳过。`
        )
      );
    }

    const room = Math.max(0, MAX_FRAMES - frames.length);
    setBusy(true, text('Reading images…', '正在读取图片…'));
    for (const file of list.slice(0, room)) {
      try {
        const image = await loadImageFile(file);
        frames.push({
          id: frameId(frames.length, file.name),
          name: file.name,
          delay: quantiseDelay(Number(delayInput?.value ?? DEFAULT_DELAY)),
          image
        });
      } catch {
        setError(text(`Could not read ${file.name}.`, `无法读取 ${file.name}。`));
      }
    }
    setBusy(false);
    if (room > 0) setError('');
    releaseOutput();
    renderFrames();
  };

  framesHost?.addEventListener('click', (event) => {
    const blank = (event.target as HTMLElement).closest<HTMLElement>('[data-placeholder-index]');
    if (blank) {
      // Keyboard activation of the slot's button bubbles here too, so there is
      // exactly one path to the picker.
      fileInput?.click();
      return;
    }

    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-frame-action]');
    if (!button) return;
    const item = button.closest<HTMLElement>('[data-frame-index]');
    const index = Number(item?.dataset.frameIndex ?? -1);
    if (index < 0) return;

    const action = button.dataset.frameAction;
    if (action === 'up') frames = moveFrame(frames, index, index - 1);
    else if (action === 'down') frames = moveFrame(frames, index, index + 1);
    else if (action === 'remove') frames = removeFrame(frames, index);

    releaseOutput();
    renderFrames();
  });

  const build = async () => {
    if (frames.length === 0) return;
    setError('');
    setBusy(true, text('Encoding frames…', '正在编码…'));

    try {
      const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
      const first = frames[0].image;
      const size = resolveCanvasSize(
        sizeSelect?.value ?? 'source',
        Number(widthInput?.value ?? 480),
        Number(heightInput?.value ?? 480),
        first.width,
        first.height
      );
      const fit = (fitSelect?.value as 'contain' | 'cover') ?? 'contain';
      const paletteSize = Number(paletteSelect?.value ?? 256);
      const background = backgroundInput?.value ?? '#000000';

      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('no 2d context');

      const gif = GIFEncoder();

      for (const [index, frame] of frames.entries()) {
        if (busyText) {
          busyText.textContent = text(
            `Encoding frame ${index + 1} of ${frames.length}…`,
            `正在编码第 ${index + 1} / ${frames.length} 帧…`
          );
        }
        context.fillStyle = background;
        context.fillRect(0, 0, size.width, size.height);

        const image = frame.image;
        const rect = fitRect(image.width, image.height, size.width, size.height, fit);
        context.drawImage(image.element, rect.x, rect.y, rect.width, rect.height);

        const data = context.getImageData(0, 0, size.width, size.height).data;
        const palette = quantize(data, paletteSize);
        const indexed = applyPalette(data, palette);
        // `repeat` is written through the Netscape extension, which only belongs
        // on the first frame; emitting it per frame would bloat the file.
        gif.writeFrame(indexed, size.width, size.height, {
          palette,
          delay: quantiseDelay(frame.delay),
          first: index === 0,
          repeat: Number(loopSelect?.value ?? 0)
        });
      }

      gif.finish();
      const bytes = gif.bytes();
      // `bytes()` is a view onto a larger buffer, and TS will not accept a
      // Uint8Array as a BlobPart, so hand Blob an exact-sized ArrayBuffer.
      const exact = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const blob = new Blob([exact], { type: 'image/gif' });
      releaseOutput();

      const url = URL.createObjectURL(blob);
      const name = gifFileName(frames[0].name);
      output = { blob, url, name };
      if (preview) preview.src = url;
      if (resultMeta) {
        resultMeta.textContent = text(
          `${size.width} × ${size.height} · ${frames.length} frames · ${formatBytes(blob.size)}`,
          `${size.width} × ${size.height} · ${frames.length} 帧 · ${formatBytes(blob.size)}`
        );
      }
      if (result) result.hidden = false;
    } catch (cause) {
      setError(
        text(
          `Encoding failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          `编码失败：${cause instanceof Error ? cause.message : String(cause)}`
        )
      );
    } finally {
      setBusy(false);
    }
  };

  fileInput?.addEventListener('change', () => {
    if (fileInput.files) void addFiles(fileInput.files);
    fileInput.value = '';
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
    const files = (event as DragEvent).dataTransfer?.files;
    if (files) void addFiles(files);
  });

  generateButton?.addEventListener('click', () => void build());

  clearButton?.addEventListener('click', () => {
    frames = [];
    releaseOutput();
    setError('');
    renderFrames();
  });

  downloadButton?.addEventListener('click', () => {
    if (output) downloadBlob(output.blob, output.name);
  });

  sizeSelect?.addEventListener('change', syncSummary);
  delayInput?.addEventListener('change', () => {
    // The global field seeds every frame that still carries the previous default.
    const value = quantiseDelay(Number(delayInput.value));
    delayInput.value = String(value);
    for (const frame of frames) frame.delay = value;
    releaseOutput();
    renderFrames();
  });

  renderFrames();
}
