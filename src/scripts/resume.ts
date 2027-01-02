import { formatResumeRows } from '../lib/resume-rows';
import { arrangePortrait } from '../lib/resume-portrait';
import { pageCapacity, previewColumns, resumePages, sheetGap } from '../lib/resume-pagination';
import { marked } from 'marked';
import { templateClasses, templateOutline } from '../lib/resume-templates';
import { downloadBlob, loadImageElement, readAsDataUrl } from '../lib/image';
// Raw text so the standalone export can inline exactly what the page renders.
import documentCss from '../styles/resume-document.css?raw';
import {
  A4,
  DEFAULT_RESUME_CONFIG,
  STANDALONE_HTML_MIME,
  buildPhotoMarkup,
  buildStandaloneHtml,
  SAMPLE_RESUME,
  entryDates,
  findResumeFont,
  findResumeTheme,
  normalizeResumeConfig,
  fitResume,
  resumeFileName,
  prepareResumeMarkdown,
  resumeClasses,
  resumeVariables,
  templateDefaults,
  type ResumeConfig,
  type ResumeFont,
  type ResumePhoto
} from '../lib/resume';

/**
 * Markdown resume workspace.
 *
 * Differences from the original `markdown-resume-html` worth naming:
 *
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
  const pdfButton = root.querySelector<HTMLButtonElement>('[data-export-pdf]');
  const exportHtmlButton = root.querySelector<HTMLButtonElement>('[data-export-html]');
  const photoFile = root.querySelector<HTMLInputElement>('[data-photo-file]');
  const photoPick = root.querySelector<HTMLButtonElement>('[data-photo-pick]');
  const photoClear = root.querySelector<HTMLButtonElement>('[data-photo-clear]');
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]');
  const fields = [...root.querySelectorAll<HTMLSelectElement | HTMLInputElement>('[data-config]')];

  const STORAGE_KEY = 'toolstack-resume-draft';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const setHint = (message: string) => {
    if (!hint) return;
    hint.textContent = message;
    hint.hidden = message === '';
  };

  const themeField = root.querySelector<HTMLInputElement>('[data-config="themeId"]')!;
  const themeChoices = [...root.querySelectorAll<HTMLButtonElement>('.rs-choice [data-theme]')];
  const icons = [...root.querySelectorAll<HTMLButtonElement>('[data-icon-id]')];
  const iconMap = new Map(icons.map(button => [button.dataset.iconId!, button.querySelector('svg')!]));
  const search = root.querySelector<HTMLInputElement>('[data-icon-search]')!;
  const manual = root.querySelector<HTMLTextAreaElement>('[data-manual-copy]')!;

  const copySnippet = async (snippet: string, message: string) => {
    manual.hidden = true;
    try {
      await navigator.clipboard.writeText(snippet);
      setHint(message);
    } catch {
      manual.value = snippet;
      manual.hidden = false;
      manual.select();
      setHint(text('Copy the selected text manually.', '无法访问剪贴板，请手动复制下方已选文字。'));
    }
  };

  root.querySelector('[data-outline]')?.addEventListener('click', () => {
    const outline = templateOutline(findResumeTheme(themeField.value), zh ? 'zh' : 'en');
    void copySnippet(outline, text('Outline copied. Paste it into your editor.', '已复制模板提纲，可粘贴到编辑器中。'));
  });

  const promptButton = root.querySelector<HTMLButtonElement>('[data-prompt]');
  promptButton?.addEventListener('click', () => {
    const theme = findResumeTheme(themeField.value);
    const extra = theme.outline ? text(
      `Target role: ${theme.label.en}. Suggested sections: ${theme.outline.en}. Use only relevant sections.`,
      `目标岗位为${theme.label.zh}，可按需选用这些章节：${theme.outline.zh}。`
    ) : '';
    void copySnippet([promptButton.dataset.prompt, extra].filter(Boolean).join('\n\n'), text(
      'Prompt copied. Paste it into your AI chat with your experience and target role.',
      '提示词已复制。粘贴到 AI 对话中，再补充你的经历和目标岗位。'
    ));
  });

  const templateSearch = root.querySelector<HTMLInputElement>('[data-template-search]')!;
  const layoutButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-layout]')];
  let layout = '';
  const groups = [...root.querySelectorAll<HTMLButtonElement>('[data-group]')];
  let category = '';
  const filterTemplates = (group: string) => {
    category = group;
    const terms = templateSearch.value.toLowerCase().trim().split(/\s+/);
    for (const button of groups) button.setAttribute('aria-pressed', String(button.dataset.group === group));
    for (const button of layoutButtons) button.setAttribute('aria-pressed', String(button.dataset.layout === layout));
    let count = 0;
    for (const choice of themeChoices) {
      const haystack = choice.dataset.terms!.toLowerCase();
      choice.parentElement!.hidden = (!!layout && choice.dataset.kind !== layout) || (!!group && choice.dataset.category !== group) || !terms.every(term => haystack.includes(term));
      if (!choice.parentElement!.hidden) count++;
    }
    root.querySelector('[data-count]')!.textContent = text(`${count} templates`, `${count} 套模板`);
    root.querySelector<HTMLElement>('[data-empty]')!.hidden = count > 0;
    root.querySelector<HTMLElement>('.rs-themes')!.scrollTop = 0;
  };
  templateSearch.addEventListener('input', () => filterTemplates(category));
  for (const button of groups) {
    button.addEventListener('click', () => filterTemplates(button.dataset.group!));
  }

  for (const button of layoutButtons) {
    button.addEventListener('click', () => {
      layout = button.dataset.layout!;
      filterTemplates(category);
    });
  }

  const filterIcons = () => {
    const term = search.value.trim().toLowerCase();
    for (const button of icons) button.hidden = !button.dataset.search!.toLowerCase().includes(term);
    root.querySelector<HTMLElement>('[data-no-icons]')!.hidden = icons.some(button => !button.hidden);
  };
  search.addEventListener('input', filterIcons);
  for (const dialog of root.querySelectorAll<HTMLDialogElement>('[data-picker]')) {
    root.querySelector(`[data-open="${dialog.dataset.picker}"]`)?.addEventListener('click', () => {
      if (dialog.dataset.picker === 'themes') {
        layout = '';
        templateSearch.value = '';
        fillGallery();
        filterTemplates('');
      } else {
        search.value = '';
        filterIcons();
      }
      dialog.showModal();
      dialog.scrollTop = 0;
      const current = dialog.querySelector<HTMLElement>('[data-theme][aria-pressed="true"]');
      current?.focus({ preventScroll: true });
      current?.scrollIntoView({ block: 'nearest' });
    });
    dialog.addEventListener('close', () => {
      if (dialog.dataset.picker !== 'themes') return;
      galleryObserver?.disconnect();
      galleryObserver = undefined;
      for (const thumb of dialog.querySelectorAll('.rs-thumb')) thumb.replaceChildren();
    });
    dialog.querySelector('[data-close]')?.addEventListener('click', () => dialog.close());
  }
  for (const button of themeChoices) {
    button.addEventListener('click', () => {
      writeConfig(templateDefaults(button.dataset.theme!));
      themeField.dispatchEvent(new Event('change'));
      button.closest('dialog')!.close();
    });
  }
  for (const button of icons) {
    button.addEventListener('click', () => {
      const code = 'icon:' + button.dataset.iconId;
      button.closest('dialog')!.close();
      editor.focus({ preventScroll: true });
      void copySnippet(code + ' ', text(`Copied ${code}. Paste it into Markdown.`, `已复制 ${code}，可粘贴到 Markdown 中。`));
    });
  }

  // Replace only known tokens in visible text. Keep code, URLs and attributes intact.
  const formatInlineText = (body: HTMLElement) => {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) {
      if (node.parentElement?.closest('pre,code,svg,textarea')) continue;
      // Keep a break opportunity at the end of each space run, including
      // between inline elements such as a company name and a date.
      node.data = node.data.replace(/ {2,}/g, run => '\u00a0'.repeat(run.length - 1) + ' ');
      const fragment = document.createDocumentFragment();
      let start = 0;
      for (const match of node.data.matchAll(/(?<![\w/:.-])icon:([a-z][a-z0-9-]*)(?![\w-])/g)) {
        const svg = iconMap.get(match[1]);
        if (!svg) continue;
        const icon = svg.cloneNode(true) as SVGElement;
        icon.setAttribute('class', 'rs-icon');
        icon.setAttribute('aria-hidden', 'true');
        fragment.append(node.data.slice(start, match.index), icon);
        start = match.index! + match[0].length;
      }
      if (start) {
        fragment.append(node.data.slice(start));
        node.replaceWith(fragment);
      }
    }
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

    // Canvas renderers place native markers outside the list. Preserve the
    // Markdown start number and reserve enough space for the widest label.
    for (const list of doc.body.querySelectorAll<HTMLOListElement>(':scope > ol')) {
      let number = list.reversed && !list.hasAttribute('start') ? list.children.length : list.start;
      let digits = 1;
      for (const item of list.querySelectorAll<HTMLLIElement>(':scope > li')) {
        if (item.hasAttribute('value')) number = item.value;
        item.dataset.number = String(number);
        number += list.reversed ? -1 : 1;
        digits = Math.max(digits, item.dataset.number.length);
      }
      list.style.setProperty('--rs-marker-width', `calc(${digits}ch + .75em)`);
    }
    formatResumeRows(doc.body);
    formatInlineText(doc.body);
    return doc.body.innerHTML;
  };

  marked.setOptions({ gfm: true, breaks: false });

  const toHtml = (markdown: string): string => sanitise(marked.parse(prepareResumeMarkdown(markdown)) as string);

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

  const applyTypography = (config: ResumeConfig) => {
    const variables = resumeVariables(config);
    preview.parentElement!.style.setProperty('--rs-margin', variables['--rs-margin']);
    stack.style.setProperty('--rs-margin', variables['--rs-margin']);
    for (const [property, value] of Object.entries(variables)) {
      preview.style.setProperty(property, value);
    }
  };

  const apply = (config: ResumeConfig) => {
    applyTypography(config);
    const theme = findResumeTheme(config.themeId);
    preview.className = resumeClasses(config);

    for (const choice of themeChoices) {
      choice.setAttribute('aria-pressed', String(choice.dataset.theme === config.themeId));
    }
    root.querySelector('[data-theme-name]')!.textContent = theme.label[zh ? 'zh' : 'en'];
    if (note) {
      const font = findResumeFont(config.fontId);
      const parts = [
        font.note ? `${font.label[zh ? 'zh' : 'en']}：${font.note[zh ? 'zh' : 'en']}` : '',
        `${theme.label[zh ? 'zh' : 'en']}：${theme.note[zh ? 'zh' : 'en']}`
      ].filter(Boolean);
      note.textContent = parts.join(' · ');
    }
  };

  /* ------------------------------------------------------------------ stats */

  const scroll = root.querySelector<HTMLElement>('.rs-scroll')!;
  const stack = root.querySelector<HTMLElement>('[data-pages]')!;
  const spread = root.querySelector<HTMLButtonElement>('[data-spread]')!;
  // Keep the original readable once for assistive technology. Only the
  // visual copies are clipped, with page numbers outside the print area.
  stack.setAttribute('aria-hidden', 'true');
  const populatePage = (crop: HTMLElement) => {
    const copy = preview.cloneNode(true) as HTMLElement;
    copy.removeAttribute('data-preview');
    for (const node of copy.querySelectorAll('[id]')) node.removeAttribute('id');
    for (const link of copy.querySelectorAll('a')) link.tabIndex = -1;
    copy.style.transform = `translateY(-${crop.dataset.top}px)`;
    crop.replaceChildren(copy);
  };
  const nearby = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!stack.contains(target)) continue;
      if (isIntersecting) populatePage(target as HTMLElement);
      else target.replaceChildren();
    }
  }, { root: scroll, rootMargin: '1200px' });

  const paginate = () => {
    const pages = resumePages(preview, readConfig().pageMargin);
    const fragment = document.createDocumentFragment();
    nearby.disconnect();
    pages.forEach(({ top, bottom }, index) => {
      const paper = document.createElement('div');
      paper.className = 'rs-paper';
      paper.style.height = A4.heightPx + 'px';
      const crop = document.createElement('div');
      crop.className = 'rs-page-crop';
      crop.style.height = (bottom - top) + 'px';
      crop.dataset.top = String(top);
      paper.append(crop);
      if (pages.length > 5) nearby.observe(crop);
      else populatePage(crop);
      const label = document.createElement('div');
      label.className = 'rs-page-label';
      label.textContent = `${index + 1} / ${pages.length}`;
      const sheet = document.createElement('div');
      sheet.className = 'rs-sheet';
      sheet.append(paper, label);
      fragment.append(sheet);
    });
    stack.replaceChildren(fragment);
    spread.disabled = pages.length < 2 && !stack.classList.contains('rs-paired');
    const chars = editor.value.replace(/\s/g, '').length;
    if (stats) stats.textContent = text(
      `${chars} characters · ${pages.length} page${pages.length === 1 ? '' : 's'}`,
      `${chars} 字 · ${pages.length} 页`
    );
    return pages.length;
  };
  new ResizeObserver(paginate).observe(preview);
  document.fonts.addEventListener('loadingdone', paginate);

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

  let fontToken = 0;

  const loadFontFor = async (config: ResumeConfig) => {
    const token = ++fontToken;
    const font = findResumeFont(config.fontId);
    if (font.kind === 'system') {
      setHint('');
      return;
    }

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
      writeConfig(normalizeResumeConfig(parsed.config ?? {}));
      if (parsed.photo && typeof parsed.photo.src === 'string' && parsed.photo.src !== '') {
        setPhoto({ src: parsed.photo.src });
      }
    } catch {
      /* a corrupt draft is not worth surfacing */
    }
  };

  /* ------------------------------------------------------------------ photo */

  let photo: ResumePhoto | null = null;

  /** Longest edge kept for storage; a resume photo never needs more. */
  const MAX_PHOTO_EDGE = 720;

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

  const setPhoto = (value: ResumePhoto | null) => {
    photo = value;
    if (photoClear) photoClear.hidden = !photo;
  };

  // Build the shared document before distributing sections for portrait layouts.
  const typeset = (page: HTMLElement, source: string) => {
    page.innerHTML = toHtml(source);
    const identity = document.createElement('div');
    identity.className = 'rs-identity';
    identity.innerHTML = buildPhotoMarkup(photo);
    const details = document.createElement('div');
    details.className = 'rs-details';
    const first = page.firstElementChild;
    if (first?.matches('h1, h2')) {
      details.append(first);
      for (let i = 0; i < 2; i++) {
        const line = page.firstElementChild;
        if (!line?.matches('p')) break;
        details.append(line);
      }
    }
    if (details.childElementCount) identity.append(details);

    const flow = document.createElement('div');
    flow.className = 'rs-flow';
    let content: HTMLElement = flow;
    let index = 0;
    for (const node of [...page.childNodes]) {
      if (node instanceof HTMLHeadingElement && node.tagName === 'H2') {
        const section = document.createElement('div');
        section.className = 'rs-section';
        node.dataset.section = String(++index).padStart(2, '0');
        content = document.createElement('div');
        content.className = 'rs-content';
        section.append(node, content);
        flow.append(section);
      } else if (node.nodeType !== Node.TEXT_NODE || node.textContent?.trim()) {
        content.append(node);
      }
    }
    page.replaceChildren();
    if (identity.childElementCount) page.append(identity);
    if (flow.hasChildNodes()) page.append(flow);
  };

  // Keep rich text and links intact when separating an entry from its dates.
  const alignDates = (page: HTMLElement) => {
    for (const row of page.querySelectorAll('.rs-content > :is(h3, p:has(> strong:first-child))')) {
      if (row.querySelector('.rs-inline-row')) continue;
      const tail = row.lastChild;
      if (!(tail instanceof Text || tail instanceof HTMLElement && tail.matches('em,time'))) continue;
      const text = tail.textContent ?? '';
      const dates = entryDates.exec(text)?.[1];
      if (!dates || row.textContent?.trim() === dates) continue;
      if (tail instanceof Text) tail.data = text.slice(0, text.lastIndexOf(dates)).trimEnd();
      else if (text.trim() === dates) tail.remove();
      else continue;
      const label = document.createElement('span');
      label.append(...row.childNodes);
      const date = document.createElement('span');
      date.className = 'rs-dates';
      date.textContent = dates;
      row.classList.add('rs-entry');
      row.append(label, date);
    }
  };

  // Render a first-page crop using the same DOM and typography as the editor.
  // Only materialise thumbnails while the picker is open.
  const scaleThumbs = new ResizeObserver(entries => {
    for (const entry of entries) {
      if (entry.contentRect.width) (entry.target as HTMLElement).style.setProperty('--rs-scale', String(entry.contentRect.width / A4.widthPx));
    }
  });
  root.querySelectorAll('.rs-thumb').forEach(thumb => scaleThumbs.observe(thumb));

  let galleryObserver: IntersectionObserver | undefined;
  const fillGallery = () => {
    const sample = document.createElement('div');
    const source = editor.value;
    const useSample = !/^##[ \t]+\S/m.test(source);
    root.querySelector('[data-preview-source]')!.textContent = useSample
      ? text('Showing a sample until you add a ## heading.', '添加 ## 章节标题前，使用示例简历预览。')
      : text('Selecting a template resets formatting, keeping your text and photo.', '选择模板会恢复该模板的排版，保留原文和照片。');
    typeset(sample, useSample ? SAMPLE_RESUME : source);
    for (const node of sample.querySelectorAll('[id]')) node.removeAttribute('id');
    galleryObserver = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) {
          target.replaceChildren();
          continue;
        }
        const choice = target.nextElementSibling as HTMLButtonElement;
        const theme = findResumeTheme(choice.dataset.theme!);
        const sheet = sample.cloneNode(true) as HTMLElement;
        if (theme.alignDates) alignDates(sheet);
        arrangePortrait(sheet, theme, iconMap);
        sheet.className = `rs-preview ${templateClasses(theme)}`;
        for (const [name, value] of Object.entries(resumeVariables(templateDefaults(theme.id)))) {
          sheet.style.setProperty(name, value);
        }
        target.replaceChildren(sheet);
      }
    }, { root: root.querySelector('.rs-themes'), rootMargin: '180px 0px' });
    for (const choice of themeChoices) galleryObserver.observe(choice.previousElementSibling!);
  };

  /* ----------------------------------------------------------------- render */

  let renderTimer = 0;

  const render = () => {
    const config = readConfig();
    typeset(preview, editor.value);
    const theme = findResumeTheme(config.themeId);
    if (theme.alignDates) alignDates(preview);
    arrangePortrait(preview, theme, iconMap);
    apply(config);
    paginate();
    save();
  };

  const scheduleRender = () => {
    window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(render, 120);
  };

  // Move the existing viewport into the dialog so lazy pages keep their
  // scroll root. Scale the rendered sheets without changing A4 line breaks.
  const viewer = root.querySelector<HTMLDialogElement>('[data-viewer]')!;
  const panel = scroll.parentElement!;
  const frame = stack.parentElement!;
  const larger = viewer.querySelector<HTMLButtonElement>('[data-zoom-in]')!;
  const smaller = viewer.querySelector<HTMLButtonElement>('[data-zoom-out]')!;
  const percent = viewer.querySelector<HTMLOutputElement>('[data-zoom-value]')!;
  let previousTop = 0;
  let previousLeft = 0;
  let zoom = 1;
  let fitWidth = false;
  let singleView: { zoom: number; fitWidth: boolean } | undefined;
  let columns = 1;
  let anchorPage = 0;
  stack.style.setProperty('--rs-sheet-gap', sheetGap + 'px');
  let gestureStart: number | undefined;

  const scalePages = (next: number, pointer?: { clientX: number; clientY: number }) => {
    if (!viewer.open) return;
    const viewport = scroll.getBoundingClientRect();
    const x = pointer?.clientX ?? viewport.left + scroll.clientWidth / 2;
    const y = pointer?.clientY ?? viewport.top + scroll.clientHeight / 2;
    const before = frame.getBoundingClientRect();
    const pageX = (x - before.left) / zoom;
    const pageY = (y - before.top) / zoom;
    const target = Math.max(.25, Math.min(2.5, next));
    const count = singleView ? previewColumns(scroll.clientWidth - 32, target, stack.childElementCount) : 1;
    // A column change moves sheets between rows. Anchor on the page under
    // the pinch, or the previously visible sheet when using the toolbar.
    const reflow = count !== columns;
    let anchor: Element | undefined;
    let offset = 0;
    const anchorY = pointer ? y : viewport.top + 16;
    if (reflow) {
      const sheets = [...stack.children];
      const first = sheets.findIndex(sheet => sheet.getBoundingClientRect().bottom > anchorY);
      const pointed = pointer ? sheets.findIndex(sheet => {
        const rect = sheet.getBoundingClientRect();
        return rect.left <= x && x <= rect.right && rect.top <= y && y <= rect.bottom;
      }) : -1;
      if (pointed >= 0) anchorPage = pointed;
      else if (anchorPage < first || anchorPage >= first + columns || !sheets[anchorPage]) anchorPage = Math.max(0, first);
      anchor = sheets[anchorPage];
      offset = (anchorY - anchor.getBoundingClientRect().top) / zoom;
      columns = count;
      stack.style.setProperty('--rs-columns', String(columns));
    }
    zoom = target;
    frame.style.width = stack.offsetWidth * zoom + 'px';
    frame.style.height = stack.offsetHeight * zoom + 'px';
    stack.style.transform = `scale(${zoom})`;
    percent.value = Math.round(zoom * 100) + '%';
    smaller.disabled = zoom <= .25;
    larger.disabled = zoom >= 2.5;
    // Auto margins change when the page grows wider than the viewport.
    const after = frame.getBoundingClientRect();
    if (anchor) {
      scroll.scrollLeft = 0;
      scroll.scrollTop += anchor.getBoundingClientRect().top + offset * zoom - anchorY;
    } else {
      scroll.scrollBy(after.left + pageX * zoom - x, after.top + pageY * zoom - y);
    }
  };
  const resizePages = () => scalePages(fitWidth ? (scroll.clientWidth - 32) / stack.offsetWidth : zoom);
  const setSpread = (enabled: boolean) => {
    stack.classList.toggle('rs-paired', enabled);
    spread.textContent = enabled ? text('Single page', '单列展示') : text('Side by side', '并排展示');
    spread.disabled = !enabled && stack.childElementCount < 2;
  };
  spread.addEventListener('click', () => {
    const previous = singleView;
    singleView = previous ? undefined : { zoom, fitWidth };
    setSpread(!!singleView);
    fitWidth = previous?.fitWidth ?? false;
    scalePages(fitWidth ? (scroll.clientWidth - 32) / A4.widthPx : previous?.zoom ?? 1);
    scroll.scrollLeft = 0;
  });
  const changeZoom = (delta: number) => {
    fitWidth = false;
    scalePages(Math.round(zoom * 100 + delta) / 100);
  };
  smaller.addEventListener('click', () => changeZoom(-10));
  larger.addEventListener('click', () => changeZoom(10));
  viewer.querySelector('[data-fit-width]')!.addEventListener('click', () => {
    // Fit the current row once, then let window changes reflow the spread.
    fitWidth = !singleView;
    scalePages((scroll.clientWidth - 32) / stack.offsetWidth);
  });

  // Chromium and Firefox deliver a trackpad pinch as a Ctrl+wheel stream.
  viewer.addEventListener('wheel', event => {
    if (!event.ctrlKey || !event.deltaY || !scroll.contains(event.target as Node)) return;
    event.preventDefault();
    if (gestureStart !== undefined) return;
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 32
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? scroll.clientHeight : 1;
    fitWidth = false;
    scalePages(zoom * Math.exp(-event.deltaY * unit / 100), event);
  }, { passive: false });

  // Safari reports a cumulative scale from the start of each gesture.
  viewer.addEventListener('gesturestart', event => {
    event.preventDefault();
    gestureStart = zoom;
  });
  viewer.addEventListener('gesturechange', event => {
    if (gestureStart === undefined) return;
    event.preventDefault();
    const gesture = event as MouseEvent & { scale: number };
    fitWidth = false;
    scalePages(gestureStart * gesture.scale, gesture);
  });
  viewer.addEventListener('gestureend', event => {
    event.preventDefault();
    gestureStart = undefined;
  });
  const resizeViewer = new ResizeObserver(resizePages);
  root.querySelector('[data-preview-pdf]')!.addEventListener('click', () => {
    if (viewer.open) return;
    window.clearTimeout(renderTimer);
    render();
    previousTop = scroll.scrollTop;
    previousLeft = scroll.scrollLeft;
    viewer.append(scroll);
    viewer.showModal();
    fitWidth = false;
    scalePages(1);
    scroll.scrollTop = previousTop;
    scroll.scrollLeft = 0;
    resizeViewer.observe(scroll);
    resizeViewer.observe(stack);
  });
  viewer.querySelector('[data-exit-viewer]')!.addEventListener('click', () => viewer.close());
  viewer.addEventListener('close', () => {
    gestureStart = undefined;
    resizeViewer.disconnect();
    singleView = undefined;
    columns = 1;
    anchorPage = 0;
    stack.style.removeProperty('--rs-columns');
    setSpread(false);
    stack.style.removeProperty('transform');
    frame.style.removeProperty('height');
    frame.style.removeProperty('width');
    panel.append(scroll);
    scroll.scrollTop = previousTop;
    scroll.scrollLeft = previousLeft;
  });

  editor.addEventListener('input', scheduleRender);

  for (const field of fields) {
    field.addEventListener('change', () => {
      if (field === themeField) render();
      else {
        apply(readConfig());
        paginate();
        save();
      }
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
    render();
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

  const fitButton = root.querySelector<HTMLButtonElement>('[data-fit-page]')!;
  fitButton.addEventListener('click', async () => {
    window.clearTimeout(renderTimer);
    render();
    const config = readConfig();
    const source = editor.value;
    const portrait = photo;
    fitButton.disabled = true;
    try {
      await ensureFont(findResumeFont(config.fontId), source);
      await Promise.all([...preview.querySelectorAll('img')].map(image => image.decode()));
      await document.fonts.ready;
      if (source !== editor.value || portrait !== photo || JSON.stringify(readConfig()) !== JSON.stringify(config)) {
        setHint(text('Resume changed. Try again.', '简历已更改，请重新点击智能一页。'));
        return;
      }
      if (paginate() === 1) {
        setHint(text('Already on one page. Settings unchanged.', '当前简历已是 1 页，无需调整。'));
        return;
      }
      const fitted = fitResume(config, candidate => {
        applyTypography(candidate);
        const rect = preview.getBoundingClientRect();
        return rect.height <= pageCapacity(rect.width, candidate.pageMargin) &&
          resumePages(preview, candidate.pageMargin).length === 1;
      });
      writeConfig(fitted);
      const pages = paginate();
      save();
      setHint(pages === 1
        ? text('Fitted to one page. You can still adjust the settings.', '已调整为 1 页，可继续手动微调排版。')
        : text(`Kept the text readable at ${pages} pages. Shorten the content to fit one page.`,
          `已保留必要的字号和间距，当前共 ${pages} 页。如需排到一页，请精简内容。`));
    } catch {
      setHint(text('Could not measure the resume. Check images and try again.', '无法测量简历，请检查图片后重试。'));
    } finally {
      applyTypography(readConfig());
      fitButton.disabled = false;
    }
  });

  pdfButton?.addEventListener('click', async () => {
    if (!editor.value.trim()) {
      setHint(text('Enter your resume first.', '请先输入简历内容。'));
      return;
    }
    pdfButton.disabled = true;
    const label = pdfButton.textContent;
    pdfButton.textContent = text('Generating…', '正在生成…');
    try {
      window.clearTimeout(renderTimer);
      render();
      const source = editor.value;
      const name = resumeFileName(source, new Date());
      const [{ resumePdf }] = await Promise.all([
        import('../lib/resume-pdf'),
        ensureFont(findResumeFont(readConfig().fontId), source)
      ]);
      if (source !== editor.value) {
        setHint(text('Your resume changed. Export again.', '简历内容已更改，请重新导出。'));
        return;
      }
      downloadBlob(await resumePdf(preview, name, readConfig().pageMargin), name + '.pdf');
      setHint(text('PDF generated.', 'PDF 已生成。'));
    } catch (error) {
      console.error('Resume PDF export failed', error);
      setHint(text('PDF export failed. Check the images and retry.', 'PDF 导出失败，请检查图片是否加载成功后重试。'));
    } finally {
      pdfButton.disabled = false;
      pdfButton.textContent = label;
    }
  });

  photoPick?.addEventListener('click', () => photoFile?.click());

  photoFile?.addEventListener('change', async () => {
    const file = photoFile.files?.[0];
    if (!file) return;
    try {
      const src = await preparePhoto(file);
      setPhoto({ src });
      render();
      setHint(text('Photo added. Switch templates to change its layout.', '照片已添加，切换模板可更换照片布局。'));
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
    setPhoto(null);
    render();
    setHint(text('Photo removed.', '照片已移除。'));
  });

  restoreDraft();
  render();
  void loadFontFor(readConfig());
}
