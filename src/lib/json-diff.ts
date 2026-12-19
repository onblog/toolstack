/**
 * JSON 对比的纯逻辑层。
 *
 * 与「文本对比」的区别正是这个工具存在的理由：文本 diff 只看行，JSON 的键顺序、
 * 缩进、数组元素的增删在文本层面都是「整行变化」，人得自己读。这里先把两侧解析成
 * 值，再按结构比较：
 *
 * - 对象的键是无序的，所以先取键的并集，逐个键递归 —— 键顺序变了但内容没变时，
 *   默认不报差异（可用选项要求报出来）。
 * - 数组默认按**内容**对齐（对每个元素的规范序列化跑一次 LCS），所以在中间插入一项
 *   之后，后面的项不会被误报成「全部改变」；LCS 没配上的元素再按顺序两两配对递归，
 *   于是「列表里某项的字段变了」会给出 `$.items[0].name` 这样的精确位置，而不是一删一增。
 *   也可以切换成按下标逐个比。
 * - 每条差异都带一个 JSONPath 形式的位置（`$.items[2].name`），点开就能定位。
 *
 * 全部返回结构化数据，不抛异常、不含文案，因此可以在 Node 里逐条断言。
 */

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface ParseFailure {
  ok: false;
  /** 引擎给出的原始错误文本（英文，来自 JSON.parse），仅用于排查。 */
  raw: string;
  line: number;
  column: number;
  /** 出错位置前的一小段上下文，用于在界面上展示。 */
  snippet: string;
}

export interface ParseSuccess {
  ok: true;
  value: JsonValue;
}

export type ParseOutcome = ParseSuccess | ParseFailure;

/**
 * 解析 JSON，并把 `JSON.parse` 的位置信息折算成行列。
 *
 * 不同 V8 版本的报错文本不一样（老版本只有 `position 42`，新版本直接给 `line 3 column 5`），
 * 所以两种格式都试着读，读不到就退回第 1 行第 1 列 —— 宁可不精确，也不要报错。
 */
export const parseJson = (text: string): ParseOutcome => {
  const source = text ?? '';
  if (source.trim() === '') {
    return { ok: false, raw: 'empty', line: 1, column: 1, snippet: '' };
  }
  try {
    return { ok: true, value: JSON.parse(source) as JsonValue };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const lineColumn = /line (\d+) column (\d+)/.exec(raw);
    const position = /position (\d+)/.exec(raw);

    let line = 1;
    let column = 1;
    if (lineColumn) {
      line = Number(lineColumn[1]);
      column = Number(lineColumn[2]);
    } else if (position) {
      const offset = Number(position[1]);
      const before = source.slice(0, offset);
      const breaks = before.split('\n');
      line = breaks.length;
      column = breaks[breaks.length - 1].length + 1;
    }

    const lines = source.split('\n');
    return { ok: false, raw, line, column, snippet: (lines[line - 1] ?? '').slice(0, 120) };
  }
};

/* -------------------------------------------------------------------------- */
/* 比较                                                                        */
/* -------------------------------------------------------------------------- */

export type ChangeKind = 'added' | 'removed' | 'changed' | 'reordered';

export type ArrayMode = 'lcs' | 'index';

export interface DiffOptions {
  /** `lcs`（默认）按内容对齐数组，`index` 按下标逐个比。 */
  arrayMode: ArrayMode;
  /** 字符串比较是否区分大小写。 */
  caseSensitive: boolean;
  /** 数值容差：差值不超过它就算相等，0 表示严格相等。 */
  numberTolerance: number;
  /** 是否把「键的顺序变了」也算作一条差异。 */
  reportKeyOrder: boolean;
}

export const DEFAULT_DIFF_OPTIONS: DiffOptions = {
  arrayMode: 'lcs',
  caseSensitive: true,
  numberTolerance: 0,
  reportKeyOrder: false
};

export interface JsonChange {
  kind: ChangeKind;
  /** JSONPath 风格的位置，根为 `$`。 */
  path: string;
  /** 左侧的值；`added` 时为 undefined。 */
  left?: JsonValue;
  /** 右侧的值；`removed` 时为 undefined。 */
  right?: JsonValue;
  /** `reordered` 专用：两侧的键顺序。 */
  leftKeys?: string[];
  rightKeys?: string[];
  /** 数组里对应的下标，便于界面提示「第几项」。 */
  leftIndex?: number;
  rightIndex?: number;
}

export const formatPath = (segments: Array<string | number>): string => {
  if (segments.length === 0) return '$';
  return segments.reduce<string>((accumulator, segment) => {
    if (typeof segment === 'number') return `${accumulator}[${segment}]`;
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(segment) ? `${accumulator}.${segment}` : `${accumulator}["${segment}"]`;
  }, '$');
};

/** 深拷贝并按键名排序，用于「两个值在结构上是否相同」的判断（键顺序不影响结果）。 */
export const canonicalise = (value: JsonValue): JsonValue => {
  if (Array.isArray(value)) return value.map(canonicalise);
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return Object.fromEntries(entries.map(([key, item]) => [key, canonicalise(item)]));
  }
  return value;
};

export const canonicalJson = (value: JsonValue): string => JSON.stringify(canonicalise(value));

const typeOf = (value: JsonValue): string => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
};

const scalarEquals = (left: JsonValue, right: JsonValue, options: DiffOptions): boolean => {
  if (typeof left === 'number' && typeof right === 'number') {
    if (left === right) return true;
    const tolerance = Math.abs(options.numberTolerance);
    return tolerance > 0 && Math.abs(left - right) <= tolerance;
  }
  if (typeof left === 'string' && typeof right === 'string' && !options.caseSensitive) {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
};

/**
 * 数组对齐用的「匹配键」。
 *
 * 只做两种规范化：键排序（结构相等）与可选的大小写折叠。**数值容差不参与**——
 * 容差比较不满足传递性，没法做成稳定的键；若硬用「按容差分桶」，跨桶边界的两个数
 * （容差 0.1 时的 1.14 与 1.24）会被判成不同元素，反而多报一对增删。所以对齐一律按
 * 结构精确匹配，容差只作用于标量比较：容差内但结构不同的数组元素会显示为一条删除 +
 * 一条新增，这是可预期的行为。
 */
const matchKey = (value: JsonValue, options: DiffOptions): string => {
  if (!options.caseSensitive && typeof value === 'string') return JSON.stringify(value.toLowerCase());
  return canonicalJson(value);
};

interface Alignment {
  /** 左侧下标 → 右侧下标。 */
  pairs: Array<[number, number]>;
  removed: number[];
  added: number[];
}

/**
 * 用最长公共子序列对齐两个数组。`n × m` 上限用于挡住病态输入：
 * 1000 × 1000 的二维表就是 100 万个格子，浏览器还能接受，再多就该提示用户了。
 */
export const alignArrays = (left: JsonValue[], right: JsonValue[], options: DiffOptions): Alignment => {
  const a = left.map((value) => matchKey(value, options));
  const b = right.map((value) => matchKey(value, options));
  const n = a.length;
  const m = b.length;

  if (n * m > 1_000_000) {
    // 退化处理：超出预算时按下标配对，剩下的算增删。
    const pairs: Array<[number, number]> = [];
    for (let index = 0; index < Math.min(n, m); index += 1) pairs.push([index, index]);
    return {
      pairs,
      removed: Array.from({ length: Math.max(0, n - m) }, (_, index) => m + index),
      added: Array.from({ length: Math.max(0, m - n) }, (_, index) => n + index)
    };
  }

  const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const pairs: Array<[number, number]> = [];
  const removed: number[] = [];
  const added: number[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      removed.push(i);
      i += 1;
    } else {
      added.push(j);
      j += 1;
    }
  }
  while (i < n) {
    removed.push(i);
    i += 1;
  }
  while (j < m) {
    added.push(j);
    j += 1;
  }

  return { pairs, removed, added };
};

const diffValues = (
  left: JsonValue,
  right: JsonValue,
  segments: Array<string | number>,
  options: DiffOptions,
  changes: JsonChange[],
  /**
   * 数组下标。**键名必须与 JsonChange 的值字段区分开**：早先用 `{ left, right }`，
   * 结果终端那条 `{ kind, path, left, right, ...indexes }` 把真实值原地覆盖成了下标，
   * 界面上显示成 `$[1]: 1 → 1` —— 而只断言「种类 + 路径」的测试完全看不出来。
   */
  indexes: { leftIndex?: number; rightIndex?: number }
): void => {
  const path = formatPath(segments);

  if (scalarEquals(left, right, options) && typeOf(left) === typeOf(right)) return;

  if (Array.isArray(left) && Array.isArray(right)) {
    if (options.arrayMode === 'index') {
      const length = Math.max(left.length, right.length);
      for (let index = 0; index < length; index += 1) {
        const hasLeft = index < left.length;
        const hasRight = index < right.length;
        if (hasLeft && hasRight) {
          diffValues(left[index], right[index], [...segments, index], options, changes, {
            leftIndex: index,
            rightIndex: index
          });
        } else if (hasLeft) {
          changes.push({ kind: 'removed', path: formatPath([...segments, index]), left: left[index], leftIndex: index });
        } else {
          changes.push({ kind: 'added', path: formatPath([...segments, index]), right: right[index], rightIndex: index });
        }
      }
      return;
    }

    const alignment = alignArrays(left, right, options);
    for (const [leftIndex, rightIndex] of alignment.pairs) {
      // 内容按匹配键相等，但可能仍有可报告的差异（例如容差内的数值）——递归一次由
      // 上面的相等判断决定要不要记录。
      diffValues(left[leftIndex], right[rightIndex], [...segments, rightIndex], options, changes, {
        leftIndex,
        rightIndex
      });
    }

    /*
     * LCS 只认「完全相同」的元素，所以「列表里某个对象的某个字段被改了」会落成一删一增，
     * 用户看不到 $.items[0].name 这种精确位置 —— 而那正是 JSON 对比的价值所在。
     * 因此把剩下的元素按顺序两两配对再递归一次，类型不同就不配（避免把对象和数字凑成一对）。
     * 配对只在剩下的队列里进行，不会影响 LCS 已经匹配好的部分。
     */
    const leftoverRemoved = [...alignment.removed];
    const leftoverAdded = [...alignment.added];
    while (leftoverRemoved.length > 0 && leftoverAdded.length > 0) {
      const leftIndex = leftoverRemoved[0];
      const rightIndex = leftoverAdded[0];
      if (typeOf(left[leftIndex]) !== typeOf(right[rightIndex])) break;
      leftoverRemoved.shift();
      leftoverAdded.shift();
      diffValues(left[leftIndex], right[rightIndex], [...segments, rightIndex], options, changes, {
        leftIndex,
        rightIndex
      });
    }

    for (const index of leftoverRemoved) {
      changes.push({ kind: 'removed', path: formatPath([...segments, index]), left: left[index], leftIndex: index });
    }
    for (const index of leftoverAdded) {
      changes.push({ kind: 'added', path: formatPath([...segments, index]), right: right[index], rightIndex: index });
    }
    return;
  }

  if (left !== null && right !== null && typeof left === 'object' && typeof right === 'object' && !Array.isArray(left) && !Array.isArray(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);

    if (options.reportKeyOrder) {
      // 两侧各自取「对方也有的键」再比顺序：早先两处都写成 `key in right`，
      // 于是右侧把独有的键也带进来了，顺序比较必然不等，误报一条 reordered。
      const sharedLeft = leftKeys.filter((key) => key in right);
      const sharedRight = rightKeys.filter((key) => key in left);
      if (sharedLeft.join('\u0000') !== sharedRight.join('\u0000')) {
        changes.push({ kind: 'reordered', path, leftKeys: sharedLeft, rightKeys: sharedRight });
      }
    }

    for (const key of [...new Set([...leftKeys, ...rightKeys])].sort()) {
      const inLeft = Object.prototype.hasOwnProperty.call(left, key);
      const inRight = Object.prototype.hasOwnProperty.call(right, key);
      const childSegments = [...segments, key];
      if (inLeft && inRight) {
        diffValues(left[key], right[key], childSegments, options, changes, indexes);
      } else if (inLeft) {
        changes.push({ kind: 'removed', path: formatPath(childSegments), left: left[key] });
      } else {
        changes.push({ kind: 'added', path: formatPath(childSegments), right: right[key] });
      }
    }
    return;
  }

  changes.push({ kind: 'changed', path, left, right, ...indexes });
};

export const diffJson = (left: JsonValue, right: JsonValue, options: Partial<DiffOptions> = {}): JsonChange[] => {
  const merged: DiffOptions = { ...DEFAULT_DIFF_OPTIONS, ...options };
  const changes: JsonChange[] = [];
  diffValues(left, right, [], merged, changes, {});
  return changes;
};

export interface DiffSummary {
  added: number;
  removed: number;
  changed: number;
  reordered: number;
  total: number;
  identical: boolean;
}

export const summariseChanges = (changes: JsonChange[]): DiffSummary => {
  const summary: DiffSummary = { added: 0, removed: 0, changed: 0, reordered: 0, total: changes.length, identical: changes.length === 0 };
  for (const change of changes) summary[change.kind] += 1;
  return summary;
};

/* -------------------------------------------------------------------------- */
/* 输出                                                                        */
/* -------------------------------------------------------------------------- */

const compact = (value: JsonValue | undefined, limit = 120): string => {
  if (value === undefined) return '';
  const text = JSON.stringify(value);
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
};

export const CHANGE_PREFIX: Record<ChangeKind, string> = {
  added: '+',
  removed: '-',
  changed: '~',
  reordered: '↕'
};

/**
 * 渲染成可复制的报告。
 *
 * 用 `+ - ~` 三个前缀而不是标点符号，是为了让结果能直接丢进 diff 阅读习惯里；
 * 排序按「先按路径出现顺序」——差异本来就是按文档结构顺序产生的，重排反而更难读。
 */
export const formatChangeReport = (changes: JsonChange[], locale: 'en' | 'zh' = 'en'): string => {
  if (changes.length === 0) return locale === 'zh' ? '两份 JSON 结构完全相同。' : 'Both JSON documents are identical.';

  return changes
    .map((change) => {
      const prefix = CHANGE_PREFIX[change.kind];
      if (change.kind === 'added') return `${prefix} ${change.path} = ${compact(change.right)}`;
      if (change.kind === 'removed') return `${prefix} ${change.path} = ${compact(change.left)}`;
      if (change.kind === 'reordered') {
        return `${prefix} ${change.path}: ${(change.leftKeys ?? []).join(', ')} → ${(change.rightKeys ?? []).join(', ')}`;
      }
      return `${prefix} ${change.path}: ${compact(change.left)} → ${compact(change.right)}`;
    })
    .join('\n');
};

/** 供界面高亮使用：把每条差异渲染成一行可着色的文本。 */
export interface DiffLine {
  kind: 'context' | ChangeKind;
  text: string;
  path?: string;
}

export const diffLines = (changes: JsonChange[]): DiffLine[] => {
  const lines: DiffLine[] = [];
  for (const change of changes) {
    if (change.kind === 'removed') lines.push({ kind: 'removed', text: `${change.path} = ${compact(change.left, 200)}`, path: change.path });
    else if (change.kind === 'added') lines.push({ kind: 'added', text: `${change.path} = ${compact(change.right, 200)}`, path: change.path });
    else if (change.kind === 'reordered') lines.push({ kind: 'reordered', text: `${change.path}: ${(change.leftKeys ?? []).join(', ')} → ${(change.rightKeys ?? []).join(', ')}`, path: change.path });
    else lines.push({ kind: 'changed', text: `${change.path}: ${compact(change.left, 200)} → ${compact(change.right, 200)}`, path: change.path });
  }
  return lines;
};

/* -------------------------------------------------------------------------- */
/* 示例文档                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * 两个输入框的默认内容。
 *
 * 不要给空值：一个对比工具打开就是两个空框，用户还得先想「我该贴什么」。预填一对
 * 覆盖了各类差异的文档（键顺序变化、数组中间插入、列表元素字段被改、新增/删除键、
 * 数值变化），打开页面即刻能看到结果，也顺便示范了选项的用途。
 */
export const SAMPLE_LEFT = `{
  "name": "Toolstack",
  "version": 2,
  "tags": ["json", "developer", "local"],
  "author": { "name": "Toolstack", "url": "https://example.com" },
  "tools": [
    { "id": "json-formatter", "pages": 1 },
    { "id": "jsonpath", "pages": 1 }
  ],
  "deprecated": true
}`;

export const SAMPLE_RIGHT = `{
  "version": 3,
  "name": "Toolstack",
  "tags": ["json", "developer", "local", "offline"],
  "author": { "name": "Toolstack", "url": "https://example.com", "email": "hi@example.com" },
  "tools": [
    { "id": "json-formatter", "pages": 2 },
    { "id": "jsonpath", "pages": 1 },
    { "id": "json-diff", "pages": 1 }
  ]
}`;

/** 两侧都能解析时的快捷入口，解析失败由调用方处理。 */
export const diffText = (leftText: string, rightText: string, options: Partial<DiffOptions> = {}) => {
  const left = parseJson(leftText);
  const right = parseJson(rightText);
  if (!left.ok || !right.ok) return { ok: false as const, left, right };
  const changes = diffJson(left.value, right.value, options);
  return { ok: true as const, left, right, changes, summary: summariseChanges(changes) };
};

/* ============================================================================
   行级对齐（2026-10 重做 json-diff / text-diff 时加）
   ----------------------------------------------------------------------------
   旧版把差异渲染成下方一张「变更清单」，用户要来回对照才能看出哪里不一样。
   现在改成主流做法：两个输入框，**直接在每个框里按行染色**，改一个字就看得到。

   所以这里只需要一件事：把两份文本按行对齐，各自给出「这一行是什么状态」。
   对齐必须**两侧等长且空行占位**，否则左右两栏会错行 —— 那比不染色更难看。
   ============================================================================ */

export type LineTone = 'same' | 'added' | 'removed' | 'blank';

export interface DiffRow {
  /** 行号；`blank` 行没有行号。 */
  line: number | null;
  text: string;
  tone: LineTone;
}

export interface AlignedDiff {
  left: DiffRow[];
  right: DiffRow[];
  added: number;
  removed: number;
}

/**
 * 单侧超过这个行数就不做 LCS：DP 表是 O(n·m)，两万行会直接把标签页卡死。
 * 超过时退化成「逐行对应比较」，结果依然是行内染色，只是不做跨行对齐。
 */
const LINE_DIFF_LIMIT = 1500;

/** 按行切分；行尾的 `\r` 去掉，避免 Windows 换行把每一行都判成不同。 */
const splitLines = (text: string): string[] => (text === '' ? [] : text.replace(/\r\n?/g, '\n').split('\n'));

const alignByLcs = (left: string[], right: string[]): AlignedDiff => {
  const rows = left.length;
  const cols = right.length;
  const table = new Int32Array((rows + 1) * (cols + 1));
  const at = (i: number, j: number) => i * (cols + 1) + j;

  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      table[at(i, j)] = left[i] === right[j]
        ? table[at(i + 1, j + 1)] + 1
        : Math.max(table[at(i + 1, j)], table[at(i, j + 1)]);
    }
  }

  const out: AlignedDiff = { left: [], right: [], added: 0, removed: 0 };
  let i = 0;
  let j = 0;
  let leftLine = 1;
  let rightLine = 1;

  while (i < rows && j < cols) {
    if (left[i] === right[j]) {
      out.left.push({ line: leftLine++, text: left[i], tone: 'same' });
      out.right.push({ line: rightLine++, text: right[j], tone: 'same' });
      i += 1;
      j += 1;
    } else if (table[at(i + 1, j)] >= table[at(i, j + 1)]) {
      out.left.push({ line: leftLine++, text: left[i], tone: 'removed' });
      out.right.push({ line: null, text: '', tone: 'blank' });
      out.removed += 1;
      i += 1;
    } else {
      out.left.push({ line: null, text: '', tone: 'blank' });
      out.right.push({ line: rightLine++, text: right[j], tone: 'added' });
      out.added += 1;
      j += 1;
    }
  }
  while (i < rows) {
    out.left.push({ line: leftLine++, text: left[i], tone: 'removed' });
    out.right.push({ line: null, text: '', tone: 'blank' });
    out.removed += 1;
    i += 1;
  }
  while (j < cols) {
    out.left.push({ line: null, text: '', tone: 'blank' });
    out.right.push({ line: rightLine++, text: right[j], tone: 'added' });
    out.added += 1;
    j += 1;
  }
  return out;
};

/** 超大输入时的退化路径：逐行对应，不找公共子序列。 */
const alignByIndex = (left: string[], right: string[]): AlignedDiff => {
  const out: AlignedDiff = { left: [], right: [], added: 0, removed: 0 };
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index];
    const b = right[index];
    const same = a !== undefined && b !== undefined && a === b;
    if (same) {
      out.left.push({ line: index + 1, text: a, tone: 'same' });
      out.right.push({ line: index + 1, text: b, tone: 'same' });
      continue;
    }
    if (a !== undefined) {
      out.left.push({ line: index + 1, text: a, tone: 'removed' });
      out.removed += 1;
    } else {
      out.left.push({ line: null, text: '', tone: 'blank' });
    }
    if (b !== undefined) {
      out.right.push({ line: index + 1, text: b, tone: 'added' });
      out.added += 1;
    } else {
      out.right.push({ line: null, text: '', tone: 'blank' });
    }
  }
  return out;
};

export interface AlignOptions {
  /**
   * `trim`：比较前去掉行首尾空白。JSON 用它 —— 缩进不同不该算成改动。
   * `none`：严格按字符比较，文本对比用这个。
   */
  normalize?: 'none' | 'trim';
}

/**
 * 把两份文本按行对齐。
 *
 * 注意返回值里的 `text` 是**归一化之后**的文本，仅供比较与渲染占位使用；
 * 编辑框里显示的始终是用户自己的原文。
 */
export const alignLines = (leftText: string, rightText: string, options: AlignOptions = {}): AlignedDiff => {
  const normalize = options.normalize === 'none'
    ? (line: string) => line
    : (line: string) => line.trim();
  const left = splitLines(leftText).map(normalize);
  const right = splitLines(rightText).map(normalize);
  if (left.length > LINE_DIFF_LIMIT || right.length > LINE_DIFF_LIMIT) return alignByIndex(left, right);
  return alignByLcs(left, right);
};
