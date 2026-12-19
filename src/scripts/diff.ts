/**
 * JSON 对比 / 文本对比的界面接线。
 *
 * 两件事：
 *   1. 每次输入后按行对齐，在**输入框背后的染色层**上把删除标红、新增标蓝；
 *   2. 让染色层跟着编辑框滚动，否则滚两下颜色就和文字错位。
 *
 * 染色层是垫在 textarea 下面的独立 div：textarea 背景透明、文字照常显示，
 * 行高与内边距必须和染色行完全一致 —— 这套对齐参数统一写在 CSS 变量里。
 */

import { alignLines } from '../lib/json-diff';

const root = document.querySelector<HTMLElement>('[data-diff]');

if (root) {
  const mode = root.dataset.mode === 'text' ? 'text' : 'json';
  const zh = root.dataset.locale === 'zh';
  const left = root.querySelector<HTMLTextAreaElement>('[data-side="left"]');
  const right = root.querySelector<HTMLTextAreaElement>('[data-side="right"]');
  const leftTints = root.querySelector<HTMLElement>('[data-tints="left"]');
  const rightTints = root.querySelector<HTMLElement>('[data-tints="right"]');
  const stat = root.querySelector<HTMLElement>('[data-stat]');
  const badgeLeft = root.querySelector<HTMLElement>('[data-badge="left"]');
  const badgeRight = root.querySelector<HTMLElement>('[data-badge="right"]');

  /** JSON 模式下，某一侧解析失败就把按钮样的提示挂到该侧的标题栏。 */
  const isValidJson = (text: string): boolean => {
    if (text.trim() === '') return true;
    try {
      JSON.parse(text);
      return true;
    } catch {
      return false;
    }
  };

  const setBadge = (node: HTMLElement | null, visible: boolean) => {
    if (!node) return;
    node.hidden = !visible;
    node.textContent = visible ? (zh ? 'JSON 无效' : 'Invalid JSON') : '';
  };

  /*
   * 只画**本侧真实存在**的行：对齐用的空白占位必须丢掉。
   * 原因很简单 —— 编辑框里没有占位行，染色层一旦多出几行，颜色就会比文字低几行，
   * 那比不染色更糟。对齐信息用来判定「哪行删了 / 哪行加了」，不参与排版。
   */
  const rows = (list: { line: number | null; tone: string }[]) =>
    list
      .filter((row) => row.tone !== 'blank')
      .map((row) => `<div class="df-row" data-tone="${row.tone}"><span class="df-num">${row.line ?? ''}</span></div>`)
      .join('');

  const paints = () => {
    if (!left || !right) return;
    const result = alignLines(left.value, right.value, { normalize: mode === 'json' ? 'trim' : 'none' });
    if (leftTints) leftTints.innerHTML = rows(result.left);
    if (rightTints) rightTints.innerHTML = rows(result.right);

    if (stat) {
      const empty = left.value === '' && right.value === '';
      stat.textContent = empty
        ? ''
        : zh
          ? `+${result.added} 行 · −${result.removed} 行`
          : `+${result.added} · −${result.removed}`;
    }
    if (mode === 'json') {
      setBadge(badgeLeft, !isValidJson(left.value));
      setBadge(badgeRight, !isValidJson(right.value));
    }
    syncScroll();
  };

  /** 染色层跟着编辑框走：竖向由 scrollTop 决定，横向不需要（行背景铺满整宽）。 */
  const syncScroll = () => {
    const align = (input: HTMLTextAreaElement | null, tints: HTMLElement | null) => {
      if (!input || !tints) return;
      tints.style.transform = `translateY(${-input.scrollTop}px)`;
    };
    align(left, leftTints);
    align(right, rightTints);
  };

  let timer = 0;
  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(paints, 110);
  };

  [left, right].forEach((input) => {
    input?.addEventListener('input', schedule);
    input?.addEventListener('scroll', syncScroll, { passive: true });
  });

  root.querySelector('.df-sample')?.addEventListener('click', () => {
    if (!left || !right) return;
    left.value = root.dataset.sampleLeft ?? '';
    right.value = root.dataset.sampleRight ?? '';
    paints();
  });

  root.querySelector('.df-clear')?.addEventListener('click', () => {
    if (!left || !right) return;
    left.value = '';
    right.value = '';
    paints();
    left.focus();
  });

  if (left && right && left.value === '' && right.value === '') {
    left.value = root.dataset.sampleLeft ?? '';
    right.value = root.dataset.sampleRight ?? '';
  }
  paints();
}
