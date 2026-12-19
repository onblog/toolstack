/**
 * Percentage maths behind the three-panel calculator.
 *
 * Each helper returns `null` for the cases where the question has no answer
 * (dividing by zero), so the interface can say so instead of printing Infinity.
 */

export type PercentageLocale = 'en' | 'zh';

export interface Bi {
  en: string;
  zh: string;
}

/** `part` as a percentage of `whole`. */
export const percentOf = (part: number, whole: number): number | null =>
  whole === 0 ? null : (part / whole) * 100;

/** The amount that `percent` of `whole` represents. */
export const valueOfPercent = (whole: number, percent: number): number => (whole * percent) / 100;

/** Relative change from `from` to `to`, as a percentage. */
export const percentChange = (from: number, to: number): number | null =>
  from === 0 ? null : ((to - from) / Math.abs(from)) * 100;

/** `part` increased or decreased by `percent`. */
export const changeByPercent = (value: number, percent: number): number => value * (1 + percent / 100);

/** Trims trailing zeros so 12.5000 reads as 12.5 and 50.0000 as 50. */
export const formatNumber = (value: number, digits = 6): string => {
  if (!Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(digits));
  if (Object.is(rounded, -0)) return '0';
  return String(rounded);
};

export const formatPercent = (value: number): string => `${formatNumber(value)}%`;

export interface ChangeSummary {
  /** Signed percentage, already formatted with a leading + where positive. */
  text: string;
  direction: 'increase' | 'decrease' | 'same';
  ratio: number;
}

/** Describes a change in both magnitude and direction. */
export const summarizeChange = (from: number, to: number): ChangeSummary | null => {
  const ratio = percentChange(from, to);
  if (ratio === null) return null;
  const direction: ChangeSummary['direction'] = ratio > 0 ? 'increase' : ratio < 0 ? 'decrease' : 'same';
  const sign = ratio > 0 ? '+' : '';
  return { text: `${sign}${formatPercent(ratio)}`, direction, ratio };
};

/** Parses a user entry, accepting thousands separators and a leading sign. */
export const parseEntry = (input: string): number | null => {
  const trimmed = input.trim().replace(/,/g, '');
  if (trimmed === '') return null;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
};

export interface FieldDefinition {
  key: string;
  label: Bi;
  placeholder: string;
  /** Pre-filled value for the worked example. */
  initial: string;
}

export interface PanelDefinition {
  key: 'portion' | 'percent' | 'change';
  title: Bi;
  description: Bi;
  fields: FieldDefinition[];
  /** Sentence template with {0}, {1} placeholders resolved at render time. */
  resultLabel: Bi;
}

export const panels: PanelDefinition[] = [
  {
    key: 'portion',
    title: { en: 'X is what percent of Y', zh: 'X 占 Y 的百分之几' },
    description: { en: 'Turn a ratio into a percentage.', zh: '把一个比值换算成百分比。' },
    fields: [
      { key: 'part', label: { en: 'Part (X)', zh: '部分（X）' }, placeholder: '25', initial: '25' },
      { key: 'whole', label: { en: 'Whole (Y)', zh: '总量（Y）' }, placeholder: '200', initial: '200' }
    ],
    resultLabel: { en: 'Result', zh: '结果' }
  },
  {
    key: 'percent',
    title: { en: 'What is X% of Y', zh: 'Y 的 X% 是多少' },
    description: { en: 'Find the amount a percentage represents.', zh: '求某个百分比对应的具体数值。' },
    fields: [
      { key: 'whole', label: { en: 'Whole (Y)', zh: '总量（Y）' }, placeholder: '200', initial: '200' },
      { key: 'percent', label: { en: 'Percent (X%)', zh: '百分比（X%）' }, placeholder: '25', initial: '25' }
    ],
    resultLabel: { en: 'Result', zh: '结果' }
  },
  {
    key: 'change',
    title: { en: 'Percentage change from X to Y', zh: '从 X 到 Y 的变化率' },
    description: { en: 'Compare two values over time.', zh: '比较前后两个数值的变化幅度。' },
    fields: [
      { key: 'from', label: { en: 'From (X)', zh: '起始值（X）' }, placeholder: '25', initial: '25' },
      { key: 'to', label: { en: 'To (Y)', zh: '结束值（Y）' }, placeholder: '200', initial: '200' }
    ],
    resultLabel: { en: 'Change', zh: '变化' }
  }
];
