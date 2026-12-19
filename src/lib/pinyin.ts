/**
 * Hanzi to pinyin conversion, wrapping `pinyin-pro`.
 *
 * The library itself is loaded lazily by the script, so this module stays free of it and
 * only holds the pure parts: mapping a UI mode onto library options, shaping the detail
 * table, and picking out the characters that have more than one reading. That keeps the
 * whole module testable without a DOM or the 1 MB dictionary.
 */

import type { Locale } from '../data/tools';

export type PinyinMode = 'symbol' | 'plain' | 'num' | 'first' | 'initial' | 'final';

export interface ModeInfo {
  id: PinyinMode;
  label: Record<Locale, string>;
  /** What the output looks like, shown as a hint under the picker. */
  sample: string;
}

/** Ordered as they appear in the picker. */
export const pinyinModes: ModeInfo[] = [
  { id: 'symbol', label: { en: 'With tone marks', zh: '带声调' }, sample: 'chóng qìng' },
  { id: 'plain', label: { en: 'Without tones', zh: '不带声调' }, sample: 'chong qing' },
  { id: 'num', label: { en: 'Tone numbers', zh: '数字声调' }, sample: 'chong2 qing4' },
  { id: 'first', label: { en: 'Initials only', zh: '首字母缩写' }, sample: 'c q' },
  { id: 'initial', label: { en: 'Syllable initials', zh: '声母' }, sample: 'ch q' },
  { id: 'final', label: { en: 'Syllable finals', zh: '韵母' }, sample: 'ong ing' }
];

export const findMode = (id: string): ModeInfo => pinyinModes.find((mode) => mode.id === id) ?? pinyinModes[0];

export interface SeparatorPreset {
  id: string;
  label: Record<Locale, string>;
  value: string;
}

export const separators: SeparatorPreset[] = [
  { id: 'space', label: { en: 'Space', zh: '空格' }, value: ' ' },
  { id: 'none', label: { en: 'None', zh: '无分隔' }, value: '' },
  { id: 'hyphen', label: { en: 'Hyphen', zh: '连字符' }, value: '-' },
  { id: 'apostrophe', label: { en: 'Apostrophe', zh: '撇号' }, value: "'" }
];

/**
 * The options object handed to `pinyin()`.
 *
 * `nonZh: 'consecutive'` matters: the library's default splits every non-Chinese
 * character into its own entry, so "hello" would come out as "h e l l o". Keeping runs
 * together leaves Latin words, numbers and punctuation intact.
 */
export const optionsFor = (mode: PinyinMode, separator: string): Record<string, unknown> => {
  const base = { separator, type: 'array', nonZh: 'consecutive' } as const;
  switch (mode) {
    case 'plain':
      return { ...base, toneType: 'none' };
    case 'num':
      return { ...base, toneType: 'num' };
    case 'first':
      return { ...base, toneType: 'none', pattern: 'first' };
    case 'initial':
      return { ...base, toneType: 'none', pattern: 'initial' };
    case 'final':
      return { ...base, toneType: 'none', pattern: 'final' };
    case 'symbol':
    default:
      return { ...base, toneType: 'symbol' };
  }
};

/** The shape `pinyin(..., { type: 'all' })` returns per character. */
export interface PinyinItem {
  origin: string;
  pinyin: string;
  initial: string;
  final: string;
  first: string;
  num: number;
  isZh: boolean;
  polyphonic?: string[];
  result?: string;
}

/** Characters with more than one reading, which are the ones worth flagging. */
export const polyphonicItems = (items: PinyinItem[]): PinyinItem[] =>
  items.filter((item) => item.isZh && (item.polyphonic?.length ?? 0) > 1);

export interface DetailRow {
  origin: string;
  pinyin: string;
  initial: string;
  final: string;
  tone: string;
  first: string;
  polyphonic: boolean;
}

/**
 * Rows for the per-character table.
 *
 * Non-Chinese characters are kept but carry no readings, so the table still lines up
 * with the source text instead of silently dropping punctuation.
 */
export const detailRows = (items: PinyinItem[]): DetailRow[] =>
  items.map((item) => ({
    origin: item.origin,
    pinyin: item.isZh ? (item.result ?? item.pinyin) : '',
    initial: item.isZh ? item.initial : '',
    final: item.isZh ? item.final : '',
    tone: item.isZh ? String(item.num) : '',
    first: item.isZh ? item.first : '',
    polyphonic: item.isZh && (item.polyphonic?.length ?? 0) > 1
  }));

/** Joins the picked readings for the plain text output. */
export const joinReadings = (items: PinyinItem[], separator: string): string =>
  items.map((item) => item.result ?? item.pinyin).join(separator);

/**
 * Collapses runs of spaces.
 *
 * A source space stays attached to the following non-Chinese run, so it doubles up with
 * the separator: "ni hao  world". Newlines are left alone so multi-line input survives.
 */
export const tidySpacing = (text: string): string => text.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').trim();

export const DEFAULT_MODE: PinyinMode = 'symbol';
export const DEFAULT_SEPARATOR = ' ';

/** A representative sentence that shows the polyphonic handling off. */
export const SAMPLE_TEXT = '重庆的火锅口味很重';
