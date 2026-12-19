import { WEEKDAYS, computeAge, formatDate, parseDate, type AgeResult } from '../lib/age';
import type { Locale } from '../data/tools';

const root = document.querySelector<HTMLElement>('[data-age-calculator]');

if (root) {
  const locale = (root.dataset.locale ?? 'en') as Locale;
  const zh = locale === 'zh';
  const birthInput = root.querySelector<HTMLInputElement>('[data-birth]');
  const referenceInput = root.querySelector<HTMLInputElement>('[data-reference]');
  const headline = root.querySelector<HTMLElement>('[data-headline]');
  const table = root.querySelector<HTMLElement>('[data-table]');
  const details = root.querySelector<HTMLElement>('[data-details]');
  const notes = root.querySelector<HTMLElement>('[data-notes]');
  const todayButton = root.querySelector<HTMLButtonElement>('[data-today]');
  const copyButton = root.querySelector<HTMLButtonElement>('[data-copy]');
  const toast = document.querySelector<HTMLElement>('.toast');

  const number = new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US');
  let lastCopy = '';

  const notify = (message: string) => {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = 'visible';
    window.setTimeout(() => {
      toast.dataset.state = '';
    }, 2000);
  };

  const writeRows = (rows: Array<[string, string]>) => {
    if (!details) return;
    details.textContent = '';
    for (const [label, value] of rows) {
      const row = document.createElement('tr');
      const name = document.createElement('td');
      name.textContent = label;
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(name, cell);
      details.append(row);
    }
  };

  const plural = (value: number, unit: 'year' | 'month' | 'day') => {
    if (zh) return `${value} ${unit === 'year' ? '岁' : unit === 'month' ? '个月' : '天'}`;
    return `${value} ${unit}${value === 1 ? '' : 's'}`;
  };

  const describe = (result: AgeResult): string =>
    zh
      ? `${result.years} 岁 ${result.months} 个月 ${result.days} 天`
      : `${plural(result.years, 'year')} ${plural(result.months, 'month')} ${plural(result.days, 'day')}`;

  const render = () => {
    const birthText = birthInput?.value ?? '';
    const referenceText = referenceInput?.value ?? formatDate(new Date());
    const birth = birthText ? parseDate(birthText) : null;
    const reference = parseDate(referenceText) ?? new Date();

    if (!birth) {
      if (headline) headline.textContent = '';
      if (table) table.hidden = true;
      if (notes) notes.textContent = zh ? '选择一个出生日期即可查看结果。' : 'Pick a date of birth to see the result.';
      if (copyButton) copyButton.disabled = true;
      return;
    }

    if (birth > reference) {
      if (headline) headline.textContent = '';
      if (table) table.hidden = true;
      if (notes) notes.textContent = zh ? '出生日期不能晚于「计算到」的日期。' : 'The date of birth cannot be after the reference date.';
      if (copyButton) copyButton.disabled = true;
      return;
    }

    const result = computeAge(birth, reference, locale);

    if (headline) {
      headline.textContent = '';
      const value = document.createElement('strong');
      value.textContent = describe(result);
      const suffix = document.createElement('em');
      suffix.textContent = zh ? `截至 ${formatDate(reference)}` : `as of ${formatDate(reference)}`;
      headline.append(value, suffix);
    }

    const birthdayLine = result.isBirthdayToday
      ? zh
        ? '就是今天 🎂'
        : 'today 🎂'
      : zh
        ? `${formatDate(result.nextBirthday)}（${number.format(result.daysUntilBirthday)} 天后，满 ${result.turning} 岁）`
        : `${formatDate(result.nextBirthday)} (in ${number.format(result.daysUntilBirthday)} days, turning ${result.turning})`;

    writeRows([
      [zh ? '周岁' : 'Exact age', describe(result)],
      [zh ? '总天数' : 'Total days', `${number.format(result.totalDays)} ${zh ? '天' : 'days'}`],
      [zh ? '总周数' : 'Total weeks', `${number.format(result.totalWeeks)} ${zh ? '周' : 'weeks'}`],
      [zh ? '总月数' : 'Total months', `${number.format(result.totalMonths)} ${zh ? '个月' : 'months'}`],
      [zh ? '总小时' : 'Total hours', `${number.format(result.totalHours)} ${zh ? '小时' : 'hours'}`],
      [zh ? '出生那天' : 'Born on a', `${WEEKDAYS[result.bornWeekday][locale]} · ${formatDate(birth)}`],
      [zh ? '星座' : 'Star sign', `${result.zodiac.symbol} ${result.zodiac.label[locale]}`],
      [zh ? '生肖' : 'Chinese zodiac', result.chineseZodiac],
      [zh ? '下次生日' : 'Next birthday', birthdayLine]
    ]);
    if (table) table.hidden = false;

    const caveats: string[] = [];
    if (result.leapDay) {
      caveats.push(zh ? '出生在 2 月 29 日：平年按 3 月 1 日计算生日。' : 'Born on 29 February: common years use 1 March as the anniversary.');
    }
    caveats.push(zh ? '生肖按公历年份估算，春节前后请以农历为准。' : 'The Chinese zodiac is estimated by Gregorian year; near Chinese New Year the lunar date governs.');
    if (notes) notes.textContent = caveats.join(' ');

    lastCopy = [
      `${zh ? '出生' : 'Birth'}: ${formatDate(birth)}`,
      `${zh ? '截至' : 'As of'}: ${formatDate(reference)}`,
      `${zh ? '周岁' : 'Exact age'}: ${describe(result)}`,
      `${zh ? '总天数' : 'Total days'}: ${result.totalDays}`
    ].join('\n');
    if (copyButton) copyButton.disabled = false;
  };

  todayButton?.addEventListener('click', () => {
    if (referenceInput) referenceInput.value = formatDate(new Date());
    render();
  });

  copyButton?.addEventListener('click', () => {
    if (lastCopy === '') return;
    void navigator.clipboard.writeText(lastCopy).then(() => notify(zh ? '已复制结果' : 'Result copied'));
  });

  // The reference date is "today", which only the client knows on a static build.
  if (referenceInput) referenceInput.value = formatDate(new Date());
  birthInput?.addEventListener('change', render);
  referenceInput?.addEventListener('change', render);
  render();
}

export {};
