import { canvasToBlob, downloadBlob } from '../lib/image';
import { DEFAULT_TEMPLATE, exportFileName, readSvgSize } from '../lib/mermaid-templates';

const root = document.querySelector<HTMLElement>('[data-mermaid]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const input = root.querySelector<HTMLTextAreaElement>('[data-input]');
  const preview = root.querySelector<HTMLElement>('[data-preview]')!;
  const status = root.querySelector<HTMLElement>('[data-status]');
  const syntaxLabel = root.querySelector<HTMLElement>('[data-syntax]');
  const errorBox = root.querySelector<HTMLElement>('[data-error]');
  const exportSvg = root.querySelector<HTMLButtonElement>('[data-export-svg]');
  const exportPng = root.querySelector<HTMLButtonElement>('[data-export-png]');
  const copyCode = root.querySelector<HTMLButtonElement>('[data-copy-code]');
  const templateButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-template]')];
  const toast = document.querySelector<HTMLElement>('.toast');

  /** Loaded lazily: the engine is around 1 MB and most visits never render one. */
  type MermaidEngine = {
    render: (id: string, code: string) => Promise<{ svg: string }>;
    initialize: (config: Record<string, unknown>) => void;
  };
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
      theme: 'base',
      htmlLabels: false,
      fontFamily: 'Arial, "PingFang SC", "Microsoft YaHei", sans-serif',
      themeVariables: {
        background: '#ffffff',
        primaryColor: '#f1f1ff',
        primaryBorderColor: '#6466ff',
        primaryTextColor: '#202844',
        lineColor: '#303855',
        textColor: '#202844',
        secondaryColor: '#e5f3ff',
        tertiaryColor: '#f6f8fe',
        edgeLabelBackground: '#ffffff',
        clusterBkg: '#f7f9ff',
        clusterBorder: '#bcc4df',
        fontSize: '14px'
      },
      flowchart: { curve: 'step', padding: 10, nodeSpacing: 44, rankSpacing: 52, diagramPadding: 16 },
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

  const stage = root.querySelector<HTMLElement>('[data-stage]')!;
  const split = stage.parentElement!;
  const dialog = root.querySelector<HTMLDialogElement>('.mm-dialog')!;
  const expand = root.querySelector<HTMLButtonElement>('[data-expand]')!;
  const scaleLabel = root.querySelector<HTMLOutputElement>('[data-scale]')!;
  let zoom = 1;
  let autoFit = true;

  const resizeDiagram = (next?: number) => {
    const svg = preview.querySelector('svg');
    if (!svg) return;
    const { width, height } = svg.viewBox.baseVal;
    if (!width || !height) return;
    const x =
      preview.scrollWidth > preview.clientWidth
        ? (preview.scrollLeft + preview.clientWidth / 2 - 16) / zoom
        : width / 2;
    const y =
      preview.scrollHeight > preview.clientHeight
        ? (preview.scrollTop + preview.clientHeight / 2 - 16) / zoom
        : height / 2;
    autoFit = next === undefined;
    zoom =
      next === undefined
        ? Math.min((preview.clientWidth - 32) / width, (preview.clientHeight - 32) / height, 1.5)
        : Math.min(5, Math.max(0.01, next));
    svg.style.width = width * zoom + 'px';
    svg.style.height = height * zoom + 'px';
    scaleLabel.value = Math.round(zoom * 100) + '%';
    const overflowX = preview.scrollWidth > preview.clientWidth;
    const overflowY = preview.scrollHeight > preview.clientHeight;
    preview.classList.toggle('pannable', overflowX || overflowY);
    preview.scrollLeft = autoFit ? 0 : 16 + x * zoom - preview.clientWidth / 2;
    preview.scrollTop = autoFit ? 0 : 16 + y * zoom - preview.clientHeight / 2;
  };
  root.querySelector('[data-minus]')!.addEventListener('click', () => resizeDiagram(zoom / 1.25));
  root.querySelector('[data-plus]')!.addEventListener('click', () => resizeDiagram(zoom * 1.25));
  root.querySelector('[data-fit]')!.addEventListener('click', () => resizeDiagram());
  new ResizeObserver(() => resizeDiagram(autoFit ? undefined : zoom)).observe(preview);

  let drag: { x: number; y: number } | undefined;
  preview.addEventListener('pointerdown', (event) => {
    if (!preview.classList.contains('pannable') || event.pointerType !== 'mouse' || event.button !== 0) return;
    if ((event.target as Element).closest('a')) return;
    drag = { x: event.clientX + preview.scrollLeft, y: event.clientY + preview.scrollTop };
    preview.setPointerCapture(event.pointerId);
    preview.classList.add('dragging');
  });
  preview.addEventListener('pointermove', (event) => {
    if (drag) preview.scrollTo(drag.x - event.clientX, drag.y - event.clientY);
  });
  preview.addEventListener('lostpointercapture', () => {
    drag = undefined;
    preview.classList.remove('dragging');
  });
  expand.onclick = () => {
    if (dialog.open) return dialog.close();
    dialog.append(stage);
    expand.textContent = zh ? '关闭' : 'Close';
    dialog.showModal();
    resizeDiagram();
  };
  dialog.onclose = () => {
    split.append(stage);
    expand.textContent = zh ? '全屏' : 'Expand';
    resizeDiagram();
    expand.focus({ preventScroll: true });
  };

  const render = async () => {
    window.clearTimeout(timer);
    const token = ++renderToken;
    const code = input?.value.trim() ?? '';
    if (code === '') {
      currentSvg = '';
      preview.replaceChildren();
      preview.classList.remove('pannable');
      scaleLabel.value = '';
      clearError();
      setStatus('');
      syncButtons();
      return;
    }

    try {
      const instance = await loadEngine();
      // Mermaid needs a unique id per render; reuse would collide with a stale node.
      const { svg } = await instance.render(`toolstack-mermaid-${token}`, code);
      // A slower earlier render must not overwrite a newer one.
      if (token !== renderToken) return;
      preview.innerHTML = svg;
      const diagram = preview.querySelector('svg')!;
      const { width, height } = diagram.viewBox.baseVal;
      diagram.style.removeProperty('max-width');
      diagram.setAttribute('width', String(width));
      diagram.setAttribute('height', String(height));
      for (const rect of diagram.querySelectorAll<SVGRectElement>('.edgeLabel .label rect')) {
        rect.style.cssText = 'fill:#fff;opacity:1;stroke:#8890a8;stroke-width:1px';
        rect.setAttribute('rx', '4');
      }
      // Keep the dotted editing surface out of exported files.
      diagram.style.backgroundColor = '#ffffff';
      currentSvg = new XMLSerializer().serializeToString(diagram);
      diagram.style.removeProperty('background-color');
      resizeDiagram(autoFit ? undefined : zoom);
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
    renderToken++;
    currentSvg = '';
    syncButtons();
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
      // The PNG uses the same white paper as the SVG.
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      const blob = await canvasToBlob(canvas, 'image/png');
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      downloadBlob(blob, exportFileName('png', stamp));
    } catch {
      showError(
        zh ? 'PNG 导出失败，请改用 SVG 或截图。' : 'PNG export failed — use the SVG or take a screenshot instead.'
      );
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
    schedule();
  });

  for (const button of templateButtons) {
    button.addEventListener('click', () => {
      autoFit = true;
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

  const initial = templateButtons.find((button) => button.getAttribute('aria-pressed') === 'true');
  if (syntaxLabel && initial) syntaxLabel.textContent = initial.dataset.syntax ?? DEFAULT_TEMPLATE;
  void render();
}

export {};
