import { formatBytes } from '../lib/image';
import {
  FORMAT_LABEL,
  buildCssSnippet,
  describeChars,
  detectFormat,
  extractTextFromHtml,
  familyFromFilename,
  fetchAndExtract,
  makeZip,
  normalizeChars,
  savedPercent,
  type FontFormat,
  type OutputFormat
} from '../lib/font-squeeze';
import { subsetFont } from '../lib/font-squeeze-engine';

/**
 * 字体按需压缩工作区。
 *
 * 流程与原 font-squeeze 完全一致：选字体 → 给用字 → 输出设置 → 裁剪并下载。
 * 所有计算（harfbuzz 子集化、woff2 编码、zip 打包）都在这个页面里完成，
 * 只有首次使用时的 WASM 下载会发出网络请求。
 *
 * 这里只做 DOM 编排；格式探测、字符归一化与 zip 在 `lib/font-squeeze.ts`，
 * harfbuzz / woff2 在 `lib/font-squeeze-engine.ts`。
 */

const root = document.querySelector<HTMLElement>('[data-font-squeeze]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (english: string, chinese: string) => (zh ? chinese : english);

  const must = <T extends Element>(selector: string): T => {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`FontSqueeze: missing ${selector}`);
    return element;
  };

  const drop = must<HTMLElement>('[data-drop]');
  const fileInput = must<HTMLInputElement>('[data-file]');
  const fileCard = must<HTMLElement>('[data-file-card]');
  const fileName = must<HTMLElement>('[data-file-name]');
  const fileMeta = must<HTMLElement>('[data-file-meta]');
  const clearFileButton = must<HTMLButtonElement>('[data-clear-file]');
  const sampleButton = must<HTMLButtonElement>('[data-sample]');
  const preview = must<HTMLElement>('[data-preview]');
  const previewText = must<HTMLElement>('[data-preview-text]');

  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[data-tab]')];
  const panels = [...root.querySelectorAll<HTMLElement>('[data-panel]')];
  const textInput = must<HTMLTextAreaElement>('[data-text]');
  const htmlInput = must<HTMLTextAreaElement>('[data-html]');
  const extractButton = must<HTMLButtonElement>('[data-extract]');
  const urlInput = must<HTMLInputElement>('[data-url]');
  const fetchButton = must<HTMLButtonElement>('[data-fetch]');

  const statTotal = must<HTMLElement>('[data-stat-total]');
  const statCjk = must<HTMLElement>('[data-stat-cjk]');
  const statLatin = must<HTMLElement>('[data-stat-latin]');
  const statPunct = must<HTMLElement>('[data-stat-punct]');

  const woff2Toggle = must<HTMLInputElement>('[data-woff2]');
  const ttfToggle = must<HTMLInputElement>('[data-ttf]');
  const noHintingToggle = must<HTMLInputElement>('[data-no-hinting]');
  const runButton = must<HTMLButtonElement>('[data-run]');
  const runHint = must<HTMLElement>('[data-run-hint]');

  const emptyBox = must<HTMLElement>('[data-empty]');
  const resultBox = must<HTMLElement>('[data-result]');
  const savedValue = must<HTMLElement>('[data-saved]');
  const resultChars = must<HTMLElement>('[data-result-chars]');
  const resultTime = must<HTMLElement>('[data-result-time]');
  const bars = must<HTMLElement>('[data-bars]');
  const downloads = must<HTMLElement>('[data-downloads]');
  const cssOutput = must<HTMLElement>('[data-css]');
  const copyCssButton = must<HTMLButtonElement>('[data-copy-css]');
  const errorBox = must<HTMLElement>('[data-error]');

  const toast = document.querySelector<HTMLElement>('.toast');

  const SAMPLE_URL = '/font-squeeze/sample-fontawesome.otf';
  const SAMPLE_CODEPOINTS = Array.from({ length: 48 }, (_, index) => 0xf000 + index * 3);

  const DEFAULT_TEXT = text(
    'The quick brown fox jumps over the lazy dog. Toolstack subsets only the glyphs you use.',
    '永和九年，岁在癸丑，暮春之初，会于会稽山阴之兰亭。'
  );
  const PREVIEW_FALLBACK = text('Aa Bb Cc 字', '永和九年，岁在癸丑');

  const state: {
    file: File | null;
    bytes: Uint8Array | null;
    format: FontFormat | null;
    family: string;
    chars: string;
  } = {
    file: null,
    bytes: null,
    format: null,
    family: 'MyFont',
    chars: ''
  };

  let previewFace: FontFace | null = null;

  const notify = (message: string, isError = false) => {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = isError ? 'error' : 'visible';
    window.setTimeout(() => {
      toast.dataset.state = '';
    }, 2400);
  };

  const showError = (message: string) => {
    errorBox.textContent = message;
    errorBox.hidden = false;
  };

  const clearError = () => {
    errorBox.hidden = true;
    errorBox.textContent = '';
  };

  /**
   * 引擎与抓字层的错误是英文的，中文页在这里转成中文。
   * 只覆盖页面真会遇到的几条；未知消息原样显示，至少不会丢信息。
   */
  const ZH_ERRORS: Array<[RegExp, string]> = [
    [/^Could not load the harfbuzz wasm \(HTTP (\d+)\)$/, '无法加载 harfbuzz wasm（HTTP $1）'],
    [/^Could not load (.*) \(HTTP (\d+)\)$/, '无法加载 $1（HTTP $2）'],
    [/^The harfbuzz wasm is missing its _initialize export$/, 'harfbuzz wasm 缺少 _initialize 导出'],
    [/^harfbuzz could not create a subset input$/, 'harfbuzz 无法创建 subset input'],
    [/^Out of memory: the font is too large for this browser$/, '内存不足：字体太大，当前浏览器无法完成裁剪'],
    [/^harfbuzz could not parse this font; check that it is a valid ttf \/ otf$/, 'harfbuzz 无法解析该字体，请确认它是有效的 ttf / otf'],
    [/^Subsetting failed: the font may be corrupt or contain no usable glyphs$/, '裁剪失败：字体文件可能已损坏，或不包含任何可用字形'],
    [/^The subset result is empty$/, '裁剪结果为空'],
    [/^require\(\) is not available in the browser$/, '浏览器环境不支持 require()'],
    [/^The emscripten module failed to initialise: (.*)$/, 'emscripten 模块初始化失败：$1'],
    [/^The wasm runtime timed out while initialising: (.*)$/, 'wasm 运行时初始化超时：$1'],
    [/^The wasm runtime aborted: (.*)$/, 'wasm 运行时异常终止：$1'],
    [/^The woff2 codec returned an unrecognised result$/, 'woff2 编解码返回了无法识别的结果'],
    [/^The woff2 encoder is missing its compress export$/, 'woff2 编码器缺少 compress 导出'],
    [/^woff2 compression failed$/, 'woff2 压缩失败'],
    [/^The woff2 decoder is missing its decompress export$/, 'woff2 解码器缺少 decompress 导出'],
    [/^woff2 decompression failed$/, 'woff2 解压失败'],
    [/^woff input is not supported; decompress it to ttf \/ otf or woff2 first \(woff2 is the modern choice\)$/, '暂不支持 woff 作为输入，请先解压成 ttf / otf 或 woff2'],
    [/^The character set is empty; enter or extract the text to keep first$/, '字符集为空，请先输入或从页面提取需要保留的文字'],
    [/^Unrecognised font format; expected ttf \/ otf \/ woff2$/, '无法识别的字体格式，请确认文件是 ttf / otf / woff2'],
    [/^Only http and https URLs are supported$/, '只支持 http / https 网址'],
    [/^The browser blocked this cross-origin request \(the site does not send CORS headers\); paste the HTML instead$/, '浏览器同源策略拦截了该页面（目标站点未开放 CORS），请改用「粘贴 HTML」方式'],
    [/^Fetch failed: HTTP (\d+)$/, '抓取失败：HTTP $1']
  ];

  const friendlyError = (error: unknown): string => {
    const message = error instanceof Error ? error.message : String(error);
    if (!zh) return message;
    for (const [pattern, replacement] of ZH_ERRORS) {
      if (pattern.test(message)) return message.replace(pattern, replacement);
    }
    return message;
  };

  const saveBytes = (filename: string, bytes: Uint8Array, mime: string) => {
    // Uint8Array 在 TS 5.9 里是 Uint8Array<ArrayBufferLike>，BlobPart 只接受
    // ArrayBuffer 支撑的视图；先拷贝一份再取 buffer，类型与运行时都更稳。
    const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    // 立刻 revoke 会让 Safari 偶尔拿到空文件；给下载留一点时间。
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const updatePreviewText = () => {
    const sample = [...state.chars].slice(0, 12).join('');
    previewText.textContent = sample || PREVIEW_FALLBACK;
  };

  const renderPreview = async () => {
    if (!state.bytes) return;
    try {
      if (previewFace) document.fonts.delete(previewFace);
      previewFace = new FontFace('font-squeeze-preview', state.bytes.slice().buffer as ArrayBuffer);
      await previewFace.load();
      document.fonts.add(previewFace);
      preview.hidden = false;
      previewText.style.fontFamily = "'font-squeeze-preview', var(--font-ui)";
      updatePreviewText();
    } catch {
      // 字体能通过魔数校验、但 FontFace 拒绝加载时，预览降级为隐藏；裁剪仍可继续。
      preview.hidden = true;
    }
  };

  const syncRunState = () => {
    const hasFont = Boolean(state.bytes);
    const hasChars = state.chars.length > 0;
    const hasFormat = woff2Toggle.checked || ttfToggle.checked;
    runButton.disabled = !(hasFont && hasChars && hasFormat);

    if (!hasFont) runHint.textContent = text('Choose a font file first', '请先选择字体文件');
    else if (!hasChars) runHint.textContent = text('Enter the characters to keep first', '请先填入需要保留的文字');
    else if (!hasFormat) runHint.textContent = text('Pick at least one output format', '请至少选择一种输出格式');
    else {
      runHint.textContent = text(
        `Will keep ${state.chars.length} characters`,
        `将保留 ${state.chars.length} 个字符`
      );
    }
  };

  const updateStats = () => {
    state.chars = normalizeChars(textInput.value);
    const stats = describeChars(state.chars);
    statTotal.textContent = String(stats.total);
    statCjk.textContent = String(stats.cjk);
    statLatin.textContent = String(stats.latin);
    statPunct.textContent = String(stats.punct);
    updatePreviewText();
    syncRunState();
  };

  const setFile = async (file: File) => {
    clearError();
    if (!file) return;

    const bytes = new Uint8Array(await file.arrayBuffer());
    const format = detectFormat(bytes);
    if (!format) {
      fileInput.value = '';
      showError(
        text(
          `“${file.name}” is not a recognisable font file (ttf / otf / woff2).`,
          `「${file.name}」不是可识别的字体文件（需要 ttf / otf / woff2）`
        )
      );
      return;
    }
    if (format === 'woff') {
      fileInput.value = '';
      showError(
        text(
          'woff input is not supported. Convert the file to woff2 (or ttf / otf) first.',
          '暂不支持 woff 作为输入，请先把文件转成 woff2（或 ttf / otf）。'
        )
      );
      return;
    }

    state.file = file;
    state.bytes = bytes;
    state.format = format;
    state.family = familyFromFilename(file.name);

    fileCard.hidden = false;
    fileName.textContent = file.name;
    fileMeta.textContent = `${FORMAT_LABEL[format]} · ${formatBytes(bytes.length)}`;
    drop.hidden = true;

    await renderPreview();

    if (!textInput.value.trim()) {
      textInput.value = DEFAULT_TEXT;
      updateStats();
    }
    syncRunState();
  };

  const clearFile = () => {
    clearError();
    state.file = null;
    state.bytes = null;
    state.format = null;
    fileInput.value = '';
    fileCard.hidden = true;
    drop.hidden = false;
    preview.hidden = true;
    if (previewFace) {
      document.fonts.delete(previewFace);
      previewFace = null;
    }
    syncRunState();
  };

  const selectTab = (id: string) => {
    for (const tab of tabs) {
      tab.setAttribute('aria-selected', String(tab.dataset.tab === id));
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset.panel !== id;
    }
  };

  /* ---------------- 字体文件 ---------------- */

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void setFile(file);
  });

  for (const eventName of ['dragenter', 'dragover'] as const) {
    drop.addEventListener(eventName, (event) => {
      event.preventDefault();
      drop.dataset.dragging = 'true';
    });
  }
  for (const eventName of ['dragleave', 'drop'] as const) {
    drop.addEventListener(eventName, (event) => {
      event.preventDefault();
      drop.dataset.dragging = 'false';
    });
  }
  drop.addEventListener('drop', (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (file) void setFile(file);
  });

  // 整页拖入也接受字体，但只在还没选字体时生效，避免和 dropzone 的处理重复。
  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => {
    // 已经由 dropzone 处理过的 drop 会取消默认行为；不要再 setFile 一次。
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (drop.hidden) return;
    const file = event.dataTransfer?.files?.[0];
    if (file) void setFile(file);
  });

  clearFileButton.addEventListener('click', clearFile);

  sampleButton.addEventListener('click', async () => {
    clearError();
    const label = sampleButton.textContent ?? '';
    sampleButton.disabled = true;
    sampleButton.textContent = text('Loading the sample…', '正在加载示例…');
    try {
      const response = await fetch(SAMPLE_URL);
      if (!response.ok) {
        throw new Error(
          text(
            `Could not load the sample font (HTTP ${response.status})`,
            `示例字体加载失败（HTTP ${response.status}）`
          )
        );
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      const file = new File([bytes], 'FontAwesome.otf', { type: 'font/otf' });
      await setFile(file);
      textInput.value = SAMPLE_CODEPOINTS.map((codePoint) => String.fromCodePoint(codePoint)).join('');
      updateStats();
      notify(
        text(
          'Sample loaded: 48 icon code points. The preview shows the glyphs themselves.',
          '已载入示例字体，字符集是 48 个图标码位，预览区显示的是字形本身'
        )
      );
      runButton.click();
    } catch (error) {
      showError(friendlyError(error));
    } finally {
      sampleButton.disabled = false;
      sampleButton.textContent = label;
    }
  });

  /* ---------------- 字符集 ---------------- */

  for (const tab of tabs) {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab ?? 'text'));
  }

  textInput.addEventListener('input', updateStats);

  extractButton.addEventListener('click', () => {
    clearError();
    const html = htmlInput.value.trim();
    if (!html) {
      showError(text('Paste the page HTML first.', '请先粘贴 HTML 源码'));
      return;
    }
    const { text: extracted, stats } = extractTextFromHtml(html);
    const chars = normalizeChars(extracted);
    if (!chars) {
      showError(text('No text could be extracted from that HTML.', '没能从这段 HTML 里提取到文字'));
      return;
    }
    textInput.value = extracted;
    updateStats();
    selectTab('text');
    notify(
      text(
        `Extracted ${chars.length} characters (nodes ${stats.nodes} / placeholders ${stats.placeholders} / pseudo ${stats.pseudo} / attributes ${stats.attrs})`,
        `已提取 ${chars.length} 个字符（文本节点 ${stats.nodes} / placeholder ${stats.placeholders} / 伪元素 ${stats.pseudo} / 属性 ${stats.attrs}）`
      )
    );
  });

  fetchButton.addEventListener('click', async () => {
    clearError();
    const url = urlInput.value.trim();
    if (!url) {
      showError(text('Enter a URL first.', '请输入网址'));
      return;
    }
    const label = fetchButton.textContent ?? '';
    fetchButton.disabled = true;
    fetchButton.textContent = text('Fetching…', '抓取中…');
    try {
      const { text: extracted } = await fetchAndExtract(url);
      const chars = normalizeChars(extracted);
      if (!chars) throw new Error(text('No text could be extracted from that page.', '该页面没能提取到文字'));
      textInput.value = extracted;
      updateStats();
      selectTab('text');
    } catch (error) {
      showError(friendlyError(error));
    } finally {
      fetchButton.disabled = false;
      fetchButton.textContent = label;
    }
  });

  /* ---------------- 输出设置 ---------------- */

  for (const toggle of [woff2Toggle, ttfToggle]) {
    toggle.addEventListener('change', syncRunState);
  }

  /* ---------------- 执行裁剪 ---------------- */

  const renderResult = (result: Awaited<ReturnType<typeof subsetFont>>) => {
    const originalSize = state.bytes?.length ?? 0;
    const entries = Object.entries(result.outputs) as Array<[OutputFormat, Uint8Array]>;
    const best = entries.reduce((minimum, [, bytes]) => Math.min(minimum, bytes.length), originalSize);
    const saved = savedPercent(originalSize, best);

    emptyBox.hidden = true;
    resultBox.hidden = false;

    savedValue.textContent = `${saved.toFixed(1)}%`;
    resultChars.textContent = String(result.chars);
    resultTime.textContent = `${Math.round(result.elapsed)}ms`;

    const rows = [
      { label: text('Original', '原始'), size: originalSize, tone: 'origin' },
      ...entries.map(([format, bytes]) => ({
        label: format,
        size: bytes.length,
        tone: format
      }))
    ];
    const maximum = Math.max(1, ...rows.map((row) => row.size));

    bars.replaceChildren();
    for (const row of rows) {
      const line = document.createElement('div');
      line.className = 'fs-bar-row';

      const label = document.createElement('span');
      label.className = 'fs-bar-label';
      label.textContent = row.label;

      const track = document.createElement('span');
      track.className = 'fs-bar-track';
      const fill = document.createElement('span');
      fill.className = 'fs-bar-fill';
      fill.dataset.tone = row.tone;
      fill.dataset.width = String((row.size / maximum) * 100);
      track.append(fill);

      const value = document.createElement('span');
      value.className = 'fs-bar-value';
      value.textContent = formatBytes(row.size);

      line.append(label, track, value);
      bars.append(line);
    }
    requestAnimationFrame(() => {
      for (const fill of bars.querySelectorAll<HTMLElement>('.fs-bar-fill')) {
        fill.style.width = `${fill.dataset.width ?? '0'}%`;
      }
    });

    const base = familyFromFilename(state.file?.name ?? 'font').replace(/\s+/g, '-');
    const downloadItems: Array<{ label: string; filename: string; bytes: Uint8Array; mime: string }> = [];
    if (result.outputs.woff2) {
      downloadItems.push({
        label: text('Download woff2', '下载 woff2'),
        filename: `${base}-subset.woff2`,
        bytes: result.outputs.woff2,
        mime: 'font/woff2'
      });
    }
    if (result.outputs.ttf) {
      downloadItems.push({
        label: text('Download ttf', '下载 ttf'),
        filename: `${base}-subset.ttf`,
        bytes: result.outputs.ttf,
        mime: 'font/ttf'
      });
    }
    if (entries.length > 1) {
      downloadItems.push({
        label: text('Download both (zip)', '下载全部（zip）'),
        filename: `${base}-subset.zip`,
        bytes: makeZip(entries.map(([format, bytes]) => ({ name: `${base}-subset.${format}`, data: bytes }))),
        mime: 'application/zip'
      });
    }

    downloads.replaceChildren();
    downloadItems.forEach((item, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = index === 0 ? 'button-primary' : 'button-secondary';
      button.textContent = item.label;
      button.addEventListener('click', () => saveBytes(item.filename, item.bytes, item.mime));
      downloads.append(button);
    });

    cssOutput.textContent = buildCssSnippet(
      state.family,
      base,
      entries.map(([format]) => format)
    );
  };

  runButton.addEventListener('click', async () => {
    if (!state.bytes) return;
    clearError();

    const formats: OutputFormat[] = [];
    if (woff2Toggle.checked) formats.push('woff2');
    if (ttfToggle.checked) formats.push('ttf');

    const label = runButton.textContent ?? '';
    runButton.disabled = true;
    runButton.classList.add('is-busy');
    runButton.textContent = text('Loading the WASM engine…', '正在加载 WASM 引擎…');

    try {
      // 让浏览器先把「加载中」文案画出来，再开始同步的 WASM 解析。
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => window.setTimeout(resolve, 0));
      });
      runButton.textContent = text('Subsetting…', '裁剪中…');

      const result = await subsetFont(state.bytes, state.chars, {
        formats,
        noHinting: noHintingToggle.checked
      });
      renderResult(result);
    } catch (error) {
      showError(friendlyError(error));
    } finally {
      runButton.classList.remove('is-busy');
      runButton.textContent = label;
      syncRunState();
    }
  });

  copyCssButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(cssOutput.textContent ?? '');
      copyCssButton.textContent = text('Copied', '已复制');
      window.setTimeout(() => {
        copyCssButton.textContent = text('Copy', '复制');
      }, 1600);
    } catch {
      showError(text('Copy failed; select the code manually.', '复制失败，请手动选中代码'));
    }
  });

  // 初始化：空字符集、无字体，按钮保持禁用。
  updateStats();
  syncRunState();
}
