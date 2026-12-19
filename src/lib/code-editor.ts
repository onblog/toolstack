// 带 .ts 扩展名：本模块会被 Node 直接加载（verify-editor-languages.mts），
// Node 的 ESM 解析不做扩展名补全。
import { highlightCode, languageLabel, type HighlightLanguage } from './highlight.ts';

/** Above this size highlighting is skipped so typing stays responsive. */
const MAX_HIGHLIGHT_LENGTH = 200_000;
const DEBOUNCE_MS = 90;

/**
 * 文本行数。空串算 1 行 —— 编辑器里它就是一行空行，gutter 上要有「1」。
 * 不用 `split('\n').length`：大文本上会先分配一个数组，白白吃内存。
 */
export const countLines = (text: string): number => {
  let lines = 1;
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) lines += 1;
  }
  return lines;
};

/** gutter 上从 1 开始的行号标签。 */
export const gutterLabels = (count: number): string[] =>
  Array.from({ length: Math.max(1, Math.floor(count)) }, (_, index) => String(index + 1));

export interface CodeEditorSetup {
  /** Positioning context that wraps both the highlight layer and the textarea. */
  container: HTMLElement;
  /** Absolutely positioned layer that paints the highlighted code. */
  pre: HTMLElement;
  /** Element inside `pre` that receives the highlighted markup. */
  code: HTMLElement;
  textarea: HTMLTextAreaElement;
  /** Optional badge that shows the active language. */
  label?: HTMLElement | null;
  /**
   * Optional line-number gutter. Passing it turns the editor into a proper code
   * editor (numbers + error marker); leaving it out keeps the original flat
   * textarea-plus-highlight behaviour, so the existing tools are untouched.
   */
  gutter?: HTMLElement | null;
  language?: HighlightLanguage;
}

/**
 * Paints syntax highlighting underneath a real textarea.
 *
 * The textarea stays fully native (IME, undo, selection, accessibility) and is
 * simply made transparent while the highlight layer shows the coloured text.
 * Both layers share identical typography and padding so they line up exactly.
 */
export class CodeEditor {
  /**
   * 显式声明字段再在构造函数里赋值，而不是用 TS 的「参数属性」写法：
   * 参数属性是 TS 专有语法，Node 的类型剥离（verify 脚本直接跑 .mts 用的就是它）
   * 会直接报 ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX。这个类里有可断言的纯函数，
   * 必须能被 Node 导入。
   */
  private readonly setup: CodeEditorSetup;
  private language: HighlightLanguage = 'plaintext';
  private timer = 0;
  private revision = 0;
  private resizeObserver: ResizeObserver | null = null;
  private paintedValue: string | null = null;
  private paintedLanguage: HighlightLanguage | null = null;
  private paintedLines = 0;
  private errorLine: number | null = null;

  constructor(setup: CodeEditorSetup) {
    this.setup = setup;
    this.language = setup.language ?? 'plaintext';
    setup.textarea.addEventListener('scroll', this.onScroll);
    setup.textarea.addEventListener('input', this.onInput);
    setup.textarea.addEventListener('compositionstart', this.onCompositionStart);
    setup.textarea.addEventListener('compositionend', this.onCompositionEnd);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.syncScrollbarGutter());
      this.resizeObserver.observe(setup.textarea);
    }
    window.addEventListener('resize', this.syncScrollbarGutter);
    this.applyLabel();
    void this.render();
  }

  setLanguage(language: HighlightLanguage): void {
    if (language === this.language) return;
    this.language = language;
    this.applyLabel();
    void this.render();
  }

  /** Re-renders from the current textarea value, e.g. after the tool writes output. */
  render(): Promise<void> {
    return this.paint();
  }

  private paint = async (): Promise<void> => {
    const { container, code, textarea } = this.setup;
    const value = textarea.value;
    if (this.paintedValue === value && this.paintedLanguage === this.language) return;
    if (this.language === 'plaintext' || value.length > MAX_HIGHLIGHT_LENGTH) {
      this.paintedValue = value;
      this.paintedLanguage = this.language;
      container.dataset.highlight = 'off';
      code.textContent = '';
      this.paintGutter();
      return;
    }
    const revision = (this.revision += 1);
    const markup = await highlightCode(value, this.language);
    if (revision !== this.revision) return;
    this.paintedValue = value;
    this.paintedLanguage = this.language;
    container.dataset.highlight = 'on';
    // The trailing newline keeps the highlight layer as tall as the textarea
    // when the value ends with a line break.
    code.innerHTML = `${markup}\n`;
    this.onScroll();
  };

  /**
   * 标出解析出错的那一行（`null` 取消）。行号不变时只改标记，不重建 span，
   * 免得每次输入都重新生成整列数字。
   */
  setErrorLine(line: number | null): void {
    this.errorLine = line;
    this.applyErrorLine();
  }

  private paintGutter = (): void => {
    const gutter = this.setup.gutter;
    if (!gutter) return;
    const lines = countLines(this.setup.textarea.value);
    if (lines !== this.paintedLines) {
      this.paintedLines = lines;
      const fragment = document.createDocumentFragment();
      for (const label of gutterLabels(lines)) {
        const span = document.createElement('span');
        span.textContent = label;
        fragment.append(span);
      }
      gutter.textContent = '';
      gutter.append(fragment);
      this.applyErrorLine();
    }
    // gutter 不参与横向滚动，只跟纵向
    gutter.scrollTop = this.setup.textarea.scrollTop;
  };

  private applyErrorLine = (): void => {
    const gutter = this.setup.gutter;
    if (!gutter) return;
    Array.from(gutter.children).forEach((child, index) => {
      (child as HTMLElement).dataset.error = this.errorLine === index + 1 ? 'true' : 'false';
    });
  };

  private schedule = (): void => {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { void this.paint(); }, DEBOUNCE_MS);
  };

  private onInput = (): void => this.schedule();

  private onCompositionStart = (): void => {
    // Composition text is not in the highlight layer yet, so show the real
    // textarea text while the IME is composing.
    this.setup.container.dataset.composing = 'true';
  };

  private onCompositionEnd = (): void => {
    delete this.setup.container.dataset.composing;
    this.schedule();
  };

  private onScroll = (): void => {
    const { pre, textarea } = this.setup;
    pre.scrollTop = textarea.scrollTop;
    pre.scrollLeft = textarea.scrollLeft;
    this.syncScrollbarGutter();
    this.paintGutter();
  };

  /**
   * Classic scrollbars take layout width away from the textarea but not from the
   * highlight layer, which would shift every wrapped line. Mirror the gutter.
   */
  private syncScrollbarGutter = (): void => {
    const { pre, textarea } = this.setup;
    const gutter = textarea.offsetWidth - textarea.clientWidth;
    pre.style.paddingRight = gutter > 0 ? `calc(.7rem + ${gutter}px)` : '';
  };

  private applyLabel(): void {
    const { label } = this.setup;
    if (!label) return;
    const visible = this.language !== 'plaintext';
    label.textContent = visible ? languageLabel(this.language) : '';
    label.hidden = !visible;
  }

  destroy(): void {
    const { textarea } = this.setup;
    window.clearTimeout(this.timer);
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.syncScrollbarGutter);
    textarea.removeEventListener('scroll', this.onScroll);
    textarea.removeEventListener('input', this.onInput);
    textarea.removeEventListener('compositionstart', this.onCompositionStart);
    textarea.removeEventListener('compositionend', this.onCompositionEnd);
  }
}
