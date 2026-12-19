/**
 * 网页计算器的纯逻辑层：分词 → 调度场 → 逆波兰求值。
 *
 * 刻意不用 `eval` 或 `Function`：那既会把用户输入当代码执行，也没法正确处理
 * 「一元负号」「百分号」这类计算器语义。这里的每一步都返回结构化结果，所以能在
 * Node 里逐条断言（`npm run verify:calc`）。
 *
 * 三个约定：
 *
 * 1. 页码式的极简错误模型：不抛异常，只返回 `error` 码，由界面按当前语言渲染。
 * 2. 百分号不是「除以 100」那么简单。物理计算器的行为是 `100+10%` = 110、
 *    `100×10%` = 10 —— 加减法里它是「左操作数的百分之几」，乘除法里它才是纯数值。
 *    实现上用一枚「这个值来自百分号」的标记在求值栈里跟着走。
 * 3. 一元负号的优先级高于乘除但低于括号，且右结合，这样 `-3+2` = -1、`2*-3` = -6。
 */

export type CalcError =
  | 'empty'
  | 'syntax'
  | 'unbalanced'
  | 'divide-by-zero'
  | 'overflow'
  | 'trailing-operator';

export interface NumberToken {
  type: 'number';
  value: number;
}
export interface OperatorToken {
  type: 'operator';
  /** `neg` 是一元负号，与二元减号是两个词。 */
  value: '+' | '-' | '*' | '/' | 'neg';
}
export interface ParenToken {
  type: 'lparen' | 'rparen';
}
export interface PercentToken {
  type: 'percent';
}
export type Token = NumberToken | OperatorToken | ParenToken | PercentToken;

export interface TokenizeResult {
  tokens: Token[];
  error?: CalcError;
}

export interface EvalResult {
  ok: boolean;
  value: number;
  /** 输入被归一化后的样子（全角转半角、× ÷ 转 ASCII），用于回显与历史。 */
  expression: string;
  error?: CalcError;
}

export const MAX_INPUT_LENGTH = 512;

/**
 * 全角与常见数学符号统一成 ASCII。
 *
 * 中文输入法下用户打出来的是 `１２３＋４（５）`、`6×7`、`8÷2`，粘贴进来也必须能算。
 */
export const normaliseInput = (input: string): string =>
  (input ?? '')
    .replace(/[\uFF10-\uFF19]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/[\uFF0B\uFF0D\uFF0A\uFF0F]/g, (char) => ({ '＋': '+', '－': '-', '＊': '*', '／': '/' })[char] ?? char)
    .replace(/[\uFF08\uFF09]/g, (char) => (char === '（' ? '(' : ')'))
    .replace(/[\u2212\u2013\u2014\uFF0D]/g, '-')
    .replace(/[×✕✖]/g, '*')
    .replace(/[÷∕]/g, '/')
    .replace(/[．。]/g, '.')
    .replace(/[，、]/g, '')
    .replace(/[\u00A0\u3000]/g, ' ')
    .replace(/[＋]/g, '+')
    .trim();

const isDigit = (char: string) => char >= '0' && char <= '9';

/** 一元负号的判定：出现在开头，或紧跟在运算符、左括号之后。 */
const isUnaryPosition = (previous: Token | undefined): boolean =>
  previous === undefined || previous.type === 'operator' || previous.type === 'lparen';

export const tokenize = (input: string): TokenizeResult => {
  const source = normaliseInput(input);
  const tokens: Token[] = [];
  let index = 0;

  while (index < source.length) {
    const char = source[index];

    if (char === ' ') {
      index += 1;
      continue;
    }

    if (isDigit(char) || char === '.') {
      let end = index;
      let seenDot = false;
      while (end < source.length && (isDigit(source[end]) || (source[end] === '.' && !seenDot))) {
        if (source[end] === '.') seenDot = true;
        end += 1;
      }
      const text = source.slice(index, end);
      const value = Number(text);
      // `1.2.3` 会在上面被截成 `1.2` 再遇到 `.3`，这里只挡真正的空数字与坏点号。
      if (text === '.' || !Number.isFinite(value)) return { tokens, error: 'syntax' };
      tokens.push({ type: 'number', value });
      index = end;
      continue;
    }

    if (char === '+' || char === '-' || char === '*' || char === '/') {
      const previous = tokens[tokens.length - 1];
      if (isUnaryPosition(previous)) {
        // 处在「需要一个操作数」的位置：减号是一元负号，加号无意义可丢，
        // 乘除号则说明用户少打了一个数（`1+*2`），直接判语法错误。
        if (char === '-') tokens.push({ type: 'operator', value: 'neg' });
        else if (char !== '+') return { tokens, error: 'syntax' };
        index += 1;
        continue;
      }
      tokens.push({ type: 'operator', value: char });
      index += 1;
      continue;
    }

    if (char === '(') {
      tokens.push({ type: 'lparen' });
      index += 1;
      continue;
    }

    if (char === ')') {
      tokens.push({ type: 'rparen' });
      index += 1;
      continue;
    }

    if (char === '%') {
      tokens.push({ type: 'percent' });
      index += 1;
      continue;
    }

    return { tokens, error: 'syntax' };
  }

  return { tokens };
};

const PRECEDENCE: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, neg: 3 };
const RIGHT_ASSOCIATIVE = new Set(['neg']);

export interface ShuntResult {
  rpn: Token[];
  error?: CalcError;
}

export const toRpn = (tokens: Token[]): ShuntResult => {
  const output: Token[] = [];
  const stack: Token[] = [];

  for (const token of tokens) {
    if (token.type === 'number' || token.type === 'percent') {
      output.push(token);
      continue;
    }
    if (token.type === 'operator') {
      while (stack.length > 0) {
        const top = stack[stack.length - 1];
        if (top.type !== 'operator') break;
        const higher = PRECEDENCE[top.value] > PRECEDENCE[token.value];
        const equal = PRECEDENCE[top.value] === PRECEDENCE[token.value];
        if (higher || (equal && !RIGHT_ASSOCIATIVE.has(token.value))) output.push(stack.pop() as Token);
        else break;
      }
      stack.push(token);
      continue;
    }
    if (token.type === 'lparen') {
      stack.push(token);
      continue;
    }
    // rparen：把括号内的运算符全部弹出
    let matched = false;
    while (stack.length > 0) {
      const top = stack.pop() as Token;
      if (top.type === 'lparen') {
        matched = true;
        break;
      }
      output.push(top);
    }
    if (!matched) return { rpn: output, error: 'unbalanced' };
  }

  while (stack.length > 0) {
    const top = stack.pop() as Token;
    if (top.type === 'lparen') return { rpn: output, error: 'unbalanced' };
    output.push(top);
  }

  return { rpn: output };
};

interface RpnValue {
  value: number;
  /** 这个值是不是由百分号产生的 —— 决定它在加减法里按「百分之几」解释。 */
  percent: boolean;
}

export interface RpnResult {
  value: number;
  error?: CalcError;
}

export const evaluateRpn = (rpn: Token[]): RpnResult => {
  const stack: RpnValue[] = [];

  for (const token of rpn) {
    if (token.type === 'number') {
      stack.push({ value: token.value, percent: false });
      continue;
    }
    if (token.type === 'percent') {
      const operand = stack.pop();
      if (!operand) return { value: 0, error: 'syntax' };
      stack.push({ value: operand.value / 100, percent: true });
      continue;
    }
    if (token.type === 'operator') {
      if (token.value === 'neg') {
        const operand = stack.pop();
        if (!operand) return { value: 0, error: 'syntax' };
        stack.push({ value: -operand.value, percent: false });
        continue;
      }
      const right = stack.pop();
      const left = stack.pop();
      if (!left || !right) return { value: 0, error: 'syntax' };

      let value: number;
      switch (token.value) {
        case '+':
          // `100+10%` = 110：右操作数是百分号时，按左操作数的百分比算。
          value = right.percent ? left.value + left.value * right.value : left.value + right.value;
          break;
        case '-':
          value = right.percent ? left.value - left.value * right.value : left.value - right.value;
          break;
        case '*':
          value = left.value * right.value;
          break;
        default:
          if (right.value === 0) return { value: 0, error: 'divide-by-zero' };
          value = left.value / right.value;
      }
      if (!Number.isFinite(value)) return { value: 0, error: 'overflow' };
      stack.push({ value, percent: false });
      continue;
    }
    return { value: 0, error: 'syntax' };
  }

  if (stack.length !== 1) return { value: 0, error: 'syntax' };
  return { value: stack[0].value };
};

export const evaluate = (input: string): EvalResult => {
  const expression = normaliseInput(input);
  if (expression === '') return { ok: false, value: 0, expression, error: 'empty' };
  if (expression.length > MAX_INPUT_LENGTH) return { ok: false, value: 0, expression, error: 'syntax' };

  const { tokens, error } = tokenize(expression);
  if (error) return { ok: false, value: 0, expression, error };
  if (tokens.length === 0) return { ok: false, value: 0, expression, error: 'empty' };

  const last = tokens[tokens.length - 1];
  if (last.type === 'operator' || last.type === 'lparen') {
    return { ok: false, value: 0, expression, error: 'trailing-operator' };
  }

  const { rpn, error: shuntError } = toRpn(tokens);
  if (shuntError) return { ok: false, value: 0, expression, error: shuntError };

  const { value, error: evalError } = evaluateRpn(rpn);
  if (evalError) return { ok: false, value: 0, expression, error: evalError };

  return { ok: true, value, expression };
};

/** 边打字边出结果：算不出来就返回 null，界面据此显示实时预览。 */
export const previewResult = (input: string): number | null => {
  const result = evaluate(input);
  return result.ok ? result.value : null;
};

/* -------------------------------------------------------------------------- */
/* 显示                                                                        */
/* -------------------------------------------------------------------------- */

export const SIGNIFICANT_DIGITS = 12;
const EXPONENT_ABOVE = 1e12;
const EXPONENT_BELOW = 1e-9;

/**
 * 把浮点结果变成人能读的字符串。
 *
 * 关键是先按有效位数收敛再转字符串：`0.1 + 0.2` 的双精度结果是
 * 0.30000000000000004，直接显示会显得计算器坏了。超出 12 位有效数字就改用科学
 * 计数法，免得出现一屏数字。
 */
export const formatNumber = (value: number, significant = SIGNIFICANT_DIGITS): string => {
  if (Number.isNaN(value)) return 'NaN';
  if (!Number.isFinite(value)) return value > 0 ? '∞' : '-∞';
  if (value === 0) return '0';

  const magnitude = Math.abs(value);
  if (magnitude >= EXPONENT_ABOVE || magnitude < EXPONENT_BELOW) {
    return trimExponential(value.toExponential(Math.min(significant - 1, 9)));
  }

  const rounded = Number(value.toPrecision(significant));
  // toPrecision 之后仍可能带出浮点尾巴（如 4.000000000000001e-8），再收敛一次。
  const text = String(Number(rounded.toPrecision(significant)));
  return text.includes('e') ? trimExponential(text) : text;
};

// 只去掉尾随的零，保留 `e+13` 里的加号：`1e13` 这种写法不常见，容易看错。
const trimExponential = (text: string): string => text.replace(/\.?0+e/, 'e');

/** 给整数部分加千位分隔符；小数、负号与科学计数法都原样保留。 */
export const groupThousands = (text: string): string => {
  if (text.includes('e') || text.includes('E')) return text;
  const match = /^(-?)(\d+)(\.\d+)?$/.exec(text);
  if (!match) return text;
  const [, sign, integer, fraction = ''] = match;
  return `${sign}${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction}`;
};

/* -------------------------------------------------------------------------- */
/* 内存与历史                                                                  */
/* -------------------------------------------------------------------------- */

export type MemoryAction = 'clear' | 'recall' | 'add' | 'subtract';

export interface CalcMemory {
  value: number;
  /** 存过东西才为真：M+ / MR 在没有记忆时应表现为空。 */
  active: boolean;
}

export const EMPTY_MEMORY: CalcMemory = { value: 0, active: false };

/**
 * 记忆键。返回新的记忆状态与「要不要把某个数填回输入框」——
 * 只有 MR 会回填，M+ / M- / MC 都不动当前输入。
 */
export const applyMemory = (
  memory: CalcMemory,
  action: MemoryAction,
  current: number | null
): { memory: CalcMemory; insert: number | null } => {
  switch (action) {
    case 'clear':
      return { memory: { ...EMPTY_MEMORY }, insert: null };
    case 'recall':
      return { memory: { ...memory }, insert: memory.active ? memory.value : null };
    case 'add':
    case 'subtract': {
      if (current === null || !Number.isFinite(current)) return { memory: { ...memory }, insert: null };
      const delta = action === 'add' ? current : -current;
      return { memory: { value: memory.value + delta, active: true }, insert: null };
    }
    default:
      return { memory: { ...memory }, insert: null };
  }
};

export interface HistoryEntry {
  expression: string;
  result: number;
  /** 展示用文本，保留当时的格式化结果，改动格式化规则也不会串改历史。 */
  display: string;
}

export const HISTORY_LIMIT = 30;

/** 新记录放最前；重复的「表达式 + 结果」只留一条，免得连点等号刷屏。 */
export const pushHistory = (history: HistoryEntry[], entry: HistoryEntry, limit = HISTORY_LIMIT): HistoryEntry[] => {
  const deduped = history.filter(
    (item) => !(item.expression === entry.expression && item.result === entry.result)
  );
  return [entry, ...deduped].slice(0, limit);
};

/**
 * 把一个数值插到表达式末尾（MR 回填、历史回填都走它）。
 *
 * 末尾已经是一个操作数（数字、右括号、百分号）时补一个乘号 —— 否则 `1+2` 回填 5
 * 会变成 `1+25`，那是错的；`1+2` 想接上 5，数学上只有 `1+2*5` 说得通。负数加括号，
 * 免得 `1--5` 这种写法被自己的分词器解读成别的意思。
 */
export const insertValue = (expression: string, value: number): string => {
  const text = formatNumber(value);
  const trimmed = (expression ?? '').trimEnd();
  // 开头就是一元负号的合法位置，不必加括号；接在别的操作数后面才需要，否则
  // `1+` 后面跟 `-5` 会写成 `1+-5`，虽然能算但读起来别扭。
  if (trimmed === '') return text;
  const safe = text.startsWith('-') ? `(${text})` : text;
  return /[0-9)%]/.test(trimmed[trimmed.length - 1]) ? `${trimmed}*${safe}` : `${trimmed}${safe}`;
};

/** 退格：删掉一个字符；若末尾是 `neg` 造成的括号组则整组删掉。 */
export const backspace = (expression: string): string => {
  const text = expression ?? '';
  const wrapped = /\(\s*-[0-9.]*\s*\)$/.exec(text);
  if (wrapped) return text.slice(0, wrapped.index);
  return text.slice(0, -1);
};

/* -------------------------------------------------------------------------- */
/* 按键                                                                        */
/* -------------------------------------------------------------------------- */

export interface CalcKey {
  id: string;
  label: string;
  /** 插入到表达式里的文本；`=`、`C` 等动作键没有它。 */
  insert?: string;
  action?: 'equals' | 'clear' | 'backspace';
  /** 键盘上等价于这个键的按键（`KeyboardEvent.key`）。 */
  keys?: string[];
  tone?: 'operator' | 'action' | 'equals' | 'digit';
  /** 用 CSS 网格跨几列。 */
  span?: number;
}

export const KEYPAD: CalcKey[] = [
  { id: 'clear', label: 'C', action: 'clear', keys: ['Escape', 'c', 'C'], tone: 'action' },
  { id: 'paren-open', label: '(', insert: '(', keys: ['('], tone: 'action' },
  { id: 'paren-close', label: ')', insert: ')', keys: [')'], tone: 'action' },
  { id: 'backspace', label: '⌫', action: 'backspace', keys: ['Backspace', 'Delete'], tone: 'action' },

  { id: 'digit-7', label: '7', insert: '7', keys: ['7'], tone: 'digit' },
  { id: 'digit-8', label: '8', insert: '8', keys: ['8'], tone: 'digit' },
  { id: 'digit-9', label: '9', insert: '9', keys: ['9'], tone: 'digit' },
  { id: 'divide', label: '÷', insert: '/', keys: ['/'], tone: 'operator' },

  { id: 'digit-4', label: '4', insert: '4', keys: ['4'], tone: 'digit' },
  { id: 'digit-5', label: '5', insert: '5', keys: ['5'], tone: 'digit' },
  { id: 'digit-6', label: '6', insert: '6', keys: ['6'], tone: 'digit' },
  { id: 'multiply', label: '×', insert: '*', keys: ['*', 'x'], tone: 'operator' },

  { id: 'digit-1', label: '1', insert: '1', keys: ['1'], tone: 'digit' },
  { id: 'digit-2', label: '2', insert: '2', keys: ['2'], tone: 'digit' },
  { id: 'digit-3', label: '3', insert: '3', keys: ['3'], tone: 'digit' },
  { id: 'subtract', label: '−', insert: '-', keys: ['-'], tone: 'operator' },

  { id: 'digit-0', label: '0', insert: '0', keys: ['0'], tone: 'digit' },
  { id: 'dot', label: '.', insert: '.', keys: ['.'], tone: 'digit' },
  { id: 'percent', label: '%', insert: '%', keys: ['%'], tone: 'action' },
  { id: 'add', label: '+', insert: '+', keys: ['+'], tone: 'operator' },

  { id: 'equals', label: '=', action: 'equals', keys: ['Enter', '='], tone: 'equals', span: 4 }
];

export const findKeyByKeyboard = (key: string): CalcKey | undefined =>
  KEYPAD.find((entry) => entry.keys?.includes(key));

export const MEMORY_KEYS: Array<{ action: MemoryAction; label: string }> = [
  { action: 'clear', label: 'MC' },
  { action: 'recall', label: 'MR' },
  { action: 'add', label: 'M+' },
  { action: 'subtract', label: 'M−' }
];

/** 错误码到文案的映射放在组件层做，这里只给一个稳定的顺序便于断言。 */
export const CALC_ERRORS: CalcError[] = ['empty', 'syntax', 'unbalanced', 'divide-by-zero', 'overflow', 'trailing-operator'];
