import type { Locale } from '../data/tools';

export const supportedLocales: Locale[] = ['en', 'zh'];

/**
 * 品牌名的**唯一来源**：英文页 `Toolstack`，中文页 `工具栈`。
 *
 * 别在页面里写死品牌名 —— 站点、页脚、`<title>` 后缀、about/privacy/contact/sitemap 都从这里取，
 * 否则改一次名字要满仓库找。`brandHead` / `brandTail` 是给双色字标用的
 * （`Tool`+`stack` / `工具`+`栈`），与 `.brand > span:last-child > span` 的强调色样式配套。
 */
export const brands = {
  en: { brand: 'Toolstack', brandHead: 'Tool', brandTail: 'stack' },
  zh: { brand: '工具栈', brandHead: '工具', brandTail: '栈' }
} as const satisfies Record<Locale, { brand: string; brandHead: string; brandTail: string }>;

/**
 * 首页路径：**中文首页占据站点根 `/`**（2026-10-24 起），英文首页仍是 `/en/`。
 *
 * 工具页地址**不变**，始终是 `/<locale>/<slug>`；只有首页这一处例外 ——
 * 站点根的搜索权重直接落在中文首页，而不是先落在一个语言选择页上。
 */
export const homePath = (locale: Locale): string => (locale === 'zh' ? '/' : '/en/');

/** 去掉语言前缀后的路径。`/en/json-formatter` → `/json-formatter`。 */
export const stripLocale = (pathname: string): string =>
  pathname.replace(/^\/(en|zh)(?=\/|$)/, '') || '/';

/** 同一页面在另一种语言下的地址。中文首页的英文版是 `/en/`，其余按前缀替换。 */
export const localeSwitchPath = (pathname: string, target: Locale): string => {
  const rest = stripLocale(pathname);
  if (target === 'zh') return rest === '/' ? '/' : `/zh${rest}`;
  return rest === '/' ? '/en/' : `/en${rest}`;
};

export const copy = {
  en: {
    allTools: 'All tools', search: 'Search tools', searchHint: 'Search tools…',
    input: 'Input', output: 'Output', copy: 'Copy', copied: 'Copied', clear: 'Clear',
    process: 'Process', settings: 'Options', localOnly: 'Runs in your browser',
    homeTitle: 'Free online tools', browseTools: 'Browse tools',
    categories: 'Categories', privacy: 'Privacy', about: 'About', sitemap: 'Sitemap', contact: 'Contact',
    noMatches: 'No matching tools.', madeFor: 'Built for quick developer work.',
    backHome: 'Back to tools',
    source: 'Input', result: 'Result', secondInput: 'Compare with', query: 'JSONPath query', mode: 'Mode',
    generate: 'Generate', currentTime: 'Use current time', errorPrefix: 'Could not process input: ',
    popular: 'Popular tools', byViews: 'sorted by visits', allToolsTitle: 'All 111 tools', homeLead: 'Format, convert, compare and generate — 100+ tools that run in your browser. Nothing you paste gets uploaded.',
    langLabel: 'Language',
    /* Footer credit prefix. Keep the English phrase in both locales. */
    poweredBy: 'Powered by'
  },
  zh: {
    allTools: '全部工具', search: '搜索工具', searchHint: '搜索工具…',
    input: '输入', output: '输出', copy: '复制', copied: '已复制', clear: '清空',
    process: '处理', settings: '选项', localOnly: '在你的浏览器里运行',
    homeTitle: '免费在线工具箱', browseTools: '浏览工具',
    categories: '工具分类', privacy: '隐私政策', about: '关于', sitemap: '站点地图', contact: '联系',
    noMatches: '没有匹配的工具。', madeFor: '为快速完成手头的活儿而构建。',
    backHome: '返回工具首页',
    source: '输入内容', result: '处理结果', secondInput: '对比内容', query: 'JSONPath 查询', mode: '模式',
    generate: '生成', currentTime: '使用当前时间', errorPrefix: '无法处理输入：',
    popular: '热门工具', byViews: '按访问量排序', allToolsTitle: '全部 111 个工具', homeLead: '格式化、互转、比对、编码与生成 —— 100+ 工具全部在你的浏览器里运行，粘进来的内容不会上传。',
    langLabel: '语言',
    poweredBy: 'Powered by'
  }
} as const;

export type Copy = (typeof copy)[Locale];

export const isLocale = (value: string | undefined): value is Locale => value === 'en' || value === 'zh';
