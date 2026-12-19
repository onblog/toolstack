import { canvasToBlob, downloadBlob } from '../lib/image';
import { DEFAULT_TEMPLATE, exportFileName, mermaidTheme, readSvgSize } from '../lib/mermaid-templates';

const root = document.querySelector<HTMLElement>('[data-mermaid]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const input = root.querySelector<HTMLTextAreaElement>('[data-input]');
  const preview = root.querySelector<HTMLElement>('[data-preview]');
  const status = root.querySelector<HTMLElement>('[data-status]');
  const syntaxLabel = root.querySelector<HTMLElement>('[data-syntax]');
  const errorBox = root.querySelector<HTMLElement>('[data-error]');
  const exportSvg = root.querySelector<HTMLButtonElement>('[data-export-svg]');
  const exportPng = root.querySelector<HTMLButtonElement>('[data-export-png]');
  const copyCode = root.querySelector<HTMLButtonElement>('[data-copy-code]');
  const templateButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-template]')];
  const toast = document.querySelector<HTMLElement>('.toast');

  /** Loaded lazily: the engine is around 1 MB and most visits never render one. */
  type MermaidEngine = { render: (id: string, code: string) => Promise<{ svg: string }>; initialize: (config: Record<string, unknown>) => void };
  let engine: MermaidEngine | null = null;
  let currentSvg = '';
  let renderToken = 0;
  let timer: number | undefined;

  const notify = (message: string) => {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = 'visible';
    window.setTimeout(() => {
      toast.dataset.state = '';
    }, 2000);
  };

  const setStatus = (message: string) => {
    if (status) status.textContent = message;
  };

  const showError = (message: string) => {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.hidden = false;
  };
  const clearError = () => {
    if (errorBox) {
      errorBox.textContent = '';
      errorBox.hidden = true;
    }
  };

  const loadEngine = async (): Promise<MermaidEngine> => {
    if (engine) return engine;
    setStatus(zh ? '加载引擎…' : 'loading engine…');
    const module = await import('mermaid');
    const instance = (module.default ?? module) as MermaidEngine;
    instance.initialize({
      startOnLoad: false,
      // Strict sanitises the SVG before it reaches innerHTML.
      securityLevel: 'strict',
      theme: mermaidTheme(document.documentElement.dataset.theme),
      fontFamily: 'inherit',
      // Without this a syntax error is also drawn into the page as an error diagram.
      suppressErrorRendering: true
    });
    engine = instance;
    return instance;
  };

  const syncButtons = () => {
    const ready = currentSvg !== '';
    if (exportSvg) exportSvg.disabled = !ready;
    if (exportPng) exportPng.disabled = !ready;
  };

  const render = async () => {
    const code = input?.value.trim() ?? '';
    if (code === '') {
      currentSvg = '';
      if (preview) preview.textContent = '';
      clearError();
      setStatus('');
      syncButtons();
      return;
    }

    const token = ++renderToken;
    try {
      const instance = await loadEngine();
      // Mermaid needs a unique id per render; reuse would collide with a stale node.
      const { svg } = await instance.render(`toolstack-mermaid-${token}`, code);
      // A slower earlier render must not overwrite a newer one.
      if (token !== renderToken) return;
      currentSvg = svg;
      if (preview) preview.innerHTML = svg;
      clearError();
      setStatus(zh ? '已渲染' : 'rendered');
      syncButtons();
    } catch (cause) {
      if (token !== renderToken) return;
      currentSvg = '';
      syncButtons();
      const message = cause instanceof Error ? cause.message : String(cause);
      // Mermaid reports `Parse error on line N`; surface it plainly.
      const line = /line (\d+)/i.exec(message)?.[1];
      const label = line ? (zh ? `第 ${line} 行：` : `line ${line}: `) : '';
      const body = message.split('\n').slice(0, 4).join('\n');
      showError(`${label}${body}`);
      setStatus(zh ? '语法有误' : 'syntax error');
    }
  };

  const schedule = () => {
    window.clearTimeout(timer);
    // Typing pauses are short; 300ms keeps the preview feeling live without
    // re-rendering on every keystroke.
    timer = window.setTimeout(() => void render(), 300);
  };

  const downloadSvg = () => {
    if (currentSvg === '') return;
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    downloadBlob(new Blob([currentSvg], { type: 'image/svg+xml;charset=utf-8' }), exportFileName('svg', stamp));
  };

  const downloadPng = async () => {
    if (currentSvg === '') return;
    const size = readSvgSize(currentSvg);
    const scale = 2;
    const width = Math.max(1, Math.round((size.width ?? 900) * scale));
    const height = Math.max(1, Math.round((size.height ?? 600) * scale));
    const source = URL.createObjectURL(new Blob([currentSvg], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('svg could not be rasterised'));
        image.src = source;
      });
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no 2d context');
      // PNG keeps the page background so the export is readable wherever it lands.
      context.fillStyle = document.documentElement.dataset.theme === 'light' ? '#ffffff' : '#101723';
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      const blob = await canvasToBlob(canvas, 'image/png');
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      downloadBlob(blob, exportFileName('png', stamp));
    } catch {
      showError(zh ? 'PNG 导出失败，请改用 SVG 或截图。' : 'PNG export failed — use the SVG or take a screenshot instead.');
    } finally {
      URL.revokeObjectURL(source);
    }
  };

  input?.addEventListener('input', schedule);
  input?.addEventListener('keydown', (event) => {
    // Tab should indent rather than move focus out of the editor.
    if (event.key !== 'Tab') return;
    event.preventDefault();
    const start = input.selectionStart;
    const end = input.selectionEnd;
    input.value = `${input.value.slice(0, start)}  ${input.value.slice(end)}`;
    input.selectionStart = input.selectionEnd = start + 2;
  });

  for (const button of templateButtons) {
    button.addEventListener('click', () => {
      if (input) {
        input.value = button.dataset.code ?? '';
        input.scrollTop = 0;
      }
      if (syntaxLabel) syntaxLabel.textContent = button.dataset.syntax ?? '';
      for (const other of templateButtons) other.setAttribute('aria-pressed', String(other === button));
      void render();
    });
  }

  copyCode?.addEventListener('click', () => {
    if (!input?.value) return;
    void navigator.clipboard.writeText(input.value).then(() => notify(zh ? '已复制代码' : 'Code copied'));
  });
  exportSvg?.addEventListener('click', downloadSvg);
  exportPng?.addEventListener('click', () => void downloadPng());

  // Re-render on a theme switch: mermaid bakes the palette into the SVG.
  const themeObserver = new MutationObserver(() => {
    if (!engine) return;
    engine.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: mermaidTheme(document.documentElement.dataset.theme),
      fontFamily: 'inherit',
      suppressErrorRendering: true
    });
    void render();
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const initial = templateButtons.find((button) => button.getAttribute('aria-pressed') === 'true');
  if (syntaxLabel && initial) syntaxLabel.textContent = initial.dataset.syntax ?? DEFAULT_TEMPLATE;
  void render();
}

export {};
