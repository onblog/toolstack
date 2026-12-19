import { buildIco, downloadBlob, formatBytes, loadImageElement, loadImageFile, renderSquare, type LoadedImage } from '../lib/image';

const root = document.querySelector<HTMLElement>('[data-favicon]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const sizesHost = root.querySelector<HTMLElement>('[data-sizes]');
  const snippet = root.querySelector<HTMLElement>('[data-snippet]');
  const error = root.querySelector<HTMLElement>('[data-error]');

  const SIZES = [16, 32, 48, 64, 128, 180, 192, 512];
  let loaded: LoadedImage | null = null;
  const rendered = new Map<number, Blob>();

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

  const SNIPPET = [
    '<link rel="icon" href="/favicon.ico" sizes="any" />',
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />',
    '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />',
    '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />',
    '<link rel="manifest" href="/site.webmanifest" />'
  ].join('\n');

  const build = async () => {
    if (!loaded || !sizesHost) return;
    rendered.clear();
    sizesHost.textContent = '';

    for (const size of SIZES) {
      const blob = await renderSquare(loaded.element, size);
      rendered.set(size, blob);
      const tile = document.createElement('div');
      tile.className = 'ip-size';

      const image = document.createElement('img');
      image.src = URL.createObjectURL(blob);
      image.width = Math.min(size, 64);
      image.height = Math.min(size, 64);
      image.alt = `favicon ${size}x${size}`;

      const caption = document.createElement('span');
      caption.textContent = `${size}×${size} · ${formatBytes(blob.size)}`;

      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = zh ? '下载' : 'Save';
      button.addEventListener('click', () => {
        const name = size === 180 ? 'apple-touch-icon.png' : `favicon-${size}x${size}.png`;
        downloadBlob(blob, name);
      });

      tile.append(image, caption, button);
      sizesHost.append(tile);
    }

    if (snippet) snippet.textContent = SNIPPET;
    // The result area is visible from the start, so keep the actions disabled until there is something to save.
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-download-ico], [data-download-all], [data-copy-snippet]')) button.disabled = false;
  };

  const handle = async (file: File) => {
    clearError();
    if (!file.type.startsWith('image/')) return showError(zh ? '请选择图片文件。' : 'Choose an image file.');
    try {
      loaded = await loadImageFile(file);
      if (loaded.width < 48 || loaded.height < 48) {
        showError(zh ? '图片太小，建议至少 48×48 像素。' : 'That image is small; 48×48 or larger works best.');
      }
      await build();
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

  root.querySelector('[data-download-ico]')?.addEventListener('click', () => {
    const entries = [16, 32, 48].filter((size) => rendered.has(size)).map((size) => ({ size, blob: rendered.get(size)! }));
    if (entries.length === 0) return;
    void buildIco(entries).then((blob) => downloadBlob(blob, 'favicon.ico'));
  });

  root.querySelector('[data-download-all]')?.addEventListener('click', () => {
    for (const [size, blob] of rendered) {
      const name = size === 180 ? 'apple-touch-icon.png' : `favicon-${size}x${size}.png`;
      downloadBlob(blob, name);
    }
  });

  root.querySelector('[data-copy-snippet]')?.addEventListener('click', () => {
    void navigator.clipboard.writeText(SNIPPET);
  });
}

export {};
