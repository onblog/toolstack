const root = document.querySelector<HTMLElement>('[data-qr-decoder]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const preview = root.querySelector<HTMLElement>('[data-preview]');
  const caption = root.querySelector<HTMLElement>('[data-caption]');
  const output = root.querySelector<HTMLTextAreaElement>('[data-output]');
  const link = root.querySelector<HTMLAnchorElement>('[data-link]');
  const copyButton = root.querySelector<HTMLButtonElement>('[data-copy]');
  const error = root.querySelector<HTMLElement>('[data-error]');
  const toast = document.querySelector<HTMLElement>('.toast');

  const notify = (message: string) => {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = 'visible';
    window.setTimeout(() => { toast.dataset.state = ''; }, 2000);
  };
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

  const readAsDataUrl = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error('read failed'));
      reader.readAsDataURL(file);
    });

  const loadImage = (source: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('decode failed'));
      image.src = source;
    });

  const decode = async (file: File) => {
    clearError();
    if (!file.type.startsWith('image/')) {
      showError(zh ? '请选择图片文件。' : 'Choose an image file.');
      return;
    }
    try {
      const dataUrl = await readAsDataUrl(file);
      const image = await loadImage(dataUrl);
      // The preview area is always visible, so show the image as soon as it is
      // readable: decoding may then fail without leaving a stale placeholder.
      if (preview) {
        const shown = document.createElement('img');
        shown.src = dataUrl;
        shown.alt = file.name;
        preview.replaceChildren(shown);
      }
      if (caption) caption.textContent = `${file.name} · ${image.naturalWidth} × ${image.naturalHeight}`;
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('no canvas context');
      context.drawImage(image, 0, 0);
      const { default: jsQR } = await import('jsqr');
      const found = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      if (!found) {
        showError(zh ? '这张图片里没有识别到二维码。' : 'No QR code was found in that image.');
        return;
      }
      if (output) output.value = found.data;
      if (link) {
        const isLink = /^https?:\/\//i.test(found.data);
        link.hidden = !isLink;
        if (isLink) {
          link.href = found.data;
          link.textContent = found.data;
        }
      }
    } catch {
      showError(zh ? '无法读取这张图片，请换一张试试。' : 'That image could not be read. Try another one.');
    }
  };

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void decode(file);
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
    if (file) void decode(file);
  });

  copyButton?.addEventListener('click', () => {
    const value = output?.value ?? '';
    if (!value) return;
    void navigator.clipboard.writeText(value).then(() => notify(zh ? '已复制' : 'Copied'));
  });
}

export {};
