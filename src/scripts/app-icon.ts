import { buildHtmlSnippet, buildIosNote, buildManifest, iconGroups } from '../lib/app-icon';
import { buildIco, downloadBlob, formatBytes, loadImageFile, renderSquare, type LoadedImage } from '../lib/image';

const root = document.querySelector<HTMLElement>('[data-app-icon]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const error = root.querySelector<HTMLElement>('[data-error]');
  const iosNote = root.querySelector<HTMLElement>('[data-ios-note]');
  const manifestHost = root.querySelector<HTMLElement>('[data-manifest]');
  const snippetHost = root.querySelector<HTMLElement>('[data-snippet]');
  const copyManifest = root.querySelector<HTMLButtonElement>('[data-copy-manifest]');
  const copySnippet = root.querySelector<HTMLButtonElement>('[data-copy-snippet]');
  const actionButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-download-all], [data-download-ico], [data-copy-manifest], [data-copy-snippet]')];

  /** Several iOS slots share one pixel size, so each size is encoded once. */
  const rendered = new Map<number, Blob>();
  let loaded: LoadedImage | null = null;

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

  if (iosNote) iosNote.textContent = buildIosNote(zh);

  const blobFor = async (size: number): Promise<Blob> => {
    if (!loaded) throw new Error('no image');
    const cached = rendered.get(size);
    if (cached) return cached;
    const blob = await renderSquare(loaded.element, size);
    rendered.set(size, blob);
    return blob;
  };

  const build = async () => {
    if (!loaded) return;
    clearError();
    rendered.clear();

    for (const group of iconGroups) {
      const host = root.querySelector<HTMLElement>(`[data-group="${group.id}"]`);
      if (!host) continue;
      host.textContent = '';

      for (const entry of group.entries) {
        let blob: Blob;
        try {
          blob = await blobFor(entry.size);
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : String(cause);
          showError(zh ? `无法生成 ${entry.size}px 图标：${message}` : `Could not render the ${entry.size}px icon: ${message}`);
          return;
        }

        const tile = document.createElement('div');
        tile.className = 'ip-size';

        const image = document.createElement('img');
        image.src = URL.createObjectURL(blob);
        image.width = Math.min(entry.size, 64);
        image.height = Math.min(entry.size, 64);
        image.alt = `${entry.name} ${entry.size}x${entry.size}`;

        const caption = document.createElement('span');
        caption.textContent = `${entry.name}.png`;

        const detail = document.createElement('span');
        detail.textContent = `${entry.size}×${entry.size} · ${formatBytes(blob.size)}`;

        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = zh ? '下载' : 'Save';
        button.addEventListener('click', () => downloadBlob(blob, `${entry.name}.png`));

        tile.append(image, caption, detail, button);
        host.append(tile);
      }
    }

    const manifest = buildManifest({
      name: 'My App',
      shortName: 'My App',
      themeColor: '#101723',
      background: '#101723'
    });
    if (manifestHost) manifestHost.textContent = manifest;
    if (snippetHost) snippetHost.textContent = buildHtmlSnippet();
    for (const button of actionButtons) button.disabled = false;
  };

  const load = async (file: File) => {
    clearError();
    if (!file.type.startsWith('image/')) {
      showError(zh ? '请选择图片文件。' : 'Choose an image file.');
      return;
    }
    try {
      loaded = await loadImageFile(file);
      if (loaded.width < 256 || loaded.height < 256) {
        showError(zh ? '图片偏小，建议至少 1024×1024 像素。' : 'That image is small; 1024×1024 or larger works best.');
      }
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

  root.querySelector('[data-download-all]')?.addEventListener('click', () => {
    void (async () => {
      for (const group of iconGroups) {
        for (const entry of group.entries) {
          const blob = await blobFor(entry.size);
          downloadBlob(blob, `${entry.name}.png`);
        }
      }
    })();
  });

  root.querySelector('[data-download-ico]')?.addEventListener('click', () => {
    void (async () => {
      const entries = [16, 32, 48];
      const ico = await buildIco(await Promise.all(entries.map(async (size) => ({ size, blob: await blobFor(size) }))));
      downloadBlob(ico, 'favicon.ico');
    })();
  });

  copyManifest?.addEventListener('click', () => {
    void navigator.clipboard.writeText(manifestHost?.textContent ?? '');
  });
  copySnippet?.addEventListener('click', () => {
    void navigator.clipboard.writeText(snippetHost?.textContent ?? '');
  });
}

export {};
