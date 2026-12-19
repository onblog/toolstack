const root = document.querySelector<HTMLElement>('[data-image-base64]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const preview = root.querySelector<HTMLElement>('[data-preview]');
  const caption = root.querySelector<HTMLElement>('[data-caption]');
  const output = root.querySelector<HTMLTextAreaElement>('[data-output]');
  const meta = root.querySelector<HTMLElement>('[data-meta]');
  const copyButton = root.querySelector<HTMLButtonElement>('[data-copy]');
  const modeButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-mode]'));
  const error = root.querySelector<HTMLElement>('[data-error]');
  const toast = document.querySelector<HTMLElement>('.toast');

  let dataUrl = '';
  let plainBase64 = '';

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

  const activeMode = () => (modeButtons.find((button) => button.getAttribute('aria-pressed') === 'true')?.dataset.mode ?? 'datauri') as 'datauri' | 'plain';

  const paint = () => {
    if (!output) return;
    const mode = activeMode();
    output.value = mode === 'plain' ? plainBase64 : dataUrl;
    if (meta) {
      const size = mode === 'plain' ? plainBase64.length : dataUrl.length;
      meta.textContent = zh
        ? `${size.toLocaleString()} 个字符${mode === 'plain' ? '（不含 data: 前缀）' : '（含 data: 前缀）'}`
        : `${size.toLocaleString()} characters${mode === 'plain' ? ' (without the data: prefix)' : ' (including the data: prefix)'}`;
    }
  };

  const formatBytes = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;

  const readAsDataUrl = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error('read failed'));
      reader.readAsDataURL(file);
    });

  const handle = async (file: File) => {
    clearError();
    if (!file.type.startsWith('image/')) {
      showError(zh ? '请选择图片文件。' : 'Choose an image file.');
      return;
    }
    try {
      dataUrl = await readAsDataUrl(file);
      plainBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      if (preview) {
        const image = document.createElement('img');
        image.src = dataUrl;
        image.alt = file.name;
        preview.replaceChildren(image);
      }
      if (caption) {
        const dimensions = await new Promise<string>((resolve) => {
          const probe = new Image();
          probe.onload = () => resolve(`${probe.naturalWidth} × ${probe.naturalHeight}`);
          probe.onerror = () => resolve('');
          probe.src = dataUrl;
        });
        caption.textContent = [file.name, dimensions, formatBytes(file.size)].filter(Boolean).join(' · ');
      }
      for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.mode === 'datauri'));
      paint();
    } catch {
      showError(zh ? '无法读取这张图片，请换一张试试。' : 'That image could not be read. Try another one.');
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

  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      for (const other of modeButtons) other.setAttribute('aria-pressed', String(other === button));
      paint();
    });
  }

  copyButton?.addEventListener('click', () => {
    const value = output?.value ?? '';
    if (!value) return;
    void navigator.clipboard.writeText(value).then(() => notify(zh ? '已复制' : 'Copied'));
  });
}

export {};
