import { categories, tools, type Tool } from '../src/data/tools.ts';
import {
  orderedTools,
  pinyinKey,
  sortKeyOf,
  sortTools,
  startsWithChinese,
  toolsInCategory
} from '../src/lib/tool-order.ts';

/**
 * Guards the within-category display order.
 *
 * After the pinned resume builder, the rule is: Chinese-initial titles first, Chinese ones in pinyin order (which
 * also groups identical first characters together), everything else afterwards in
 * case-insensitive alphabetical order.
 *
 * The important assertions here are the whole-catalogue ones: they fail the moment
 * somebody adds a tool whose position would break the rule, which is exactly the
 * mistake this file exists to catch.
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

const titles = (list: Tool[]) => list.map((tool) => tool.title.zh);

section('first-character detection');
check('a basic CJK character', startsWithChinese('网页计算器'), true);
check('a CJK character after nothing else', startsWithChinese('个'), true);
check('extension A', startsWithChinese('\u3400abc'), true);
check('compatibility ideographs', startsWithChinese('\uF900abc'), true);
check('a latin letter', startsWithChinese('AES 加解密'), false);
check('a lowercase latin letter', startsWithChinese('bcrypt 哈希与校验'), false);
check('a digit', startsWithChinese('2048 游戏'), false);
check('a symbol', startsWithChinese('#话题'), false);
check('leading whitespace is ignored', startsWithChinese('  网页'), true);
check('an empty string', startsWithChinese(''), false);
check('a CJK character later in the string does not count', startsWithChinese('AES 加解密'), false);

section('pinyin keys');
check('multi-character pinyin is space separated', pinyinKey('网页'), 'wang ye');
check('pinyin is lower case', pinyinKey('网页') === pinyinKey('网页').toLowerCase(), true);
check('a latin title keeps its letters', pinyinKey('AES 加解密').startsWith('aes'), true);
check(
  'the same first character yields the same prefix',
  pinyinKey('百分比计算器').split(' ')[0] === pinyinKey('百度工具').split(' ')[0],
  true
);
check('different first characters differ', pinyinKey('百分比计算器') !== pinyinKey('贷款计算器'), true);

section('sort keys');
check('a chinese tool is in group 0', sortKeyOf({ title: { zh: '网页计算器', en: '' } } as Tool).group, 0);
check('a latin tool is in group 1', sortKeyOf({ title: { zh: 'AES 加解密', en: '' } } as Tool).group, 1);
check('a latin key is lower cased', sortKeyOf({ title: { zh: 'AES', en: '' } } as Tool).key, 'aes');

section('the comparator');
const fake = (zh: string): Tool =>
  ({ slug: zh, category: 'text', icon: 'x', title: { zh, en: zh }, description: { zh: '', en: '' }, keywords: [] }) as Tool;
check(
  'chinese sorts before latin',
  titles(sortTools([fake('AES 加解密'), fake('网页计算器')])),
  ['网页计算器', 'AES 加解密']
);
check(
  'latin is case insensitive',
  titles(sortTools([fake('bcrypt'), fake('AES'), fake('Unix')])),
  ['AES', 'bcrypt', 'Unix']
);
check(
  'chinese sorts by pinyin, not by code point',
  // 码位顺序是 个(4E2A) < 网(7F51)，拼音顺序是 ge < wang，这里两者恰好一致；
  // 用「百(bai) 与 贷(dai)」才看得出区别：贷的码位 8D37 小于 百的 767E。
  titles(sortTools([fake('贷款计算器'), fake('百分比计算器')])),
  ['百分比计算器', '贷款计算器']
);
check(
  'chinese sorting really is pinyin order',
  sortTools([fake('贷款计算器'), fake('百分比计算器')]).map((tool) => pinyinKey(tool.title.zh))[0].startsWith('bai'),
  true
);
// 键完全相同时必须保持原顺序。标题一样、只有 slug 不同，才构造得出真正的平局：
// 「网页计算器」与「网页工具」的拼音是 wang ye ji… 与 wang ye gong…，并不相等。
const twin = (slug: string): Tool =>
  ({ slug, category: 'text', icon: 'x', title: { zh: '网页', en: 'Web' }, description: { zh: '', en: '' }, keywords: [] }) as Tool;
check('equal keys keep the order they came in', sortTools([twin('a'), twin('b')]).map((tool) => tool.slug), ['a', 'b']);
check('equal keys are not reshuffled', sortTools([twin('b'), twin('a')]).map((tool) => tool.slug), ['b', 'a']);
check('a pinyin tie is really a tie', sortKeyOf(twin('a')).key === sortKeyOf(twin('b')).key, true);
check('sorting does not mutate the input', (() => {
  const input = [fake('AES'), fake('网页')];
  sortTools(input);
  return titles(input);
})(), ['AES', '网页']);

section('the whole catalogue');
check('nothing is lost', orderedTools.length, tools.length);
check('nothing is duplicated', new Set(orderedTools.map((tool) => tool.slug)).size, tools.length);
check('font processing tools share the font category',
  toolsInCategory('font').map(tool => tool.slug).sort(), ['font-converter', 'font-preview', 'font-subset']);
check('Markdown is the first category', Object.keys(categories)[0], 'markdown');
check('Font tools are the second category', Object.keys(categories)[1], 'font');
check('Markdown tools share one category', tools.filter(tool => tool.slug.startsWith('markdown-')).every(tool => tool.category === 'markdown'), true);
check('the resume builder leads Markdown tools', toolsInCategory('markdown')[0]?.slug, 'markdown-resume');
check(
  'the global table is sorted by the rule',
  (() => {
    for (let i = 1; i < orderedTools.length; i += 1) {
      const previous = sortKeyOf(orderedTools[i - 1]);
      const current = sortKeyOf(orderedTools[i]);
      if (previous.group !== current.group && previous.group > current.group) return false;
      if (previous.group === current.group && previous.key > current.key) return false;
    }
    return true;
  })(),
  true
);
// 这条是核心守卫：以后往 tools.ts 里随手插一个新工具，只要它破坏了排序规则就会红。
for (const category of Object.keys(categories) as Array<keyof typeof categories>) {
  const entries = toolsInCategory(category);
  const list = category === 'markdown' ? entries.slice(1) : entries;
  const expected = orderedTools.filter((tool) => tool.category === category && tool.slug !== 'markdown-resume');
  check(
    `${category}: unpinned tools keep global order`,
    list.map((tool) => tool.slug),
    expected.map((tool) => tool.slug)
  );

  check(
    `${category}: chinese-initial tools come first`,
    (() => {
      const flags = list.map((tool) => (startsWithChinese(tool.title.zh) ? 0 : 1));
      return flags.join('') === [...flags].sort().join('');
    })(),
    true
  );

  check(
    `${category}: sorted by (group, key, original index)`,
    (() => {
      const keys = list.map((tool, index) => ({ ...sortKeyOf(tool), index }));
      for (let i = 1; i < keys.length; i += 1) {
        const previous = keys[i - 1];
        const current = keys[i];
        if (previous.group !== current.group) {
          if (previous.group > current.group) return `group order breaks at ${current.index}`;
          continue;
        }
        if (previous.key > current.key) return `key order breaks at ${current.index}`;
      }
      return true;
    })(),
    true
  );

  check(
    `${category}: identical first characters stay adjacent`,
    (() => {
      const seen = new Set<string>();
      let previous = '';
      for (const tool of list) {
        const first = sortKeyOf(tool).key.split(' ')[0];
        if (first !== previous) {
          if (seen.has(first)) return `first character “${first}” appears in two runs`;
          seen.add(first);
          previous = first;
        }
      }
      return true;
    })(),
    true
  );
}

section('spot checks');
check('calculator starts with the pinyin-first tool', toolsInCategory('calculator')[0].title.zh, '百分比计算器');
/*
 * 这里刻意不写死「最后一项是某某」——这一轮把 AES/HMAC/ISO/JWT/Unix/bcrypt 挪去开发工具
 * 之后，计算工具里已经没有拉丁首字符的条目了，写死位置的断言当场作废。改为断言规则：
 * 拉丁条目永远排在最后，所以「末项是拉丁」当且仅当「存在拉丁条目」。
 */
const calculatorList = toolsInCategory('calculator');
const calculatorHasLatin = calculatorList.some((tool) => !startsWithChinese(tool.title.zh));
check(
  'the last calculator entry is latin exactly when latin tools exist',
  startsWithChinese(calculatorList.at(-1)?.title.zh ?? '') === !calculatorHasLatin,
  true
);
check(
  'the calculator category no longer holds the moved identifiers',
  toolsInCategory('calculator').some((tool) => ['uuid-generator', 'ulid-generator', 'mac-address-generator'].includes(tool.slug)),
  false
);
check(
  'the six crypto/time tools moved to the developer category',
  ['aes-encrypt', 'bcrypt', 'hmac-generator', 'iso-week', 'jwt-decoder', 'timestamp'].every((slug) =>
    toolsInCategory('developer').some((tool) => tool.slug === slug)
  ),
  true
);
check(
  'and they are gone from the calculator category',
  ['aes-encrypt', 'bcrypt', 'hmac-generator', 'iso-week', 'jwt-decoder', 'timestamp'].every(
    (slug) => !toolsInCategory('calculator').some((tool) => tool.slug === slug)
  ),
  true
);
check(
  'the three converters moved to the calculator category',
  ['coordinate-converter', 'number-base', 'color-converter'].every((slug) =>
    toolsInCategory('calculator').some((tool) => tool.slug === slug)
  ),
  true
);
check(
  'and they are gone from the developer category',
  ['coordinate-converter', 'number-base', 'color-converter'].every(
    (slug) => !toolsInCategory('developer').some((tool) => tool.slug === slug)
  ),
  true
);
check('the lorem ipsum tool is gone', tools.some((tool) => tool.slug === 'lorem-ipsum'), false);
check(
  'the developer category holds them instead',
  ['uuid-generator', 'ulid-generator', 'mac-address-generator'].every((slug) =>
    toolsInCategory('developer').some((tool) => tool.slug === slug)
  ),
  true
);
// 同理，不写死「排第 12 位」：断言它与左右邻居的排序键关系，加工具也不会失效
const webIndex = calculatorList.findIndex((tool) => tool.slug === 'web-calculator');
check('the web calculator is present in the calculator category', webIndex >= 0, true);
check(
  'its predecessor sorts before it',
  webIndex > 0 ? sortKeyOf(calculatorList[webIndex - 1]).key < sortKeyOf(calculatorList[webIndex]).key : true,
  true
);
check(
  'its successor sorts after it',
  webIndex < calculatorList.length - 1
    ? sortKeyOf(calculatorList[webIndex + 1]).key > sortKeyOf(calculatorList[webIndex]).key
    : true,
  true
);
check('a latin-led category still leads with latin where it has no chinese', (() => {
  const list = toolsInCategory('encoding');
  return list.some((tool) => startsWithChinese(tool.title.zh)) ? startsWithChinese(list[0].title.zh) : true;
})(), true);
check(
  'every category has at least one tool',
  Object.keys(categories).every((category) => toolsInCategory(category as keyof typeof categories).length > 0),
  true
);
check(
  'the category totals add up to the catalogue',
  Object.keys(categories).reduce(
    (sum, category) => sum + toolsInCategory(category as keyof typeof categories).length,
    0
  ),
  tools.length
);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
