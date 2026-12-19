import { formatBytes } from '../lib/image';
import {
  FONT_FORMATS,
  FORMAT_LABELS,
  MIME_TYPES,
  OTF_MAX_BYTES,
  OTF_MAX_GLYPHS,
  detectFontFormat,
  otfEligibility,
  outputFileName,
  planConversion,
  readGlyphCount,
  sfntFlavorOf,
  sizeChangePercent,
  type FontFormat
} from '../lib/font-converter';
import {
  FontConversionError,
  convertFont,
  type ConversionStage,
  type ConversionWarning,
  type ConvertResult
} from '../lib/font-converter-engine';

/**
 * 字体格式转换工作区。
 *
 * 交互比 font-squeeze 简单：一个源文件、一个目标格式、一次转换。
 * 真正的规则在 `lib/font-converter.ts`，执行在 `lib/font-converter-engine.ts`；
 * 这里只负责文件读取、目标可用性提示与结果渲染。
 */

const root = document.querySelector<HTMLElement>('[data-font-converter]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (english: string, chinese: string) => (zh ? chinese : english);

  const must = <T extends Element>(selector: string): T => {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`FontConverter: missing ${selector}`);
    return element;
  };

  const drop = must<HTMLElement>('[data-drop]');
  const fileInput = must<HTMLInputElement>('[data-file]');
  const fileCard = must<HTMLElement>('[data-file-card]');
  const fileName = must<HTMLElement>('[data-file-name]');
  const fileMeta = must<HTMLElement>('[data-file-meta]');
  const clearFileButton = must<HTMLButtonElement>('[data-clear-file]');
  const sampleButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-sample]')];
  const preview = must<HTMLElement>('[data-preview]');
  const previewText = must<HTMLElement>('[data-preview-text]');

  const targetButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-target]')];
  const targetStatus = must<HTMLElement>('[data-target-status]');
  const runButton = must<HTMLButtonElement>('[data-run]');
  const runHint = must<HTMLElement>('[data-run-hint]');

  const emptyBox = must<HTMLElement>('[data-empty]');
  const resultBox = must<HTMLElement>('[data-result]');
  const changeValue = must<HTMLElement>('[data-change]');
  const resultFormat = must<HTMLElement>('[data-result-format]');
  const resultSize = must<HTMLElement>('[data-result-size]');
  const bars = must<HTMLElement>('[data-bars]');
  const downloadButton = must<HTMLButtonElement>('[data-download]');
  const routeNote = must<HTMLElement>('[data-route]');
  const warningNote = must<HTMLElement>('[data-warning]');
  const errorBox = must<HTMLElement>('[data-error]');

  const toast = document.querySelector<HTMLElement>('.toast');

  const SAMPLE_PATHS: Record<'otf' | 'ttf', string> = {
    otf: '/font-converter/sample-fontawesome.otf',
    ttf: '/font-converter/sample-fontawesome.ttf'
  };
  const SAMPLE_CODEPOINTS = Array.from({ length: 18 }, (_, index) => 0xf000 + index * 3);
  const SAMPLE_TEXT = SAMPLE_CODEPOINTS.map((codepoint) => String.fromCodePoint(codepoint)).join('');
  const PREVIEW_FALLBACK = text('Aa Bb Cc 字', '永和九年，岁在癸丑');

  const state: {
    file: File | null;
    bytes: Uint8Array | null;
    format: FontFormat | null;
    target: FontFormat;
    result: ConvertResult | null;
  } = {
    file: null,
    bytes: null,
    format: null,
    target: 'woff2',
    result: null
  };

  let previewFace: FontFace | null = null;
  let sampleTextActive = false;

  const isFontFormat = (value: string | undefined): value is FontFormat =>
    Boolean(value && (FONT_FORMATS as string[]).includes(value));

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

  const saveBytes = (filename: string, bytes: Uint8Array, mime: string) => {
    const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const updatePreviewText = () => {
    if (sampleTextActive) {
      previewText.textContent = SAMPLE_TEXT;
      return;
    }
    previewText.textContent = PREVIEW_FALLBACK;
  };

  const renderPreview = async () => {
    if (!state.bytes) return;
    try {
      if (previewFace) document.fonts.delete(previewFace);
      previewFace = new FontFace('font-converter-preview', state.bytes.slice().buffer as ArrayBuffer);
      await previewFace.load();
      document.fonts.add(previewFace);
      preview.hidden = false;
      previewText.style.fontFamily = "'font-converter-preview', var(--font-ui)";
      updatePreviewText();
    } catch {
      // EOT 和不支持预览的容器会走到这里；转换本身不受影响。
      preview.hidden = true;
    }
  };

  const selectedPlan = () => {
    if (!state.bytes || !state.format) return null;
    const flavor = sfntFlavorOf(state.bytes, state.format);
    if (!flavor) return null;
    return planConversion(state.format, state.target, flavor);
  };

  const otfStatusText = () => {
    if (!state.bytes || !state.format) return '';
    const eligibility = otfEligibility(state.bytes, state.format);
    if (eligibility.allowed) return '';

    if (eligibility.reason === 'too-large') {
      return text(
        `OTF output needs an unpacked font under ${formatBytes(OTF_MAX_BYTES)}; this one is about ${formatBytes(eligibility.sfntSize ?? 0)}.`,
        `OTF 输出需要解包后小于 ${formatBytes(OTF_MAX_BYTES)}；当前约 ${formatBytes(eligibility.sfntSize ?? 0)}。`
      );
    }
    if (eligibility.reason === 'too-many-glyphs') {
      return text(
        `OTF output is limited to ${OTF_MAX_GLYPHS} glyphs; this font has about ${eligibility.glyphCount ?? 0}.`,
        `OTF 输出上限为 ${OTF_MAX_GLYPHS} 字形；当前约 ${eligibility.glyphCount ?? 0} 字形。`
      );
    }
    return text(
      'This container’s inner outline format could not be identified, so OTF output is unavailable.',
      '无法确认这个容器内部的轮廓格式，OTF 输出不可用。'
    );
  };

  const updateRunState = () => {
    const hasFont = Boolean(state.bytes);
    runButton.disabled = !hasFont;

    if (!hasFont) {
      runHint.textContent = text('Choose a source font first', '请先选择源字体');
      return;
    }

    const plan = selectedPlan();
    if (!plan) {
      runHint.textContent = text('This font cannot be converted.', '这个字体无法转换。');
      runButton.disabled = true;
      return;
    }

    if (plan.kind === 'copy') {
      runHint.textContent = text(
        `Source and target are both ${FORMAT_LABELS[state.target]}; the file will be returned unchanged.`,
        `源格式与目标格式都是 ${FORMAT_LABELS[state.target]}，将原样返回。`
      );
      return;
    }

    runHint.textContent = text(
      `Ready to convert ${FORMAT_LABELS[state.format ?? 'ttf']} → ${FORMAT_LABELS[state.target]}.`,
      `准备把 ${FORMAT_LABELS[state.format ?? 'ttf']} 转换为 ${FORMAT_LABELS[state.target]}。`
    );
  };

  const updateTargetState = () => {
    const eligibility = state.bytes && state.format ? otfEligibility(state.bytes, state.format) : null;

    for (const button of targetButtons) {
      const target = button.dataset.target;
      if (!isFontFormat(target)) continue;
      const selected = target === state.target;
      button.setAttribute('aria-checked', String(selected));

      if (target === 'otf') {
        const allowed = Boolean(eligibility?.allowed) || !state.bytes;
        button.disabled = !allowed;
        button.dataset.disabled = allowed ? 'false' : 'true';
        button.title = allowed ? '' : otfStatusText();
      }
    }

    // 如果当前选中的 OTF 因上限不可用，自动退回到 WOFF2。
    if (state.target === 'otf' && eligibility && !eligibility.allowed) {
      state.target = state.format === 'woff2' ? 'ttf' : 'woff2';
      for (const button of targetButtons) {
        button.setAttribute('aria-checked', String(button.dataset.target === state.target));
      }
    }

    targetStatus.textContent = otfStatusText() || '';
    targetStatus.hidden = !targetStatus.textContent;

    updateRunState();
  };

  const selectTarget = (target: FontFormat) => {
    state.target = target;
    for (const button of targetButtons) {
      button.setAttribute('aria-checked', String(button.dataset.target === target));
    }
    state.result = null;
    emptyBox.hidden = false;
    resultBox.hidden = true;
    clearError();
    updateTargetState();
  };

  const setFile = async (file: File, nextTarget?: FontFormat, useSampleText = false) => {
    clearError();
    state.result = null;
    emptyBox.hidden = false;
    resultBox.hidden = true;
    sampleTextActive = useSampleText;

    const bytes = new Uint8Array(await file.arrayBuffer());
    const format = detectFontFormat(bytes);
    if (!format) {
      fileInput.value = '';
      state.file = null;
      state.bytes = null;
      state.format = null;
      fileCard.hidden = true;
      drop.hidden = false;
      preview.hidden = true;
      showError(
        text(
          `“${file.name}” is not a recognisable font file (TTF / OTF / WOFF / WOFF2 / EOT).`,
          `「${file.name}」不是可识别的字体文件（需要 TTF / OTF / WOFF / WOFF2 / EOT）`
        )
      );
      updateTargetState();
      return;
    }

    state.file = file;
    state.bytes = bytes;
    state.format = format;

    const glyphs = readGlyphCount(bytes, format);
    fileCard.hidden = false;
    fileName.textContent = file.name;
    fileMeta.textContent = [
      FORMAT_LABELS[format],
      formatBytes(bytes.length),
      glyphs !== null ? text(`${glyphs} glyphs`, `${glyphs} 字形`) : ''
    ]
      .filter(Boolean)
      .join(' · ');
    drop.hidden = true;

    // 选择与源格式不同的默认目标，避免用户看到「同格式原样返回」。
    state.target = nextTarget ?? (format === 'woff2' ? 'ttf' : 'woff2');
    await renderPreview();
    updateTargetState();
  };

  const clearFile = () => {
    clearError();
    state.file = null;
    state.bytes = null;
    state.format = null;
    state.result = null;
    sampleTextActive = false;
    fileInput.value = '';
    fileCard.hidden = true;
    drop.hidden = false;
    preview.hidden = true;
    emptyBox.hidden = false;
    resultBox.hidden = true;
    if (previewFace) {
      document.fonts.delete(previewFace);
      previewFace = null;
    }
    updateTargetState();
  };

  const localizeError = (error: unknown): string => {
    if (!(error instanceof FontConversionError)) {
      return error instanceof Error ? error.message : String(error);
    }
    if (!zh) return error.message;

    switch (error.code) {
      case 'empty-file':
        return '文件为空。';
      case 'unsupported-format':
        return '无法识别字体格式；支持 TTF / OTF / WOFF / WOFF2 / EOT。';
      case 'file-too-large':
        return `文件超过 ${Math.round(Number(error.meta.bytes ?? 0) / 1024 / 1024)} MB，暂不支持。`;
      case 'eot-compressed':
        return '这个 EOT 使用了压缩或加密的内嵌字体，当前只支持未压缩 EOT。';
      case 'not-sfnt':
        return '解包后不是有效的 sfnt 字体，容器可能已损坏。';
      case 'otf-too-large':
        return `OTF 输出上限为 ${OTF_MAX_GLYPHS} 字形 / ${formatBytes(OTF_MAX_BYTES)}（解包后）；当前约 ${error.meta.glyphs ?? '未知'} 字形、${formatBytes(Number(error.meta.bytes ?? 0))}。请先用「字体按需压缩」裁剪。`;
      case 'otf-cmap-empty':
        return '该字体的 cmap 结构无法安全转换为 CFF，输出 OTF 会丢失字符映射。请改用 TTF / WOFF2，或先用工具把字体重新保存为标准 Unicode cmap。';
      case 'otf-write-failed':
        return 'TrueType 轮廓无法重建为 CFF；字体可能过于复杂，或浏览器内存不足。';
      case 'woff2-unavailable':
        return 'WOFF2 编解码器加载失败，请检查网络后重试。';
      case 'font-parse-failed':
        return '字体解析失败，文件可能损坏，或字体结构暂不受支持。';
      case 'output-empty':
        return '转换结果为空，请重试或换一种目标格式。';
      default:
        return error.message;
    }
  };

  const routeLabel = (result: ConvertResult): string => {
    const source = state.format ?? 'ttf';
    const sourceLabel = FORMAT_LABELS[source];
    const targetLabel = FORMAT_LABELS[result.format];

    if (result.kind === 'copy') {
      return text(
        `${sourceLabel} → ${targetLabel}: the target matches the source, so the file was returned unchanged.`,
        `${sourceLabel} → ${targetLabel}：目标格式与源格式相同，未做转换。`
      );
    }
    if (result.kind === 'cff-to-truetype') {
      return text(
        `${sourceLabel} → ${targetLabel}: CFF outlines were rebuilt as TrueType. Hinting and some layout tables may be lost.`,
        `${sourceLabel} → ${targetLabel}：CFF 轮廓已重建为 TrueType，hinting 与部分排版表可能丢失。`
      );
    }
    if (result.kind === 'truetype-to-cff') {
      return text(
        `${sourceLabel} → ${targetLabel}: TrueType outlines were rebuilt as CFF. Hinting and some layout tables may be lost.`,
        `${sourceLabel} → ${targetLabel}：TrueType 轮廓已重建为 CFF，hinting 与部分排版表可能丢失。`
      );
    }
    return text(
      `${sourceLabel} → ${targetLabel}: container conversion. Glyphs and metrics are preserved.`,
      `${sourceLabel} → ${targetLabel}：容器转换，字形与度量保留。`
    );
  };

  const warningLabel = (warning: ConversionWarning): string => {
    switch (warning) {
      case 'outline-conversion':
        return text(
          'Outline conversion: the glyph data was rebuilt, so hinting and some OpenType layout tables may be missing. Check the result before shipping it.',
          '轮廓转换：字形数据已重建，hinting 与部分 OpenType 排版表可能缺失，上线前请检查结果。'
        );
      case 'eot-legacy':
        return text(
          'EOT is only needed by IE 6–8. Modern browsers use WOFF2, and an EOT file will not render in Chrome, Safari, Firefox or Edge.',
          'EOT 只被 IE 6–8 需要；现代浏览器使用 WOFF2，EOT 在 Chrome / Safari / Firefox / Edge 中不会渲染。'
        );
      case 'woff2-reencoded':
        return text(
          'WOFF2 is re-encoded to spec, so the bytes are not guaranteed to match the source exactly. Glyphs and metrics are preserved.',
          'WOFF2 会按规范重新编码，文件字节不保证与源文件完全一致；字形与度量保留。'
        );
      case 'same-format':
        return text(
          'The target format matches the source, so there was nothing to convert.',
          '目标格式与源格式相同，无需转换。'
        );
      default:
        return '';
    }
  };

  const renderResult = (result: ConvertResult) => {
    if (!state.bytes || !state.file) return;
    const originalSize = state.bytes.length;
    const outputSize = result.bytes.length;
    const change = sizeChangePercent(originalSize, outputSize);
    const tone = change < -0.05 ? 'smaller' : change > 0.05 ? 'larger' : 'same';

    emptyBox.hidden = true;
    resultBox.hidden = false;

    changeValue.textContent = `${change > 0 ? '+' : ''}${change.toFixed(1)}%`;
    changeValue.dataset.tone = tone;
    resultFormat.textContent = FORMAT_LABELS[result.format];
    resultSize.textContent = formatBytes(outputSize);

    const rows = [
      { label: text('Original', '原始'), size: originalSize, tone: 'origin' },
      { label: FORMAT_LABELS[result.format], size: outputSize, tone: result.format }
    ];
    const maximum = Math.max(1, ...rows.map((row) => row.size));

    bars.replaceChildren();
    for (const row of rows) {
      const line = document.createElement('div');
      line.className = 'fc-bar-row';

      const label = document.createElement('span');
      label.className = 'fc-bar-label';
      label.textContent = row.label;

      const track = document.createElement('span');
      track.className = 'fc-bar-track';
      const fill = document.createElement('span');
      fill.className = 'fc-bar-fill';
      fill.dataset.tone = row.tone;
      fill.dataset.width = String((row.size / maximum) * 100);
      track.append(fill);

      const value = document.createElement('span');
      value.className = 'fc-bar-value';
      value.textContent = formatBytes(row.size);

      line.append(label, track, value);
      bars.append(line);
    }
    requestAnimationFrame(() => {
      for (const fill of bars.querySelectorAll<HTMLElement>('.fc-bar-fill')) {
        fill.style.width = `${fill.dataset.width ?? '0'}%`;
      }
    });

    routeNote.textContent = routeLabel(result);

    const warnings = result.warnings.map(warningLabel).filter(Boolean);
    warningNote.textContent = warnings.join(' ');
    warningNote.hidden = warnings.length === 0;

    downloadButton.onclick = () =>
      saveBytes(
        outputFileName(state.file?.name ?? 'font', result.format),
        result.bytes,
        MIME_TYPES[result.format]
      );

    if (window.matchMedia('(max-width: 1000px)').matches) {
      resultBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  };

  const stageLabel = (stage: ConversionStage): string => {
    switch (stage) {
      case 'load':
        return text('Loading the converter…', '加载转换引擎…');
      case 'unpack':
        return text('Unpacking the font…', '解包字体…');
      case 'outline':
        return text('Rebuilding outlines…', '重建轮廓…');
      case 'encode':
        return text('Encoding the output…', '编码输出…');
      default:
        return text('Converting…', '转换中…');
    }
  };

  const convert = async () => {
    if (!state.bytes || !state.file) return;
    clearError();

    const label = runButton.textContent ?? '';
    runButton.disabled = true;
    runButton.classList.add('is-busy');

    try {
      const result = await convertFont(state.bytes, state.target, {
        onStage: (stage) => {
          runButton.textContent = stageLabel(stage);
        }
      });
      state.result = result;
      renderResult(result);
      notify(text('Conversion complete', '转换完成'));
    } catch (error) {
      state.result = null;
      resultBox.hidden = true;
      emptyBox.hidden = false;
      showError(localizeError(error));
    } finally {
      runButton.classList.remove('is-busy');
      runButton.textContent = label;
      updateRunState();
    }
  };

  /* ---------------- 事件 ---------------- */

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

  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (drop.hidden) return;
    const file = event.dataTransfer?.files?.[0];
    if (file) void setFile(file);
  });

  clearFileButton.addEventListener('click', clearFile);

  for (const button of targetButtons) {
    button.addEventListener('click', () => {
      if (button.disabled) return;
      const target = button.dataset.target;
      if (isFontFormat(target)) selectTarget(target);
    });
  }

  for (const button of sampleButtons) {
    button.addEventListener('click', async () => {
      const kind = button.dataset.sample === 'ttf' ? 'ttf' : 'otf';
      const label = button.textContent ?? '';
      button.disabled = true;
      clearError();
      try {
        const response = await fetch(SAMPLE_PATHS[kind]);
        if (!response.ok) {
          throw new Error(
            text(
              `Could not load the sample font (HTTP ${response.status}).`,
              `示例字体加载失败（HTTP ${response.status}）。`
            )
          );
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        const file = new File(
          [bytes.slice().buffer as ArrayBuffer],
          `FontAwesome.${kind}`,
          { type: kind === 'ttf' ? 'font/ttf' : 'font/otf' }
        );
        await setFile(file, kind === 'otf' ? 'ttf' : 'otf', true);
        notify(
          text(
            `${kind.toUpperCase()} sample loaded. Convert it to ${kind === 'otf' ? 'TTF' : 'OTF'} to try the outline path.`,
            `已载入 ${kind.toUpperCase()} 示例；转为 ${kind === 'otf' ? 'TTF' : 'OTF'} 可以试一下轮廓转换。`
          )
        );
      } catch (error) {
        showError(localizeError(error));
      } finally {
        button.disabled = false;
        button.textContent = label;
      }
    });
  }

  runButton.addEventListener('click', () => {
    void convert();
  });

  // 初始化：没有源文件时目标按钮仍然可点，但 OTF 上限只对已加载字体生效。
  updateTargetState();
}
