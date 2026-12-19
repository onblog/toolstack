/**
 * Unit conversion engine: category definitions, conversions and formatting.
 *
 * Every unit converts to and from a single base unit per category. Ratio units
 * (length, mass, data, …) use a scale factor, while temperature needs affine
 * functions because the scales do not share a zero point. Pure logic, no DOM.
 */

export type UnitsLocale = 'en' | 'zh';
export type UnitCategoryId = 'temperature' | 'length' | 'weight' | 'area' | 'volume' | 'speed' | 'data' | 'time';

export interface Bi {
  en: string;
  zh: string;
}

export interface UnitDefinition {
  id: string;
  symbol: string;
  name: Bi;
  toBase: (value: number) => number;
  fromBase: (value: number) => number;
}

export interface UnitReference {
  from: string;
  to: string;
  value: number;
}

export interface UnitCategory {
  id: UnitCategoryId;
  /** Tool slug that renders this category. */
  slug: string;
  icon: string;
  /** Full page title, e.g. "Length Converter". */
  title: Bi;
  /** Short label for the category tabs. */
  short: Bi;
  description: Bi;
  /** Sentence shown under the panel, e.g. why data units disagree. */
  note: Bi;
  units: UnitDefinition[];
  references: UnitReference[];
}

const ratio = (id: string, symbol: string, en: string, zh: string, factor: number): UnitDefinition => ({
  id,
  symbol,
  name: { en, zh },
  toBase: (value) => value * factor,
  fromBase: (value) => value / factor
});

const affine = (
  id: string,
  symbol: string,
  en: string,
  zh: string,
  toBase: (value: number) => number,
  fromBase: (value: number) => number
): UnitDefinition => ({ id, symbol, name: { en, zh }, toBase, fromBase });

/** Exact factor shared by the fraction-based temperature scales. */
const FIVE_NINTHS = 5 / 9;

export const unitCategories: Record<UnitCategoryId, UnitCategory> = {
  temperature: {
    id: 'temperature',
    slug: 'temperature-converter',
    icon: 'thermometer',
    short: { en: 'Temperature', zh: '温度' },
    title: { en: 'Temperature Converter', zh: '温度转换器' },
    description: { en: 'Convert Celsius, Fahrenheit, Kelvin and Rankine.', zh: '在摄氏度、华氏度、开尔文和兰氏度之间换算。' },
    note: {
      en: 'Temperature scales do not share a zero point, so these conversions add or subtract before scaling rather than multiplying by a factor.',
      zh: '温度温标没有共同的零点，因此换算需要先加减再缩放，而不是简单乘以系数。'
    },
    units: [
      affine('c', '°C', 'Celsius', '摄氏度', (value) => value, (value) => value),
      affine('f', '°F', 'Fahrenheit', '华氏度', (value) => (value - 32) * FIVE_NINTHS, (value) => value / FIVE_NINTHS + 32),
      affine('k', 'K', 'Kelvin', '开尔文', (value) => value - 273.15, (value) => value + 273.15),
      affine('r', '°R', 'Rankine', '兰氏度', (value) => (value - 491.67) * FIVE_NINTHS, (value) => value / FIVE_NINTHS + 491.67)
    ],
    references: [
      { from: 'c', to: 'f', value: 0 },
      { from: 'c', to: 'f', value: 100 },
      { from: 'c', to: 'f', value: 37 },
      { from: 'c', to: 'f', value: -40 },
      { from: 'c', to: 'k', value: 0 }
    ]
  },
  length: {
    id: 'length',
    slug: 'length-converter',
    icon: 'ruler',
    short: { en: 'Length', zh: '长度' },
    title: { en: 'Length Converter', zh: '长度转换器' },
    description: { en: 'Convert meters, feet, inches, miles and more.', zh: '在米、英尺、英寸、英里等单位之间换算。' },
    note: {
      en: 'The base unit is the meter. Imperial factors are exact by definition: an inch is 25.4 mm and a mile is 1609.344 m.',
      zh: '基准单位是米。英制系数按定义为精确值：1 英寸 = 25.4 毫米，1 英里 = 1609.344 米。'
    },
    units: [
      ratio('m', 'm', 'Meter', '米', 1),
      ratio('km', 'km', 'Kilometer', '千米', 1000),
      ratio('cm', 'cm', 'Centimeter', '厘米', 0.01),
      ratio('mm', 'mm', 'Millimeter', '毫米', 0.001),
      ratio('um', 'µm', 'Micrometer', '微米', 1e-6),
      ratio('nm', 'nm', 'Nanometer', '纳米', 1e-9),
      ratio('in', 'in', 'Inch', '英寸', 0.0254),
      ratio('ft', 'ft', 'Foot', '英尺', 0.3048),
      ratio('yd', 'yd', 'Yard', '码', 0.9144),
      ratio('mi', 'mi', 'Mile', '英里', 1609.344),
      ratio('nmi', 'nmi', 'Nautical mile', '海里', 1852)
    ],
    references: [
      { from: 'm', to: 'ft', value: 1 },
      { from: 'mi', to: 'km', value: 1 },
      { from: 'in', to: 'cm', value: 1 },
      { from: 'km', to: 'mi', value: 1 },
      { from: 'nmi', to: 'km', value: 1 }
    ]
  },
  weight: {
    id: 'weight',
    slug: 'weight-converter',
    icon: 'weight',
    short: { en: 'Weight', zh: '重量' },
    title: { en: 'Weight Converter', zh: '重量转换器' },
    description: { en: 'Convert kilograms, pounds, ounces and Chinese units.', zh: '在千克、磅、盎司以及斤两之间换算。' },
    note: {
      en: 'The base unit is the kilogram. The Chinese 斤 is defined as exactly 500 g and 两 as 50 g.',
      zh: '基准单位是千克。市斤定义为 500 克，市两定义为 50 克。'
    },
    units: [
      ratio('kg', 'kg', 'Kilogram', '千克', 1),
      ratio('g', 'g', 'Gram', '克', 0.001),
      ratio('mg', 'mg', 'Milligram', '毫克', 1e-6),
      ratio('t', 't', 'Metric ton', '吨', 1000),
      ratio('jin', '斤', 'Jin', '市斤', 0.5),
      ratio('liang', '两', 'Liang', '市两', 0.05),
      ratio('lb', 'lb', 'Pound', '磅', 0.45359237),
      ratio('oz', 'oz', 'Ounce', '盎司', 0.028349523125),
      ratio('st', 'st', 'Stone', '英石', 6.35029318)
    ],
    references: [
      { from: 'kg', to: 'lb', value: 1 },
      { from: 'lb', to: 'g', value: 1 },
      { from: 'jin', to: 'g', value: 1 },
      { from: 'oz', to: 'g', value: 1 },
      { from: 't', to: 'kg', value: 1 }
    ]
  },
  area: {
    id: 'area',
    slug: 'area-converter',
    icon: 'square',
    short: { en: 'Area', zh: '面积' },
    title: { en: 'Area Converter', zh: '面积转换器' },
    description: { en: 'Convert square meters, hectares, 亩, acres and more.', zh: '在平方米、公顷、亩、英亩等单位之间换算。' },
    note: {
      en: 'The base unit is the square meter. A 亩 is 2000/3 m², so it never rounds to a neat decimal.',
      zh: '基准单位是平方米。1 亩 = 2000/3 平方米，因此小数位永远除不尽。'
    },
    units: [
      ratio('m2', 'm²', 'Square meter', '平方米', 1),
      ratio('km2', 'km²', 'Square kilometer', '平方千米', 1e6),
      ratio('cm2', 'cm²', 'Square centimeter', '平方厘米', 1e-4),
      ratio('mm2', 'mm²', 'Square millimeter', '平方毫米', 1e-6),
      ratio('ha', 'ha', 'Hectare', '公顷', 10000),
      ratio('mu', '亩', 'Mu', '亩', 2000 / 3),
      ratio('in2', 'in²', 'Square inch', '平方英寸', 0.00064516),
      ratio('ft2', 'ft²', 'Square foot', '平方英尺', 0.09290304),
      ratio('yd2', 'yd²', 'Square yard', '平方码', 0.83612736),
      ratio('ac', 'ac', 'Acre', '英亩', 4046.8564224)
    ],
    references: [
      { from: 'ha', to: 'm2', value: 1 },
      { from: 'mu', to: 'm2', value: 1 },
      { from: 'ac', to: 'm2', value: 1 },
      { from: 'm2', to: 'ft2', value: 1 },
      { from: 'km2', to: 'ha', value: 1 }
    ]
  },
  volume: {
    id: 'volume',
    slug: 'volume-converter',
    icon: 'beaker',
    short: { en: 'Volume', zh: '体积' },
    title: { en: 'Volume Converter', zh: '体积转换器' },
    description: { en: 'Convert liters, cubic meters, gallons and pints.', zh: '在升、立方米、加仑、品脱等单位之间换算。' },
    note: {
      en: 'The base unit is the liter. US and imperial gallons differ: 3.785 L against 4.546 L.',
      zh: '基准单位是升。美制加仑与英制加仑并不相同：分别为 3.785 升与 4.546 升。'
    },
    units: [
      ratio('l', 'L', 'Liter', '升', 1),
      ratio('ml', 'mL', 'Milliliter', '毫升', 0.001),
      ratio('m3', 'm³', 'Cubic meter', '立方米', 1000),
      ratio('cm3', 'cm³', 'Cubic centimeter', '立方厘米', 0.001),
      ratio('in3', 'in³', 'Cubic inch', '立方英寸', 0.016387064),
      ratio('ft3', 'ft³', 'Cubic foot', '立方英尺', 28.316846592),
      ratio('gal', 'gal', 'US gallon', '美制加仑', 3.785411784),
      ratio('galuk', 'imp gal', 'Imperial gallon', '英制加仑', 4.54609),
      ratio('qt', 'qt', 'US quart', '美制夸脱', 0.946352946),
      ratio('pt', 'pt', 'US pint', '美制品脱', 0.473176473),
      ratio('floz', 'fl oz', 'US fluid ounce', '美制液量盎司', 0.0295735295625)
    ],
    references: [
      { from: 'm3', to: 'l', value: 1 },
      { from: 'gal', to: 'l', value: 1 },
      { from: 'ft3', to: 'l', value: 1 },
      { from: 'galuk', to: 'l', value: 1 },
      { from: 'pt', to: 'ml', value: 1 }
    ]
  },
  speed: {
    id: 'speed',
    slug: 'speed-converter',
    icon: 'gauge',
    short: { en: 'Speed', zh: '速度' },
    title: { en: 'Speed Converter', zh: '速度转换器' },
    description: { en: 'Convert m/s, km/h, mph, feet per second and knots.', zh: '在米/秒、千米/时、英里/时、英尺/秒和节之间换算。' },
    note: {
      en: 'The base unit is the meter per second. One knot is one nautical mile per hour, exactly 1852 m/h.',
      zh: '基准单位是米每秒。1 节 = 1 海里/小时，恰好是 1852 米/小时。'
    },
    units: [
      ratio('ms', 'm/s', 'Meter per second', '米/秒', 1),
      ratio('kmh', 'km/h', 'Kilometer per hour', '千米/时', 1000 / 3600),
      ratio('mph', 'mph', 'Mile per hour', '英里/时', 1609.344 / 3600),
      ratio('fts', 'ft/s', 'Foot per second', '英尺/秒', 0.3048),
      ratio('kn', 'kn', 'Knot', '节', 1852 / 3600)
    ],
    references: [
      { from: 'ms', to: 'kmh', value: 1 },
      { from: 'mph', to: 'kmh', value: 1 },
      { from: 'kn', to: 'kmh', value: 1 },
      { from: 'kmh', to: 'ms', value: 1 },
      { from: 'ms', to: 'mph', value: 1 }
    ]
  },
  data: {
    id: 'data',
    slug: 'data-storage-converter',
    icon: 'hard-drive',
    short: { en: 'Data', zh: '数据' },
    title: { en: 'Data Storage Converter', zh: '数据存储转换器' },
    description: { en: 'Convert bits, bytes, KB/MB/GB and KiB/MiB/GiB.', zh: '在比特、字节、KB/MB/GB 与 KiB/MiB/GiB 之间换算。' },
    note: {
      en: 'Decimal units (KB, MB, GB) step by 1000, binary units (KiB, MiB, GiB) step by 1024. A 1 TB drive shows about 931 GiB for this reason.',
      zh: '十进制单位（KB、MB、GB）按 1000 进位，二进制单位（KiB、MiB、GiB）按 1024 进位。这就是 1 TB 硬盘只显示约 931 GiB 的原因。'
    },
    units: [
      ratio('b', 'bit', 'Bit', '比特', 0.125),
      ratio('B', 'B', 'Byte', '字节', 1),
      ratio('KB', 'KB', 'Kilobyte', '千字节', 1000),
      ratio('MB', 'MB', 'Megabyte', '兆字节', 1e6),
      ratio('GB', 'GB', 'Gigabyte', '吉字节', 1e9),
      ratio('TB', 'TB', 'Terabyte', '太字节', 1e12),
      ratio('PB', 'PB', 'Petabyte', '拍字节', 1e15),
      ratio('KiB', 'KiB', 'Kibibyte', '千二进制字节', 1024),
      ratio('MiB', 'MiB', 'Mebibyte', '兆二进制字节', 1048576),
      ratio('GiB', 'GiB', 'Gibibyte', '吉二进制字节', 1073741824),
      ratio('TiB', 'TiB', 'Tebibyte', '太二进制字节', 1099511627776)
    ],
    references: [
      { from: 'B', to: 'b', value: 1 },
      { from: 'KB', to: 'B', value: 1 },
      { from: 'KiB', to: 'B', value: 1 },
      { from: 'GB', to: 'GiB', value: 1 },
      { from: 'TB', to: 'GiB', value: 1 }
    ]
  },
  time: {
    id: 'time',
    slug: 'time-converter',
    icon: 'timer',
    short: { en: 'Time', zh: '时间' },
    title: { en: 'Time Converter', zh: '时间换算器' },
    description: { en: 'Convert nanoseconds, seconds, hours, days and years.', zh: '在纳秒、秒、小时、天、年等单位之间换算。' },
    note: {
      en: 'The base unit is the second. A month is treated as 30 days and a year as 365 days, since calendar months vary in length.',
      zh: '基准单位是秒。由于日历月份长度不一，这里把月按 30 天、年按 365 天计算。'
    },
    units: [
      ratio('s', 's', 'Second', '秒', 1),
      ratio('ns', 'ns', 'Nanosecond', '纳秒', 1e-9),
      ratio('us', 'µs', 'Microsecond', '微秒', 1e-6),
      ratio('ms', 'ms', 'Millisecond', '毫秒', 0.001),
      ratio('min', 'min', 'Minute', '分钟', 60),
      ratio('h', 'h', 'Hour', '小时', 3600),
      ratio('d', 'd', 'Day', '天', 86400),
      ratio('wk', 'wk', 'Week', '周', 604800),
      ratio('mo', 'mo', 'Month (30 days)', '月（30 天）', 2592000),
      ratio('yr', 'yr', 'Year (365 days)', '年（365 天）', 31536000)
    ],
    references: [
      { from: 'h', to: 's', value: 1 },
      { from: 'd', to: 'h', value: 1 },
      { from: 'wk', to: 'd', value: 1 },
      { from: 'yr', to: 'd', value: 1 },
      { from: 'min', to: 's', value: 1 }
    ]
  }
};

export const unitCategoryOrder: UnitCategoryId[] = [
  'length', 'weight', 'area', 'volume', 'temperature', 'speed', 'data', 'time'
];

export const getCategoryBySlug = (slug: string): UnitCategory | undefined =>
  Object.values(unitCategories).find((category) => category.slug === slug);

export const findUnit = (category: UnitCategory, id: string): UnitDefinition | undefined =>
  category.units.find((unit) => unit.id === id);

/** Converts a value between two units of the same category. */
export const convertUnit = (value: number, from: UnitDefinition, to: UnitDefinition): number =>
  to.fromBase(from.toBase(value));

/** Trims a trailing `e` form such as `1.000000e-7` down to `1e-7`. */
const trimExponential = (text: string): string => text.replace(/\.?0+e/, 'e');

/**
 * Formats a conversion result: ten significant digits, trailing zeros removed,
 * and scientific notation only at the extremes so ordinary values stay readable.
 */
export const formatUnitValue = (value: number): string => {
  if (!Number.isFinite(value)) return '';
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  if (magnitude >= 1e15 || magnitude < 1e-6) return trimExponential(value.toExponential(6));
  return String(Number(value.toPrecision(10)));
};

/** Parses user input, accepting thousands separators and exponent notation. */
export const parseUnitInput = (input: string): number | null => {
  const trimmed = input.trim().replace(/,/g, '');
  if (trimmed === '') return null;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
};

/** Reference rows rendered under the converter, already formatted. */
export const referenceRows = (
  category: UnitCategory,
  locale: UnitsLocale,
  format: (value: number) => string = formatUnitValue
): Array<{ from: string; to: string; text: string }> =>
  category.references.flatMap((reference) => {
    const from = findUnit(category, reference.from);
    const to = findUnit(category, reference.to);
    if (!from || !to) return [];
    const converted = format(convertUnit(reference.value, from, to));
    const label = (unit: UnitDefinition) => `${unit.name[locale]} (${unit.symbol})`;
    return [{
      from: from.id,
      to: to.id,
      text: `${format(reference.value)} ${label(from)} = ${converted} ${label(to)}`
    }];
  });
