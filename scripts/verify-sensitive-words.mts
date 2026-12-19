import { SENSITIVE_ROWS_PER_INSERT } from '../server/lib/store.ts';
import {
  SENSITIVE_WORD_LIMIT,
  formatSensitiveWordExport,
  normalizeForMatch,
  parseSensitiveWordList,
  sensitiveCategoryLabel
} from '../server/lib/sensitive-words.ts';

/**
 * Guards the sensitive-word 口径：规范化 → 解析 → 上限。
 *
 * 这一层要防的不是「词表够不够全」（那是管理员上传的内容），而是三件会静默出错的事：
 * 1. **规范化与词表不一致**：文本去了标点、词没去，命中永远为 0 —— 表现为「词表配了但不生效」；
 * 2. **分类声明漂移**：`# 政治` 认不出来就整份归 other，后台统计看起来正常、实际分类全错；
 * 3. **上限没兜住**：超过 5000 词还在长，评论接口的全表扫描会吃掉 CPU 时间。
 */

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ${e}\n       actual   ${a}`);
  }
};

const section = (title: string) => console.log(`\n${title}`);

section('normalize');
check('spaces & punctuation', normalizeForMatch('敏_感 词！'), '敏感词');
check('fullwidth to halfwidth', normalizeForMatch('ＦＵＣＫ'), 'fuck');
check('lowercase', normalizeForMatch('FuCk'), 'fuck');
check('emoji only', normalizeForMatch('🎉 ~!@#'), '');

section('parse');
check('default category', parseSensitiveWordList('词A\n词B').entries, [
  { word: '词a', category: 'other', source: '词A' },
  { word: '词b', category: 'other', source: '词B' }
]);
check(
  'category declarations (zh/en)',
  parseSensitiveWordList('# 政治\n词A\n# porn\n词B\n# 赌博\n词C').entries.map((entry) => entry.category),
  ['political', 'porn', 'gambling']
);
check('unknown # is a comment', parseSensitiveWordList('# 色情\n# 说明\n词A').entries[0]?.category, 'porn');
check('dedupe', parseSensitiveWordList('词A\n词A\n# 色情\n词A').entries.length, 1);
check('punctuation-only dropped', parseSensitiveWordList('词A\n！！！').skipped, 1);
check('word normalized too', parseSensitiveWordList('敏 感').entries[0]?.word, '敏感');

const overflow = parseSensitiveWordList(
  Array.from({ length: SENSITIVE_WORD_LIMIT + 3 }, (_, index) => `词${index}`).join('\n')
);
check('limit kept', overflow.entries.length, SENSITIVE_WORD_LIMIT);
check('truncated reported', overflow.truncated, 3);

section('labels');
check('known', sensitiveCategoryLabel('porn'), '色情');
check('unknown', sensitiveCategoryLabel('nope'), '未分类');

section('upload batch size');
// D1 单条查询最多 100 个绑定参数；每行 4 个（word/category/source/created_at）。
// 2202 词的真实词表曾用 100 行/语句上传，线上 500：D1_ERROR: too many SQL variables
check('rows per insert <= 25', SENSITIVE_ROWS_PER_INSERT <= 25, true);
check('bound params per insert <= 100', SENSITIVE_ROWS_PER_INSERT * 4 <= 100, true);

section('export round-trip');
const exported = formatSensitiveWordExport([
  { word: '词a', category: 'porn', source: '词A' },
  { word: '词b', category: 'political', source: '词B' },
  { word: '词c', category: 'other', source: null }
]);
check('declares categories', exported.includes('# 政治\n词B'), true);
check('falls back to the normalized word', exported.includes('# 其他\n词c'), true);
check('empty export is empty', formatSensitiveWordExport([]), '');
// 下载 → 改 → 上传 的闭环：解析回来的词集合必须与导出前一致
const roundTrip = parseSensitiveWordList(exported);
check('round-trip keeps every word', roundTrip.entries.map(entry => entry.word).sort(), ['词a', '词b', '词c']);
check('round-trip skips nothing', roundTrip.skipped, 0);

console.log(failures === 0 ? '\nAll sensitive-word checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
