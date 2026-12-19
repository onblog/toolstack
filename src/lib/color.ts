/**
 * Colour engine: parsing, conversions and per-platform output formats.
 *
 * Everything works from a single RGBA value (channels 0-255, alpha 0-1). Input
 * accepts the notations people actually paste — HEX with or without `#`, the
 * comma and CSS4 slash forms of `rgb()`/`hsl()`, and the 148 CSS colour names.
 */

/**
 * CSS Color Module Level 4 named colours.
 *
 * Resolved from the browser CSS parser rather than transcribed by hand, so
 * every value matches what `color: <name>` actually renders.
 */

export const namedColors: Record<string, string> = {
  aliceblue: '#f0f8ff',
  antiquewhite: '#faebd7',
  aqua: '#00ffff',
  aquamarine: '#7fffd4',
  azure: '#f0ffff',
  beige: '#f5f5dc',
  bisque: '#ffe4c4',
  black: '#000000',
  blanchedalmond: '#ffebcd',
  blue: '#0000ff',
  blueviolet: '#8a2be2',
  brown: '#a52a2a',
  burlywood: '#deb887',
  cadetblue: '#5f9ea0',
  chartreuse: '#7fff00',
  chocolate: '#d2691e',
  coral: '#ff7f50',
  cornflowerblue: '#6495ed',
  cornsilk: '#fff8dc',
  crimson: '#dc143c',
  cyan: '#00ffff',
  darkblue: '#00008b',
  darkcyan: '#008b8b',
  darkgoldenrod: '#b8860b',
  darkgray: '#a9a9a9',
  darkgreen: '#006400',
  darkgrey: '#a9a9a9',
  darkkhaki: '#bdb76b',
  darkmagenta: '#8b008b',
  darkolivegreen: '#556b2f',
  darkorange: '#ff8c00',
  darkorchid: '#9932cc',
  darkred: '#8b0000',
  darksalmon: '#e9967a',
  darkseagreen: '#8fbc8f',
  darkslateblue: '#483d8b',
  darkslategray: '#2f4f4f',
  darkslategrey: '#2f4f4f',
  darkturquoise: '#00ced1',
  darkviolet: '#9400d3',
  deeppink: '#ff1493',
  deepskyblue: '#00bfff',
  dimgray: '#696969',
  dimgrey: '#696969',
  dodgerblue: '#1e90ff',
  firebrick: '#b22222',
  floralwhite: '#fffaf0',
  forestgreen: '#228b22',
  fuchsia: '#ff00ff',
  gainsboro: '#dcdcdc',
  ghostwhite: '#f8f8ff',
  gold: '#ffd700',
  goldenrod: '#daa520',
  gray: '#808080',
  green: '#008000',
  greenyellow: '#adff2f',
  grey: '#808080',
  honeydew: '#f0fff0',
  hotpink: '#ff69b4',
  indianred: '#cd5c5c',
  indigo: '#4b0082',
  ivory: '#fffff0',
  khaki: '#f0e68c',
  lavender: '#e6e6fa',
  lavenderblush: '#fff0f5',
  lawngreen: '#7cfc00',
  lemonchiffon: '#fffacd',
  lightblue: '#add8e6',
  lightcoral: '#f08080',
  lightcyan: '#e0ffff',
  lightgoldenrodyellow: '#fafad2',
  lightgray: '#d3d3d3',
  lightgreen: '#90ee90',
  lightgrey: '#d3d3d3',
  lightpink: '#ffb6c1',
  lightsalmon: '#ffa07a',
  lightseagreen: '#20b2aa',
  lightskyblue: '#87cefa',
  lightslategray: '#778899',
  lightslategrey: '#778899',
  lightsteelblue: '#b0c4de',
  lightyellow: '#ffffe0',
  lime: '#00ff00',
  limegreen: '#32cd32',
  linen: '#faf0e6',
  magenta: '#ff00ff',
  maroon: '#800000',
  mediumaquamarine: '#66cdaa',
  mediumblue: '#0000cd',
  mediumorchid: '#ba55d3',
  mediumpurple: '#9370db',
  mediumseagreen: '#3cb371',
  mediumslateblue: '#7b68ee',
  mediumspringgreen: '#00fa9a',
  mediumturquoise: '#48d1cc',
  mediumvioletred: '#c71585',
  midnightblue: '#191970',
  mintcream: '#f5fffa',
  mistyrose: '#ffe4e1',
  moccasin: '#ffe4b5',
  navajowhite: '#ffdead',
  navy: '#000080',
  oldlace: '#fdf5e6',
  olive: '#808000',
  olivedrab: '#6b8e23',
  orange: '#ffa500',
  orangered: '#ff4500',
  orchid: '#da70d6',
  palegoldenrod: '#eee8aa',
  palegreen: '#98fb98',
  paleturquoise: '#afeeee',
  palevioletred: '#db7093',
  papayawhip: '#ffefd5',
  peachpuff: '#ffdab9',
  peru: '#cd853f',
  pink: '#ffc0cb',
  plum: '#dda0dd',
  powderblue: '#b0e0e6',
  purple: '#800080',
  rebeccapurple: '#663399',
  red: '#ff0000',
  rosybrown: '#bc8f8f',
  royalblue: '#4169e1',
  saddlebrown: '#8b4513',
  salmon: '#fa8072',
  sandybrown: '#f4a460',
  seagreen: '#2e8b57',
  seashell: '#fff5ee',
  sienna: '#a0522d',
  silver: '#c0c0c0',
  skyblue: '#87ceeb',
  slateblue: '#6a5acd',
  slategray: '#708090',
  slategrey: '#708090',
  snow: '#fffafa',
  springgreen: '#00ff7f',
  steelblue: '#4682b4',
  tan: '#d2b48c',
  teal: '#008080',
  thistle: '#d8bfd8',
  tomato: '#ff6347',
  turquoise: '#40e0d0',
  violet: '#ee82ee',
  wheat: '#f5deb3',
  white: '#ffffff',
  whitesmoke: '#f5f5f5',
  yellow: '#ffff00',
  yellowgreen: '#9acd32',
};

export type ColorLocale = 'en' | 'zh';

export interface Bi {
  en: string;
  zh: string;
}

export interface Rgba {
  /** 0-255 */
  r: number;
  /** 0-255 */
  g: number;
  /** 0-255 */
  b: number;
  /** 0-1 */
  a: number;
}

export interface Hsl {
  /** 0-360 */
  h: number;
  /** 0-100 */
  s: number;
  /** 0-100 */
  l: number;
}

export interface Hsv {
  /** 0-360 */
  h: number;
  /** 0-100 */
  s: number;
  /** 0-100 */
  v: number;
}

export interface Cmyk {
  c: number;
  m: number;
  y: number;
  k: number;
}

export interface ColorRow {
  label: Bi;
  value: string;
}

export interface ColorGroup {
  key: string;
  title: Bi;
  rows: ColorRow[];
}

export interface ContrastResult {
  ratio: number;
  aa: boolean;
  aaa: boolean;
}

const message = (en: string, zh: string): Bi => ({ en, zh });

/** Product names are the same in every locale. */
const brand = (name: string): Bi => ({ en: name, zh: name });

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const round = (value: number, digits = 0): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

// ---- parsing -------------------------------------------------------------

const hexToRgba = (hex: string): Rgba | null => {
  const digits = hex.replace('#', '');
  const expand = (char: string) => parseInt(char + char, 16);
  if (digits.length === 3 || digits.length === 4) {
    return {
      r: expand(digits[0]),
      g: expand(digits[1]),
      b: expand(digits[2]),
      a: digits.length === 4 ? expand(digits[3]) / 255 : 1
    };
  }
  if (digits.length === 6 || digits.length === 8) {
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
      a: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1
    };
  }
  return null;
};

/** Splits `rgb()`/`hsl()` arguments across the comma, space and slash forms. */
const splitArguments = (body: string): string[] =>
  body
    .replace(/\//g, ' ')
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);

const parseAlpha = (token: string | undefined): number => {
  if (token === undefined) return 1;
  const value = token.endsWith('%') ? Number(token.slice(0, -1)) / 100 : Number(token);
  return Number.isFinite(value) ? clamp(value, 0, 1) : 1;
};

const parseChannel = (token: string): number | null => {
  const value = token.endsWith('%') ? (Number(token.slice(0, -1)) / 100) * 255 : Number(token);
  if (!Number.isFinite(value)) return null;
  return Math.round(clamp(value, 0, 255));
};

const parseAngle = (token: string): number | null => {
  const match = /^(-?[\d.]+)(deg|grad|rad|turn)?$/i.exec(token);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const unit = (match[2] ?? 'deg').toLowerCase();
  const degrees = unit === 'rad' ? (value * 180) / Math.PI : unit === 'grad' ? value * 0.9 : unit === 'turn' ? value * 360 : value;
  return ((degrees % 360) + 360) % 360;
};

export const hslToRgb = (hsl: Hsl, alpha = 1): Rgba => {
  const s = clamp(hsl.s, 0, 100) / 100;
  const l = clamp(hsl.l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hsl.h / 60) % 2) - 1));
  const m = l - c / 2;
  let channels: [number, number, number];
  if (hsl.h < 60) channels = [c, x, 0];
  else if (hsl.h < 120) channels = [x, c, 0];
  else if (hsl.h < 180) channels = [0, c, x];
  else if (hsl.h < 240) channels = [0, x, c];
  else if (hsl.h < 300) channels = [x, 0, c];
  else channels = [c, 0, x];
  return {
    r: Math.round((channels[0] + m) * 255),
    g: Math.round((channels[1] + m) * 255),
    b: Math.round((channels[2] + m) * 255),
    a: clamp(alpha, 0, 1)
  };
};

/** Parses any supported notation. Returns null when nothing matches. */
export const parseColor = (input: string): Rgba | null => {
  const trimmed = input.trim();
  if (trimmed === '') return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (lower in namedColors) return hexToRgba(namedColors[lower]);
  if (/^#?[\da-f]{3,8}$/i.test(trimmed)) {
    const parsed = hexToRgba(trimmed.startsWith('#') ? trimmed : `#${trimmed}`);
    if (parsed) return parsed;
  }
  const functional = /^(rgba?|hsla?)\(([^)]*)\)$/i.exec(trimmed);
  if (functional) {
    const fn = functional[1].toLowerCase();
    const args = splitArguments(functional[2]);
    if (fn.startsWith('rgb')) {
      if (args.length < 3 || args.length > 4) return null;
      const channels = args.slice(0, 3).map(parseChannel);
      if (channels.some((channel) => channel === null)) return null;
      return { r: channels[0]!, g: channels[1]!, b: channels[2]!, a: parseAlpha(args[3]) };
    }
    if (args.length < 3 || args.length > 4) return null;
    const hue = parseAngle(args[0]);
    const saturation = Number(args[1].replace('%', ''));
    const lightness = Number(args[2].replace('%', ''));
    if (hue === null || !Number.isFinite(saturation) || !Number.isFinite(lightness)) return null;
    return hslToRgb({ h: hue, s: clamp(saturation, 0, 100), l: clamp(lightness, 0, 100) }, parseAlpha(args[3]));
  }
  return null;
};

// ---- conversions ---------------------------------------------------------

export const rgbToHsl = ({ r, g, b }: Rgba): Hsl => {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const lightness = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { h: 0, s: 0, l: round(lightness * 100, 1) };
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  let hue: number;
  if (max === rn) hue = ((gn - bn) / delta) % 6;
  else if (max === gn) hue = (bn - rn) / delta + 2;
  else hue = (rn - gn) / delta + 4;
  hue *= 60;
  if (hue < 0) hue += 360;
  return { h: round(hue), s: round(saturation * 100, 1), l: round(lightness * 100, 1) };
};

export const rgbToHsv = ({ r, g, b }: Rgba): Hsv => {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const value = max * 100;
  const saturation = max === 0 ? 0 : (delta / max) * 100;
  let hue = 0;
  if (delta !== 0) {
    if (max === rn) hue = ((gn - bn) / delta) % 6;
    else if (max === gn) hue = (bn - rn) / delta + 2;
    else hue = (rn - gn) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  return { h: round(hue), s: round(saturation, 1), v: round(value, 1) };
};

export const rgbToCmyk = ({ r, g, b }: Rgba): Cmyk => {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const k = 1 - Math.max(rn, gn, bn);
  if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 };
  return {
    c: round(((1 - rn - k) / (1 - k)) * 100, 1),
    m: round(((1 - gn - k) / (1 - k)) * 100, 1),
    y: round(((1 - bn - k) / (1 - k)) * 100, 1),
    k: round(k * 100, 1)
  };
};

// ---- formatting ----------------------------------------------------------

export const toHex = ({ r, g, b }: Rgba, withAlpha = false, alpha = 1): string => {
  const body = [r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase();
  if (!withAlpha) return `#${body}`;
  const a = Math.round(clamp(alpha, 0, 1) * 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${body}${a}`;
};

/** ARGB order used by Android and .NET. */
export const toArgb = ({ r, g, b, a }: Rgba): string =>
  `#${Math.round(clamp(a, 0, 1) * 255).toString(16).padStart(2, '0').toUpperCase()}${[r, g, b]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;

/** Approximate xterm-256 palette index. */
export const toAnsi256 = ({ r, g, b }: Rgba): number => {
  if (r === g && g === b) {
    if (r < 8) return 16;
    if (r > 248) return 231;
    return Math.round(((r - 8) / 247) * 24) + 232;
  }
  return 16 + 36 * Math.round((r / 255) * 5) + 6 * Math.round((g / 255) * 5) + Math.round((b / 255) * 5);
};

export const nearestNamedColor = (rgba: Rgba): { name: string; hex: string; distance: number } => {
  let best = { name: 'black', hex: '#000000', distance: Number.POSITIVE_INFINITY };
  for (const [name, hex] of Object.entries(namedColors)) {
    const candidate = hexToRgba(hex);
    if (!candidate) continue;
    const distance = (candidate.r - rgba.r) ** 2 + (candidate.g - rgba.g) ** 2 + (candidate.b - rgba.b) ** 2;
    if (distance < best.distance) best = { name, hex, distance };
  }
  return best;
};

// ---- accessibility -------------------------------------------------------

export const relativeLuminance = ({ r, g, b }: Rgba): number => {
  const channel = (value: number): number => {
    const normalized = value / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

export const contrastRatio = (a: Rgba, b: Rgba): number => {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

export const contrastAgainst = (color: Rgba, background: Rgba): ContrastResult => {
  const ratio = round(contrastRatio(color, background), 2);
  return { ratio, aa: ratio >= 4.5, aaa: ratio >= 7 };
};

// ---- report --------------------------------------------------------------

const fixed = (value: number, digits = 2): string => value.toFixed(digits);

/** All output groups shown under the preview. */
export const describeColor = (rgba: Rgba): ColorGroup[] => {
  const hsl = rgbToHsl(rgba);
  const hsv = rgbToHsv(rgba);
  const cmyk = rgbToCmyk(rgba);
  const nearest = nearestNamedColor(rgba);
  const alpha = round(rgba.a, 2);
  const ansi = toAnsi256(rgba);

  return [
    {
      key: 'css',
      title: message('CSS formats', 'CSS 格式'),
      rows: [
        { label: message('HEX', '十六进制'), value: toHex(rgba) },
        { label: message('HEX with alpha', '带透明度的 HEX'), value: toHex(rgba, true, rgba.a) },
        { label: message('RGB', 'RGB'), value: `rgb(${rgba.r}, ${rgba.g}, ${rgba.b})` },
        { label: message('RGBA', 'RGBA'), value: `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, ${alpha})` },
        { label: message('HSL', 'HSL'), value: `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)` },
        { label: message('HSLA', 'HSLA'), value: `hsla(${hsl.h}, ${hsl.s}%, ${hsl.l}%, ${alpha})` },
        { label: message('CSS variable', 'CSS 变量'), value: `--color: ${toHex(rgba)};` }
      ]
    },
    {
      key: 'spaces',
      title: message('Other colour spaces', '其他颜色空间'),
      rows: [
        { label: message('HSV / HSB', 'HSV / HSB'), value: `hsv(${hsv.h}, ${hsv.s}%, ${hsv.v}%)` },
        { label: message('CMYK', 'CMYK'), value: `cmyk(${cmyk.c}%, ${cmyk.m}%, ${cmyk.y}%, ${cmyk.k}%)` },
        { label: message('Channel values', '通道数值'), value: `${rgba.r}, ${rgba.g}, ${rgba.b}` },
        {
          label: message('Unit floats', '0-1 浮点'),
          value: `${fixed(rgba.r / 255, 3)}, ${fixed(rgba.g / 255, 3)}, ${fixed(rgba.b / 255, 3)}`
        }
      ]
    },
    {
      key: 'platform',
      title: message('Platform constants', '各平台常量'),
      rows: [
        { label: brand('Flutter'), value: `Color(0x${toArgb(rgba).slice(1)})` },
        { label: brand('Android'), value: `#${toArgb(rgba).slice(1)}` },
        { label: brand('.NET / WPF'), value: `#${toArgb(rgba).slice(1)}` },
        { label: brand('Java'), value: `new Color(${rgba.r}, ${rgba.g}, ${rgba.b})` },
        { label: brand('OpenGL'), value: `glColor4f(${fixed(rgba.r / 255, 3)}f, ${fixed(rgba.g / 255, 3)}f, ${fixed(rgba.b / 255, 3)}f, ${fixed(rgba.a, 2)}f)` },
        { label: brand('Unity'), value: `new Color(${fixed(rgba.r / 255, 3)}f, ${fixed(rgba.g / 255, 3)}f, ${fixed(rgba.b / 255, 3)}f, ${fixed(rgba.a, 2)}f)` },
        {
          label: brand('Swift / iOS'),
          value: `UIColor(red: ${fixed(rgba.r / 255, 3)}, green: ${fixed(rgba.g / 255, 3)}, blue: ${fixed(rgba.b / 255, 3)}, alpha: ${fixed(rgba.a, 2)})`
        }
      ]
    },
    {
      key: 'reference',
      title: message('Reference', '参考信息'),
      rows: [
        { label: message('Closest CSS name', '最接近的颜色名'), value: `${nearest.name} (${nearest.hex.toUpperCase()})` },
        { label: message('Terminal 256', '终端 256 色'), value: `${ansi} · \\x1b[38;5;${ansi}m` },
        { label: message('Luminance', '相对亮度'), value: fixed(relativeLuminance(rgba), 4) }
      ]
    }
  ];
};

export const contrastGroups = (rgba: Rgba, locale: ColorLocale): ColorGroup[] => {
  const white: Rgba = { r: 255, g: 255, b: 255, a: 1 };
  const black: Rgba = { r: 0, g: 0, b: 0, a: 1 };
  const onWhite = contrastAgainst(rgba, white);
  const onBlack = contrastAgainst(rgba, black);
  const label = (result: ContrastResult): string => {
    const marks = [result.aaa ? 'AAA' : result.aa ? 'AA' : null].filter(Boolean);
    return `${result.ratio}:1${marks.length > 0 ? ` · ${marks.join(' ')}` : locale === 'zh' ? ' · 未达标' : ' · fails'}`;
  };
  return [
    {
      key: 'contrast',
      title: message('Contrast (WCAG)', '对比度（WCAG）'),
      rows: [
        { label: message('Black text on it', '其上黑字'), value: label(onBlack) },
        { label: message('White text on it', '其上白字'), value: label(onWhite) }
      ]
    }
  ];
};
