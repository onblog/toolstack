/**
 * 评论敏感词：规范化与词表解析（纯函数）。
 *
 * 与 `src/lib/sensitive-words.ts`（maowo-blog）同构，但这里没有共享代码的可能：
 * 两个仓库各自独立部署，复制一份比引入包依赖更简单。
 *
 * 设计要点：
 * 1. **词表不随仓库分发**：政治/色情/暴恐词进公开仓库既可能触发平台审查，
 *    也让仓库变成敏感资产。管理员在后台整份上传，存 `toolstack_sensitive_words`。
 * 2. **匹配前先规范化**：去空白/标点/符号 + NFKC + 小写，这样「敏_感 词」也能命中。
 * 3. 词表格式：每行一个词；`# 分类` 行声明后续行的分类，认不出的 `#` 行当注释。
 */

/** 分类：key 落库，zh 给后台展示。只用于统计，判定是「命中任意一类即拦」。 */
export const SENSITIVE_CATEGORIES = [
  { key: 'political', zh: '政治' },
  { key: 'porn', zh: '色情' },
  { key: 'religion', zh: '宗教' },
  { key: 'gambling', zh: '赌博' },
  { key: 'drug', zh: '毒品' },
  { key: 'violence', zh: '暴力' },
  { key: 'other', zh: '其他' }
] as const;

export type SensitiveCategory = (typeof SENSITIVE_CATEGORIES)[number]['key'];

const CATEGORY_ALIASES: Record<string, SensitiveCategory> = {
  political: 'political',
  政治: 'political',
  porn: 'porn',
  色情: 'porn',
  黄: 'porn',
  religion: 'religion',
  宗教: 'religion',
  gambling: 'gambling',
  赌博: 'gambling',
  赌: 'gambling',
  drug: 'drug',
  毒品: 'drug',
  violence: 'violence',
  暴力: 'violence',
  暴恐: 'violence',
  other: 'other',
  其他: 'other'
};

/**
 * 单次上传的词数上限。
 *
 * 检测是一条 `instr(?, word)` 全表扫描，每行都要过一遍；5000 词在评论接口上是毫秒级，
 * 再多就开始吃 CPU 时间（免费版每请求 10ms 的额度经不起万级词表）。
 */
export const SENSITIVE_WORD_LIMIT = 5000;

/** 匹配用规范化：NFKC → 去掉空白/标点/符号 → 小写。保留汉字、字母、数字。 */
export function normalizeForMatch(text: string): string {
  return (text ?? '')
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase();
}

export type SensitiveWordEntry = {
  word: string;
  category: SensitiveCategory;
  source: string;
};

export type ParseResult = {
  entries: SensitiveWordEntry[];
  /** 规范化后为空的词（纯标点/空白），已丢弃 */
  skipped: number;
  /** 超出上限被截断的词数 */
  truncated: number;
};

/**
 * 解析上传的词表文本（每行一个词，`# 分类` 声明分类）。
 *
 * 例：
 * ```
 * # 政治
 * 示例词A
 * # 色情
 * 示例词B
 * ```
 *
 * 同一个词重复出现只留第一次；词与分类都规范化，避免上传了「敏 感」却匹配不到。
 */
export function parseSensitiveWordList(raw: string): ParseResult {
  const entries: SensitiveWordEntry[] = [];
  const seen = new Set<string>();
  let current: SensitiveCategory = 'other';
  let skipped = 0;
  let truncated = 0;

  for (const line of (raw ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '') continue;

    if (trimmed.startsWith('#')) {
      const matched = CATEGORY_ALIASES[normalizeForMatch(trimmed.slice(1))];
      if (matched) current = matched;
      continue;
    }

    const word = normalizeForMatch(trimmed);
    if (word === '') {
      skipped += 1;
      continue;
    }
    if (seen.has(word)) continue;
    if (entries.length >= SENSITIVE_WORD_LIMIT) {
      truncated += 1;
      continue;
    }
    seen.add(word);
    entries.push({ word, category: current, source: trimmed.slice(0, 64) });
  }

  return { entries, skipped, truncated };
}

/** 后台展示用：分类中文名，未知回落「未分类」。 */
export const sensitiveCategoryLabel = (key: string): string =>
  SENSITIVE_CATEGORIES.find((category) => category.key === key)?.zh ?? '未分类';

/**
 * 导出格式化（纯函数）：按分类分组、`# 分类名` 声明，**与上传格式一致**。
 *
 * 抽成纯函数是为了能断言「下载 → 改 → 上传」这个闭环不丢词：解析器读回来的词集合
 * 必须与导出前一致。
 */
export function formatSensitiveWordExport(
  rows: Array<{ word: string; category: string; source: string | null }>
): string {
  const byCategory = new Map<string, string[]>();
  for (const row of rows) {
    const label = sensitiveCategoryLabel(row.category);
    const list = byCategory.get(label) ?? [];
    list.push(row.source?.trim() || row.word);
    byCategory.set(label, list);
  }

  const lines: string[] = [];
  for (const category of SENSITIVE_CATEGORIES) {
    const list = byCategory.get(category.zh);
    if (!list || list.length === 0) continue;
    lines.push(`# ${category.zh}`, ...list, '');
  }
  return lines.join('\n');
}
