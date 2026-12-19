import { findGenerationData, readMetadata } from '../lib/image-metadata';
import { formatBytes } from '../lib/image';

const root = document.querySelector<HTMLElement>('[data-image-inspector]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const error = root.querySelector<HTMLElement>('[data-error]');
  const placeholder = root.querySelector<HTMLElement>('[data-placeholder]');
  const preview = root.querySelector<HTMLImageElement>('[data-preview]');
  const caption = root.querySelector<HTMLElement>('[data-caption]');
  const overview = root.querySelector<HTMLElement>('[data-overview]');
  const entriesHost = root.querySelector<HTMLElement>('[data-entries]');
  const generation = root.querySelector<HTMLElement>('[data-generation]');
  const generationText = root.querySelector<HTMLTextAreaElement>('[data-generation-text]');
  const copyGeneration = root.querySelector<HTMLButtonElement>('[data-copy-generation]');
  const chunks = root.querySelector<HTMLElement>('[data-chunks]');
  const chunkList = root.querySelector<HTMLElement>('[data-chunk-list]');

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

  const writeRows = (host: HTMLElement | null, rows: Array<[string, string]>) => {
    if (!host) return;
    host.textContent = '';
    for (const [label, value] of rows) {
      const row = document.createElement('div');
      row.className = 'ip-summary-row';
      const name = document.createElement('span');
      name.textContent = label;
      const code = document.createElement('code');
      code.textContent = value;
      row.append(name, code);
      host.append(row);
    }
  };

  const greatestCommonDivisor = (a: number, b: number): number => (b === 0 ? a : greatestCommonDivisor(b, a % b));

  const ratioLabel = (width?: number, height?: number) => {
    if (!width || !height) return '—';
    const divisor = greatestCommonDivisor(width, height);
    const left = width / divisor;
    const right = height / divisor;
    // Collapse bulky ratios to a decimal so they stay readable.
    return left <= 32 && right <= 32 ? `${left}:${right}` : `${(width / height).toFixed(3)}:1`;
  };

  const inspect = async (file: File) => {
    clearError();
    if (!file.type.startsWith('image/')) {
      showError(zh ? '请选择图片文件。' : 'Choose an image file.');
      return;
    }

    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      showError(zh ? '无法读取这个文件。' : 'That file could not be read.');
      return;
    }

    const meta = readMetadata(bytes);
    const formatLabel = meta.format === 'unknown' ? (zh ? '未知' : 'unknown') : meta.format.toUpperCase();

    // Preview
    if (preview) {
      preview.src = URL.createObjectURL(file);
      preview.alt = file.name;
      preview.hidden = false;
    }
    if (placeholder) placeholder.hidden = true;
    if (caption) {
      caption.textContent = `${file.name} · ${formatBytes(file.size)}${meta.parsed ? '' : zh ? ' · 未找到元数据' : ' · no metadata found'}`;
    }

    writeRows(overview, [
      [zh ? '格式' : 'Format', formatLabel],
      [zh ? '尺寸' : 'Dimensions', meta.width && meta.height ? `${meta.width} × ${meta.height}` : '—'],
      [zh ? '宽高比' : 'Aspect ratio', ratioLabel(meta.width, meta.height)],
      [zh ? '文件大小' : 'File size', formatBytes(file.size)],
      [zh ? 'MIME' : 'MIME', file.type || (zh ? '未知' : 'unknown')],
      [zh ? '元数据' : 'Metadata', meta.parsed ? (zh ? '已找到' : 'found') : zh ? '没有' : 'none']
    ]);

    // Group entries by their section, preserving first-seen order.
    const groups = new Map<string, Array<[string, string]>>();
    for (const entry of meta.entries) {
      const list = groups.get(entry.group) ?? [];
      list.push([entry.label, entry.value]);
      groups.set(entry.group, list);
    }
    if (entriesHost) {
      entriesHost.textContent = '';
      for (const [group, rows] of groups) {
        const head = document.createElement('div');
        head.className = 'meta-head';
        const title = document.createElement('span');
        title.textContent = group;
        head.append(title);
        const host = document.createElement('div');
        host.className = 'ip-summary';
        writeRows(host, rows);
        entriesHost.append(head, host);
      }
      if (groups.size === 0) {
        const note = document.createElement('p');
        note.className = 'meta-note';
        note.textContent = zh
          ? '这张图片里没有可读的 EXIF 或文本块。聊天软件转发、截图工具保存时通常会剥掉元数据。'
          : 'No readable EXIF or text chunks. Chat apps and screenshot tools usually strip metadata.';
        entriesHost.append(note);
      }
    }

    // AI generation parameters live in PNG text chunks.
    const generated = findGenerationData(meta.textChunks);
    const generationKeys = Object.keys(generated);
    if (generation && generationText) {
      generation.hidden = generationKeys.length === 0;
      generationText.value = generationKeys.map((key) => `# ${key}\n${generated[key]}`).join('\n\n');
    }
    if (copyGeneration) copyGeneration.disabled = generationKeys.length === 0;

    const allKeys = Object.keys(meta.textChunks);
    if (chunks) {
      chunks.hidden = allKeys.length === 0;
      writeRows(
        chunkList,
        allKeys.map((key) => [key, `${meta.textChunks[key].length} ${zh ? '字符' : 'chars'}`])
      );
    }
  };

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void inspect(file);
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
    if (file) void inspect(file);
  });

  copyGeneration?.addEventListener('click', () => {
    void navigator.clipboard.writeText(generationText?.value ?? '');
  });
}

export {};
