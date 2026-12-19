import {
  EMPTY_MEMORY,
  KEYPAD,
  MEMORY_KEYS,
  applyMemory,
  backspace,
  evaluate,
  findKeyByKeyboard,
  formatNumber,
  groupThousands,
  insertValue,
  pushHistory,
  type CalcKey,
  type CalcMemory,
  type CalcError,
  type HistoryEntry,
  type MemoryAction
} from '../lib/calc';

/**
 * 网页计算器工作区。
 *
 * 没有第三方依赖：求值走 `src/lib/calc.ts` 里的自写分词 + 调度场 + RPN，所以这里
 * 只负责「表达式字符串 ↔ 界面」这一层 —— 按键插入、键盘映射、历史与记忆键。
 *
 * 显示分两行：上面是用户正在编辑的表达式，下面是结果。结果行有两种身份：
 * 还没按等号时它是实时预览（灰字），按过等号后它才是正式结果（亮字）。
 */

const root = document.querySelector<HTMLElement>('[data-calc]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const display = root.querySelector<HTMLInputElement>('[data-expression]');
  const resultLine = root.querySelector<HTMLElement>('[data-result]');
  const memoryLine = root.querySelector<HTMLElement>('[data-memory]');
  const errorLine = root.querySelector<HTMLElement>('[data-error]');
  const keypad = root.querySelector<HTMLElement>('[data-keypad]');
  const memoryPad = root.querySelector<HTMLElement>('[data-memory-pad]');
  const historyList = root.querySelector<HTMLOListElement>('[data-history]');
  const historyClear = root.querySelector<HTMLButtonElement>('[data-history-clear]');

  const ERROR_TEXT: Record<CalcError, { en: string; zh: string }> = {
    empty: { en: 'Nothing to calculate yet.', zh: '还没有可计算的内容。' },
    syntax: { en: 'That expression has a typo in it.', zh: '表达式里有写错的地方。' },
    unbalanced: { en: 'A bracket is not closed.', zh: '括号没有配对。' },
    'divide-by-zero': { en: 'Cannot divide by zero.', zh: '不能除以 0。' },
    overflow: { en: 'The result is out of range.', zh: '结果超出可表示的范围。' },
    'trailing-operator': { en: 'The expression ends with an operator.', zh: '表达式以运算符结尾。' }
  };

  let expression = '';
  let memory: CalcMemory = { ...EMPTY_MEMORY };
  let history: HistoryEntry[] = [];
  /** 按过等号后，下一次输入数字应当从头开始，而不是接在结果后面。 */
  let settled = false;

  const syncMemoryLine = () => {
    if (!memoryLine) return;
    memoryLine.textContent = memory.active ? `M = ${groupThousands(formatNumber(memory.value))}` : '';
    memoryLine.hidden = !memory.active;
  };

  const setError = (code: CalcError | null) => {
    if (!errorLine) return;
    errorLine.textContent = code ? ERROR_TEXT[code][zh ? 'zh' : 'en'] : '';
    errorLine.hidden = code === null;
    root.dataset.hasError = code ? 'true' : 'false';
  };

  /** 结果行：`settled` 为真时是正式结果，否则是实时预览。 */
  const showResult = (value: number, official: boolean) => {
    if (!resultLine) return;
    resultLine.textContent = groupThousands(formatNumber(value));
    resultLine.dataset.official = official ? 'true' : 'false';
  };

  const refresh = () => {
    if (display && display.value !== expression) display.value = expression;

    if (expression.trim() === '') {
      if (resultLine) {
        resultLine.textContent = '0';
        resultLine.dataset.official = 'false';
      }
      setError(null);
      return;
    }

    const evaluated = evaluate(expression);
    if (evaluated.ok) {
      setError(null);
      showResult(evaluated.value, settled);
      return;
    }
    // 没按等号时，写到一半的表达式不算错误，只是还没有预览。
    if (!settled) {
      setError(null);
      if (resultLine) {
        resultLine.textContent = '';
        resultLine.dataset.official = 'false';
      }
      return;
    }
    setError(evaluated.error ?? 'syntax');
  };

  const renderHistory = () => {
    if (!historyList) return;
    historyList.textContent = '';
    for (const [index, item] of history.entries()) {
      const row = document.createElement('li');
      row.className = 'calc-history-item';

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'calc-history-button';
      button.dataset.historyIndex = String(index);
      button.title = text('Put this result back in the expression', '把这个结果填回表达式');

      const head = document.createElement('span');
      head.className = 'calc-history-expression';
      head.textContent = item.expression;

      const tail = document.createElement('span');
      tail.className = 'calc-history-result';
      tail.textContent = `= ${groupThousands(item.display)}`;

      button.append(head, tail);
      row.append(button);
      historyList.append(row);
    }
    if (historyClear) historyClear.disabled = history.length === 0;
    const empty = root.querySelector<HTMLElement>('[data-history-empty]');
    if (empty) empty.hidden = history.length > 0;
  };

  const commit = () => {
    const evaluated = evaluate(expression);
    settled = true;
    if (!evaluated.ok) {
      setError(evaluated.error ?? 'syntax');
      if (resultLine) {
        resultLine.textContent = '';
        resultLine.dataset.official = 'false';
      }
      return;
    }
    showResult(evaluated.value, true);
    setError(null);
    history = pushHistory(history, {
      expression: evaluated.expression,
      result: evaluated.value,
      display: formatNumber(evaluated.value)
    });
    renderHistory();
  };

  const insert = (value: string) => {
    // 等号之后直接输入数字：从新表达式开始；输入运算符：接着结果往下算。
    if (settled) {
      const previous = evaluate(expression);
      const startsFresh = /^[0-9.]$/.test(value);
      if (startsFresh) expression = '';
      else if (previous.ok) expression = formatNumber(previous.value);
      settled = false;
    }
    expression += value;
    refresh();
  };

  const setExpression = (value: string) => {
    expression = value;
    settled = false;
    refresh();
  };

  const runAction = (action: NonNullable<CalcKey['action']>) => {
    if (action === 'clear') {
      expression = '';
      settled = false;
      refresh();
      return;
    }
    if (action === 'backspace') {
      if (settled) {
        expression = '';
        settled = false;
      } else {
        expression = backspace(expression);
      }
      refresh();
      return;
    }
    commit();
  };

  /* ------------------------------------------------------------------ keypad */

  if (keypad) {
    for (const key of KEYPAD) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'calc-key';
      button.dataset.keyId = key.id;
      button.dataset.tone = key.tone ?? 'digit';
      button.textContent = key.label;
      if (key.span) button.style.gridColumn = `span ${key.span}`;
      keypad.append(button);
    }
  }

  keypad?.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-key-id]');
    if (!button) return;
    const key = KEYPAD.find((entry) => entry.id === button.dataset.keyId);
    if (!key) return;
    if (key.action) runAction(key.action);
    else if (key.insert) insert(key.insert);
  });

  if (memoryPad) {
    for (const entry of MEMORY_KEYS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'calc-key is-memory';
      button.dataset.memoryAction = entry.action;
      button.textContent = entry.label;
      memoryPad.append(button);
    }
  }

  memoryPad?.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-memory-action]');
    if (!button) return;
    const action = button.dataset.memoryAction as MemoryAction;
    const evaluated = evaluate(expression);
    const outcome = applyMemory(memory, action, evaluated.ok ? evaluated.value : null);
    memory = outcome.memory;
    if (outcome.insert !== null) setExpression(insertValue(expression, outcome.insert));
    syncMemoryLine();
  });

  /* ----------------------------------------------------------------- editing */

  display?.addEventListener('input', () => {
    setExpression(display.value);
  });

  display?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setExpression('');
    }
  });

  historyList?.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-history-index]');
    if (!button) return;
    const entry = history[Number(button.dataset.historyIndex ?? -1)];
    if (!entry) return;
    setExpression(insertValue(expression, entry.result));
  });

  historyClear?.addEventListener('click', () => {
    history = [];
    renderHistory();
  });

  // 键盘直接可用：页面上没有别的输入框时接管全部按键，避免用户还要先点一下。
  document.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement | null;
    const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
    if (typing) return;

    const key = findKeyByKeyboard(event.key);
    if (!key) return;
    event.preventDefault();
    if (key.action) runAction(key.action);
    else if (key.insert) insert(key.insert);
  });

  syncMemoryLine();
  refresh();
  renderHistory();
}
