import {
  MONTH_LABELS_EN,
  MONTH_LABELS_ZH,
  WEEKDAY_LABELS_EN,
  WEEKDAY_LABELS_ZH,
  buildMonthGrid,
  daysBetween,
  groupHolidays,
  holidayDataUrl,
  holidayStats,
  nextHoliday,
  parseHolidayYear,
  type HolidayDay,
  type HolidayYear
} from '../lib/holiday';

/**
 * Holiday schedule workspace.
 *
 * The year is fetched on demand and cached per year, so flipping between years
 * is instant after the first visit to each. `today` is read once from the system
 * clock and reused, so the countdown cannot change mid-render.
 */

const root = document.querySelector<HTMLElement>('[data-holiday]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const yearSelect = root.querySelector<HTMLSelectElement>('[data-holiday-year]');
  const stats = root.querySelector<HTMLElement>('[data-holiday-stats]');
  const errorBox = root.querySelector<HTMLElement>('[data-holiday-error]');
  const busy = root.querySelector<HTMLElement>('[data-holiday-busy]');
  const countdown = root.querySelector<HTMLElement>('[data-holiday-countdown]');
  const countdownLabel = root.querySelector<HTMLElement>('[data-countdown-label]');
  const countdownValue = root.querySelector<HTMLElement>('[data-countdown-value]');
  const countdownRange = root.querySelector<HTMLElement>('[data-countdown-range]');
  const groupsBlock = root.querySelector<HTMLElement>('[data-holiday-groups-block]');
  const groupsHost = root.querySelector<HTMLElement>('[data-holiday-groups]');
  const calendarBlock = root.querySelector<HTMLElement>('[data-holiday-calendar-block]');
  const monthsHost = root.querySelector<HTMLElement>('[data-holiday-months]');
  const sourceHost = root.querySelector<HTMLElement>('[data-holiday-source]');

  const cache = new Map<number, HolidayYear>();
  const today = new Date().toISOString().slice(0, 10);

  const setError = (message: string) => {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.hidden = message === '';
  };

  const loadYear = async (year: number): Promise<HolidayYear> => {
    const cached = cache.get(year);
    if (cached) return cached;
    const response = await fetch(holidayDataUrl(year));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const parsed = parseHolidayYear(await response.json());
    if (!parsed) throw new Error('unexpected payload');
    cache.set(year, parsed);
    return parsed;
  };

  const formatDate = (date: string) => {
    const [year, month, day] = date.split('-');
    return zh ? `${Number(month)} 月 ${Number(day)} 日` : `${MONTH_LABELS_EN[Number(month) - 1].slice(0, 3)} ${Number(day)}, ${year}`;
  };

  const renderCountdown = (days: HolidayDay[]) => {
    if (!countdown) return;
    const upcoming = nextHoliday(days, today);
    if (!upcoming) {
      countdown.hidden = false;
      if (countdownLabel) countdownLabel.textContent = text('No holidays left', '本年度假期已结束');
      if (countdownValue) countdownValue.textContent = '—';
      if (countdownRange) {
        countdownRange.textContent = text('Try another year above.', '可切换上方年份查看其它年度。');
      }
      return;
    }

    const position = upcoming.ongoing ? daysBetween(upcoming.start, today) + 1 : 0;
    countdown.hidden = false;
    if (countdownLabel) {
      countdownLabel.textContent = upcoming.ongoing
        ? text(`${upcoming.name} is on`, `${upcoming.name} 假期中`)
        : text(`Next: ${upcoming.name}`, `下一个假期：${upcoming.name}`);
    }
    if (countdownValue) {
      countdownValue.textContent = upcoming.ongoing
        ? text(`Day ${position} of ${upcoming.days}`, `第 ${position} / ${upcoming.days} 天`)
        : text(`${upcoming.daysAway} day${upcoming.daysAway === 1 ? '' : 's'} to go`, `还有 ${upcoming.daysAway} 天`);
    }
    if (countdownRange) {
      countdownRange.textContent = `${formatDate(upcoming.start)} – ${formatDate(upcoming.end)} · ${upcoming.days} ${text('days', '天')}`;
    }
  };

  const renderGroups = (days: HolidayDay[]) => {
    if (!groupsHost) return;
    groupsHost.textContent = '';
    const groups = groupHolidays(days);
    if (groupsBlock) groupsBlock.hidden = groups.length === 0;

    for (const group of groups) {
      const card = document.createElement('article');
      card.className = 'holiday-card';

      const head = document.createElement('div');
      head.className = 'holiday-card-head';
      const name = document.createElement('strong');
      name.textContent = group.name;
      const length = document.createElement('span');
      length.textContent = `${group.days} ${text('days', '天')}`;
      head.append(name, length);

      const range = document.createElement('p');
      range.className = 'holiday-card-range';
      range.textContent = `${formatDate(group.start)} – ${formatDate(group.end)}`;

      card.append(head, range);

      if (group.workDays.length > 0) {
        const note = document.createElement('p');
        note.className = 'holiday-card-work';
        note.textContent = text(
          `Make-up work: ${group.workDays.map(formatDate).join(', ')}`,
          `调休上班：${group.workDays.map(formatDate).join('、')}`
        );
        card.append(note);
      }

      groupsHost.append(card);
    }
  };

  const renderCalendar = (year: number, days: HolidayDay[]) => {
    if (!monthsHost) return;
    if (calendarBlock) calendarBlock.hidden = false;
    monthsHost.textContent = '';

    const offDates = new Set(days.filter((day) => day.isOffDay).map((day) => day.date));
    const workDates = new Set(days.filter((day) => !day.isOffDay).map((day) => day.date));
    const weekdays = zh ? WEEKDAY_LABELS_ZH : WEEKDAY_LABELS_EN;
    const monthLabels = zh ? MONTH_LABELS_ZH : MONTH_LABELS_EN;

    for (let month = 1; month <= 12; month += 1) {
      const box = document.createElement('div');
      box.className = 'holiday-month';

      const title = document.createElement('h3');
      title.textContent = monthLabels[month - 1];
      box.append(title);

      const grid = document.createElement('div');
      grid.className = 'holiday-grid';

      for (const label of weekdays) {
        const cell = document.createElement('span');
        cell.className = 'holiday-weekday';
        cell.textContent = label;
        grid.append(cell);
      }

      for (const entry of buildMonthGrid(year, month)) {
        const cell = document.createElement('span');
        cell.className = 'holiday-day';
        if (!entry) {
          cell.dataset.empty = 'true';
          grid.append(cell);
          continue;
        }
        cell.textContent = String(entry.day);
        if (offDates.has(entry.date)) cell.dataset.kind = 'off';
        else if (workDates.has(entry.date)) cell.dataset.kind = 'work';
        grid.append(cell);
      }

      box.append(grid);
      monthsHost.append(box);
    }
  };

  const renderYear = async (year: number) => {
    setError('');
    if (busy) busy.hidden = false;
    try {
      const data = await loadYear(year);
      const stats_ = holidayStats(data.days);

      if (stats) {
        stats.textContent = text(
          `${stats_.offDays} days off · ${stats_.workDays} make-up work days · ${stats_.groups} holiday periods`,
          `放假 ${stats_.offDays} 天 · 调休上班 ${stats_.workDays} 天 · ${stats_.groups} 个假期`
        );
      }
      renderCountdown(data.days);
      renderGroups(data.days);
      renderCalendar(year, data.days);

      if (sourceHost) {
        sourceHost.textContent =
          data.papers.length > 0
            ? text(`Source: ${data.papers.join(' ')}`, `数据来源（国务院公告）：${data.papers.join(' ')}`)
            : text(
                'Source: NateScarlet/holiday-cn. Once the State Council publishes the year, the project updates within a day.',
                '数据来源：NateScarlet/holiday-cn。国务院公布当年安排后，该项目会在一天内更新。'
              );
      }
    } catch (cause) {
      setError(
        text(
          `Could not load ${year}: ${cause instanceof Error ? cause.message : String(cause)}. The data is served from jsDelivr, which may be unreachable from your network.`,
          `无法读取 ${year} 年的安排：${cause instanceof Error ? cause.message : String(cause)}。数据由 jsDelivr 分发，可能是你的网络无法访问。`
        )
      );
      if (countdown) countdown.hidden = true;
      if (groupsBlock) groupsBlock.hidden = true;
      if (calendarBlock) calendarBlock.hidden = true;
      if (stats) stats.textContent = '';
    } finally {
      if (busy) busy.hidden = true;
    }
  };

  yearSelect?.addEventListener('change', () => {
    void renderYear(Number(yearSelect.value));
  });

  void renderYear(Number(yearSelect?.value ?? new Date().getUTCFullYear()));
}
