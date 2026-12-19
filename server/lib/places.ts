/**
 * 地理位置本地化。
 *
 * `request.cf` 给的是机读值：`country` 是 ISO 3166-1 两字母码（`CN`），`city` 是**拉丁字母**
 * 拼写（`Beijing`、`Hangzhou`）—— Cloudflare 不提供本地化后的城市名。所以这里分两条路：
 *
 * 1. **国家**：交给 `Intl.DisplayNames`，`zh` 得到「中国」、`en` 得到「China」，一次覆盖全世界，
 *    不用维护字典。**这条依赖在 workerd 里实测过**（用一个临时 Worker 在本地运行时直接问它：
 *    KZ→哈萨克斯坦、PE→秘鲁、NZ→新西兰、ZZ→未知地区、en→Kazakhstan，中文日期格式也正常），
 *    因为纯函数断言跑在 Node 上，证明不了 Workers 运行时也有 ICU。万一哪天运行时缺这个 API，
 *    会退回 `COUNTRY_FALLBACK`（48 个常用地区），表外的国家就只能显示 ISO 码。
 * 2. **城市**：只能查表。词典覆盖中国大陆主要城市与少量国际城市；查不到就原样返回拉丁名 ——
 *    宁可显示 "Springfield" 也不要显示空白或猜错。
 *
 * 匹配键统一做归一化（小写、去掉空格/撇号/连字符），这样 `Xi'an`、`Xian`、`xi an` 都能命中。
 */

export type PlaceLocale = 'en' | 'zh';

export const PLACE_LOCALES: PlaceLocale[] = ['en', 'zh'];

export const DEFAULT_PLACE_LOCALE: PlaceLocale = 'en';

/** 把任意输入收窄成受支持的 locale；认不出就用默认值。 */
export const resolvePlaceLocale = (input: unknown): PlaceLocale => {
  const value = typeof input === 'string' ? input.trim().toLowerCase() : '';
  if (value.startsWith('zh')) return 'zh';
  if (value.startsWith('en')) return 'en';
  return DEFAULT_PLACE_LOCALE;
};

/** 从 `Accept-Language` 猜一个 locale，用于调用方没显式传参时。 */
export const localeFromAcceptLanguage = (header: string | null): PlaceLocale => {
  if (!header) return DEFAULT_PLACE_LOCALE;
  // 只看第一个偏好语言：`zh-CN,zh;q=0.9,en;q=0.8` → zh
  const first = header.split(',')[0]?.trim() ?? '';
  return resolvePlaceLocale(first);
};

/**
 * 国家兜底表。只在 `Intl.DisplayNames` 不可用或没认出该代码时使用，
 * 所以不需要齐；但中文访问者最可能来自这些地方，先把它们列上。
 */
const COUNTRY_FALLBACK: Record<PlaceLocale, Record<string, string>> = {
  zh: {
    CN: '中国',
    HK: '中国香港',
    MO: '中国澳门',
    TW: '中国台湾',
    SG: '新加坡',
    MY: '马来西亚',
    JP: '日本',
    KR: '韩国',
    US: '美国',
    CA: '加拿大',
    GB: '英国',
    DE: '德国',
    FR: '法国',
    NL: '荷兰',
    AU: '澳大利亚',
    NZ: '新西兰',
    IN: '印度',
    ID: '印度尼西亚',
    TH: '泰国',
    VN: '越南',
    PH: '菲律宾',
    RU: '俄罗斯',
    BR: '巴西',
    ES: '西班牙',
    IT: '意大利',
    CH: '瑞士',
    SE: '瑞典',
    PL: '波兰',
    TR: '土耳其',
    AE: '阿联酋',
    SA: '沙特阿拉伯',
    ZA: '南非',
    MX: '墨西哥',
    AR: '阿根廷',
    IE: '爱尔兰',
    FI: '芬兰',
    NO: '挪威',
    DK: '丹麦',
    PT: '葡萄牙',
    CZ: '捷克',
    AT: '奥地利',
    BE: '比利时',
    IL: '以色列',
    UA: '乌克兰',
    PK: '巴基斯坦',
    BD: '孟加拉国',
    NG: '尼日利亚',
    EG: '埃及'
  },
  en: {
    CN: 'China',
    HK: 'Hong Kong SAR China',
    MO: 'Macao SAR China',
    TW: 'Taiwan',
    SG: 'Singapore',
    JP: 'Japan',
    KR: 'South Korea',
    US: 'United States',
    GB: 'United Kingdom',
    DE: 'Germany',
    FR: 'France',
    RU: 'Russia',
    BR: 'Brazil',
    IN: 'India'
  }
};

/**
 * 城市对照表：键是归一化后的 `cf.city`（小写、无空格撇号连字符）。
 * 覆盖中国大陆直辖市、省会与主要城市，外加几个常见的国际城市。
 */
/** 导出给断言用：每个键都必须已经是归一化形式，否则就是永远查不到的死键。 */
export const CITY_NAMES: Record<string, string> = {
  // 直辖市
  beijing: '北京', shanghai: '上海', tianjin: '天津', chongqing: '重庆',
  // 省会与计划单列市
  guangzhou: '广州', shenzhen: '深圳', hangzhou: '杭州', nanjing: '南京', wuhan: '武汉',
  chengdu: '成都', xian: '西安', shenyang: '沈阳',
  changchun: '长春', harbin: '哈尔滨', jinan: '济南', qingdao: '青岛', zhengzhou: '郑州',
  changsha: '长沙', nanchang: '南昌', hefei: '合肥', fuzhou: '福州', xiamen: '厦门',
  kunming: '昆明', guiyang: '贵阳', nanning: '南宁', haikou: '海口', sanya: '三亚',
  taiyuan: '太原', shijiazhuang: '石家庄', huhehaote: '呼和浩特', hohhot: '呼和浩特',
  lanzhou: '兰州', xining: '西宁', yinchuan: '银川', urumqi: '乌鲁木齐', wulumuqi: '乌鲁木齐',
  lhasa: '拉萨', ningbo: '宁波', wenzhou: '温州', suzhou: '苏州', wuxi: '无锡',
  changzhou: '常州', nantong: '南通', xuzhou: '徐州', yangzhou: '扬州', shaoxing: '绍兴',
  jiaxing: '嘉兴', jinhua: '金华', taizhou: '台州', zhuhai: '珠海', foshan: '佛山',
  dongguan: '东莞', zhongshan: '中山', huizhou: '惠州', shantou: '汕头', zhanjiang: '湛江',
  quanzhou: '泉州', putian: '莆田', yantai: '烟台', weihai: '威海', weifang: '潍坊',
  zibo: '淄博', linyi: '临沂', jining: '济宁', luoyang: '洛阳', kaifeng: '开封',
  xinxiang: '新乡', anyang: '安阳', handan: '邯郸', baoding: '保定', tangshan: '唐山',
  qinhuangdao: '秦皇岛', langfang: '廊坊', cangzhou: '沧州', datong: '大同', baotou: '包头',
  ordos: '鄂尔多斯', yulin: '榆林', baoji: '宝鸡', xianyang: '咸阳', tianshui: '天水',
  mianyang: '绵阳', deyang: '德阳', yibin: '宜宾', luzhou: '泸州', nanchong: '南充',
  zunyi: '遵义', liuzhou: '柳州', guilin: '桂林', beihai: '北海', zhuzhou: '株洲',
  xiangtan: '湘潭', hengyang: '衡阳', yueyang: '岳阳', changde: '常德', yichang: '宜昌',
  xiangyang: '襄阳', jingzhou: '荆州', huangshi: '黄石', shiyan: '十堰', xuchang: '许昌',
  zhumadian: '驻马店', shangqiu: '商丘', zhoukou: '周口', nanyang: '南阳', xinyang: '信阳',
  anshan: '鞍山', fushun: '抚顺', benxi: '本溪', dalian: '大连', jilin: '吉林',
  qiqihar: '齐齐哈尔', daqing: '大庆', mudanjiang: '牡丹江', baoshan: '保山', lishui: '丽水',
  quzhou: '衢州', zhoushan: '舟山', huzhou: '湖州', tongxiang: '桐乡', yiwu: '义乌',
  // 国际常见城市
  tokyo: '东京', osaka: '大阪', seoul: '首尔', singapore: '新加坡', hongkong: '香港',
  macau: '澳门', macao: '澳门', taipei: '台北', bangkok: '曼谷', kualalumpur: '吉隆坡',
  jakarta: '雅加达', manila: '马尼拉', hochiminhcity: '胡志明市', hanoi: '河内',
  newyork: '纽约', losangeles: '洛杉矶', sanfrancisco: '旧金山', seattle: '西雅图',
  chicago: '芝加哥', london: '伦敦', paris: '巴黎', berlin: '柏林', amsterdam: '阿姆斯特丹',
  frankfurt: '法兰克福', zurich: '苏黎世', sydney: '悉尼', melbourne: '墨尔本',
  toronto: '多伦多', vancouver: '温哥华', moscow: '莫斯科', dubai: '迪拜',
  telaviv: '特拉维夫', mumbai: '孟买', saopaulo: '圣保罗', sãopaulo: '圣保罗',
  buenosaires: '布宜诺斯艾利斯', madrid: '马德里', rome: '罗马'
};

/** 归一化匹配键：小写 + 去掉空格、撇号与连字符。 */
export const cityKey = (city: string): string => city.trim().toLowerCase().replace(/[\s'’\-.·]/g, '');

export const localiseCountry = (code: string | null | undefined, locale: PlaceLocale): string => {
  const raw = (code ?? '').trim();
  if (raw === '') return '';
  const upper = raw.toUpperCase();

  /*
   * 顺序是「先查表、再用 Intl」而不是反过来：
   * Intl 对港澳台会给出很长的正式名（HK → 「中国香港特别行政区」），
   * 在一个评论区的地区标注里太占地方；表里的短名更合适。表里没有的再用 Intl 兜全。
   */
  const short = COUNTRY_FALLBACK[locale][upper];
  if (short) return short;

  try {
    const names = new Intl.DisplayNames([locale === 'zh' ? 'zh-CN' : 'en'], { type: 'region' });
    const name = names.of(upper);
    if (name && name !== upper) return name;
  } catch {
    /* 运行时没有 Intl.DisplayNames：只能给回原码 */
  }
  return upper;
};

export const localiseCity = (city: string | null | undefined, locale: PlaceLocale): string => {
  const raw = (city ?? '').trim();
  if (raw === '') return '';
  if (locale !== 'zh') return raw;
  return CITY_NAMES[cityKey(raw)] ?? CITY_NAMES[raw.toLowerCase()] ?? raw;
};

/**
 * 拼成「国家 · 城市」。
 *
 * 缺项自动省略；**国家与城市同名时只留一个** —— 城国（新加坡、摩纳哥）会出现
 * 「新加坡 · 新加坡」，看着像重复输入。
 */
export const joinPlace = (country: string, city: string): string => {
  const parts = [country, city].map((part) => part.trim()).filter((part) => part !== '');
  if (parts.length === 2 && parts[0] === parts[1]) return parts[0];
  return parts.join(' · ');
};

export interface LocalisedPlace {
  /** 本地化后的国家名。 */
  country: string;
  /** 本地化后的城市名。 */
  city: string;
  /** 「国家 · 城市」拼好的展示串。 */
  location: string;
}

export const localisePlace = (
  country: string | null | undefined,
  city: string | null | undefined,
  locale: PlaceLocale
): LocalisedPlace => {
  const countryName = localiseCountry(country, locale);
  const cityName = localiseCity(city, locale);
  return { country: countryName, city: cityName, location: joinPlace(countryName, cityName) };
};
