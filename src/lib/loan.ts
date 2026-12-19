/**
 * 贷款还款计算：等额本息与等额本金。
 *
 * 两种方式的差别不在总利率，而在本金还得快慢：
 * - 等额本息：月供固定，前期利息占比高，总利息更多。
 * - 等额本金：每月本金固定，利息随剩余本金递减，月供逐月下降，总利息更少，
 *   但前期月供明显更高。
 *
 * 全程按元计算浮点值，只在展示时保留两位小数。银行实际会在「分」上做舍入、
 * 并把最后一期做成尾差调整，所以逐月明细可能出现几分钱的差异，这是正常的。
 */

export type RepaymentMethod = 'equal-instalment' | 'equal-principal';

export interface LoanInput {
  /** 贷款本金，元。 */
  principal: number;
  /** 年利率，百分数（4.9 表示 4.9%）。 */
  annualRate: number;
  /** 期限，月。 */
  months: number;
  method: RepaymentMethod;
}

export interface LoanRow {
  period: number;
  payment: number;
  principalPart: number;
  interestPart: number;
  /** 本期还款后的剩余本金。 */
  remaining: number;
}

export interface LoanSummary {
  method: RepaymentMethod;
  principal: number;
  months: number;
  /** 月利率，小数。 */
  monthlyRate: number;
  /** 等额本息：固定月供；等额本金：首月月供。 */
  firstPayment: number;
  /** 等额本金才有意义的末月月供；等额本息与首月相同。 */
  lastPayment: number;
  totalPayment: number;
  totalInterest: number;
  /** 总利息 ÷ 本金。 */
  interestRatio: number;
  rows: LoanRow[];
}

/** 等额本息的固定月供。零利率时退化为本金均摊。 */
export const equalInstalmentPayment = (principal: number, monthlyRate: number, months: number): number => {
  if (months <= 0) return 0;
  if (monthlyRate <= 0) return principal / months;
  const factor = (1 + monthlyRate) ** months;
  return (principal * monthlyRate * factor) / (factor - 1);
};

export const buildLoan = (input: LoanInput): LoanSummary => {
  const principal = Number.isFinite(input.principal) ? Math.max(0, input.principal) : 0;
  const months = Number.isFinite(input.months) ? Math.max(0, Math.floor(input.months)) : 0;
  const monthlyRate = Number.isFinite(input.annualRate) ? Math.max(0, input.annualRate) / 100 / 12 : 0;

  const rows: LoanRow[] = [];

  if (months > 0 && principal > 0) {
    if (input.method === 'equal-principal') {
      const principalPart = principal / months;
      let remaining = principal;
      for (let period = 1; period <= months; period += 1) {
        const interestPart = remaining * monthlyRate;
        remaining = Math.max(0, remaining - principalPart);
        rows.push({
          period,
          payment: principalPart + interestPart,
          principalPart,
          interestPart,
          remaining
        });
      }
    } else {
      const payment = equalInstalmentPayment(principal, monthlyRate, months);
      let remaining = principal;
      for (let period = 1; period <= months; period += 1) {
        const interestPart = remaining * monthlyRate;
        // 最后一期单独收口，避免浮点累计误差留下残余本金。
        const principalPart = period === months ? remaining : payment - interestPart;
        remaining = Math.max(0, remaining - principalPart);
        rows.push({
          period,
          payment: principalPart + interestPart,
          principalPart,
          interestPart,
          remaining
        });
      }
      // 让首月月供严格等于公式值，而不是受最后一期收口影响。
      if (rows.length > 0) rows[0].payment = payment;
    }
  }

  const totalPayment = rows.reduce((sum, row) => sum + row.payment, 0);
  const totalInterest = rows.reduce((sum, row) => sum + row.interestPart, 0);
  const firstPayment = rows.length > 0 ? (input.method === 'equal-principal' ? rows[0].payment : equalInstalmentPayment(principal, monthlyRate, months)) : 0;

  return {
    method: input.method,
    principal,
    months,
    monthlyRate,
    firstPayment,
    lastPayment: rows.length > 0 ? rows[rows.length - 1].payment : 0,
    totalPayment,
    totalInterest,
    interestRatio: principal > 0 ? totalInterest / principal : 0,
    rows
  };
};

export interface YearlyRow {
  year: number;
  payment: number;
  principalPart: number;
  interestPart: number;
  remaining: number;
}

/** 把逐月明细按年汇总，长表格才不会难以阅读。 */
export const yearlyRows = (rows: LoanRow[]): YearlyRow[] => {
  const years: YearlyRow[] = [];
  for (const row of rows) {
    const year = Math.ceil(row.period / 12);
    let bucket = years[year - 1];
    if (!bucket) {
      bucket = { year, payment: 0, principalPart: 0, interestPart: 0, remaining: row.remaining };
      years[year - 1] = bucket;
    }
    bucket.payment += row.payment;
    bucket.principalPart += row.principalPart;
    bucket.interestPart += row.interestPart;
    bucket.remaining = row.remaining;
  }
  return years;
};

/** 期限预设，单位月。 */
export const termPresets = [60, 120, 180, 240, 300, 360];

export const defaultLoan: LoanInput = {
  principal: 1_000_000,
  annualRate: 3.1,
  months: 360,
  method: 'equal-instalment'
};

/** 等额本息与等额本金并排比较，两者都算一遍再让使用者取舍。 */
export interface MethodComparison {
  instalment: LoanSummary;
  principal: LoanSummary;
  /** 等额本金相对等额本息少付的利息。 */
  interestSaved: number;
  /** 等额本金首月月供比等额本息高出的部分。 */
  firstPaymentExtra: number;
}

export const compareMethods = (input: Omit<LoanInput, 'method'>): MethodComparison => {
  const instalment = buildLoan({ ...input, method: 'equal-instalment' });
  const principal = buildLoan({ ...input, method: 'equal-principal' });
  return {
    instalment,
    principal,
    interestSaved: instalment.totalInterest - principal.totalInterest,
    firstPaymentExtra: principal.firstPayment - instalment.firstPayment
  };
};
