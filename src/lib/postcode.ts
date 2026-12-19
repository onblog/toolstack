/**
 * 邮政编码查询（中国，区县级）。
 *
 * 数据来自 `xtu/chinese-postcode`（ISC 许可），共 2957 条，覆盖 31 个省级单位，
 * 每条是「省 · 市 · 区县 · 邮编」。已提交为 `src/data/postcodes.json`，而不是
 * 引运行时依赖 —— 上游的 `getAddress` 有时返回对象、有时返回 undefined，类型
 * 不稳定，而这里只需要一次线性扫描，没有理由再包一层。
 *
 * 两处数据局限，界面上都写明了：
 * 1. 每个区县只给一个代表邮编。实际一个区县常有多个邮编（北京朝阳区既有
 *    100020 也有 100102），本表收录的是其中一个。
 * 2. 区划是若干年前的快照，含已撤销的区（如 2010 年并入东城区的崇文区）。
 *    邮编本身极少变动，但区划名称会过时。
 */

import { postcodes as data } from '../data/postcodes.ts';

/** `[province, city, county, postcode]` */
export type PostcodeRow = [string, string, string, string];

export interface PostcodeEntry {
  province: string;
  city: string;
  county: string;
  postcode: string;
}

export const toEntry = (row: PostcodeRow): PostcodeEntry => ({
  province: row[0],
  city: row[1],
  county: row[2],
  postcode: row[3]
});

export const POSTCODE_LENGTH = 6;
export const entryCount = data.length;

/** 去掉空格、连字符等分隔符；只有 6 位数字才算有效邮编。 */
export const normalisePostcode = (input: string): string | null => {
  const digits = (input ?? '').replace(/\D/g, '');
  return new RegExp(`^\\d{${POSTCODE_LENGTH}}$`).test(digits) ? digits : null;
};

export const isPostcodeQuery = (input: string): boolean => normalisePostcode(input) !== null;

/* ------------------------------------------------------------ 地址分词 */

/**
 * 所有行政区划名（省、市、区县），长名在前。
 *
 * 分词不用「按后缀切」那种猜法：`北京市朝阳区` 没有分隔符，按后缀切会把
 * `内蒙古自治区` 切成 `内蒙古自治` + `区`。改成从数据本身抽出全部区划名再回扫
 * 查询串，切分依据就是真实存在的地名 —— `北京市朝阳区` 会同时识别出「北京」
 * 「北京市」「朝阳区」，而 `内蒙古自治区` 会整体识别。
 */
const NAME_SUFFIXES = [
  '维吾尔自治区',
  '壮族自治区',
  '回族自治区',
  '特别行政区',
  '自治区',
  '自治州',
  '自治县',
  '自治旗',
  '地区',
  '新区',
  '省',
  '市',
  '区',
  '县',
  '旗',
  '盟',
  '镇',
  '乡'
];

/** 「海淀区」也贡献「海淀」，因为人们很少把后缀写全。 */
const shortName = (name: string): string | null => {
  for (const suffix of NAME_SUFFIXES) {
    if (name.length > suffix.length + 1 && name.endsWith(suffix)) return name.slice(0, -suffix.length);
  }
  return null;
};

const districtNames: string[] = (() => {
  const names = new Set<string>();
  for (const row of data) {
    for (const field of [row[0], row[1], row[2]]) {
      names.add(field);
      const short = shortName(field);
      if (short) names.add(short);
    }
  }
  return Array.from(names).sort((a, b) => b.length - a.length);
})();

export const knownNameCount = districtNames.length;

/**
 * 从查询串里提取出现过的区划名。识别到之后把该片段抹掉，避免短名再次命中
 * 同一段文字（例如「朝阳区」被取出后，不会再用「朝阳」匹配一次）。
 */
export const tokenize = (query: string): string[] => {
  const cleaned = (query ?? '').replace(/[\s,，、·.。;；/\\|]+/g, ' ').trim();
  if (cleaned === '') return [];
  let rest = cleaned;

  const found: string[] = [];
  for (const name of districtNames) {
    if (!rest.includes(name)) continue;
    found.push(name);
    rest = rest.split(name).join(' ');
  }

  // Nothing recognised — the query is probably a prefix of a long name such as
  // 「靖州」 for 靖州苗族侗族自治县, so fall back to splitting on separators and
  // let `field.includes` do the prefix match.
  if (found.length === 0) return cleaned.split(/\s+/).filter((part) => part !== '');
  return found;
};

/** 字段与已知地名是相等的（分词结果全部来自数据），所以只需单向包含。 */
const fieldMatches = (field: string, token: string): boolean => field === token || field.includes(token);

export interface PostcodeMatch {
  entry: PostcodeEntry;
  /** 命中越靠后的层级权重越高：区县 > 市 > 省。 */
  score: number;
  /** 命中的层级，用于在界面上说明为什么返回这一条。 */
  matchedOn: Array<'province' | 'city' | 'county'>;
}

/** 省 1 分、市 2 分、区县 4 分；全部词都命中才返回分数。 */
export const scoreEntry = (entry: PostcodeEntry, tokens: string[]): PostcodeMatch | null => {
  if (tokens.length === 0) return null;
  const matchedOn: Array<'province' | 'city' | 'county'> = [];
  let score = 0;

  for (const token of tokens) {
    let hit = false;
    if (fieldMatches(entry.province, token)) {
      score += 1;
      hit = true;
      if (!matchedOn.includes('province')) matchedOn.push('province');
    }
    if (fieldMatches(entry.city, token)) {
      score += 2;
      hit = true;
      if (!matchedOn.includes('city')) matchedOn.push('city');
    }
    if (fieldMatches(entry.county, token)) {
      score += 4;
      hit = true;
      if (!matchedOn.includes('county')) matchedOn.push('county');
    }
    // 每个词都必须在某一级命中，否则这条记录不满足查询。
    if (!hit) return null;
  }

  return { entry, score, matchedOn };
};

/** 按地址查邮编。结果按分数降序，同分时按邮编升序保证稳定。 */
export const searchByAddress = (query: string, limit = 50): PostcodeMatch[] => {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];

  const matches: PostcodeMatch[] = [];
  for (const row of data) {
    const match = scoreEntry(toEntry(row), tokens);
    if (match) matches.push(match);
  }
  matches.sort((a, b) => b.score - a.score || a.entry.postcode.localeCompare(b.entry.postcode));
  return matches.slice(0, limit);
};

/** 按邮编查地址，一个邮编可能覆盖多个区县。 */
export const searchByPostcode = (input: string): PostcodeEntry[] => {
  const code = normalisePostcode(input);
  if (!code) return [];
  return data.filter((row) => row[3] === code).map(toEntry);
};

/** 覆盖的省级单位，用于界面上的说明。 */
export const provinces = (): string[] => Array.from(new Set(data.map((row) => row[0]))).sort();

/* -------------------------------------------------------------- 三级联动 */

/**
 * 省 → 市 → 区县 的三级查询。
 *
 * 数据本身是 2957 条平铺记录，这里在模块加载时构建一次索引，而不是把结构硬写进
 * 数据文件：既省体积，也保证两级列表与邮编永远来自同一份数据，不会出现下拉里
 * 有某个区、查邮编时却找不到的情况。
 */
const provinceIndex = new Map<string, Map<string, Array<{ county: string; postcode: string }>>>();

for (const row of data) {
  const [province, city, county, postcode] = row;
  let cities = provinceIndex.get(province);
  if (!cities) {
    cities = new Map();
    provinceIndex.set(province, cities);
  }
  let counties = cities.get(city);
  if (!counties) {
    counties = [];
    cities.set(city, counties);
  }
  counties.push({ county, postcode });
}

/** 全部省级单位，按拼音排序，与 `provinces()` 一致。 */
export const provinceList = (): string[] => Array.from(provinceIndex.keys()).sort();

/** 某省下的城市列表。 */
export const citiesIn = (province: string): string[] => {
  const cities = provinceIndex.get(province);
  return cities ? Array.from(cities.keys()).sort() : [];
};

export interface CountyEntry {
  county: string;
  postcode: string;
}

/** 某市下的区县与邮编。 */
export const countiesIn = (province: string, city: string): CountyEntry[] => {
  const counties = provinceIndex.get(province)?.get(city);
  if (!counties) return [];
  return counties.slice().sort((a, b) => a.county.localeCompare(b.county, 'zh'));
};

/** 省 / 市 / 区县 三级定位到邮编；任一级缺失都返回 null。 */
export const postcodeFor = (province: string, city: string, county: string): string | null =>
  provinceIndex.get(province)?.get(city)?.find((entry) => entry.county === county)?.postcode ?? null;

/** 某省下的全部记录，供选择省份时先给出一份总览。 */
export const entriesInProvince = (province: string): PostcodeEntry[] => {
  const cities = provinceIndex.get(province);
  if (!cities) return [];
  const out: PostcodeEntry[] = [];
  for (const [city, counties] of cities) {
    for (const entry of counties) out.push({ province, city, county: entry.county, postcode: entry.postcode });
  }
  return out;
};

/** 某市下的全部记录。 */
export const entriesInCity = (province: string, city: string): PostcodeEntry[] =>
  countiesIn(province, city).map((entry) => ({ province, city, county: entry.county, postcode: entry.postcode }));

export const treeSize = (): { provinces: number; cities: number; counties: number } => {
  let cities = 0;
  let counties = 0;
  for (const cityMap of provinceIndex.values()) {
    cities += cityMap.size;
    for (const list of cityMap.values()) counties += list.length;
  }
  return { provinces: provinceIndex.size, cities, counties };
};
