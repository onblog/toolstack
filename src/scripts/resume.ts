import { marked } from 'marked';
import { downloadBlob, loadImageElement, readAsDataUrl } from '../lib/image';
// Raw text so the standalone export can inline exactly what the page renders.
import documentCss from '../styles/resume-document.css?raw';
import {
  A4,
  DEFAULT_PHOTO_SIZE,
  DEFAULT_RESUME_CONFIG,
  STANDALONE_HTML_MIME,
  buildPhotoMarkup,
  buildStandaloneHtml,
  clampPhotoSize,
  SAMPLE_RESUME,
  findResumeFont,
  findResumeTheme,
  normalizeResumeConfig,
  photoPresets,
  resumeFileName,
  resumeThemes,
  resumeVariables,
  type ResumeConfig,
  type ResumeFont,
  type ResumePhoto
} from '../lib/resume';

/**
 * Markdown resume workspace.
 *
 * Differences from the original `markdown-resume-html` worth naming:
 *
 * - Config no longer regenerates a `@media print` block on every keystroke.
 *   Values become CSS custom properties on the preview element, which the print
 *   rules read as well, so preview and PDF cannot drift apart.
 * - The print file name comes from the resume's own heading, and the title is
 *   restored on `afterprint` instead of a 3-second timer — the original put the
 *   title back while the print dialog was often still open.
 * - Fonts are pulled on demand from the jsDelivr @fontsource mirrors rather
 *   than from 23 MB of bundled commercial woff2 files.
 */

const root = document.querySelector<HTMLElement>('[data-resume]');
const editor = root?.querySelector<HTMLTextAreaElement>('[data-markdown]');
const preview = root?.querySelector<HTMLElement>('[data-preview]');

if (root && editor && preview) {
  const zh = root.dataset.locale === 'zh';
  const stats = root.querySelector<HTMLElement>('[data-stats]');
  const hint = root.querySelector<HTMLElement>('[data-hint]');
  const note = root.querySelector<HTMLElement>('[data-note]');
  const printButton = root.querySelector<HTMLButtonElement>('[data-print]');
  const exportHtmlButton = root.querySelector<HTMLButtonElement>('[data-export-html]');
  const photoFile = root.querySelector<HTMLInputElement>('[data-photo-file]');
  const photoPick = root.querySelector<HTMLButtonElement>('[data-photo-pick]');
  const photoClear = root.querySelector<HTMLButtonElement>('[data-photo-clear]');
  const photoPreset = root.querySelector<HTMLSelectElement>('[data-photo-preset]');
  const photoWidth = root.querySelector<HTMLInputElement>('[data-photo-width]');
  const photoHeight = root.querySelector<HTMLInputElement>('[data-photo-height]');
  const photoRadius = root.querySelector<HTMLInputElement>('[data-photo-radius]');
  const photoRadiusOut = root.querySelector<HTMLOutputElement>('[data-photo-radius-out]');
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]');
  const fields = [...root.querySelectorAll<HTMLSelectElement>('[data-config]')];

  const STORAGE_KEY = 'toolstack-resume-draft';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const setHint = (message: string) => {
    if (!hint) return;
    hint.textContent = message;
    hint.hidden = message === '';
  };

  /* --------------------------------------------------------------- markdown */

  /**
   * `marked` passes raw HTML through by design. The document is local to the
   * visitor, but a resume is often assembled from a pasted template, so the
   * obvious script vectors are dropped before the HTML reaches the DOM.
   */
  const sanitise = (html: string): string => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc
      .querySelectorAll('script, iframe, object, embed, link, meta, style, base, form, input, button')
      .forEach((node) => node.remove());

    for (const element of doc.querySelectorAll('*')) {
      for (const attribute of [...element.attributes]) {
        const name = attribute.name.toLowerCase();
        const value = attribute.value ?? '';
        if (name.startsWith('on') || name === 'srcdoc') element.removeAttribute(attribute.name);
        else if (
          (name === 'href' || name === 'src' || name === 'xlink:href') &&
          /^\s*(javascript|data:text\/html)/i.test(value)
        ) {
          element.removeAttribute(attribute.name);
        }
      }
    }

    return doc.body.innerHTML;
  };

  marked.setOptions({ gfm: true, breaks: false });

  const toHtml = (markdown: string): string => sanitise(marked.parse(markdown) as string);

  /* ----------------------------------------------------------------- config */

  const readConfig = (): ResumeConfig => {
    const values: Record<string, string> = {};
    for (const field of fields) {
      const key = field.dataset.config;
      if (key) values[key] = field.value;
    }
    return normalizeResumeConfig(values as unknown as Partial<ResumeConfig>);
  };

  const writeConfig = (config: ResumeConfig) => {
    for (const field of fields) {
      const key = field.dataset.config as keyof ResumeConfig | undefined;
      if (key) field.value = String(config[key]);
    }
  };

  const apply = (config: ResumeConfig) => {
    for (const [property, value] of Object.entries(resumeVariables(config))) {
      preview.style.setProperty(property, value);
    }
    // The theme class is swapped through classList because assigning to
    // `className` would also wipe the `has-photo` flag that insertPhoto sets.
    for (const theme of resumeThemes) preview.classList.remove(`theme-${theme.id}`);
    preview.classList.add('rs-preview', `theme-${config.themeId}`);

    if (note) {
      const font = findResumeFont(config.fontId);
      const theme = findResumeTheme(config.themeId);
      const parts = [
        font.note ? `${font.label[zh ? 'zh' : 'en']}：${font.note[zh ? 'zh' : 'en']}` : '',
        `${theme.label[zh ? 'zh' : 'en']}：${theme.note[zh ? 'zh' : 'en']}`
      ].filter(Boolean);
      note.textContent = parts.join(' · ');
    }
  };

  /* ------------------------------------------------------------------ stats */

  /**
   * Print geometry: with `@page { margin: 0 15mm }` a page is a full A4 tall,
   * and the 15 mm top and bottom gutters come from the preview's own padding —
   * so the padding has to be counted once, not once per page.
   */
  const PAGE_HEIGHT_PX = A4.heightPx;
  const PAGE_PADDING_PX = (A4.marginMm / 25.4) * 96 * 2;

  const updateStats = () => {
    if (!stats) return;
    const chars = (editor.value ?? '').replace(/\s/g, '').length;
    const pages = Math.max(1, Math.ceil((preview.scrollHeight + PAGE_PADDING_PX) / PAGE_HEIGHT_PX));
    stats.textContent = text(
      `${chars} characters · about ${pages} page${pages === 1 ? '' : 's'}`,
      `${chars} 字 · 约 ${pages} 页`
    );
  };

  /* ------------------------------------------------------------------ fonts */

  const stylesheetLoads = new Map<string, Promise<void>>();

  const injectStylesheet = (href: string): Promise<void> => {
    const pending = stylesheetLoads.get(href);
    if (pending) return pending;

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.rsFont = href;

    const task = new Promise<void>((resolve) => {
      link.addEventListener('load', () => resolve(), { once: true });
      link.addEventListener('error', () => resolve(), { once: true });
    });

    document.head.append(link);
    stylesheetLoads.set(href, task);
    return task;
  };

  const withTimeout = <T>(task: Promise<T>, ms: number): Promise<T | null> =>
    Promise.race([task, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

  const probeFor = (source: string): string => (source.replace(/\s+/g, '') || '简历').slice(0, 400);

  const fontSpecs = (font: ResumeFont): string[] => [`400 16px "${font.family}"`, `700 24px "${font.family}"`];

  /**
   * Both the regular and the bold face are requested for the whole document, so
   * the slices covering the printed text are in place before `print()` runs — a
   * missing slice would silently print in a fallback font.
   */
  const ensureFont = async (font: ResumeFont, source: string): Promise<boolean> => {
    if (font.kind === 'system' || !font.family || !font.stylesheets) return true;

    for (const href of font.stylesheets) await injectStylesheet(href);

    const probe = probeFor(source);
    const specs = fontSpecs(font);
    await Promise.all(
      specs.map(async (spec) => {
        try {
          await withTimeout(document.fonts.load(spec, probe), 20000);
        } catch {
          /* the check below decides */
        }
      })
    );
    return specs.some((spec) => document.fonts.check(spec, probe));
  };

  const fontIsReady = (font: ResumeFont, source: string): boolean =>
    font.kind === 'system' ||
    !font.family ||
    fontSpecs(font).every((spec) => document.fonts.check(spec, probeFor(source)));

  let fontToken = 0;

  const loadFontFor = async (config: ResumeConfig) => {
    const font = findResumeFont(config.fontId);
    if (font.kind === 'system') {
      setHint('');
      return;
    }

    const token = ++fontToken;
    setHint(text(`Loading “${font.label.en}”…`, `正在加载「${font.label.zh}」…`));
    const ok = await ensureFont(font, editor.value);
    if (token !== fontToken) return;

    setHint(
      ok
        ? ''
        : text(
            `“${font.label.en}” could not be loaded (the CDN may be unreachable), so the system fallback is in use.`,
            `字体「${font.label.zh}」没能加载成功（可能是 CDN 不可达），当前用的是系统回退字体。`
          )
    );
  };

  /* ---------------------------------------------------------------- storage */

  let saveTimer = 0;

  const save = () => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ markdown: editor.value, config: readConfig(), photo }));
      } catch {
        /* private mode, or the quota is full; the draft is simply not kept */
      }
    }, 600);
  };

  const restoreDraft = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { markdown?: string; config?: Partial<ResumeConfig>; photo?: Partial<ResumePhoto> | null };
      if (typeof parsed.markdown === 'string' && parsed.markdown.trim() !== '') editor.value = parsed.markdown;
      writeConfig(normalizeResumeConfig({ ...DEFAULT_RESUME_CONFIG, ...(parsed.config ?? {}) }));
      if (parsed.photo && typeof parsed.photo.src === 'string' && parsed.photo.src !== '') {
        const size = clampPhotoSize(parsed.photo);
        photo = { ...size, src: parsed.photo.src };
        if (photoWidth) photoWidth.value = String(size.width);
        if (photoHeight) photoHeight.value = String(size.height);
        if (photoRadius) photoRadius.value = String(size.radius);
        if (photoRadiusOut) photoRadiusOut.textContent = String(Math.round(size.radius));
      }
    } catch {
      /* a corrupt draft is not worth surfacing */
    }
  };

  /* ------------------------------------------------------------------ photo */

  let photo: ResumePhoto | null = null;

  /** Longest edge kept for storage; a resume photo never needs more. */
  const MAX_PHOTO_EDGE = 720;

  const photoControls = () =>
    clampPhotoSize({
      width: Number(photoWidth?.value ?? DEFAULT_PHOTO_SIZE.width),
      height: Number(photoHeight?.value ?? DEFAULT_PHOTO_SIZE.height),
      radius: Number(photoRadius?.value ?? DEFAULT_PHOTO_SIZE.radius)
    });

  const syncPhotoControls = () => {
    const size = photoControls();
    if (photoWidth) photoWidth.value = String(size.width);
    if (photoHeight) photoHeight.value = String(size.height);
    if (photoRadiusOut) photoRadiusOut.textContent = String(Math.round(size.radius));
  };

  /**
   * Downscales to a sane storage size. A toolbar JPEG is reused untouched; a
   * PNG goes through a canvas because transparent pixels would turn black once
   * it is re-encoded as JPEG, so it is flattened onto white first.
   */
  const preparePhoto = async (file: File): Promise<string> => {
    const dataUrl = await readAsDataUrl(file);
    const image = await loadImageElement(dataUrl);
    const longest = Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height);
    const scale = longest > MAX_PHOTO_EDGE ? MAX_PHOTO_EDGE / longest : 1;
    if (scale === 1 && file.size <= 400_000 && file.type !== 'image/png') return dataUrl;

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
    canvas.height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  };

  /**
   * The photo lives as the first child of the preview so `float: right` puts it
   * in the top-right corner. Re-rendering the Markdown wipes it, so it is
   * re-inserted after every render rather than kept elsewhere.
   */
  const insertPhoto = () => {
    preview.querySelector('.rs-photo')?.remove();
    if (!photo || photo.src === '') {
      preview.classList.remove('has-photo');
      if (photoClear) photoClear.hidden = true;
      return;
    }
    preview.insertAdjacentHTML('afterbegin', buildPhotoMarkup(photo));
    preview.classList.add('has-photo');
    if (photoClear) photoClear.hidden = false;
  };

  const applyPhotoSize = () => {
    const size = photoControls();
    syncPhotoControls();
    // Only the frame changes here; photoControls() carries an empty src, so
    // spreading it wholesale would drop the image.
    if (photo) photo = { ...photo, width: size.width, height: size.height, radius: size.radius };
    insertPhoto();
    save();
  };

  /* ----------------------------------------------------------------- render */

  let renderTimer = 0;

  const render = () => {
    preview.innerHTML = toHtml(editor.value);
    insertPhoto();
    apply(readConfig());
    updateStats();
    save();
  };

  const scheduleRender = () => {
    window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(render, 120);
  };

  editor.addEventListener('input', scheduleRender);

  for (const field of fields) {
    field.addEventListener('change', () => {
      apply(readConfig());
      updateStats();
      save();
      void loadFontFor(readConfig());
    });
  }

  resetButton?.addEventListener('click', () => {
    editor.value = SAMPLE_RESUME;
    writeConfig(DEFAULT_RESUME_CONFIG);
    render();
    void loadFontFor(DEFAULT_RESUME_CONFIG);
  });

  exportHtmlButton?.addEventListener('click', () => {
    const config = readConfig();
    const name = resumeFileName(editor.value, new Date());
    const html = buildStandaloneHtml({
      title: name,
      bodyHtml: preview.innerHTML,
      config,
      documentCss,
      lang: zh ? 'zh-CN' : 'en'
    });

    downloadBlob(new Blob([html], { type: STANDALONE_HTML_MIME }), `${name}.html`);

    // A device font will fall back on someone else's machine, which is worth
    // saying out loud at the moment the file leaves this browser.
    const font = findResumeFont(config.fontId);
    if (font.scope === 'local' && font.id !== 'system') {
      setHint(
        text(
          `Exported. “${font.label.en}” is a device font, so it falls back on other machines — pick a cross-platform font if the file should look identical everywhere.`,
          `已导出。当前用的「${font.label.zh}」是本机字体，换一台设备打开会回退成别的字体；如果要让文件在任何设备上都一致，请选上面的跨系统字体。`
        )
      );
    } else {
      setHint(text('Exported as a single self-contained HTML file — the photo is embedded in it.', '已导出为单文件 HTML，样式与照片都已内联。'));
    }
  });

  printButton?.addEventListener('click', () => {
    const original = document.title;
    // Chrome names the exported PDF after the document title.
    document.title = resumeFileName(editor.value, new Date());

    const restoreTitle = () => {
      document.title = original;
      window.removeEventListener('afterprint', restoreTitle);
    };
    window.addEventListener('afterprint', restoreTitle);
    // Safari does not always fire afterprint.
    window.setTimeout(restoreTitle, 60000);

    const font = findResumeFont(readConfig().fontId);
    // `print()` has to stay inside the click handler or Safari refuses to open
    // the dialog, so the blocking wait only happens when a face is missing.
    if (fontIsReady(font, editor.value)) window.print();
    else void ensureFont(font, editor.value).then(() => window.print());
  });

  photoPick?.addEventListener('click', () => photoFile?.click());

  photoFile?.addEventListener('change', async () => {
    const file = photoFile.files?.[0];
    if (!file) return;
    try {
      const src = await preparePhoto(file);
      photo = { ...photoControls(), src };
      render();
      save();
      setHint(text('Photo added. Drag it out with the size controls above.', '照片已添加，可用上方的宽高与圆角调整。'));
    } catch (cause) {
      setHint(
        text(
          `That image could not be read: ${cause instanceof Error ? cause.message : String(cause)}`,
          `无法读取该图片：${cause instanceof Error ? cause.message : String(cause)}`
        )
      );
    }
    // Reset so picking the same file twice still fires a change event.
    photoFile.value = '';
  });

  photoClear?.addEventListener('click', () => {
    photo = null;
    render();
    save();
    setHint(text('Photo removed.', '照片已移除。'));
  });

  photoPreset?.addEventListener('change', () => {
    const preset = photoPresets.find((entry) => entry.id === photoPreset.value);
    if (!preset) return;
    if (photoWidth) photoWidth.value = String(preset.width);
    if (photoHeight) photoHeight.value = String(preset.height);
    applyPhotoSize();
  });

  for (const control of [photoWidth, photoHeight, photoRadius]) {
    control?.addEventListener('input', () => {
      if (photoPreset) photoPreset.value = 'custom';
      applyPhotoSize();
    });
  }

  restoreDraft();
  render();
  void loadFontFor(readConfig());
}
