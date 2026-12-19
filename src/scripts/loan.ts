import { buildLoan, compareMethods, yearlyRows, type RepaymentMethod } from '../lib/loan';

/**
 * Loan calculator workspace.
 *
 * Both methods are always computed so the comparison panel can show what the
 * alternative would have cost; only the selected one drives the headline figure
 * and the schedule.
 */

const root = document.querySelector<HTMLElement>('[data-loan]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const principal = root.querySelector<HTMLInputElement>('[data-loan-principal]');
  const rate = root.querySelector<HTMLInputElement>('[data-loan-rate]');
  const term = root.querySelector<HTMLSelectElement>('[data-loan-term]');
  const methodGroup = root.querySelector<HTMLElement>('[data-loan-method]');

  const outputs = {
    paymentLabel: root.querySelector<HTMLElement>('[data-loan-payment-label]'),
    payment: root.querySelector<HTMLElement>('[data-loan-payment]'),
    interest: root.querySelector<HTMLElement>('[data-loan-interest]'),
    total: root.querySelector<HTMLElement>('[data-loan-total]'),
    ratio: root.querySelector<HTMLElement>('[data-loan-ratio]'),
    compare: root.querySelector<HTMLElement>('[data-loan-compare]'),
    compareNote: root.querySelector<HTMLElement>('[data-loan-compare-note]'),
    rows: root.querySelector<HTMLElement>('[data-loan-rows]')
  };

  const yuan = (value: number, fractionDigits = 2) =>
    `¥${(Number.isFinite(value) ? value : 0).toLocaleString('en-US', {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits
    })}`;

  const activeMethod = (): RepaymentMethod =>
    (methodGroup?.querySelector<HTMLElement>('.is-active')?.dataset.value as RepaymentMethod) ?? 'equal-instalment';

  const readInput = () => ({
    principal: Number(principal?.value ?? 0),
    annualRate: Number(rate?.value ?? 0),
    months: Number(term?.value ?? 0)
  });

  const render = () => {
    const base = readInput();
    const method = activeMethod();
    const loan = buildLoan({ ...base, method });
    const comparison = compareMethods(base);

    if (outputs.paymentLabel) {
      outputs.paymentLabel.textContent =
        method === 'equal-principal'
          ? text('First month payment', '首月月供')
          : text('Monthly payment', '每月月供');
    }
    if (outputs.payment) {
      outputs.payment.textContent =
        method === 'equal-principal'
          ? `${yuan(loan.firstPayment)} → ${yuan(loan.lastPayment)}`
          : yuan(loan.firstPayment);
    }
    if (outputs.interest) outputs.interest.textContent = yuan(loan.totalInterest);
    if (outputs.total) outputs.total.textContent = yuan(loan.totalPayment);
    if (outputs.ratio) outputs.ratio.textContent = `${(loan.interestRatio * 100).toFixed(1)}%`;

    // Both methods side by side, with the cheaper one marked.
    if (outputs.compare) {
      outputs.compare.textContent = '';
      const entries: Array<{ id: RepaymentMethod; label: string; summary: typeof comparison.instalment }> = [
        { id: 'equal-instalment', label: text('Equal instalment', '等额本息'), summary: comparison.instalment },
        { id: 'equal-principal', label: text('Equal principal', '等额本金'), summary: comparison.principal }
      ];
      const cheapest = comparison.instalment.totalInterest <= comparison.principal.totalInterest ? 'equal-instalment' : 'equal-principal';
      for (const entry of entries) {
        const card = document.createElement('div');
        card.className = 'loan-option';
        if (entry.id === method) card.dataset.active = 'true';
        if (entry.id === cheapest) card.dataset.cheapest = 'true';

        const title = document.createElement('span');
        title.textContent = entry.label;
        const payment = document.createElement('strong');
        payment.textContent =
          entry.id === 'equal-principal'
            ? `${yuan(entry.summary.firstPayment)} → ${yuan(entry.summary.lastPayment)}`
            : yuan(entry.summary.firstPayment);
        const interest = document.createElement('em');
        interest.textContent = text(
          `total interest ${yuan(entry.summary.totalInterest)}`,
          `总利息 ${yuan(entry.summary.totalInterest)}`
        );
        card.append(title, payment, interest);
        outputs.compare.append(card);
      }
    }

    if (outputs.compareNote) {
      outputs.compareNote.textContent =
        comparison.interestSaved > 0.01
          ? text(
              `Equal principal saves ${yuan(comparison.interestSaved)} in interest, but the first payment is ${yuan(comparison.firstPaymentExtra)} higher.`,
              `等额本金少付利息 ${yuan(comparison.interestSaved)}，但首月月供要多出 ${yuan(comparison.firstPaymentExtra)}。`
            )
          : text('Both methods cost the same here.', '两种方式在这里的支出相同。');
    }

    if (outputs.rows) {
      outputs.rows.textContent = '';
      for (const year of yearlyRows(loan.rows)) {
        const tr = document.createElement('tr');
        const cells = [
          String(year.year),
          yuan(year.payment),
          yuan(year.principalPart),
          yuan(year.interestPart),
          yuan(year.remaining)
        ];
        for (const [index, value] of cells.entries()) {
          const td = document.createElement('td');
          td.textContent = value;
          if (index > 0) td.className = 'loan-table-amount';
          tr.append(td);
        }
        outputs.rows.append(tr);
      }
    }
  };

  methodGroup?.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-value]');
    if (!button || !methodGroup.contains(button)) return;
    for (const sibling of methodGroup.querySelectorAll<HTMLElement>('[data-value]')) {
      sibling.classList.toggle('is-active', sibling === button);
    }
    render();
  });

  for (const control of [principal, rate, term]) {
    control?.addEventListener('input', render);
    control?.addEventListener('change', render);
  }

  render();
}
