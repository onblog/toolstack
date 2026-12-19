/**
 * 个人所得税（居民个人工资、薪金所得）。
 *
 * 依据：
 * - 综合所得年度税率表与预扣率表一（7 级超额累进），速算扣除数
 *   0 / 2520 / 16920 / 31920 / 52920 / 85920 / 181920，
 *   见国家税务总局各省局公开的《个人所得税——税率（预扣率）表》。
 * - 基本减除费用 5000 元/月（60000 元/年）。
 * - 专项附加扣除按月定额部分：子女教育 2000、3 岁以下婴幼儿照护 2000、
 *   继续教育 400、住房贷款利息 1000、住房租金 1500 / 1100 / 800、赡养老人 3000。
 *
 * 计算的是「工资薪金」的累计预扣法：本期税额 = 累计应纳税额 − 已缴累计税额，
 * 所以年初税率低、年末逐级跳档，这也是月薪不变而到手逐月变少的原因。
 *
 * 这里不处理劳务报酬、稿酬、特许权使用费（预扣率表二）与经营所得，它们
 * 的规则不同，混进来只会让结果显得比实际精确。
 */

/** 7 级超额累进。`upTo` 是级距上限，最后一档用 Infinity。 */
export interface TaxBracket {
  upTo: number;
  rate: number;
  /** 速算扣除数 */
  deduction: number;
}

export const annualBrackets: TaxBracket[] = [
  { upTo: 36_000, rate: 0.03, deduction: 0 },
  { upTo: 144_000, rate: 0.1, deduction: 2_520 },
  { upTo: 300_000, rate: 0.2, deduction: 16_920 },
  { upTo: 420_000, rate: 0.25, deduction: 31_920 },
  { upTo: 660_000, rate: 0.3, deduction: 52_920 },
  { upTo: 960_000, rate: 0.35, deduction: 85_920 },
  { upTo: Number.POSITIVE_INFINITY, rate: 0.45, deduction: 181_920 }
];

/** 全年一次性奖金单独计税用的月度税率表（年度表按 12 个月换算）。 */
export const monthlyBrackets: TaxBracket[] = [
  { upTo: 3_000, rate: 0.03, deduction: 0 },
  { upTo: 12_000, rate: 0.1, deduction: 210 },
  { upTo: 25_000, rate: 0.2, deduction: 1_410 },
  { upTo: 35_000, rate: 0.25, deduction: 2_660 },
  { upTo: 55_000, rate: 0.3, deduction: 4_410 },
  { upTo: 80_000, rate: 0.35, deduction: 7_160 },
  { upTo: Number.POSITIVE_INFINITY, rate: 0.45, deduction: 15_160 }
];

export const BASIC_DEDUCTION_MONTHLY = 5_000;
export const MONTHS_PER_YEAR = 12;

export const bracketFor = (taxable: number, brackets: TaxBracket[] = annualBrackets): TaxBracket =>
  brackets.find((bracket) => taxable <= bracket.upTo) ?? brackets[brackets.length - 1];

/** 应纳税额 = 应纳税所得额 × 税率 − 速算扣除数，对非正数返回 0。 */
export const taxFor = (taxable: number, brackets: TaxBracket[] = annualBrackets): number => {
  if (!Number.isFinite(taxable) || taxable <= 0) return 0;
  const bracket = bracketFor(taxable, brackets);
  return Math.max(0, taxable * bracket.rate - bracket.deduction);
};

/* ------------------------------------------------------- 专项附加扣除 */

export interface DeductionItem {
  id: string;
  label: { en: string; zh: string };
  /** 每月定额，元。 */
  monthly: number;
  /** 可以按人数累加的项目。 */
  perPerson?: boolean;
  note?: { en: string; zh: string };
}

/**
 * 按月的专项附加扣除。住房租金的三档按主要工作城市划分，三档互斥，所以
 * 由使用者选一档，而不是把它们相加。
 */
export const deductionItems: DeductionItem[] = [
  {
    id: 'child-education',
    label: { en: 'Child education', zh: '子女教育' },
    monthly: 2_000,
    perPerson: true,
    note: { en: 'Per child, from age 3 through full-time education.', zh: '每个子女每月 2000 元，从 3 岁到全日制学历教育结束。' }
  },
  {
    id: 'infant-care',
    label: { en: 'Infant care (under 3)', zh: '3 岁以下婴幼儿照护' },
    monthly: 2_000,
    perPerson: true,
    note: { en: 'Per child under 3.', zh: '每个婴幼儿每月 2000 元。' }
  },
  {
    id: 'continuing-education',
    label: { en: 'Continuing education', zh: '继续教育' },
    monthly: 400,
    note: { en: 'Degree study 400/month; skills certificates are a one-off 3600/year.', zh: '学历教育每月 400 元；技能证书按年 3600 元。' }
  },
  {
    id: 'housing-loan',
    label: { en: 'Mortgage interest', zh: '住房贷款利息' },
    monthly: 1_000,
    note: { en: 'First home only, up to 240 months.', zh: '仅首套住房贷款，最长 240 个月。' }
  },
  {
    id: 'housing-rent-l1',
    label: { en: 'Rent — tier 1 (1500)', zh: '住房租金 — 一档 1500' },
    monthly: 1_500,
    note: { en: 'Municipalities, provincial capitals, separately-planned cities.', zh: '直辖市、省会（首府）城市、计划单列市及国务院确定的其他城市。' }
  },
  {
    id: 'housing-rent-l2',
    label: { en: 'Rent — tier 2 (1100)', zh: '住房租金 — 二档 1100' },
    monthly: 1_100,
    note: { en: 'Other cities with over 1 million registered residents in urban districts.', zh: '其它市辖区户籍人口超过 100 万的城市。' }
  },
  {
    id: 'housing-rent-l3',
    label: { en: 'Rent — tier 3 (800)', zh: '住房租金 — 三档 800' },
    monthly: 800,
    note: { en: 'Cities with 1 million or fewer.', zh: '市辖区户籍人口不超过 100 万的城市。' }
  },
  {
    id: 'elderly-care',
    label: { en: 'Supporting parents', zh: '赡养老人' },
    monthly: 3_000,
    note: { en: '3000/month for an only child; siblings share the same 3000 cap.', zh: '独生子女每月 3000 元；非独生由兄弟姐妹分摊同一 3000 元额度。' }
  }
];

/** 住房租金三档互斥，同时勾选时只取最高的一档。 */
const RENT_IDS = new Set(['housing-rent-l1', 'housing-rent-l2', 'housing-rent-l3']);

export interface DeductionSelection {
  /** id → 份数（perPerson 项）或 1（其它项）。 */
  [id: string]: number;
}

/** 每月专项附加扣除合计，元。 */
export const monthlyDeductionTotal = (selection: DeductionSelection): number => {
  let total = 0;
  let bestRent = 0;
  for (const item of deductionItems) {
    const count = Number(selection[item.id] ?? 0);
    if (!Number.isFinite(count) || count <= 0) continue;
    if (RENT_IDS.has(item.id)) {
      bestRent = Math.max(bestRent, item.monthly);
      continue;
    }
    total += item.monthly * (item.perPerson ? Math.floor(count) : 1);
  }
  return total + bestRent;
};

/* ------------------------------------------------------------ 累计预扣 */

export interface MonthlyInput {
  /** 税前月工资。 */
  grossMonthly: number;
  /** 每月五险一金等专项扣除。 */
  socialMonthly: number;
  /** 每月专项附加扣除合计。 */
  additionalMonthly: number;
  /** 从第几个月开始计税，1 表示全年。 */
  months?: number;
}

export interface MonthlyRow {
  month: number;
  gross: number;
  social: number;
  /** 累计收入 */
  cumulativeGross: number;
  /** 累计减除费用（基本 + 专项 + 专项附加） */
  cumulativeDeduction: number;
  cumulativeTaxable: number;
  cumulativeTax: number;
  /** 本月应预扣预缴税额 */
  monthTax: number;
  /** 本月税后到手（已扣五险一金与个税） */
  net: number;
  rate: number;
}

/**
 * 累计预扣法逐月明细。每月税额是「累计应纳税额」的差，因此即使月薪固定，
 * 跨过级距的那个月税额会跳升。
 */
export const monthlySchedule = (input: MonthlyInput): MonthlyRow[] => {
  const months = Math.min(MONTHS_PER_YEAR, Math.max(0, Math.floor(input.months ?? MONTHS_PER_YEAR)));
  const gross = Number.isFinite(input.grossMonthly) ? Math.max(0, input.grossMonthly) : 0;
  const social = Number.isFinite(input.socialMonthly) ? Math.max(0, input.socialMonthly) : 0;
  const additional = Number.isFinite(input.additionalMonthly) ? Math.max(0, input.additionalMonthly) : 0;

  const rows: MonthlyRow[] = [];
  let previousCumulativeTax = 0;

  for (let month = 1; month <= months; month += 1) {
    const cumulativeGross = gross * month;
    const cumulativeDeduction = (BASIC_DEDUCTION_MONTHLY + social + additional) * month;
    const cumulativeTaxable = Math.max(0, cumulativeGross - cumulativeDeduction);
    const cumulativeTax = taxFor(cumulativeTaxable);
    const monthTax = Math.max(0, cumulativeTax - previousCumulativeTax);
    previousCumulativeTax = cumulativeTax;

    rows.push({
      month,
      gross,
      social,
      cumulativeGross,
      cumulativeDeduction,
      cumulativeTaxable,
      cumulativeTax,
      monthTax,
      net: gross - social - monthTax,
      rate: bracketFor(cumulativeTaxable).rate
    });
  }

  return rows;
};

/* ------------------------------------------------------------ 年终奖 */

export interface BonusComparison {
  /** 单独计税（全年一次性奖金 ÷ 12 定税率）。 */
  separate: number;
  /** 并入当年综合所得。 */
  combined: number;
  better: 'separate' | 'combined';
  /** 两种方式的差额，正数表示分开更省。 */
  saving: number;
}

/**
 * 年终奖两种计税方式对比。
 *
 * 单独计税用「奖金 ÷ 12 查月度税率表」，所以存在临界点：奖金略高于某个
 * 级距边界时，税会跳升到可能超过奖金本身的增幅（例如 36000 与 36001）。
 * 因此这里算两种方式而不假设哪种更好。
 */
export const compareBonus = (
  bonus: number,
  annualTaxableWithoutBonus: number
): BonusComparison => {
  const safeBonus = Number.isFinite(bonus) && bonus > 0 ? bonus : 0;
  const base = Number.isFinite(annualTaxableWithoutBonus) && annualTaxableWithoutBonus > 0 ? annualTaxableWithoutBonus : 0;

  // The rate comes from bonus ÷ 12, but the tax is charged on the whole bonus:
  // `tax(bonus/12) * 12` would be a different (and wrong) number because the
  // quick deduction must only be subtracted once.
  const bonusBracket = bracketFor(safeBonus / MONTHS_PER_YEAR, monthlyBrackets);
  const separate = safeBonus > 0 ? Math.max(0, safeBonus * bonusBracket.rate - bonusBracket.deduction) : 0;
  const combined = taxFor(base + safeBonus) - taxFor(base);

  return {
    separate,
    combined,
    better: separate <= combined ? 'separate' : 'combined',
    saving: Math.abs(combined - separate)
  };
};

/** 年度汇算：应纳税所得额与税额，供概览卡片使用。 */
export interface AnnualSummary {
  annualGross: number;
  annualDeduction: number;
  taxable: number;
  bracket: TaxBracket;
  tax: number;
  net: number;
  /** 实际税负（税额 ÷ 税前收入）。 */
  effectiveRate: number;
}

export const annualSummary = (input: MonthlyInput): AnnualSummary => {
  const rows = monthlySchedule(input);
  const months = rows.length === 0 ? MONTHS_PER_YEAR : rows.length;
  const annualGross = (input.grossMonthly || 0) * months;
  const annualDeduction = (BASIC_DEDUCTION_MONTHLY + (input.socialMonthly || 0) + (input.additionalMonthly || 0)) * months;
  const taxable = Math.max(0, annualGross - annualDeduction);
  const tax = taxFor(taxable);
  return {
    annualGross,
    annualDeduction,
    taxable,
    bracket: bracketFor(taxable),
    tax,
    net: annualGross - (input.socialMonthly || 0) * months - tax,
    effectiveRate: annualGross > 0 ? tax / annualGross : 0
  };
};
