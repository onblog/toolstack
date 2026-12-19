import { downloadBlob } from '../lib/image';
import {
  exceedsCanvasLimit,
  exportSize,
  filenameFor,
  findFont,
  fontShorthand,
  glyphLayout,
  glyphs,
  gradientEndpoints,
  layoutText,
  mimeFor,
  needsOpaqueBackground,
  normalizeSpec,
  type FontEntry,
  type ImageFormat,
  type TextImageSpec,
  type TextLayout
} from '../lib/text-image';

/**
 * Text-to-image workspace.
 *
 * Rendering happens on a canvas rather than through html2canvas, so what the
 * preview shows and what lands in the downloaded file come from the same code
 * path — the only difference is the multiplier. That also removes the original
 * project's dependency on a DOM screenshot, and with it the modal that used to
 * show the image instead of saving it.
 */

const root = document.querySelector<HTMLElement>('[data-text-image]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const preview = root.querySelector<HTMLCanvasElement>('[data-preview]');
  const busy = root.querySelector<HTMLElement>('[data-busy]');
  const busyText = root.querySelector<HTMLElement>('[data-busy-text]');
  const meta = root.querySelector<HTMLElement>('[data-meta]');
  const error = root.querySelector<HTMLElement>('[data-error]');
  const hint = root.querySelector<HTMLElement>('[data-font-hint]');
  const fontNote = root.querySelector<HTMLElement>('[data-font-note]');
  const downloadButton = root.querySelector<HTMLButtonElement>('[data-download]');
  const copyButton = root.querySelector<HTMLButtonElement>('[data-copy-image]');

  const fields = [...root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-input]')];
  const segments = [...root.querySelectorAll<HTMLElement>('[data-seg]')];
  const outputs = [...root.querySelectorAll<HTMLOutputElement>('[data-out]')];
  const conditional = [...root.querySelectorAll<HTMLElement>('[data-when]')];

  /** An offscreen context only used for `measureText`; never painted to. */
  const ruler = document.createElement('canvas').getContext('2d');
  const metricCache = new Map<string, number>();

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
  const setHint = (message: string) => {
    if (!hint) return;
    hint.textContent = message;
    hint.hidden = message === '';
  };
  const setBusy = (on: boolean, message = '') => {
    if (busy) busy.hidden = !on;
    if (on && busyText) busyText.textContent = message;
  };

  const activeValue = (segment: HTMLElement): string =>
    segment.querySelector<HTMLElement>('.is-active')?.dataset.value ?? '';

  const readSpec = (): TextImageSpec => {
    const values: Record<string, unknown> = {};
    for (const field of fields) {
      const key = field.dataset.input;
      if (!key) continue;
      if (field instanceof HTMLInputElement && field.type === 'checkbox') values[key] = field.checked;
      else if (field instanceof HTMLInputElement && (field.type === 'range' || field.type === 'number')) {
        values[key] = Number(field.value);
      } else values[key] = field.value;
    }
    for (const segment of segments) {
      const key = segment.dataset.seg;
      if (key) values[key] = activeValue(segment);
    }
    return normalizeSpec(values as Partial<TextImageSpec>);
  };

  const measure = (glyph: string, font: string): number => {
    if (!ruler) return 0;
    const key = `${font}|${glyph}`;
    const cached = metricCache.get(key);
    if (cached !== undefined) return cached;
    ruler.font = font;
    const width = ruler.measureText(glyph).width;
    // Glyph metrics are cheap to re-measure; the cap only stops a paste of a
    // very long document from growing the map without bound.
    if (metricCache.size > 4000) metricCache.clear();
    metricCache.set(key, width);
    return width;
  };

  const paintBackground = (
    ctx: CanvasRenderingContext2D,
    spec: TextImageSpec,
    width: number,
    height: number
  ) => {
    if (spec.background === 'transparent') {
      // JPEG cannot store alpha, so the transparent case has to be flattened.
      if (needsOpaqueBackground(spec.format)) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
      }
      return;
    }

    if (spec.background === 'solid') {
      ctx.fillStyle = spec.backgroundFrom;
    } else {
      const { x0, y0, x1, y1 } = gradientEndpoints(width, height, spec.gradientAngle);
      const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
      gradient.addColorStop(0, spec.backgroundFrom);
      gradient.addColorStop(1, spec.backgroundTo);
      ctx.fillStyle = gradient;
    }
    ctx.fillRect(0, 0, width, height);
  };

  /**
   * Stroke first, then fill, so the stroke reads as an outer outline: canvas
   * centres a stroke on the path, which would otherwise eat half of its own
   * width into the glyph. The bold step is a same-colour stroke, which is the
   * only way to thicken a font that ships a single weight — all seven webfonts
   * here do.
   */
  const paintText = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spec: TextImageSpec) => {
    if (spec.strokeWidth > 0) {
      ctx.lineWidth = spec.strokeWidth * 2;
      ctx.strokeStyle = spec.strokeColor;
      ctx.strokeText(text, x, y);
    }
    if (spec.bold > 0) {
      ctx.lineWidth = spec.bold * 2;
      ctx.strokeStyle = spec.color;
      ctx.strokeText(text, x, y);
    }
    if (!spec.outlineOnly) {
      ctx.fillStyle = spec.color;
      ctx.fillText(text, x, y);
    }
  };

  const paintLine = (
    ctx: CanvasRenderingContext2D,
    line: TextLayout['lines'][number],
    spec: TextImageSpec,
    font: string
  ) => {
    // Without spacing the whole line is drawn at once, which keeps ligatures.
    if (spec.letterSpacing === 0) {
      paintText(ctx, line.text, line.x, line.centerY, spec);
      return;
    }
    const { offsets } = glyphLayout(line.text, (glyph) => measure(glyph, font), spec.letterSpacing);
    glyphs(line.text).forEach((glyph, index) => {
      paintText(ctx, glyph, line.x + offsets[index], line.centerY, spec);
    });
  };

  const renderTo = (target: HTMLCanvasElement, spec: TextImageSpec, scale: number): TextLayout => {
    const font = fontShorthand(spec);
    const layout = layoutText(spec, (glyph) => measure(glyph, font));
    const size = exportSize(layout, scale);

    target.width = size.width;
    target.height = size.height;

    const ctx = target.getContext('2d');
    if (!ctx) return layout;

    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, layout.canvasWidth, layout.canvasHeight);
    paintBackground(ctx, spec, layout.canvasWidth, layout.canvasHeight);

    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    for (const line of layout.lines) paintLine(ctx, line, spec, font);

    return layout;
  };

  /* ------------------------------------------------------------------ fonts */

  const stylesheetLoads = new Map<string, Promise<void>>();

  const injectStylesheet = (href: string): Promise<void> => {
    const pending = stylesheetLoads.get(href);
    if (pending) return pending;

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.tiFont = href;

    const task = new Promise<void>((resolve) => {
      // A failed stylesheet resolves too: the font check right after decides
      // whether the family actually arrived, and a dead CDN should not leave
      // the panel stuck on a spinner forever.
      link.addEventListener('load', () => resolve(), { once: true });
      link.addEventListener('error', () => resolve(), { once: true });
    });

    document.head.append(link);
    stylesheetLoads.set(href, task);
    return task;
  };

  const withTimeout = <T>(task: Promise<T>, ms: number): Promise<T | null> =>
    Promise.race([task, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

  /**
   * `document.fonts.load` resolves even when the family does not exist, so the
   * outcome is read from `document.fonts.check` instead. Each call passes the
   * current text, which is what makes the browser fetch the unicode-range
   * slices for the characters actually typed.
   */
  const ensureFont = async (entry: FontEntry, text: string): Promise<boolean> => {
    if (entry.kind === 'system' || !entry.family || !entry.stylesheet) return true;

    await injectStylesheet(entry.stylesheet);

    const probe = (text.replace(/\s+/g, '') || '字').slice(0, 200);
    const spec = `72px "${entry.family}"`;
    try {
      await withTimeout(document.fonts.load(spec, probe), 15000);
    } catch {
      /* the check below is authoritative */
    }
    return document.fonts.check(spec, probe);
  };

  /* ----------------------------------------------------------------- update */

  let fontToken = 0;

  const syncVisibility = (spec: TextImageSpec) => {
    const record = spec as unknown as Record<string, unknown>;
    for (const element of conditional) {
      const [key, values] = (element.dataset.when ?? '').split(':');
      const current = String(record[key] ?? '');
      element.hidden = !(values ?? '').split(',').includes(current);
    }
  };

  const syncOutputs = (spec: TextImageSpec) => {
    const record = spec as unknown as Record<string, unknown>;
    for (const output of outputs) {
      const key = output.dataset.out;
      if (!key) continue;
      const value = record[key];
      output.textContent = typeof value === 'number' ? String(Math.round(value * 100) / 100) : String(value ?? '');
    }
  };

  const syncNotes = (spec: TextImageSpec) => {
    const entry = findFont(spec.fontId);
    if (fontNote) fontNote.textContent = entry.note?.[zh ? 'zh' : 'en'] ?? '';

    if (spec.outlineOnly && spec.strokeWidth === 0 && spec.bold === 0) {
      setHint(zh ? '空心字需要描边粗细大于 0，否则画面会是空白的。' : 'Hollow text needs a stroke width above 0, otherwise the image comes out blank.');
      return true;
    }
    if (spec.background === 'transparent' && needsOpaqueBackground(spec.format)) {
      setHint(zh ? 'JPEG 不支持透明背景，导出时会自动填成白色。改用 PNG 可以保留透明。' : 'JPEG cannot store transparency, so the background is filled white. Pick PNG to keep it.');
      return true;
    }
    return false;
  };

  const loadFontFor = async (spec: TextImageSpec) => {
    const entry = findFont(spec.fontId);
    const token = ++fontToken;

    if (entry.kind === 'system') {
      setBusy(false);
      return;
    }

    setBusy(true, zh ? `正在加载「${entry.label.zh}」…` : `Loading “${entry.label.en}”…`);
    const ok = await ensureFont(entry, spec.text);
    if (token !== fontToken) return;

    setBusy(false);
    if (!ok) {
      setHint(
        zh
          ? `字体「${entry.label.zh}」没能加载成功（可能是网络或 CDN 不可达），已回退到系统字体。可以换一个字体，或稍后重试。`
          : `“${entry.label.en}” could not be loaded (network or CDN unreachable) and the system fallback is in use. Try another font, or retry later.`
      );
    }
    update();
  };

  const update = () => {
    if (!preview) return;
    const spec = readSpec();
    syncVisibility(spec);
    syncOutputs(spec);

    const handled = syncNotes(spec);
    if (!handled) setHint('');

    const layout = renderTo(preview, spec, 1);
    const out = exportSize(layout, spec.scale);

    if (meta) {
      const parts = [
        `${layout.canvasWidth} × ${layout.canvasHeight}`,
        zh ? `导出 ${out.width} × ${out.height}` : `export ${out.width} × ${out.height}`,
        spec.format.toUpperCase()
      ];
      meta.textContent = parts.join(' · ');
    }

    if (exceedsCanvasLimit(layout, spec.scale)) {
      showError(
        zh
          ? '这个尺寸超过了浏览器的画布上限，导出可能失败。请降低倍率或画布尺寸。'
          : 'This size exceeds the browser canvas limit and the export may fail. Lower the scale or the canvas size.'
      );
    } else {
      clearError();
    }
  };

  /* ------------------------------------------------------------------ export */

  const exportBlob = async (format: ImageFormat): Promise<Blob> => {
    const spec = { ...readSpec(), format };
    const entry = findFont(spec.fontId);
    await ensureFont(entry, spec.text);

    const canvas = document.createElement('canvas');
    renderTo(canvas, spec, spec.scale);
    const type = mimeFor(format);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, type, format === 'png' ? undefined : spec.quality)
    );
    if (!blob) throw new Error(zh ? '浏览器无法生成该格式的图片。' : 'The browser could not encode that format.');
    if (blob.type !== type) {
      // Safari reports "image/png" for WebP when it cannot encode it.
      throw new Error(
        zh ? `当前浏览器不支持导出 ${format.toUpperCase()}，请改用 PNG。` : `This browser cannot export ${format.toUpperCase()}; use PNG instead.`
      );
    }
    return blob;
  };

  downloadButton?.addEventListener('click', async () => {
    downloadButton.disabled = true;
    try {
      const spec = readSpec();
      const blob = await exportBlob(spec.format);
      downloadBlob(blob, filenameFor(spec));
      clearError();
    } catch (cause) {
      showError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      downloadButton.disabled = false;
    }
  });

  copyButton?.addEventListener('click', async () => {
    copyButton.disabled = true;
    const original = copyButton.textContent;
    try {
      // The clipboard only accepts PNG reliably, whatever the export format is.
      const blob = await exportBlob('png');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      copyButton.textContent = zh ? '已复制' : 'Copied';
      clearError();
      setTimeout(() => {
        copyButton.textContent = original;
      }, 1600);
    } catch (cause) {
      showError(
        zh
          ? `无法写入剪贴板（浏览器可能不支持或未授权）：${cause instanceof Error ? cause.message : String(cause)}`
          : `Could not write to the clipboard (unsupported or not permitted): ${cause instanceof Error ? cause.message : String(cause)}`
      );
    } finally {
      copyButton.disabled = false;
    }
  });

  /* ------------------------------------------------------------------ events */

  for (const field of fields) {
    field.addEventListener('input', update);
    field.addEventListener('change', update);
  }

  for (const segment of segments) {
    segment.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-value]');
      if (!button || !segment.contains(button)) return;
      for (const sibling of segment.querySelectorAll<HTMLElement>('[data-value]')) {
        sibling.classList.toggle('is-active', sibling === button);
      }
      update();
    });
  }

  // A font swap changes the metrics, so it has to wait for the glyph slices.
  const fontSelect = root.querySelector<HTMLSelectElement>('[data-input="fontId"]');
  fontSelect?.addEventListener('change', () => {
    update();
    void loadFontFor(readSpec());
  });

  update();
  void loadFontFor(readSpec());
}
