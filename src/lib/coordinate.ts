/**
 * 地图坐标系转换：WGS84 ⇄ GCJ-02 ⇄ BD-09。
 *
 * 三个坐标系的关系：
 * - **WGS84**：GPS 原始坐标，国际标准。海外地图、GPS 设备、GeoJSON 用它。
 * - **GCJ-02**：国测局坐标（俗称火星坐标）。中国大陆境内依法必须使用；高德、
 *   腾讯、Google 中国都用它。它相对 WGS84 有一个非线性偏移，境内约 300–600 米。
 * - **BD-09**：百度在 GCJ-02 之上又加了一层偏移，只在百度地图生态内使用。
 *
 * WGS84 → GCJ-02 是确定性的加密公式（国测局公开算法），正向可以精确计算；
 * 反向没有解析解，这里用不动点迭代逼近，迭代到 1e-9 度以内（约 0.1 毫米），
 * 远优于任何实际精度需求。
 *
 * 境外不做偏移：偏移量公式只在中国境内有意义，境外使用会得到错误结果，所以先用
 * 粗略边界判定。这个边界不是为了精确划界，只用于「明显在境外就跳过偏移」。
 */

export type CoordSystem = 'wgs84' | 'gcj02' | 'bd09';

export interface LngLat {
  lng: number;
  lat: number;
}

export interface SystemMeta {
  id: CoordSystem;
  short: string;
  label: { en: string; zh: string };
  note: { en: string; zh: string };
}

export const coordSystems: SystemMeta[] = [
  {
    id: 'wgs84',
    short: 'WGS84',
    label: { en: 'WGS84', zh: 'WGS84（GPS / 国际标准）' },
    note: {
      en: 'Raw GPS coordinates. Used by OpenStreetMap, GeoJSON and most non-Chinese services.',
      zh: 'GPS 原始坐标。OpenStreetMap、GeoJSON 与绝大多数境外地图使用。'
    }
  },
  {
    id: 'gcj02',
    short: 'GCJ-02',
    label: { en: 'GCJ-02 (Mars coordinates)', zh: 'GCJ-02（火星坐标）' },
    note: {
      en: 'The mandated offset system for mainland China. Amap, Tencent and Google China use it.',
      zh: '中国大陆境内依法使用的偏移坐标系。高德、腾讯、Google 中国使用。'
    }
  },
  {
    id: 'bd09',
    short: 'BD-09',
    label: { en: 'BD-09 (Baidu)', zh: 'BD-09（百度）' },
    note: {
      en: 'Baidu’s own layer on top of GCJ-02. Only Baidu maps and APIs use it.',
      zh: '百度在 GCJ-02 之上再加一层偏移，仅百度地图与相关接口使用。'
    }
  }
];

const PI = Math.PI;
const X_PI = (PI * 3000) / 180;

/** 克拉索夫斯基椭球（GCJ-02 算法使用） */
const A = 6378245;
const EE = 0.00669342162296594323;

/**
 * 粗略的国境判定。只用来跳过「明显在境外」的坐标，精确边界不在目标内 ——
 * 沿国境线的争议区域本来也不该由客户端决定用哪套坐标。
 */
export const outOfChina = (lng: number, lat: number): boolean =>
  !(lng > 73.66 && lng < 135.05 && lat > 3.86 && lat < 53.55);

export const isValidLngLat = (point: LngLat): boolean =>
  Number.isFinite(point.lng) &&
  Number.isFinite(point.lat) &&
  Math.abs(point.lng) <= 180 &&
  Math.abs(point.lat) <= 90;

const transformLat = (x: number, y: number): number => {
  let ret = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  ret += ((20 * Math.sin(y * PI) + 40 * Math.sin((y / 3) * PI)) * 2) / 3;
  ret += ((160 * Math.sin((y / 12) * PI) + 320 * Math.sin((y * PI) / 30)) * 2) / 3;
  return ret;
};

const transformLng = (x: number, y: number): number => {
  let ret = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  ret += ((20 * Math.sin(x * PI) + 40 * Math.sin((x / 3) * PI)) * 2) / 3;
  ret += ((150 * Math.sin((x / 12) * PI) + 300 * Math.sin((x / 30) * PI)) * 2) / 3;
  return ret;
};

/** WGS84 → GCJ-02。境外原样返回。 */
export const wgs84ToGcj02 = (point: LngLat): LngLat => {
  if (outOfChina(point.lng, point.lat)) return { ...point };

  let dLat = transformLat(point.lng - 105, point.lat - 35);
  let dLng = transformLng(point.lng - 105, point.lat - 35);

  const radLat = (point.lat / 180) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);

  dLat = (dLat * 180) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180) / ((A / sqrtMagic) * Math.cos(radLat) * PI);

  return { lng: point.lng + dLng, lat: point.lat + dLat };
};

/**
 * GCJ-02 → WGS84，反向没有解析解，用不动点迭代：反复把当前估计值正向加密并
 * 按差值修正，直到残差小于 1e-9 度。
 */
export const gcj02ToWgs84 = (point: LngLat): LngLat => {
  if (outOfChina(point.lng, point.lat)) return { ...point };

  let guess: LngLat = { ...point };
  for (let i = 0; i < 30; i += 1) {
    const forward = wgs84ToGcj02(guess);
    const dLng = forward.lng - point.lng;
    const dLat = forward.lat - point.lat;
    if (Math.abs(dLng) < 1e-9 && Math.abs(dLat) < 1e-9) break;
    guess = { lng: guess.lng - dLng, lat: guess.lat - dLat };
  }
  return guess;
};

export const gcj02ToBd09 = (point: LngLat): LngLat => {
  const z = Math.sqrt(point.lng * point.lng + point.lat * point.lat) + 0.00002 * Math.sin(point.lat * X_PI);
  const theta = Math.atan2(point.lat, point.lng) + 0.000003 * Math.cos(point.lng * X_PI);
  return { lng: z * Math.cos(theta) + 0.0065, lat: z * Math.sin(theta) + 0.006 };
};

export const bd09ToGcj02 = (point: LngLat): LngLat => {
  const x = point.lng - 0.0065;
  const y = point.lat - 0.006;
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * X_PI);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * X_PI);
  return { lng: z * Math.cos(theta), lat: z * Math.sin(theta) };
};

export const wgs84ToBd09 = (point: LngLat): LngLat => gcj02ToBd09(wgs84ToGcj02(point));
export const bd09ToWgs84 = (point: LngLat): LngLat => gcj02ToWgs84(bd09ToGcj02(point));

/** 从任一坐标系转到任一坐标系。 */
export const convert = (point: LngLat, from: CoordSystem, to: CoordSystem): LngLat => {
  if (from === to) return { ...point };
  // 先统一到 WGS84，再落到目标坐标系，避免为每一对组合各写一条路径。
  const wgs: LngLat =
    from === 'wgs84' ? point : from === 'gcj02' ? gcj02ToWgs84(point) : bd09ToWgs84(point);
  if (to === 'wgs84') return wgs;
  return to === 'gcj02' ? wgs84ToGcj02(wgs) : wgs84ToBd09(wgs);
};

/** 同一位置的三个坐标系取值。 */
export const allSystems = (point: LngLat, from: CoordSystem): Record<CoordSystem, LngLat> => ({
  wgs84: convert(point, from, 'wgs84'),
  gcj02: convert(point, from, 'gcj02'),
  bd09: convert(point, from, 'bd09')
});

/* ------------------------------------------------------------------ 距离 */

/** 两点间地表距离（米），Haversine，地球半径取 6371008.8 m。 */
export const distanceMeters = (a: LngLat, b: LngLat): number => {
  const R = 6371008.8;
  const toRad = (value: number) => (value * PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
};

/* ------------------------------------------------------------------ 输入 */

/** 保留 6 位小数，约 0.1 米，足够任何民用场景。 */
export const round6 = (value: number): number => Math.round(value * 1e6) / 1e6;

export const formatCoord = (value: number): string => round6(value).toFixed(6);

/**
 * 接受 `116.39,39.90`、`116.39 39.90`、`39.90,116.39` 等写法。坐标顺序容易搞反，
 * 所以按数值范围判断：一个在 ±90 内、另一个超出 ±90 时，超出的是经度。
 * 两个都在 ±90 内时无法判断，按「经度在前」处理并交给调用方提示。
 */
export const parseCoordInput = (raw: string): { point: LngLat; swapped: boolean } | null => {
  const numbers = (raw ?? '')
    .split(/[\s,，、;；/|]+/)
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map(Number)
    .filter((value) => Number.isFinite(value));

  if (numbers.length < 2) return null;
  const [first, second] = numbers;

  const firstLooksLat = Math.abs(first) <= 90 && Math.abs(second) > 90;
  if (firstLooksLat) {
    const point = { lng: second, lat: first };
    return isValidLngLat(point) ? { point, swapped: true } : null;
  }

  const point = { lng: first, lat: second };
  return isValidLngLat(point) ? { point, swapped: false } : null;
};

/** 常用参考点，全部为 WGS84，取自公开地图的常见标注，仅供试手。 */
export interface SamplePoint {
  id: string;
  label: { en: string; zh: string };
  point: LngLat;
}

export const samplePoints: SamplePoint[] = [
  { id: 'tiananmen', label: { en: 'Tiananmen, Beijing', zh: '北京 天安门' }, point: { lng: 116.3912757, lat: 39.9075 } },
  { id: 'bund', label: { en: 'The Bund, Shanghai', zh: '上海 外滩' }, point: { lng: 121.4903, lat: 31.2397 } },
  { id: 'canton-tower', label: { en: 'Canton Tower, Guangzhou', zh: '广州 广州塔' }, point: { lng: 113.3245, lat: 23.1063 } },
  { id: 'tokyo', label: { en: 'Tokyo Tower (outside China)', zh: '东京塔（境外）' }, point: { lng: 139.7454, lat: 35.6586 } }
];

export const DEFAULT_POINT: LngLat = samplePoints[0].point;
