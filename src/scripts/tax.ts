import {
  annualSummary,
  compareBonus,
  monthlyDeductionTotal,
  monthlySchedule,
  type DeductionSelection
} from '../lib/tax';

/**
 * Income tax workspace.
 *
 * Everything is recomputed from the inputs on each change — the whole model is
 * arithmetic over twelve rows, so there is nothing to cache and no state to get
 * out of sync.
 */

const root = document.querySelector<HTMLElement>('[data-tax]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const gross = root.querySelector<HTMLInputElement>('[data-tax-gross]');
  const social = root.querySelector<HTMLInputElement>('[data-tax-social]');
  const bonus = root.querySelector<HTMLInputElement>('[data-tax-bonus]');
  const toggles = Array.from(root.querySelectorAll<HTMLInputElement>('[data-deduction-toggle]'));
  const counts = Array.from(root.querySelectorAll<HTMLInputElement>('[data-deduction-count]'));

  const outputs = {
    taxable: root.querySelector<HTMLElement>('[data-tax-taxable]'),
    rate: root.querySelector<HTMLElement>('[data-tax-rate]'),
    amount: root.querySelector<HTMLElement>('[data-tax-amount]'),
    net: root.querySelector<HTMLElement>('[data-tax-net]'),
    effective: root.querySelector<HTMLElement>('[data-tax-effective]'),
    monthlyNet: root.querySelector<HTMLElement>('[data-tax-monthly-net]'),
    rows: root.querySelector<HTMLElement>('[data-tax-rows]'),
    bonusBlock: root.querySelector<HTMLElement>('[data-tax-bonus-block]'),
    bonusSeparate: root.querySelector<HTMLElement>('[data-bonus-separate-amount]'),
    bonusCombined: root.querySelector<HTMLElement>('[data-bonus-combined-amount]'),
    bonusVerdict: root.querySelector<HTMLElement>('[data-bonus-verdict]'),
    separateCard: root.querySelector<HTMLElement>('[data-bonus-separate]'),
    combinedCard: root.querySelector<HTMLElement>('[data-bonus-combined]')
  };

  const yuan = (value: number, fractionDigits = 0) =>
    `¥${(Number.isFinite(value) ? value : 0).toLocaleString('en-US', {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits
    })}`;

  const readSelection = (): DeductionSelection => {
    const selection: DeductionSelection = {};
    for (const toggle of toggles) {
      const id = toggle.dataset.deductionToggle;
      if (!id || !toggle.checked) continue;
      const count = counts.find((input) => input.dataset.deductionCount === id);
      selection[id] = count ? Number(count.value) : 1;
    }
    return selection;
  };

  const render = () => {
    const additionalMonthly = monthlyDeductionTotal(readSelection());
    const input = {
      grossMonthly: Number(gross?.value ?? 0),
      socialMonthly: Number(social?.value ?? 0),
      additionalMonthly
    };

    const summary = annualSummary(input);
    const rows = monthlySchedule(input);

    if (outputs.taxable) outputs.taxable.textContent = yuan(summary.taxable);
    if (outputs.rate) outputs.rate.textContent = `${(summary.bracket.rate * 100).toFixed(0)}%`;
    if (outputs.amount) outputs.amount.textContent = yuan(summary.tax);
    if (outputs.net) outputs.net.textContent = yuan(summary.net);
    if (outputs.effective) outputs.effective.textContent = `${(summary.effectiveRate * 100).toFixed(2)}%`;
    if (outputs.monthlyNet) {
      outputs.monthlyNet.textContent = yuan(rows.length > 0 ? summary.net / rows.length : 0);
    }

    if (outputs.rows) {
      outputs.rows.textContent = '';
      for (const row of rows) {
        const tr = document.createElement('tr');
        const cells: string[] = [
          String(row.month),
          yuan(row.cumulativeGross),
          yuan(row.cumulativeDeduction),
          yuan(row.cumulativeTaxable),
          `${(row.rate * 100).toFixed(0)}%`,
          yuan(row.monthTax, 2),
          yuan(row.net, 2)
        ];
        for (const [index, value] of cells.entries()) {
          const td = document.createElement('td');
          td.textContent = value;
          if (index >= 5) td.className = 'tax-table-amount';
          tr.append(td);
        }
        outputs.rows.append(tr);
      }
    }

    const bonusValue = Number(bonus?.value ?? 0);
    if (outputs.bonusBlock) outputs.bonusBlock.hidden = !(bonusValue > 0);
    if (bonusValue > 0) {
      const compared = compareBonus(bonusValue, summary.taxable);
      if (outputs.bonusSeparate) outputs.bonusSeparate.textContent = yuan(compared.separate, 2);
      if (outputs.bonusCombined) outputs.bonusCombined.textContent = yuan(compared.combined, 2);
      outputs.separateCard?.toggleAttribute('data-best', compared.better === 'separate');
      outputs.combinedCard?.toggleAttribute('data-best', compared.better === 'combined');
      if (outputs.bonusVerdict) {
        outputs.bonusVerdict.textContent =
          compared.saving < 0.01
            ? text(
                'Both methods come to the same amount for this bonus — either is fine.',
                '这笔年终奖两种方式税额相同，选哪种都一样。'
              )
            : compared.better === 'separate'
              ? text(
                  `Taxed separately saves ${yuan(compared.saving, 2)}. Note the cliff: a bonus just over a bracket edge can be taxed far more than the extra amount.`,
                  `单独计税更省 ${yuan(compared.saving, 2)}。注意临界点：奖金刚超过级距边界时，税额可能远高于多出的那部分。`
                )
              : text(
                  `Adding it to your income saves ${yuan(compared.saving, 2)} — usually because a separate bonus would have crossed a bracket on its own.`,
                  `并入综合所得更省 ${yuan(compared.saving, 2)}，通常是因为单独计税时奖金自己跨过了一个级距。`
                );
      }
    }
  };

  // The count box is only meaningful once the item is ticked.
  for (const toggle of toggles) {
    const id = toggle.dataset.deductionToggle;
    const count = counts.find((input) => input.dataset.deductionCount === id);
    if (!count) continue;
    const sync = () => {
      count.disabled = !toggle.checked;
    };
    toggle.addEventListener('change', sync);
    sync();
  }

  for (const control of [gross, social, bonus, ...toggles, ...counts]) {
    control?.addEventListener('input', render);
    control?.addEventListener('change', render);
  }

  render();
}
