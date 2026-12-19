import type { PDFDocument as PdfLibDocument } from 'pdf-lib';
import { downloadBlob, formatBytes, loadImageFile, type LoadedImage } from '../lib/image';
import {
  MAX_FILES,
  MAX_IMAGES,
  MAX_PDF_BYTES,
  PDF_DPI,
  PAGE_NUMBER_MARGIN,
  PAGE_NUMBER_SIZE,
  PAGE_NUMBER_START,
  THUMB_LONG_EDGE,
  WATERMARK,
  allPages,
  anchorPoint,
  centredOrigin,
  clampOpacity,
  dpiToScale,
  duplicateItem,
  fitImageOnPage,
  formatPageNumber,
  groupTextLines,
  hexToRgb01,
  linesToMarkdown,
  linesToPlainText,
  mmToPt,
  moveItem,
  normaliseRotation,
  pageItems,
  pagesInScope,
  parsePageRanges,
  pdfFileName,
  planSplit,
  removeItem,
  resolvePageBox,
  rotateAll,
  rotateItem,
  safeBaseName,
  splitFileName,
  summarisePages,
  tileOrigins,
  type Anchor,
  type NumberScope,
  type PageItem,
  type PageNumberFormatId,
  type PageOrientation,
  type PdfTextLine,
  type SplitMode,
  type WatermarkLayout
} from '../lib/pdf';

/**
 * PDF 工作区。
 *
 * 两个库都按需加载：`pdf-lib`（MIT，改写文档）与 `pdfjs-dist`（Apache-2.0，渲染与
 * 抽字），页面本身不背它们的体积。九种模式共用这一个入口，靠 `data-pdf-mode` 分派。
 *
 * 一个绕不开的取舍：pdf-lib 自带的 Helvetica 只能编码拉丁字符，而页码与水印经常是
 * 中文。这里不去下载几 MB 的中文字体，而是把非拉丁文案先用 canvas 画成图再贴进
 * PDF —— 所以这类水印是位图，不可选中、极限放大也不锐利。纯 ASCII 文案仍走矢量
 * Helvetica，保持清晰。这个差别在页脚里对用户讲清楚了。
 *
 * 命名上的一个约定：局部变量一律叫 `pdfLib` / `pdfjsDoc`，绝不叫 `document` ——
 * 那会遮蔽全局 `document`，让同一个作用域里的 `createElement` 变成类型错误。
 */

/** pdfjs 的 worker、cmap 与标准字体都从 CDN 取，仓库里不放这些二进制。 */
const PDFJS_VERSION = '6.3.289';
const CMAP_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/cmaps/`;
const STANDARD_FONTS_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/standard_fonts/`;
const WORKER_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`;

const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

const root = document.querySelector<HTMLElement>('[data-pdf]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const mode = root.dataset.pdfMode ?? '';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const pick = <T extends HTMLElement>(selector: string): T | null => root.querySelector<T>(selector);

  const drop = pick<HTMLElement>('[data-drop]');
  const fileInput = pick<HTMLInputElement>('[data-file]');
  const errorBox = pick<HTMLElement>('[data-error]');
  const busy = pick<HTMLElement>('[data-busy]');
  const busyText = pick<HTMLElement>('[data-busy-text]');
  const hint = pick<HTMLElement>('[data-hint]');

  const setError = (value: string) => {
    if (!errorBox) return;
    errorBox.textContent = value;
    errorBox.hidden = value === '';
  };

  const setHint = (value: string) => {
    if (!hint) return;
    hint.textContent = value;
    hint.hidden = value === '';
  };

  const setBusy = (on: boolean, value = '') => {
    if (busy) busy.hidden = !on;
    if (on && busyText) busyText.textContent = value;
    root.querySelectorAll<HTMLButtonElement>('[data-run]').forEach((button) => {
      button.disabled = on;
    });
  };

  /**
   * 工作区一直可见 —— 空的时候显示的是占位元素，用户一眼能看到这一页会有什么。
   * 这个开关只负责收起占位块：真实内容出现时置 true。
   */
  const setHasContent = (hasContent: boolean) => {
    root.dataset.hasContent = hasContent ? 'true' : 'false';
  };

  /* ---------------------------------------------------------------- libraries */

  let pdfLibPromise: Promise<typeof import('pdf-lib')> | null = null;
  const loadPdfLib = () => (pdfLibPromise ??= import('pdf-lib'));

  let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;
  const loadPdfjs = () =>
    (pdfjsPromise ??= (async () => {
      const lib = await import('pdfjs-dist');
      lib.GlobalWorkerOptions.workerSrc = WORKER_URL;
      return lib;
    })());

  type PdfJsModule = Awaited<ReturnType<typeof loadPdfjs>>;
  type PdfJsDocument = Awaited<ReturnType<PdfJsModule['getDocument']>['promise']>;

  const openWithPdfjs = async (data: ArrayBuffer): Promise<PdfJsDocument> => {
    const pdfjs = await loadPdfjs();
    // 传一份副本：pdfjs 会把缓冲区转移给 worker，而 pdf-lib 之后还要用原始字节。
    return pdfjs.getDocument({
      data: data.slice(0),
      cMapUrl: CMAP_URL,
      cMapPacked: true,
      standardFontDataUrl: STANDARD_FONTS_URL
    }).promise;
  };

  /* ------------------------------------------------------------------- files */

  const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

  const readBytes = (file: File): Promise<ArrayBuffer> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error('read failed'));
      reader.readAsArrayBuffer(file);
    });

  const checkPdfFile = (file: File): string | null => {
    if (!isPdf(file)) return text(`${file.name} is not a PDF.`, `${file.name} 不是 PDF 文件。`);
    if (file.size > MAX_PDF_BYTES) {
      return text(
        `${file.name} is larger than ${formatBytes(MAX_PDF_BYTES)}.`,
        `${file.name} 超过 ${formatBytes(MAX_PDF_BYTES)} 上限。`
      );
    }
    return null;
  };

  const pageCountOf = async (bytes: ArrayBuffer): Promise<number> => {
    const { PDFDocument } = await loadPdfLib();
    const pdfLib = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    return pdfLib.getPageCount();
  };

  const renderThumb = async (pdfjsDoc: PdfJsDocument, pageNumber: number, longEdge = THUMB_LONG_EDGE) => {
    const page = await pdfjsDoc.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(longEdge / base.width, longEdge / base.height);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const context = canvas.getContext('2d');
    if (context) await page.render({ canvas, canvasContext: context, viewport }).promise;
    return canvas;
  };

  /** 逐份下载；中间让出一次事件循环，否则浏览器会把连续下载当弹窗拦掉。 */
  const downloadAll = async (files: Array<{ blob: Blob; name: string }>) => {
    for (const file of files) {
      downloadBlob(file.blob, file.name);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };

  /* ------------------------------------------------------------------ stamps */

  const isAscii = (value: string) => /^[\x20-\x7e]*$/.test(value);

  /**
   * 非拉丁文案先用 canvas 画成 3 倍图，再当图片贴进 PDF。
   * 3 倍是版面上的经验值：打印时看不出锯齿，体积又只有几 KB。
   */
  const textToPng = async (value: string, fontSize: number, colour: string) => {
    const scale = 3;
    const font = `${fontSize * scale}px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif`;
    const measure = document.createElement('canvas').getContext('2d');
    if (!measure) throw new Error('no 2d context');
    measure.font = font;
    const width = Math.max(1, Math.ceil(measure.measureText(value).width) + Math.ceil(fontSize * scale * 0.2));
    const height = Math.max(1, Math.ceil(fontSize * scale * 1.5));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d context');
    context.font = font;
    context.fillStyle = colour;
    context.textBaseline = 'middle';
    context.fillText(value, 0, height / 2);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('canvas toBlob failed');
    return { bytes: await blob.arrayBuffer(), width: width / scale, height: height / scale };
  };

  const fetchBytes = async (url: string) => (await fetch(url)).arrayBuffer();

  /**
   * pdf-lib 的 `save()` 返回 `Uint8Array`，而 TS 的 `BlobPart` 不收它，直接强转也会
   * 报「两种类型没有足够重叠」。复制成一块恰好等长的 ArrayBuffer 最直白，代价只是一次
   * 内存拷贝 —— 一份 PDF 而已。
   */
  const pdfBlob = (bytes: Uint8Array): Blob => {
    const exact = new Uint8Array(bytes.byteLength);
    exact.set(bytes);
    return new Blob([exact.buffer], { type: 'application/pdf' });
  };

  /* ------------------------------------------------------------- file intake */

  interface SingleState {
    file: File;
    bytes: ArrayBuffer;
    pages: number;
  }

  interface Handlers {
    /** 多文件模式（合并、图片转 PDF）自己收。 */
    addFiles?: (files: File[]) => Promise<void>;
    /** 单文件模式共用外壳。 */
    accept?: (files: File[]) => Promise<void>;
  }

  /** 单文件模式的共用外壳：校验、读字节、数页数，再交给 `onReady`。 */
  const singleFileMode = (onReady: (state: SingleState) => Promise<void> | void): Handlers => ({
    accept: async (files: File[]) => {
      const file = files[0];
      if (!file) return;
      const problem = checkPdfFile(file);
      if (problem) {
        setError(problem);
        return;
      }
      setError('');
      setBusy(true, text('Reading the PDF…', '正在读取 PDF…'));
      try {
        const bytes = await readBytes(file);
        const pages = await pageCountOf(bytes);
        await onReady({ file, bytes, pages });
      } catch (cause) {
        setError(text(`Could not open the file: ${message(cause)}`, `无法打开文件：${message(cause)}`));
      } finally {
        setBusy(false);
      }
    }
  });

  /* -------------------------------------------------------------------- modes */

  const modes: Record<string, () => Handlers> = {};

  /* merge -------------------------------------------------------------------- */

  interface MergeEntry {
    file: File;
    bytes: ArrayBuffer;
    pages: number;
  }

  modes['merge'] = (): Handlers => {
    const list = pick<HTMLOListElement>('[data-files]');
    const count = pick<HTMLElement>('[data-count]');
    const run = pick<HTMLButtonElement>('[data-run]');
    const outputName = pick<HTMLInputElement>('[data-output-name]');
    const clear = pick<HTMLButtonElement>('[data-clear]');
    let entries: MergeEntry[] = [];

    const sync = () => {
      const total = entries.reduce((sum, entry) => sum + entry.pages, 0);
      if (count) {
        count.textContent = entries.length === 0 ? '' : `(${entries.length} · ${total} ${text('pages', '页')})`;
      }
      if (run) run.disabled = entries.length < 2;
      if (clear) clear.disabled = entries.length === 0;
      if (!list) return;

      list.textContent = '';
      entries.forEach((entry, index) => {
        const item = document.createElement('li');
        item.className = 'pdf-file';
        item.dataset.index = String(index);

        const order = document.createElement('span');
        order.className = 'pdf-file-order';
        order.textContent = `#${index + 1}`;

        const info = document.createElement('div');
        info.className = 'pdf-file-info';
        const name = document.createElement('strong');
        name.textContent = entry.file.name;
        const meta = document.createElement('span');
        meta.textContent = `${entry.pages} ${text('pages', '页')} · ${formatBytes(entry.file.size)}`;
        info.append(name, meta);

        const actions = document.createElement('div');
        actions.className = 'pdf-file-actions';
        const make = (label: string, action: string, disabled: boolean, title: string) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'text-button';
          button.textContent = label;
          button.title = title;
          button.dataset.fileAction = action;
          button.disabled = disabled;
          return button;
        };
        actions.append(
          make('↑', 'up', index === 0, text('Move up', '上移')),
          make('↓', 'down', index === entries.length - 1, text('Move down', '下移')),
          make('✕', 'remove', false, text('Remove', '移除'))
        );

        item.append(order, info, actions);
        list.append(item);
      });
      setHasContent(entries.length > 0);
    };

    const addFiles = async (files: File[]) => {
      setError('');
      const accepted: File[] = [];
      for (const file of files) {
        const problem = checkPdfFile(file);
        if (problem) setError(problem);
        else accepted.push(file);
      }
      if (accepted.length === 0) return;

      const room = Math.max(0, MAX_FILES - entries.length);
      if (accepted.length > room) {
        setError(text(`Up to ${MAX_FILES} files — the rest were skipped.`, `最多 ${MAX_FILES} 个文件，超出部分已跳过。`));
      }

      setBusy(true, text('Reading files…', '正在读取文件…'));
      for (const file of accepted.slice(0, room)) {
        try {
          const bytes = await readBytes(file);
          entries.push({ file, bytes, pages: await pageCountOf(bytes) });
        } catch {
          setError(text(`Could not read ${file.name}.`, `无法读取 ${file.name}。`));
        }
      }
      setBusy(false);
      sync();
    };

    list?.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-file-action]');
      if (!button) return;
      const index = Number(button.closest<HTMLElement>('[data-index]')?.dataset.index ?? -1);
      if (index < 0) return;
      const action = button.dataset.fileAction;
      if (action === 'up') entries = moveItem(entries, index, index - 1);
      else if (action === 'down') entries = moveItem(entries, index, index + 1);
      else if (action === 'remove') entries = removeItem(entries, index);
      sync();
    });

    clear?.addEventListener('click', () => {
      entries = [];
      setError('');
      setHint('');
      sync();
    });

    run?.addEventListener('click', async () => {
      if (entries.length === 0) return;
      setError('');
      setBusy(true, text('Merging…', '正在合并…'));
      try {
        const { PDFDocument } = await loadPdfLib();
        const merged = await PDFDocument.create();
        for (const entry of entries) {
          const source = await PDFDocument.load(entry.bytes, { ignoreEncryption: true });
          const copied = await merged.copyPages(source, source.getPageIndices());
          copied.forEach((page) => merged.addPage(page));
        }
        const bytes = await merged.save();
        const name = outputName?.value.trim();
        downloadBlob(
          pdfBlob(bytes),
          name ? `${safeBaseName(name)}.pdf` : pdfFileName(entries[0].file.name, 'merged')
        );
        setHint(
          text(
            `Merged ${entries.length} files into ${merged.getPageCount()} pages.`,
            `已合并 ${entries.length} 个文件，共 ${merged.getPageCount()} 页。`
          )
        );
      } catch (cause) {
        setError(text(`Merge failed: ${message(cause)}`, `合并失败：${message(cause)}`));
      } finally {
        setBusy(false);
      }
    });

    sync();
    return { addFiles };
  };

  /* split -------------------------------------------------------------------- */

  modes['split'] = (): Handlers => {
    const summary = pick<HTMLElement>('[data-summary]');
    const modeSelect = pick<HTMLSelectElement>('[data-split-mode]');
    const rangesField = pick<HTMLElement>('[data-ranges-field]');
    const rangesInput = pick<HTMLInputElement>('[data-ranges]');
    const everyField = pick<HTMLElement>('[data-every-field]');
    const everyInput = pick<HTMLInputElement>('[data-every]');
    const plan = pick<HTMLUListElement>('[data-plan]');
    const run = pick<HTMLButtonElement>('[data-run]');
    const clear = pick<HTMLButtonElement>('[data-clear]');
    let state: SingleState | null = null;

    const currentMode = () => (modeSelect?.value ?? 'ranges') as SplitMode;

    const buildPlan = () =>
      state
        ? planSplit({
            mode: currentMode(),
            pageCount: state.pages,
            ranges: rangesInput?.value ?? '',
            every: Number(everyInput?.value ?? 2)
          })
        : { plans: [], issues: [] };

    const reportIssues = (issues: ReturnType<typeof planSplit>['issues']) => {
      if (issues.length === 0) {
        setError('');
        return;
      }
      const { code, token } = issues[0];
      const labels: Record<string, string> = {
        syntax: text(`“${token}” is not a page range.`, `“${token}” 不是有效的页码范围。`),
        'out-of-range': text(`“${token}” is outside this document.`, `“${token}” 超出了文档页数。`),
        reversed: text(`“${token}” was written backwards and has been flipped.`, `“${token}” 起止写反了，已自动对调。`),
        zero: text(`“${token}” contains page 0.`, `“${token}” 里出现了第 0 页。`)
      };
      setError(labels[code] ?? labels.syntax);
    };

    const sync = () => {
      const splitMode = currentMode();
      if (rangesField) rangesField.hidden = !(splitMode === 'ranges' || splitMode === 'extract');
      if (everyField) everyField.hidden = splitMode !== 'every';
      if (run) run.disabled = !state;
      if (clear) clear.disabled = !state;
      if (!state) {
        if (plan) plan.textContent = '';
        if (summary) summary.textContent = '';
        return;
      }

      const result = buildPlan();
      reportIssues(result.issues);

      if (plan) {
        plan.textContent = '';
        for (const item of result.plans.slice(0, 60)) {
          const entry = document.createElement('li');
          entry.className = 'pdf-plan-item';
          const name = document.createElement('span');
          name.className = 'pdf-plan-name';
          name.textContent = splitFileName(state.file.name, item, splitMode);
          const meta = document.createElement('span');
          meta.className = 'pdf-plan-meta';
          meta.textContent = `${item.pages.length} ${text('pages', '页')}`;
          entry.append(name, meta);
          plan.append(entry);
        }
        if (result.plans.length > 60) {
          const more = document.createElement('li');
          more.className = 'pdf-plan-item';
          more.textContent = text(`…and ${result.plans.length - 60} more`, `…还有 ${result.plans.length - 60} 份`);
          plan.append(more);
        }
      }

      if (summary) {
        summary.textContent = text(
          `${state.pages} pages → ${result.plans.length} files`,
          `${state.pages} 页 → ${result.plans.length} 个文件`
        );
      }
    };

    modeSelect?.addEventListener('change', sync);
    rangesInput?.addEventListener('input', sync);
    everyInput?.addEventListener('input', sync);

    clear?.addEventListener('click', () => {
      state = null;
      setError('');
      setHint('');
      setHasContent(false);
      sync();
    });

    run?.addEventListener('click', async () => {
      if (!state) return;
      const result = buildPlan();
      if (result.plans.length === 0) return;

      setBusy(true, text('Splitting…', '正在拆分…'));
      try {
        const { PDFDocument } = await loadPdfLib();
        const source = await PDFDocument.load(state.bytes, { ignoreEncryption: true });
        const files: Array<{ blob: Blob; name: string }> = [];
        for (const item of result.plans) {
          const target = await PDFDocument.create();
          const copied = await target.copyPages(
            source,
            item.pages.map((page) => page - 1)
          );
          copied.forEach((page) => target.addPage(page));
          const bytes = await target.save();
          files.push({
            blob: pdfBlob(bytes),
            name: splitFileName(state.file.name, item, currentMode())
          });
        }
        await downloadAll(files);
        setHint(text(`Wrote ${files.length} files.`, `已输出 ${files.length} 个文件。`));
      } catch (cause) {
        setError(text(`Split failed: ${message(cause)}`, `拆分失败：${message(cause)}`));
      } finally {
        setBusy(false);
      }
    });

    const shell = singleFileMode((ready) => {
      state = ready;
      setHasContent(true);
      sync();
    });

    sync();
    return shell;
  };

  /* organize ----------------------------------------------------------------- */

  modes['organize'] = (): Handlers => {
    const grid = pick<HTMLElement>('[data-grid]');
    const count = pick<HTMLElement>('[data-count]');
    const run = pick<HTMLButtonElement>('[data-run]');
    const clear = pick<HTMLButtonElement>('[data-clear]');
    let state: SingleState | null = null;
    let items: PageItem[] = [];
    let pdfjsDoc: PdfJsDocument | null = null;
    const thumbCache = new Map<number, HTMLCanvasElement>();

    const sync = () => {
      if (count) count.textContent = items.length === 0 ? '' : `(${items.length})`;
      if (run) run.disabled = items.length === 0;
      if (clear) clear.disabled = state === null;
      // 还没有页面时工具条按不动，免得点了一堆「全部左转」却毫无反应。
      root.querySelectorAll<HTMLButtonElement>('[data-rotate-all], [data-reset]').forEach((button) => {
        button.disabled = items.length === 0;
      });
    };

    const thumbFor = async (source: number): Promise<HTMLCanvasElement | null> => {
      if (!pdfjsDoc) return null;
      const cached = thumbCache.get(source);
      if (cached) return cached;
      const canvas = await renderThumb(pdfjsDoc, source);
      thumbCache.set(source, canvas);
      return canvas;
    };

    const paint = async () => {
      if (!grid) return;
      grid.textContent = '';
      for (const [index, item] of items.entries()) {
        const card = document.createElement('figure');
        card.className = 'pdf-page';
        card.dataset.index = String(index);

        const frame = document.createElement('div');
        frame.className = 'pdf-page-frame';
        const canvas = await thumbFor(item.source);
        if (canvas) {
          const preview = document.createElement('img');
          preview.src = canvas.toDataURL('image/png');
          preview.alt = text(`Page ${item.source}`, `第 ${item.source} 页`);
          preview.style.transform = `rotate(${normaliseRotation(item.rotation)}deg)`;
          frame.append(preview);
        }

        const caption = document.createElement('figcaption');
        caption.className = 'pdf-page-caption';
        const rotation = normaliseRotation(item.rotation);
        caption.textContent = rotation === 0 ? `#${index + 1}` : `#${index + 1} · ${rotation}°`;

        const actions = document.createElement('div');
        actions.className = 'pdf-page-actions';
        const make = (label: string, action: string, title: string) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'text-button';
          button.textContent = label;
          button.title = title;
          button.dataset.pageAction = action;
          return button;
        };
        actions.append(
          make('↺', 'rotate-left', text('Rotate left', '左转 90°')),
          make('↻', 'rotate-right', text('Rotate right', '右转 90°')),
          make('⧉', 'duplicate', text('Duplicate', '复制一份')),
          make('✕', 'delete', text('Delete', '删除'))
        );

        card.append(frame, caption, actions);
        grid.append(card);
      }
      sync();
    };

    grid?.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-page-action]');
      if (!button) return;
      const index = Number(button.closest<HTMLElement>('[data-index]')?.dataset.index ?? -1);
      if (index < 0) return;
      const action = button.dataset.pageAction;
      if (action === 'rotate-left') items = rotateItem(items, index, -90);
      else if (action === 'rotate-right') items = rotateItem(items, index, 90);
      else if (action === 'duplicate') items = duplicateItem(items, index);
      else if (action === 'delete') items = removeItem(items, index);
      void paint();
    });

    root.querySelectorAll<HTMLButtonElement>('[data-rotate-all]').forEach((button) => {
      button.addEventListener('click', () => {
        items = rotateAll(items, button.dataset.rotateAll === 'left' ? -90 : 90);
        void paint();
      });
    });

    pick<HTMLButtonElement>('[data-reset]')?.addEventListener('click', () => {
      items = pageItems(state?.pages ?? 0);
      void paint();
    });

    clear?.addEventListener('click', () => {
      state = null;
      items = [];
      pdfjsDoc = null;
      thumbCache.clear();
      setError('');
      setHint('');
      setHasContent(false);
      sync();
    });

    run?.addEventListener('click', async () => {
      if (!state || items.length === 0) return;
      setBusy(true, text('Saving…', '正在保存…'));
      try {
        const { PDFDocument, degrees } = await loadPdfLib();
        const source = await PDFDocument.load(state.bytes, { ignoreEncryption: true });
        const target = await PDFDocument.create();
        for (const item of items) {
          const [page] = await target.copyPages(source, [item.source - 1]);
          // 附加旋转要叠在页面原有的旋转上，直接覆盖会把横向页掰正。
          page.setRotation(degrees(normaliseRotation(normaliseRotation(page.getRotation().angle) + item.rotation)));
          target.addPage(page);
        }
        const bytes = await target.save();
        downloadBlob(pdfBlob(bytes), pdfFileName(state.file.name, 'organized'));
        setHint(text(`Saved ${items.length} pages.`, `已保存 ${items.length} 页。`));
      } catch (cause) {
        setError(text(`Save failed: ${message(cause)}`, `保存失败：${message(cause)}`));
      } finally {
        setBusy(false);
      }
    });

    const shell = singleFileMode(async (ready) => {
      state = ready;
      items = pageItems(ready.pages);
      thumbCache.clear();
      pdfjsDoc = await openWithPdfjs(ready.bytes);
      setHasContent(true);
      await paint();
    });

    sync();
    return shell;
  };

  /* page numbers ------------------------------------------------------------- */

  modes['page-number'] = (): Handlers => {
    const run = pick<HTMLButtonElement>('[data-run]');
    const anchorSelect = pick<HTMLSelectElement>('[data-anchor]');
    const formatSelect = pick<HTMLSelectElement>('[data-format]');
    const scopeSelect = pick<HTMLSelectElement>('[data-scope]');
    const startInput = pick<HTMLInputElement>('[data-start]');
    const sizeInput = pick<HTMLInputElement>('[data-size]');
    const marginInput = pick<HTMLInputElement>('[data-margin]');
    const colourInput = pick<HTMLInputElement>('[data-colour]');
    const preview = pick<HTMLElement>('[data-preview]');
    let state: SingleState | null = null;

    const sync = () => {
      if (run) run.disabled = !state;
      if (!state || !preview) return;
      const total = state.pages;
      const start = Math.max(1, Math.floor(Number(startInput?.value ?? PAGE_NUMBER_START.default) || 1));
      const scope = (scopeSelect?.value ?? 'all') as NumberScope;
      const pages = pagesInScope(scope, total);
      const first = pages[0] ?? 1;
      const label = formatPageNumber((formatSelect?.value ?? 'plain') as PageNumberFormatId, start, total + start - 1, zh ? 'zh' : 'en');
      preview.textContent = text(
        `${pages.length} of ${total} pages get a number; the first label is “${label}”, on page ${first}.`,
        `共 ${total} 页，其中 ${pages.length} 页会加页码；第一个编号是「${label}」，落在第 ${first} 页。`
      );
    };

    for (const field of [anchorSelect, formatSelect, scopeSelect, startInput, sizeInput, marginInput, colourInput]) {
      // select 在真实浏览器里 input / change 都会发，但两种都监听才不依赖这一点。
      field?.addEventListener('input', sync);
      field?.addEventListener('change', sync);
    }

    run?.addEventListener('click', async () => {
      if (!state) return;
      const documentState = state;
      setBusy(true, text('Stamping page numbers…', '正在添加页码…'));
      try {
        const { PDFDocument, StandardFonts, rgb } = await loadPdfLib();
        const pdfLib = await PDFDocument.load(documentState.bytes, { ignoreEncryption: true });
        const size = Math.max(PAGE_NUMBER_SIZE.min, Math.min(PAGE_NUMBER_SIZE.max, Number(sizeInput?.value ?? PAGE_NUMBER_SIZE.default)));
        const margin = Math.max(
          PAGE_NUMBER_MARGIN.min,
          Math.min(PAGE_NUMBER_MARGIN.max, Number(marginInput?.value ?? PAGE_NUMBER_MARGIN.default))
        );
        const anchor = (anchorSelect?.value ?? 'bottom-center') as Anchor;
        const format = (formatSelect?.value ?? 'plain') as PageNumberFormatId;
        const scope = (scopeSelect?.value ?? 'all') as NumberScope;
        const start = Math.max(1, Math.floor(Number(startInput?.value ?? PAGE_NUMBER_START.default) || 1));
        const colour = colourInput?.value ?? '#333333';
        const { r, g, b } = hexToRgb01(colour);
        const total = pdfLib.getPageCount();
        const targets = new Set(pagesInScope(scope, total));

        // 纯 ASCII 走矢量 Helvetica；中文页码没有可用的矢量字体，改用位图。
        let font: Awaited<ReturnType<typeof pdfLib.embedFont>> | null = null;
        const bitmaps = new Map<string, { bytes: ArrayBuffer; width: number; height: number }>();

        for (const pageNumber of allPages(total)) {
          if (!targets.has(pageNumber)) continue;
          const page = pdfLib.getPage(pageNumber - 1);
          const { width, height } = page.getSize();
          const label = formatPageNumber(format, pageNumber + start - 1, total + start - 1, zh ? 'zh' : 'en');

          if (isAscii(label)) {
            font ??= await pdfLib.embedFont(StandardFonts.Helvetica);
            const boxWidth = font.widthOfTextAtSize(label, size);
            const boxHeight = font.heightAtSize(size);
            const point = anchorPoint(anchor, width, height, margin, boxWidth, boxHeight);
            page.drawText(label, { x: point.x, y: point.y, size, font, color: rgb(r, g, b) });
            continue;
          }

          let bitmap = bitmaps.get(label);
          if (!bitmap) {
            bitmap = await textToPng(label, size, colour);
            bitmaps.set(label, bitmap);
          }
          const image = await pdfLib.embedPng(bitmap.bytes);
          const point = anchorPoint(anchor, width, height, margin, bitmap.width, bitmap.height);
          page.drawImage(image, { x: point.x, y: point.y, width: bitmap.width, height: bitmap.height });
        }

        const bytes = await pdfLib.save();
        downloadBlob(pdfBlob(bytes), pdfFileName(documentState.file.name, 'numbered'));
        setHint(text(`Numbered ${targets.size} pages.`, `已为 ${targets.size} 页添加页码。`));
      } catch (cause) {
        setError(text(`Failed: ${message(cause)}`, `失败：${message(cause)}`));
      } finally {
        setBusy(false);
      }
    });

    const shell = singleFileMode((ready) => {
      state = ready;
      if (startInput) startInput.value = String(PAGE_NUMBER_START.default);
      if (sizeInput) sizeInput.value = String(PAGE_NUMBER_SIZE.default);
      if (marginInput) marginInput.value = String(PAGE_NUMBER_MARGIN.default);
      setHasContent(true);
      sync();
    });

    sync();
    return shell;
  };

  /* watermark ---------------------------------------------------------------- */

  modes['watermark'] = (): Handlers => {
    const run = pick<HTMLButtonElement>('[data-run]');
    const kindSelect = pick<HTMLSelectElement>('[data-kind]');
    const textField = pick<HTMLElement>('[data-text-field]');
    const textInput = pick<HTMLInputElement>('[data-text]');
    const imageField = pick<HTMLElement>('[data-image-field]');
    const imageInput = pick<HTMLInputElement>('[data-image]');
    const opacityInput = pick<HTMLInputElement>('[data-opacity]');
    const opacityOutput = pick<HTMLOutputElement>('[data-opacity-out]');
    const rotationInput = pick<HTMLInputElement>('[data-rotation]');
    const rotationOutput = pick<HTMLOutputElement>('[data-rotation-out]');
    const sizeInput = pick<HTMLInputElement>('[data-size]');
    const colourInput = pick<HTMLInputElement>('[data-colour]');
    const layoutSelect = pick<HTMLSelectElement>('[data-layout]');
    const anchorSelect = pick<HTMLSelectElement>('[data-anchor]');
    const anchorField = pick<HTMLElement>('[data-anchor-field]');
    const gapXInput = pick<HTMLInputElement>('[data-gap-x]');
    const gapYInput = pick<HTMLInputElement>('[data-gap-y]');
    const gapFields = Array.from(root.querySelectorAll<HTMLElement>('[data-gap-field]'));
    const preview = pick<HTMLElement>('[data-preview]');
    let state: SingleState | null = null;
    let watermarkImage: LoadedImage | null = null;

    const sync = () => {
      const kind = kindSelect?.value ?? 'text';
      if (textField) textField.hidden = kind !== 'text';
      if (imageField) imageField.hidden = kind !== 'image';
      const tiled = (layoutSelect?.value ?? 'single') === 'tile';
      gapFields.forEach((field) => { field.hidden = !tiled; });
      if (anchorField) anchorField.hidden = tiled;
      if (opacityOutput) opacityOutput.textContent = clampOpacity(Number(opacityInput?.value ?? WATERMARK.opacity.default)).toFixed(2);
      if (rotationOutput) rotationOutput.textContent = `${rotationInput?.value ?? WATERMARK.rotation.default}°`;
      if (run) run.disabled = !state || (kind === 'image' && watermarkImage === null);
      if (preview && state) {
        preview.textContent = tiled
          ? text(`Tiled across all ${state.pages} pages.`, `平铺到全部 ${state.pages} 页。`)
          : text(`One stamp per page, ${state.pages} pages.`, `每页一个水印，共 ${state.pages} 页。`);
      }
    };

    for (const field of [kindSelect, layoutSelect, anchorSelect, opacityInput, rotationInput, sizeInput, colourInput, gapXInput, gapYInput]) {
      field?.addEventListener('input', sync);
      field?.addEventListener('change', sync);
    }

    imageInput?.addEventListener('change', async () => {
      const file = imageInput.files?.[0];
      imageInput.value = '';
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        setError(text('That file is not an image.', '这个文件不是图片。'));
        return;
      }
      try {
        watermarkImage = await loadImageFile(file);
        setError('');
        sync();
      } catch {
        setError(text(`Could not read ${file.name}.`, `无法读取 ${file.name}。`));
      }
    });

    run?.addEventListener('click', async () => {
      if (!state) return;
      const documentState = state;
      const kind = kindSelect?.value ?? 'text';
      setBusy(true, text('Stamping the watermark…', '正在添加水印…'));
      try {
        const { PDFDocument, StandardFonts, degrees, rgb } = await loadPdfLib();
        const pdfLib = await PDFDocument.load(documentState.bytes, { ignoreEncryption: true });
        const opacity = clampOpacity(Number(opacityInput?.value ?? WATERMARK.opacity.default));
        const angle = Number(rotationInput?.value ?? WATERMARK.rotation.default);
        const size = Math.max(WATERMARK.size.min, Math.min(WATERMARK.size.max, Number(sizeInput?.value ?? WATERMARK.size.default)));
        const layout = (layoutSelect?.value ?? 'single') as WatermarkLayout;
        const anchor = (anchorSelect?.value ?? 'middle-center') as Anchor;
        const colour = colourInput?.value ?? WATERMARK.colour.default;
        const { r, g, b } = hexToRgb01(colour);

        // 水印素材只准备一次，之后在所有页面上复用同一份嵌入对象。
        let stampWidth = 0;
        let stampHeight = 0;
        let vectorFont: Awaited<ReturnType<typeof pdfLib.embedFont>> | null = null;
        let label = '';
        // 位图也只嵌入一次：pdf-lib 不会自己对相同图片去重，逐页 embed 会让文件成倍变大。
        let bitmap: Awaited<ReturnType<typeof pdfLib.embedPng>> | null = null;
        let embeddedImage: Awaited<ReturnType<typeof pdfLib.embedPng>> | null = null;

        if (kind === 'image') {
          if (!watermarkImage) return;
          const target = Math.max(24, Math.min(1200, size * 6));
          const ratio = Math.min(target / watermarkImage.width, target / watermarkImage.height);
          stampWidth = watermarkImage.width * ratio;
          stampHeight = watermarkImage.height * ratio;
          const bytes = await fetchBytes(watermarkImage.dataUrl);
          embeddedImage = watermarkImage.dataUrl.startsWith('data:image/png')
            ? await pdfLib.embedPng(bytes)
            : await pdfLib.embedJpg(bytes);
        } else {
          label = (textInput?.value ?? '').trim() || WATERMARK.text[zh ? 'zh' : 'en'];
          if (isAscii(label)) {
            vectorFont = await pdfLib.embedFont(StandardFonts.HelveticaBold);
            stampWidth = vectorFont.widthOfTextAtSize(label, size);
            stampHeight = vectorFont.heightAtSize(size);
          } else {
            const rendered = await textToPng(label, size, colour);
            bitmap = await pdfLib.embedPng(rendered.bytes);
            stampWidth = rendered.width;
            stampHeight = rendered.height;
          }
        }

        const drawAt = async (page: ReturnType<PdfLibDocument['getPage']>, x: number, y: number) => {
          const origin = centredOrigin({ x, y, width: stampWidth, height: stampHeight }, angle);
          if (embeddedImage) {
            page.drawImage(embeddedImage, {
              x: origin.x,
              y: origin.y,
              width: stampWidth,
              height: stampHeight,
              rotate: degrees(angle),
              opacity
            });
            return;
          }
          if (vectorFont) {
            page.drawText(label, {
              x: origin.x,
              y: origin.y,
              size,
              font: vectorFont,
              color: rgb(r, g, b),
              rotate: degrees(angle),
              opacity
            });
            return;
          }
          if (bitmap) {
            page.drawImage(bitmap, {
              x: origin.x,
              y: origin.y,
              width: stampWidth,
              height: stampHeight,
              rotate: degrees(angle),
              opacity
            });
          }
        };

        for (const pageNumber of allPages(pdfLib.getPageCount())) {
          const page = pdfLib.getPage(pageNumber - 1);
          const { width, height } = page.getSize();
          if (layout === 'tile') {
            const gapX = Number(gapXInput?.value ?? WATERMARK.gapX.default);
            const gapY = Number(gapYInput?.value ?? WATERMARK.gapY.default);
            for (const point of tileOrigins(width, height, stampWidth, stampHeight, gapX, gapY)) {
              await drawAt(page, point.x, point.y);
            }
            continue;
          }
          const point = anchorPoint(anchor, width, height, 0, stampWidth, stampHeight);
          await drawAt(page, point.x, point.y);
        }

        const bytes = await pdfLib.save();
        downloadBlob(pdfBlob(bytes), pdfFileName(documentState.file.name, 'watermarked'));
        setHint(text('Watermark applied.', '水印已添加。'));
      } catch (cause) {
        setError(text(`Failed: ${message(cause)}`, `失败：${message(cause)}`));
      } finally {
        setBusy(false);
      }
    });

    const shell = singleFileMode((ready) => {
      state = ready;
      setHasContent(true);
      sync();
    });

    sync();
    return shell;
  };

  /* images to PDF ------------------------------------------------------------ */

  modes['from-images'] = (): Handlers => {
    const list = pick<HTMLOListElement>('[data-files]');
    const run = pick<HTMLButtonElement>('[data-run]');
    const clear = pick<HTMLButtonElement>('[data-clear]');
    const sizeSelect = pick<HTMLSelectElement>('[data-size]');
    const orientationSelect = pick<HTMLSelectElement>('[data-orientation]');
    const marginInput = pick<HTMLInputElement>('[data-margin]');
    const fitSelect = pick<HTMLSelectElement>('[data-fit]');
    const outputName = pick<HTMLInputElement>('[data-output-name]');
    const summary = pick<HTMLElement>('[data-summary]');
    let images: LoadedImage[] = [];

    const sync = () => {
      if (list) {
        list.textContent = '';
        images.forEach((entry, index) => {
          const item = document.createElement('li');
          item.className = 'pdf-file';
          item.dataset.index = String(index);

          const thumb = document.createElement('img');
          thumb.src = entry.dataUrl;
          thumb.alt = entry.name;
          thumb.className = 'pdf-file-thumb';

          const info = document.createElement('div');
          info.className = 'pdf-file-info';
          const name = document.createElement('strong');
          name.textContent = entry.name;
          const meta = document.createElement('span');
          meta.textContent = `${entry.width} × ${entry.height} · ${formatBytes(entry.size)}`;
          info.append(name, meta);

          const actions = document.createElement('div');
          actions.className = 'pdf-file-actions';
          const make = (label: string, action: string, disabled: boolean) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'text-button';
            button.textContent = label;
            button.dataset.imageAction = action;
            button.disabled = disabled;
            return button;
          };
          actions.append(make('↑', 'up', index === 0), make('↓', 'down', index === images.length - 1), make('✕', 'remove', false));

          item.append(thumb, info, actions);
          list.append(item);
        });
      }

      if (summary) {
        const first = images[0];
        const box = first
          ? resolvePageBox({
              presetId: sizeSelect?.value ?? 'a4',
              orientation: (orientationSelect?.value ?? 'auto') as PageOrientation,
              imageWidthPx: first.width,
              imageHeightPx: first.height
            })
          : null;
        summary.textContent =
          images.length === 0 || !box
            ? ''
            : text(
                `${images.length} images · ${Math.round(box.width)} × ${Math.round(box.height)} pt pages`,
                `${images.length} 张图片 · 每页 ${Math.round(box.width)} × ${Math.round(box.height)} pt`
              );
      }
      if (run) run.disabled = images.length === 0;
      if (clear) clear.disabled = images.length === 0;
      setHasContent(images.length > 0);
    };

    const addFiles = async (incoming: File[]) => {
      setError('');
      const accepted = incoming.filter((file) => file.type.startsWith('image/'));
      if (accepted.length === 0) {
        setError(text('Those files are not images.', '这些文件不是图片。'));
        return;
      }
      const room = Math.max(0, MAX_IMAGES - images.length);
      if (accepted.length > room) {
        setError(text(`Up to ${MAX_IMAGES} images — the rest were skipped.`, `最多 ${MAX_IMAGES} 张图片，超出部分已跳过。`));
      }
      setBusy(true, text('Reading images…', '正在读取图片…'));
      for (const file of accepted.slice(0, room)) {
        try {
          images.push(await loadImageFile(file));
        } catch {
          setError(text(`Could not read ${file.name}.`, `无法读取 ${file.name}。`));
        }
      }
      setBusy(false);
      sync();
    };

    list?.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-image-action]');
      if (!button) return;
      const index = Number(button.closest<HTMLElement>('[data-index]')?.dataset.index ?? -1);
      if (index < 0) return;
      const action = button.dataset.imageAction;
      if (action === 'up') images = moveItem(images, index, index - 1);
      else if (action === 'down') images = moveItem(images, index, index + 1);
      else if (action === 'remove') images = removeItem(images, index);
      sync();
    });

    for (const field of [sizeSelect, orientationSelect, marginInput, fitSelect]) {
      field?.addEventListener('input', sync);
      field?.addEventListener('change', sync);
    }

    clear?.addEventListener('click', () => {
      images = [];
      setError('');
      setHint('');
      sync();
    });

    run?.addEventListener('click', async () => {
      if (images.length === 0) return;
      setBusy(true, text('Building the PDF…', '正在生成 PDF…'));
      try {
        const { PDFDocument } = await loadPdfLib();
        const pdfLib = await PDFDocument.create();
        const preset = sizeSelect?.value ?? 'a4';
        const orientation = (orientationSelect?.value ?? 'auto') as PageOrientation;
        const marginPt = mmToPt(Number(marginInput?.value ?? 10));
        const fit = (fitSelect?.value ?? 'contain') as 'contain' | 'cover';

        for (const entry of images) {
          const box = resolvePageBox({
            presetId: preset,
            orientation,
            imageWidthPx: entry.width,
            imageHeightPx: entry.height
          });
          const page = pdfLib.addPage([box.width, box.height]);
          // cover 会画到页面之外，查看器本来就会按页面尺寸裁掉，不需要动 CropBox。
          const rect = fitImageOnPage({
            imageWidthPx: entry.width,
            imageHeightPx: entry.height,
            pageWidth: box.width,
            pageHeight: box.height,
            marginPt,
            mode: fit
          });
          const bytes = await fetchBytes(entry.dataUrl);
          const embedded = entry.type === 'image/png' ? await pdfLib.embedPng(bytes) : await pdfLib.embedJpg(bytes);
          page.drawImage(embedded, { x: rect.x, y: rect.y, width: rect.width, height: rect.height });
        }

        const bytes = await pdfLib.save();
        const name = outputName?.value.trim();
        downloadBlob(
          pdfBlob(bytes),
          name ? `${safeBaseName(name)}.pdf` : `images-${images.length}.pdf`
        );
        setHint(text(`Wrote ${images.length} pages.`, `已输出 ${images.length} 页。`));
      } catch (cause) {
        setError(text(`Failed: ${message(cause)}`, `失败：${message(cause)}`));
      } finally {
        setBusy(false);
      }
    });

    sync();
    return { addFiles };
  };

  /* PDF to images ------------------------------------------------------------ */

  modes['to-images'] = (): Handlers => {
    const run = pick<HTMLButtonElement>('[data-run]');
    const formatSelect = pick<HTMLSelectElement>('[data-format]');
    const dpiInput = pick<HTMLInputElement>('[data-dpi]');
    const rangesInput = pick<HTMLInputElement>('[data-ranges]');
    const qualityInput = pick<HTMLInputElement>('[data-quality]');
    const qualityField = pick<HTMLElement>('[data-quality-field]');
    const grid = pick<HTMLElement>('[data-grid]');
    const summary = pick<HTMLElement>('[data-summary]');
    const downloadAllButton = pick<HTMLButtonElement>('[data-download-all]');
    let state: SingleState | null = null;
    let rendered: Array<{ blob: Blob; name: string; url: string }> = [];

    const sync = () => {
      if (qualityField) qualityField.hidden = (formatSelect?.value ?? 'png') !== 'jpeg';
      if (run) run.disabled = !state;
      if (downloadAllButton) downloadAllButton.disabled = rendered.length === 0;
      if (summary && state) {
        const parsed = parsePageRanges(rangesInput?.value ?? '', state.pages);
        summary.textContent = text(
          `${state.pages} pages · rendering ${parsed.pages.length} at ${dpiInput?.value ?? PDF_DPI.default} dpi`,
          `共 ${state.pages} 页 · 将渲染 ${parsed.pages.length} 页，${dpiInput?.value ?? PDF_DPI.default} dpi`
        );
      }
    };

    for (const field of [formatSelect, dpiInput, rangesInput, qualityInput]) {
      field?.addEventListener('input', sync);
      field?.addEventListener('change', sync);
    }

    run?.addEventListener('click', async () => {
      if (!state) return;
      const documentState = state;
      const format = formatSelect?.value ?? 'png';
      const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
      const extension = format === 'jpeg' ? 'jpg' : 'png';
      const scale = dpiToScale(Number(dpiInput?.value ?? PDF_DPI.default));
      const parsed = parsePageRanges(rangesInput?.value ?? '', documentState.pages);

      setBusy(true, text('Rendering…', '正在渲染…'));
      try {
        const pdfjsDoc = await openWithPdfjs(documentState.bytes);
        rendered.forEach((item) => URL.revokeObjectURL(item.url));
        rendered = [];
        if (grid) grid.textContent = '';

        for (const [position, pageNumber] of parsed.pages.entries()) {
          if (busyText) {
            busyText.textContent = text(
              `Rendering page ${pageNumber} (${position + 1} of ${parsed.pages.length})…`,
              `正在渲染第 ${pageNumber} 页（${position + 1}/${parsed.pages.length}）`
            );
          }
          const page = await pdfjsDoc.getPage(pageNumber);
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const context = canvas.getContext('2d');
          if (!context) continue;
          if (mime === 'image/jpeg') {
            // JPEG 没有透明通道，先铺白底，否则透明区域会变成黑块。
            context.fillStyle = '#ffffff';
            context.fillRect(0, 0, canvas.width, canvas.height);
          }
          await page.render({ canvas, canvasContext: context, viewport }).promise;

          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, mime, mime === 'image/jpeg' ? Math.max(0.3, Math.min(1, Number(qualityInput?.value ?? 0.92))) : undefined)
          );
          if (!blob) continue;

          const name = `${safeBaseName(documentState.file.name)}-p${pageNumber}.${extension}`;
          const url = URL.createObjectURL(blob);
          rendered.push({ blob, name, url });

          if (grid) {
            const card = document.createElement('figure');
            card.className = 'pdf-page';
            const image = document.createElement('img');
            image.src = url;
            image.alt = name;
            image.className = 'pdf-page-image';
            const caption = document.createElement('figcaption');
            caption.className = 'pdf-page-caption';
            caption.textContent = `${pageNumber} · ${canvas.width} × ${canvas.height} · ${formatBytes(blob.size)}`;
            const link = document.createElement('a');
            link.className = 'text-button';
            link.href = url;
            link.download = name;
            link.textContent = text('Download', '下载');
            card.append(image, caption, link);
            grid.append(card);
          }
        }

        setHint(text(`Rendered ${rendered.length} pages.`, `已渲染 ${rendered.length} 页。`));
        setHasContent(rendered.length > 0);
        sync();
      } catch (cause) {
        setError(text(`Render failed: ${message(cause)}`, `渲染失败：${message(cause)}`));
      } finally {
        setBusy(false);
      }
    });

    downloadAllButton?.addEventListener('click', () => void downloadAll(rendered.map(({ blob, name }) => ({ blob, name }))));

    const shell = singleFileMode((ready) => {
      state = ready;
      // 这里故意不收起占位网格：文件选好了但还没渲染，格子里应该继续显示「第 N 页」的示意。
      setHasContent(rendered.length > 0);
      sync();
    });

    sync();
    return shell;
  };

  /* extract text ------------------------------------------------------------- */

  modes['extract-text'] = (): Handlers => {
    const run = pick<HTMLButtonElement>('[data-run]');
    const formatSelect = pick<HTMLSelectElement>('[data-format]');
    const rangesInput = pick<HTMLInputElement>('[data-ranges]');
    const output = pick<HTMLTextAreaElement>('[data-output]');
    const summary = pick<HTMLElement>('[data-summary]');
    const copy = pick<HTMLButtonElement>('[data-copy]');
    const save = pick<HTMLButtonElement>('[data-save]');
    const includeHeaders = pick<HTMLInputElement>('[data-headers]');
    let state: SingleState | null = null;

    const sync = () => {
      if (run) run.disabled = !state;
      if (summary && state) {
        const parsed = parsePageRanges(rangesInput?.value ?? '', state.pages);
        summary.textContent = text(
          `${state.pages} pages · extracting ${parsed.pages.length}`,
          `共 ${state.pages} 页 · 将抽取 ${parsed.pages.length} 页`
        );
      }
    };

    for (const field of [formatSelect, rangesInput, includeHeaders]) {
      field?.addEventListener('input', sync);
      field?.addEventListener('change', sync);
    }

    run?.addEventListener('click', async () => {
      if (!state) return;
      const documentState = state;
      const asMarkdown = (formatSelect?.value ?? 'text') === 'markdown';
      const parsed = parsePageRanges(rangesInput?.value ?? '', documentState.pages);
      setBusy(true, text('Extracting text…', '正在提取文字…'));
      try {
        const pdfjsDoc = await openWithPdfjs(documentState.bytes);
        const chunks: string[] = [];

        for (const [position, pageNumber] of parsed.pages.entries()) {
          if (busyText) {
            busyText.textContent = text(
              `Reading page ${pageNumber} (${position + 1} of ${parsed.pages.length})…`,
              `正在读取第 ${pageNumber} 页（${position + 1}/${parsed.pages.length}）`
            );
          }
          const page = await pdfjsDoc.getPage(pageNumber);
          const content = await page.getTextContent();
          // pdfjs 的 item 是 TextItem | TextMarkedContent 的联合，标记项没有 str。
          // 用显式断言而不是类型谓词：谓词里写 `typeof item` 会自指，把参数推成 any。
          const raw = content.items as Array<{ str?: string; transform?: number[]; width?: number }>;
          const items = raw
            .filter((item) => typeof item.str === 'string' && Array.isArray(item.transform))
            .map((item) => {
              const transform = item.transform ?? [1, 0, 0, 1, 0, 0];
              return {
                text: item.str ?? '',
                x: transform[4] ?? 0,
                y: transform[5] ?? 0,
                width: item.width ?? 0,
                // pdfjs 给的是变换矩阵，字号落在 [3] 上；斜体等情形要按向量长度取。
                fontSize: Math.hypot(transform[2] ?? 0, transform[3] ?? 0) || 12
              };
            });

          const lines: PdfTextLine[] = groupTextLines(items);
          const body = asMarkdown ? linesToMarkdown(lines) : linesToPlainText(lines);
          if (body.trim() === '') continue;

          if (!includeHeaders?.checked) {
            chunks.push(body);
            continue;
          }
          chunks.push(asMarkdown ? `<!-- ${zh ? `第 ${pageNumber} 页` : `page ${pageNumber}`} -->\n\n${body}` : `===== ${zh ? `第 ${pageNumber} 页` : `page ${pageNumber}`} =====\n${body}`);
        }

        const result = chunks.join('\n\n').trim();
        if (output) output.value = result;
        setHasContent(result !== '');
        setHint(
          result === ''
            ? text(
                'No text layer found — this looks like a scanned PDF.',
                '没有找到文字层，这大概是扫描件。'
              )
            : text(`Extracted ${result.length} characters.`, `已提取 ${result.length} 个字符。`)
        );
        sync();
      } catch (cause) {
        setError(text(`Extraction failed: ${message(cause)}`, `提取失败：${message(cause)}`));
      } finally {
        setBusy(false);
      }
    });

    copy?.addEventListener('click', async () => {
      if (!output) return;
      try {
        await navigator.clipboard.writeText(output.value);
        setHint(text('Copied.', '已复制。'));
      } catch {
        output.select();
        setHint(text('Press Ctrl/Cmd + C to copy.', '请按 Ctrl/Cmd + C 复制。'));
      }
    });

    save?.addEventListener('click', () => {
      if (!output || !state) return;
      const asMarkdown = (formatSelect?.value ?? 'text') === 'markdown';
      downloadBlob(
        new Blob([output.value], { type: 'text/plain;charset=utf-8' }),
        `${safeBaseName(state.file.name)}.${asMarkdown ? 'md' : 'txt'}`
      );
    });

    const shell = singleFileMode((ready) => {
      state = ready;
      setHasContent(true);
      sync();
    });

    sync();
    return shell;
  };

  /* info --------------------------------------------------------------------- */

  modes['info'] = (): Handlers => {
    const table = pick<HTMLElement>('[data-info]');

    const row = (host: HTMLElement, label: string, value: string) => {
      const wrap = document.createElement('div');
      wrap.className = 'pdf-info-row';
      const key = document.createElement('span');
      key.className = 'pdf-info-key';
      key.textContent = label;
      const val = document.createElement('span');
      val.className = 'pdf-info-value';
      val.textContent = value;
      wrap.append(key, val);
      host.append(wrap);
    };

    return singleFileMode(async (ready) => {
      if (!table) return;
      table.textContent = '';

      const { PDFDocument } = await loadPdfLib();
      let encrypted = false;
      let pdfLib: PdfLibDocument;
      try {
        pdfLib = await PDFDocument.load(ready.bytes, { updateMetadata: false });
      } catch {
        // 加密文档在没忽略限制时会抛错，能忽略打开说明只是「有保护」而非损坏。
        encrypted = true;
        pdfLib = await PDFDocument.load(ready.bytes, { ignoreEncryption: true, updateMetadata: false });
      }

      const summary = summarisePages(
        pdfLib.getPages().map((page) => {
          const { width, height } = page.getSize();
          return { width, height, rotation: page.getRotation().angle };
        })
      );

      row(table, text('File', '文件'), ready.file.name);
      row(table, text('Size', '大小'), formatBytes(ready.file.size));
      row(table, text('Pages', '页数'), String(summary.count));
      row(
        table,
        text('Encrypted', '加密'),
        encrypted ? text('Yes — opened with the restriction ignored', '是（已忽略限制打开）') : text('No', '否')
      );
      row(
        table,
        text('Page sizes', '页面尺寸'),
        summary.sizes.map((size) => `${size.label} pt${size.name ? ` (${size.name})` : ''} × ${size.count}`).join('；')
      );
      row(
        table,
        text('Orientation', '方向'),
        summary.orientations
          .map((entry) => `${zh ? { portrait: '纵向', landscape: '横向', square: '方形' }[entry.id] : entry.id} × ${entry.count}`)
          .join('；')
      );
      if (summary.hasRotation) {
        row(table, text('Rotation', '旋转'), text('Some pages carry a rotation.', '部分页面带有旋转角。'));
      }

      const meta: Array<[string, string | undefined]> = [
        [text('Title', '标题'), pdfLib.getTitle()],
        [text('Author', '作者'), pdfLib.getAuthor()],
        [text('Subject', '主题'), pdfLib.getSubject()],
        [text('Keywords', '关键词'), pdfLib.getKeywords()],
        [text('Creator', '创建程序'), pdfLib.getCreator()],
        [text('Producer', '生成程序'), pdfLib.getProducer()]
      ];
      for (const [label, value] of meta) if (value) row(table, label, value);

      const created = pdfLib.getCreationDate();
      const modified = pdfLib.getModificationDate();
      if (created) row(table, text('Created', '创建时间'), created.toISOString());
      if (modified) row(table, text('Modified', '修改时间'), modified.toISOString());

      setHint(text('Read entirely in the browser.', '全部在浏览器内读取。'));
      // 行都写完了再收起占位行，否则读元数据的那一小段时间里会是一片空白。
      setHasContent(true);
    });
  };

  /* -------------------------------------------------------------------- wiring */

  const handlers: Handlers = modes[mode]?.() ?? {};

  const accept = (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    if (handlers.addFiles) void handlers.addFiles(list);
    else if (handlers.accept) void handlers.accept(list);
  };

  fileInput?.addEventListener('change', () => {
    if (fileInput.files) accept(fileInput.files);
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
    if (files) accept(files);
  });

  root.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((button) => {
    button.addEventListener('click', () => fileInput?.click());
  });
}
