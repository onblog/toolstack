/**
 * 分类内的展示顺序。
 *
 * 规则（用户定的两条）：
 *
 * 1. 首字符是中文的排在前面 —— 中文读者扫列表时先看到的应该是母语标题；
 * 2. 首字符相同的聚在一起 —— 用「整条标题的拼音」当排序键就能自动满足：首字相同
 *    意味着拼音前缀相同，自然相邻。
 *
 * 首字符非中文的排在后面，按小写原文比（大小写不敏感），所以 AES 与 bcrypt 不会
 * 因为大小写被拆到两段去。
 *
 * 顺序只在模块加载时算一次：107 个条目各调一次拼音，比在每个分类里逐条比较时调用
 * 少了一个数量级。中英文站点共用这一份顺序（数据源只有一个数组），所以两边的排列
 * 完全一致，不会出现「中文站按拼音、英文站按字母」这种不一致。
 *
 * ⚠️ 这里不改 `tools` 数组本身：那个数组的顺序是「按分类连续成块」的，被多处代码
 * 依赖（比如 `dedicatedWorkspaces` 的维护习惯、以及人肉阅读源码）。排序只发生在
 * 渲染层。
 */

import { pinyin } from 'pinyin-pro';
// 带 .ts 扩展名：这个模块会被 Node 直接加载（verify-tool-order.mts），
// 而 Node 的 ESM 解析不做扩展名补全。Vite/Astro 两边都接受这种写法。
import { categories, tools, type Locale, type Tool, type ToolCategory } from '../data/tools.ts';

/**
 * 首字符是否为汉字。
 *
 * 覆盖基本区（U+4E00–U+9FFF）与扩展 A 区（U+3400–U+4DBF）；扩展 B 及以后的字在
 * 工具名里不会出现，但写全范围也不会误伤拉丁字母与数字。
 */
export const startsWithChinese = (text: string): boolean =>
  /^[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test((text ?? '').trim());

/** 中文标题转成不带声调的拼音串；`type: 'array'` 保证多字词逐字转换，不受分词影响。 */
export const pinyinKey = (title: string): string =>
  (pinyin(title, { toneType: 'none', type: 'array', nonZh: 'consecutive' }) as string[])
    .join(' ')
    .toLowerCase()
    .trim();

export interface ToolSortKey {
  /** 0 = 首字符是中文，1 = 其它。 */
  group: 0 | 1;
  /** 组内比较用的键。 */
  key: string;
}

export const sortKeyOf = (tool: Tool): ToolSortKey => {
  const title = tool.title.zh;
  if (startsWithChinese(title)) return { group: 0, key: pinyinKey(title) };
  return { group: 1, key: title.toLowerCase() };
};

/**
 * 把一个数组按上面的规则排好；`sort` 在现代引擎里是稳定的，所以键完全相同的条目
 * 会保持原来的相对顺序 —— 这里再显式兜一层下标，避免换环境后顺序漂移。
 */
export const sortTools = (input: Tool[] = tools): Tool[] =>
  input
    .map((tool, index) => ({ tool, index, key: sortKeyOf(tool) }))
    .sort((a, b) => {
      if (a.key.group !== b.key.group) return a.key.group - b.key.group;
      if (a.key.key !== b.key.key) return a.key.key < b.key.key ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.tool);

/** 全局有序的工具表，模块加载时算一次。 */
export const orderedTools: Tool[] = sortTools(tools);

export const toolsInCategory = (category: ToolCategory): Tool[] => {
  const list = orderedTools.filter((tool) => tool.category === category);
  if (category === 'markdown') {
    const index = list.findIndex((tool) => tool.slug === 'markdown-resume');
    if (index > 0) list.unshift(...list.splice(index, 1));
  }
  return list;
};

/**
 * 分类表的有序条目。
 *
 * `Object.entries` 会把键放宽成 `string`，于是 `toolsInCategory(key)` 会在每个渲染点
 * 报类型错；在这里收窄一次，好过在三个组件里各撒一个 `as ToolCategory`。
 */
export const categoryEntries = (): Array<[ToolCategory, Record<Locale, string>]> =>
  Object.entries(categories) as Array<[ToolCategory, Record<Locale, string>]>;
