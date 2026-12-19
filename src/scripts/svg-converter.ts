/**
 * SVG → PNG / JPG / ICO converter workspace.
 *
 * Everything runs on a canvas in this tab: the SVG source becomes a blob URL, the
 * browser decodes it as an image, and the result is encoded back to a blob. The
 * only rule that needs care is sizing — the SVG is re-normalised for every target
 * edge so the vector is rasterised at its final resolution instead of being
 * upscaled from a single small bitmap.
 */

import { buildIco, canvasToBlob, downloadBlob, formatBytes, loadImageElement } from '../lib/image';
import {
  FORMATS,
  ICO_SIZES,
  MAX_EDGE,
  SIZE_PRESETS,
  baseName,
  clampEdge,
  formatExtension,
  formatMime,
  heightForWidth,
  intrinsicSize,
  isLossy,
  isSvgFormat,
  needsBackground,
  normaliseIcoSizes,
  normaliseSvg,
  type SvgFormat,
  type SvgSize
} from '../lib/svg-converter';

interface OutputRow {
  format: SvgFormat;
  blob: Blob;
  note: string;
  previewUrl: string;
}

const root = document.querySelector<HTMLElement>('[data-svg-converter]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const drop = root.querySelector<HTMLElement>('[data-drop]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]');
  const sourceArea = root.querySelector<HTMLTextAreaElement>('[data-source]');
  const error = root.querySelector<HTMLElement>('[data-error]');
  const preview = root.querySelector<HTMLElement>('[data-preview]');
  const caption = root.querySelector<HTMLElement>('[data-caption]');
  const widthInput = root.querySelector<HTMLInputElement>('[data-width]');
  const heightInput = root.querySelector<HTMLInputElement>('[data-height]');
  const lockInput = root.querySelector<HTMLInputElement>('[data-lock]');
  const presetSelect = root.querySelector<HTMLSelectElement>('[data-preset]');
  const formatHost = root.querySelector<HTMLElement>('[data-formats]');
  const icoField = root.querySelector<HTMLElement>('[data-ico-field]');
  const transparentInput = root.querySelector<HTMLInputElement>('[data-transparent]');
  const backgroundInput = root.querySelector<HTMLInputElement>('[data-background]');
  const qualityInput = root.querySelector<HTMLInputElement>('[data-quality]');
  const qualityLabel = root.querySelector<HTMLElement>('[data-quality-value]');
  const generateButton = root.querySelector<HTMLButtonElement>('[data-generate]');
  const downloadAllButton = root.querySelector<HTMLButtonElement>('[data-download-all]');
  const summary = root.querySelector<HTMLElement>('[data-summary]');
  const output = root.querySelector<HTMLElement>('[data-output]');

  const labels = {
    waiting: zh ? '加载 SVG 后生成' : 'Load an SVG to convert',
    unavailable: zh ? '当前浏览器不支持该格式' : 'This browser cannot encode that format',
    tainted: zh
      ? 'SVG 引用了外部图片或字体，浏览器禁止导出画布内容。请把外部资源内联进 SVG 后再试。'
      : 'The SVG pulls in an external image or font, so the canvas is tainted. Inline those resources and try again.',
    decode: zh ? '这段 SVG 无法被浏览器解码，请检查源码是否完整。' : 'The browser could not decode this SVG. Check that the source is complete.',
    empty: zh ? '先选择一个 SVG 文件，或粘贴 SVG 源码。' : 'Choose an SVG file or paste SVG source first.',
    noFormat: zh ? '至少勾选一种导出格式。' : 'Pick at least one output format.',
    noIcoSize: zh ? 'ICO 至少要勾选一个内置尺寸。' : 'Pick at least one size for the ICO.',
    noResult: zh ? '这次没有生成出可下载的文件，请检查上面的提示。' : 'Nothing could be exported this time; check the message above.',
    stale: zh ? '参数已改动，点「生成图片」更新结果。' : 'Settings changed — press Convert to refresh the results.'
  };

  let source = '';
  let name = 'svg-image';
  let declared: SvgSize | null = null;
  let previewUrl: string | null = null;
  let rows: OutputRow[] = [];
  let busy = false;
  let usable = false;
  let pasteTimer: number | null = null;

  const showError = (message: string) => {
    if (!error) return;
    error.textContent = message;
    error.hidden = false;
  };

  const clearError = () => {
    if (!error) return;
    error.textContent = '';
    error.hidden = true;
  };

  const currentWidth = () => clampEdge(Number(widthInput?.value ?? 512));
  const currentHeight = () => clampEdge(Number(heightInput?.value ?? 512));
  const transparent = () => transparentInput?.checked ?? true;
  const backgroundColour = () => backgroundInput?.value ?? '#ffffff';

  const valid = () => usable;

  /** The ratio the width/height pair is locked to, taken from the file itself. */
  const ratio = () => {
    const size = declared;
    return size && size.width > 0 ? size.height / size.width : 1;
  };

  const selectedFormats = (): SvgFormat[] =>
    [...(formatHost?.querySelectorAll<HTMLInputElement>('input[data-format]') ?? [])]
      .filter((input) => input.checked && isSvgFormat(input.value))
      .map((input) => input.value as SvgFormat);

  const selectedIcoSizes = (): number[] =>
    normaliseIcoSizes(
      [...(root.querySelectorAll<HTMLInputElement>('input[data-ico-size]') ?? [])]
        .filter((input) => input.checked)
        .map((input) => Number(input.value))
    );

  const syncBusy = () => {
    if (generateButton) generateButton.disabled = busy || !valid();
    if (downloadAllButton) downloadAllButton.disabled = busy || rows.length === 0;
    const ico = selectedFormats().includes('ico');
    if (icoField) icoField.hidden = !ico;
  };

  const syncQuality = () => {
    const lossy = selectedFormats().includes('jpg');
    if (qualityInput) qualityInput.disabled = !lossy;
    if (qualityLabel) {
      qualityLabel.textContent = lossy ? `${qualityInput?.value ?? '92'}%` : zh ? '不适用' : 'n/a';
    }
  };

  const syncSummary = () => {
    if (!summary) return;
    const size = declared;
    const rowsText: Array<[string, string]> = [
      [zh ? 'SVG 尺寸' : 'SVG size', size ? `${Math.round(size.width)} × ${Math.round(size.height)}` : zh ? '未声明' : 'not declared'],
      [zh ? '位图尺寸（PNG / JPG）' : 'Bitmap size (PNG / JPG)', `${currentWidth()} × ${currentHeight()}`],
      [zh ? '背景' : 'Background', transparent() ? (zh ? '透明（JPG 除外）' : 'transparent (except JPG)') : backgroundColour()],
      [zh ? '目标格式' : 'Formats', selectedFormats().map((format) => format.toUpperCase()).join(' · ') || (zh ? '未选择' : 'none')]
    ];
    summary.textContent = '';
    for (const [label, value] of rowsText) {
      const row = document.createElement('div');
      row.className = 'ip-summary-row';
      const key = document.createElement('span');
      key.textContent = label;
      const code = document.createElement('code');
      code.textContent = value;
      row.append(key, code);
      summary.append(row);
    }
  };

  const clearRows = () => {
    for (const row of rows) URL.revokeObjectURL(row.previewUrl);
    rows = [];
    output?.replaceChildren();
    syncBusy();
  };

  /** Drops results that no longer match the settings, so a stale file cannot be downloaded. */
  const invalidate = () => {
    if (rows.length === 0) return;
    clearRows();
    renderRows(labels.stale);
  };

  const renderRows = (emptyText: string = labels.waiting) => {
    if (!output) return;
    output.textContent = '';
    if (rows.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'svg-out-empty';
      empty.textContent = emptyText;
      output.append(empty);
      return;
    }
    for (const row of rows) {
      const item = document.createElement('div');
      item.className = 'svg-out';
      item.dataset.format = row.format;

      const image = document.createElement('img');
      image.className = 'svg-out-thumb';
      image.src = row.previewUrl;
      image.alt = `${row.format.toUpperCase()} ${zh ? '预览' : 'preview'}`;

      const meta = document.createElement('div');
      meta.className = 'svg-out-meta';
      const head = document.createElement('strong');
      head.textContent = row.format.toUpperCase();
      const note = document.createElement('span');
      note.textContent = `${row.note} · ${formatBytes(row.blob.size)}`;
      meta.append(head, note);

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'text-button';
      button.textContent = zh ? '下载' : 'Save';
      button.addEventListener('click', () => saveRow(row));

      item.append(image, meta, button);
      output.append(item);
    }
  };

  const saveRow = (row: OutputRow) => {
    const stem = baseName(name);
    const extension = formatExtension(row.format);
    const fileName =
      row.format === 'ico' ? `${stem}.ico` : `${stem}-${currentWidth()}x${currentHeight()}.${extension}`;
    downloadBlob(row.blob, fileName);
  };

  /** Recomposes the SVG at exactly `size`, then draws it 1:1 so the vector is rasterised at that edge. */
  const rasterise = async (
    size: SvgSize,
    type: string,
    quality?: number,
    background?: string
  ): Promise<Blob> => {
    const markup = normaliseSvg(source, size);
    if (!markup) throw new Error('invalid-svg');
    const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
    try {
      const image = await loadImageElement(url);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('canvas unavailable');
      if (background) {
        context.fillStyle = background;
        context.fillRect(0, 0, size.width, size.height);
      }
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, size.width, size.height);
      return await canvasToBlob(canvas, type, quality);
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const describeError = (cause: unknown): string => {
    if (cause instanceof DOMException && cause.name === 'SecurityError') return labels.tainted;
    if (cause instanceof Error && cause.message === 'invalid-svg') return labels.decode;
    if (cause instanceof Error && /support/i.test(cause.message)) return labels.unavailable;
    return labels.decode;
  };

  const setSource = (text: string, fileName: string) => {
    source = text;
    name = fileName || 'svg-image';
    declared = intrinsicSize(source);
    usable = source.trim().length > 0 && normaliseSvg(source, { width: 1, height: 1 }) !== null;
    const base = declared ?? { width: 512, height: 512 };
    if (widthInput) widthInput.value = String(Math.round(base.width));
    if (heightInput) heightInput.value = String(Math.round(base.height));
    clearRows();
    syncBusy();
    syncSummary();
    if (!source.trim()) {
      if (preview) {
        const placeholder = document.createElement('span');
        placeholder.className = 'img-placeholder';
        placeholder.textContent = zh ? '加载 SVG 后在这里预览' : 'Your SVG preview appears here';
        preview.replaceChildren(placeholder);
      }
      if (caption) caption.textContent = '';
      return;
    }
    const markup = normaliseSvg(source, {
      width: clampEdge(base.width),
      height: clampEdge(base.height)
    });
    if (!markup) {
      showError(labels.decode);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
    if (preview) {
      const image = document.createElement('img');
      image.src = previewUrl;
      image.alt = fileName || 'SVG';
      preview.replaceChildren(image);
    }
    if (caption) {
      const sizeText = declared
        ? `${Math.round(declared.width)} × ${Math.round(declared.height)}`
        : zh
          ? '未声明尺寸，按 512 × 512 处理'
          : 'no declared size, treating as 512 × 512';
      caption.textContent = `${fileName || 'SVG'} · ${sizeText}`;
    }
  };

  const generate = async () => {
    if (busy || !valid()) return;
    const formats = selectedFormats();
    if (formats.length === 0) return showError(labels.noFormat);
    const icoSizes = selectedIcoSizes();
    if (formats.includes('ico') && icoSizes.length === 0) return showError(labels.noIcoSize);

    clearError();
    clearRows();
    busy = true;
    syncBusy();
    if (generateButton) generateButton.textContent = zh ? '生成中…' : 'Converting…';

    const width = currentWidth();
    const height = currentHeight();
    const background = transparent() ? undefined : backgroundColour();
    const collected: OutputRow[] = [];

    for (const format of FORMATS) {
      if (!formats.includes(format)) continue;
      try {
        if (format === 'ico') {
          const entries: Array<{ size: number; blob: Blob }> = [];
          for (const edge of icoSizes) {
            // A square canvas keeps the icon centred; SVG's default preserveAspectRatio
            // letterboxes non-square artwork instead of stretching it.
            const blob = await rasterise({ width: edge, height: edge }, 'image/png', undefined, background);
            entries.push({ size: edge, blob });
          }
          const blob = await buildIco(entries);
          collected.push({
            format,
            blob,
            note: `${icoSizes.join(' / ')} ${zh ? '像素' : 'px'}`,
            previewUrl: URL.createObjectURL(entries[entries.length - 1]!.blob)
          });
        } else {
          const filled = needsBackground(format) ? backgroundColour() : background;
          const blob = await rasterise(
            { width, height },
            formatMime(format),
            isLossy(format) ? Number(qualityInput?.value ?? 92) / 100 : undefined,
            filled
          );
          collected.push({
            format,
            blob,
            note: `${width} × ${height}`,
            previewUrl: URL.createObjectURL(blob)
          });
        }
      } catch (cause) {
        showError(describeError(cause));
      }
    }

    rows = collected;
    busy = false;
    if (generateButton) generateButton.textContent = zh ? '生成' : 'Convert';
    syncBusy();
    renderRows(labels.noResult);
  };

  const downloadAll = () => {
    rows.forEach((row, index) => {
      window.setTimeout(() => saveRow(row), index * 200);
    });
  };

  // ---- input wiring -----------------------------------------------------

  const handleFile = async (file: File) => {
    clearError();
    if (!/\.svg$/i.test(file.name) && file.type !== 'image/svg+xml') {
      showError(zh ? '请选择 .svg 文件。' : 'Choose a .svg file.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showError(zh ? 'SVG 文件过大（上限 8 MB）。' : 'That SVG is larger than 8 MB.');
      return;
    }
    try {
      const text = await file.text();
      if (sourceArea) sourceArea.value = text;
      setSource(text, file.name);
    } catch {
      showError(zh ? '无法读取这个文件。' : 'That file could not be read.');
    }
  };

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void handleFile(file);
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
    if (file) void handleFile(file);
  });

  sourceArea?.addEventListener('input', () => {
    if (pasteTimer !== null) window.clearTimeout(pasteTimer);
    pasteTimer = window.setTimeout(() => {
      pasteTimer = null;
      setSource(sourceArea.value, 'pasted-svg.svg');
    }, 400);
  });

  /** Keeps the preset select honest: it reads "Custom" until the pair is a preset square. */
  const syncPreset = () => {
    if (!presetSelect) return;
    const width = currentWidth();
    const height = currentHeight();
    presetSelect.value = width === height && SIZE_PRESETS.includes(width) ? String(width) : '';
  };

  const syncHeight = () => {
    // Reflect the clamp back into the field so a typed 99999 cannot sit there
    // pretending to be the size that will be exported.
    if (widthInput) widthInput.value = String(currentWidth());
    if (!lockInput?.checked || !heightInput) {
      syncPreset();
      invalidate();
      syncSummary();
      return;
    }
    heightInput.value = String(heightForWidth(currentWidth(), ratio()));
    syncPreset();
    invalidate();
    syncSummary();
  };

  const syncWidthFromHeight = () => {
    if (heightInput) heightInput.value = String(currentHeight());
    if (!lockInput?.checked || !widthInput || !declared) {
      syncPreset();
      invalidate();
      syncSummary();
      return;
    }
    widthInput.value = String(clampEdge(currentHeight() / (ratio() || 1)));
    syncPreset();
    invalidate();
    syncSummary();
  };

  widthInput?.addEventListener('input', syncHeight);
  heightInput?.addEventListener('input', syncWidthFromHeight);

  lockInput?.addEventListener('change', () => {
    if (lockInput.checked) syncHeight();
  });

  presetSelect?.addEventListener('change', () => {
    const value = Number(presetSelect.value);
    if (!SIZE_PRESETS.includes(value)) return;
    if (widthInput) widthInput.value = String(value);
    if (heightInput) heightInput.value = String(heightForWidth(value, ratio()));
    syncPreset();
    invalidate();
    syncSummary();
  });

  formatHost?.addEventListener('change', () => {
    syncQuality();
    syncBusy();
    invalidate();
    syncSummary();
  });

  transparentInput?.addEventListener('change', () => {
    invalidate();
    syncSummary();
  });
  backgroundInput?.addEventListener('input', () => {
    invalidate();
    syncSummary();
  });

  qualityInput?.addEventListener('input', () => {
    if (qualityLabel) qualityLabel.textContent = `${qualityInput.value}%`;
  });

  generateButton?.addEventListener('click', () => {
    void generate();
  });
  downloadAllButton?.addEventListener('click', downloadAll);

  // First paint: mirrors the empty state the markup ships with.
  renderRows();
  for (const input of root.querySelectorAll<HTMLInputElement>('input[data-ico-size]')) {
    input.checked = ICO_SIZES.includes(Number(input.value));
    input.addEventListener('change', invalidate);
  }
  syncQuality();
  syncPreset();
  syncSummary();
  syncBusy();

  // Keep the maximum visible in the UI and in the clamping behaviour in sync.
  for (const input of [widthInput, heightInput]) {
    if (input) input.max = String(MAX_EDGE);
  }
}

export {};
