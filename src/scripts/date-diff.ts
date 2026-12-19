const root = document.querySelector<HTMLElement>('[data-date-diff]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const start = root.querySelector<HTMLInputElement>('[data-start]');
  const end = root.querySelector<HTMLInputElement>('[data-end]');
  const inclusive = root.querySelector<HTMLSelectElement>('[data-inclusive]');
  const output = root.querySelector<HTMLElement>('[data-output]');
  /** 复制用的纯文本摘要；界面上显示的是结构化卡片。 */
  let lastSummary = '';

  const parse = (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const format = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

  const compute = () => {
    const first = start ? parse(start.value) : null;
    const second = end ? parse(end.value) : null;
    if (!first || !second) {
      lastSummary = '';
      if (output) {
        output.textContent = zh ? '请输入两个有效日期。' : 'Enter two valid dates.';
        output.dataset.tone = 'error';
      }
      return;
    }
    const early = first <= second ? first : second;
    const late = first <= second ? second : first;
    const extra = inclusive?.value === '1' ? 1 : 0;
    const days = Math.round((late.getTime() - early.getTime()) / 86400000) + extra;

    // Whole calendar months and the leftover days.
    let months = (late.getFullYear() - early.getFullYear()) * 12 + (late.getMonth() - early.getMonth());
    if (late.getDate() < early.getDate()) months -= 1;
    const anchor = new Date(early);
    anchor.setMonth(anchor.getMonth() + months);
    const remainder = Math.max(0, Math.round((late.getTime() - anchor.getTime()) / 86400000));

    let workdays = 0;
    const cursor = new Date(early);
    const last = new Date(late);
    if (extra === 1) last.setDate(last.getDate() + 1);
    while (cursor < last) {
      const weekday = cursor.getDay();
      if (weekday !== 0 && weekday !== 6) workdays += 1;
      cursor.setDate(cursor.getDate() + 1);
    }

    const rows: Array<[string, string]> = [
      [zh ? '相差天数' : 'Days', String(days)],
      [zh ? '周数' : 'Weeks', `${Math.floor(days / 7)} ${zh ? '周' : 'wk'} ${days % 7} ${zh ? '天' : 'd'}`],
      [zh ? '月数' : 'Months', `${months} ${zh ? '个月' : 'mo'} ${remainder} ${zh ? '天' : 'd'}`],
      [zh ? '工作日' : 'Weekdays', String(workdays)],
      [zh ? '周末天数' : 'Weekend days', String(days - workdays)],
      [zh ? '起始日期' : 'Earlier', format(early)],
      [zh ? '结束日期' : 'Later', format(late)]
    ];
    /*
     * 结果按「主数字 + 统计卡」铺开，而不是七行 `标签: 值`。
     * 这页唯一的主角是**天数**，其余是辅助信息；等宽一坨文本里它和「起始日期」一样大，
     * 等于没设计。复制仍然给纯文本摘要，方便贴到别处。
     */
    lastSummary = rows.map(([label, value]) => `${label}: ${value}`).join('\n');
    if (output) {
      output.dataset.tone = 'ok';
      output.innerHTML = `
        <div class="dd-hero"><b>${days}</b><span>${zh ? '天' : 'days'}</span></div>
        <div class="dd-cards">
          <div class="dd-card"><span>${zh ? '周' : 'Weeks'}</span><b>${Math.floor(days / 7)} ${zh ? '周' : 'wk'} ${days % 7} ${zh ? '天' : 'd'}</b></div>
          <div class="dd-card"><span>${zh ? '月' : 'Months'}</span><b>${months} ${zh ? '个月' : 'mo'} ${remainder} ${zh ? '天' : 'd'}</b></div>
          <div class="dd-card"><span>${zh ? '工作日' : 'Weekdays'}</span><b>${workdays}</b></div>
          <div class="dd-card"><span>${zh ? '周末天数' : 'Weekend days'}</span><b>${days - workdays}</b></div>
        </div>
        <p class="dd-range">${format(early)} → ${format(late)}</p>`;
    }
  };

  for (const control of [start, end, inclusive]) control?.addEventListener('change', compute);
  root.querySelector('[data-swap]')?.addEventListener('click', () => {
    if (!start || !end) return;
    const held = start.value;
    start.value = end.value;
    end.value = held;
    compute();
  });
  root.querySelector('[data-today]')?.addEventListener('click', () => {
    if (end) end.value = format(new Date());
    compute();
  });
  root.querySelector('[data-copy]')?.addEventListener('click', () => {
    if (lastSummary === '') return;
    void navigator.clipboard.writeText(lastSummary);
  });

  compute();
}

export {};
