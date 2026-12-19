/**
 * Chinese mobile number attribution, backed by a bundled `phone.dat`.
 *
 * The data file is an `ip2region`-style binary: a 4-byte header, then a sorted
 * index of fixed 9-byte entries (7-digit prefix as int32, info offset as int32,
 * carrier id as int8), then a pool of UTF-8 strings terminated by `0x0a`.
 * The whole thing is read with `DataView`, so no library is needed — the
 * published package is Node-only (it uses `fs.readFileSync`) and cannot run in
 * a browser at all.
 *
 * One property of the data shapes the UI: the index is keyed on the first SEVEN
 * digits, and a single prefix often maps to several cities — `1380013` covers
 * Beijing, Jilin, Siping and Yanji. The info string is therefore a `\0`-separated
 * candidate list, not one location. Showing only the first would be a guess
 * dressed up as an answer, so the workspace lists the candidates instead.
 */

export const MOBILE_DATA_URL = '/phone.dat';

/** Carrier ids as stored in the index byte. */
export const CARRIER_LABELS: string[] = [
  '异常',
  '移动',
  '联通',
  '电信',
  '电信虚拟运营商',
  '联通虚拟运营商',
  '移动虚拟运营商'
];

export const CARRIER_DETAIL: Record<string, { en: string; zh: string }> = {
  移动: { en: 'China Mobile', zh: '中国移动' },
  联通: { en: 'China Unicom', zh: '中国联通' },
  电信: { en: 'China Telecom', zh: '中国电信' },
  电信虚拟运营商: { en: 'Telecom MVNO', zh: '电信虚拟运营商' },
  联通虚拟运营商: { en: 'Unicom MVNO', zh: '联通虚拟运营商' },
  移动虚拟运营商: { en: 'Mobile MVNO', zh: '移动虚拟运营商' },
  异常: { en: 'Unrecognised', zh: '异常' }
};

export const MOBILE_PREFIX_LENGTH = 7;
export const MOBILE_INDEX_ENTRY_SIZE = 9;
/** The info blob is terminated by 0x0a and capped at 100 bytes by the format. */
export const MOBILE_INFO_MAX = 100;

export interface MobileRegion {
  province: string;
  city: string;
  postcode: string;
  areaCode: string;
}

export interface MobileLookup {
  /** The 7-digit prefix the record was matched on. */
  prefix: number;
  carrier: string;
  regions: MobileRegion[];
  raw: string;
  /** True when the stored record hit the format's 100-byte cap. */
  truncated: boolean;
}

export interface MobileIndexHeader {
  indexOffset: number;
  count: number;
}

export const readIndexHeader = (buffer: ArrayBuffer): MobileIndexHeader => {
  if (buffer.byteLength < 8) return { indexOffset: 0, count: 0 };
  const indexOffset = new DataView(buffer).getInt32(4, true);
  if (indexOffset <= 0 || indexOffset >= buffer.byteLength) return { indexOffset: 0, count: 0 };
  const count = Math.floor((buffer.byteLength - indexOffset) / MOBILE_INDEX_ENTRY_SIZE);
  return { indexOffset, count: count > 0 ? count : 0 };
};

/**
 * Accepts what people actually paste: spaces, dashes, a `+86` or `86` country
 * code. Returns the bare 11 digits, or null when it is not a mainland mobile
 * number (11 digits, leading 1, second digit 3–9 — which excludes landlines
 * such as 010-xxxxxxx and service numbers).
 */
export const normaliseMobile = (input: string): string | null => {
  const digits = (input ?? '').replace(/\D/g, '').replace(/^86(?=1[3-9]\d{9}$)/, '');
  return /^1[3-9]\d{9}$/.test(digits) ? digits : null;
};

export const prefixOf = (digits: string): number =>
  Number.parseInt(digits.slice(0, MOBILE_PREFIX_LENGTH), 10);

/** `北京|北京|100000|010\0吉林|吉林|132000|0432` → two regions. */
export const parseRegions = (raw: string): MobileRegion[] =>
  (raw ?? '')
    .split('\u0000')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => {
      const [province = '', city = '', postcode = '', areaCode = ''] = part.split('|');
      return { province, city, postcode, areaCode };
    });

/**
 * Exact binary search. The upstream package uses an approximate search that
 * falls back to the nearest lower prefix, which would report a plausible but
 * wrong location for a prefix the data does not contain; an honest miss is
 * better than a confident guess.
 */
export const lookupPrefix = (
  buffer: ArrayBuffer,
  prefix: number
): { carrier: string; raw: string; truncated: boolean } | null => {
  const { indexOffset, count } = readIndexHeader(buffer);
  if (count === 0 || !Number.isFinite(prefix)) return null;

  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8');
  let left = 0;
  let right = count - 1;

  while (left <= right) {
    const pos = (left + right) >> 1;
    const key = view.getInt32(indexOffset + pos * MOBILE_INDEX_ENTRY_SIZE, true);

    if (key === prefix) {
      const infoOffset = view.getInt32(indexOffset + pos * MOBILE_INDEX_ENTRY_SIZE + 4, true);
      const carrierId = view.getInt8(indexOffset + pos * MOBILE_INDEX_ENTRY_SIZE + 8);
      if (infoOffset <= 0 || infoOffset >= buffer.byteLength) return null;
      let end = 0;
      while (end < MOBILE_INFO_MAX && bytes[infoOffset + end] !== 0x0a) end++;
      // The format caps a record at 100 bytes. When the cap is hit without a
      // terminator, the last candidate has been cut mid-field.
      const truncated = end >= MOBILE_INFO_MAX && bytes[infoOffset + end] !== 0x0a;
      return {
        carrier: CARRIER_LABELS[carrierId] ?? String(carrierId),
        raw: decoder.decode(bytes.subarray(infoOffset, infoOffset + end)),
        truncated
      };
    }

    if (key < prefix) left = pos + 1;
    else right = pos - 1;
  }

  return null;
};

export const lookupMobile = (buffer: ArrayBuffer, digits: string): MobileLookup | null => {
  const prefix = prefixOf(digits);
  const hit = lookupPrefix(buffer, prefix);
  if (!hit) return null;

  const parsed = parseRegions(hit.raw);
  // A truncated blob ends mid-field, so the final candidate is unreliable —
  // dropping it is better than printing an area code of "04" for 0433.
  const regions = hit.truncated && parsed.length > 1 ? parsed.slice(0, -1) : parsed;

  return { prefix, carrier: hit.carrier, regions, raw: hit.raw, truncated: hit.truncated };
};

/** `北京市 · 邮编 100000 · 区号 010`; province is dropped when it repeats the city. */
export const describeRegion = (region: MobileRegion, join = ' · '): string => {
  const place = region.province === region.city ? region.province : `${region.province} ${region.city}`;
  const extras: string[] = [];
  if (region.postcode) extras.push(region.postcode);
  if (region.areaCode) extras.push(region.areaCode);
  return extras.length === 0 ? place.trim() : `${place.trim()}${join}${extras.join(' / ')}`;
};

/** Splits `138 0013 8000` for display, the way carriers print it. */
export const formatMobile = (digits: string): string =>
  digits.length === 11 ? `${digits.slice(0, 3)} ${digits.slice(3, 7)} ${digits.slice(7)}` : digits;

export const DEFAULT_MOBILE = '13800138000';
