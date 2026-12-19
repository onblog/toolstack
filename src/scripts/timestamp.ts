import {
  describeEpoch,
  formatWallClock,
  epochToWallClock,
  localTimeZone,
  parseTimestamp,
  parseTimestampBatch,
  parseWallClock,
  relativeTime,
  wallClockToEpoch,
  weekdayLabel,
  type ResultRow,
  type TimeUnit,
  type TimestampLocale
} from '../lib/timestamp';

const root = document.querySelector<HTMLElement>('[data-timestamp]');

if (root) {
  const locale: TimestampLocale = root.dataset.locale === 'zh' ? 'zh' : 'en';
  const zh = locale === 'zh';
  const toast = document.querySelector<HTMLElement>('.toast');
  const storageKey = (key: string) => `toolstack:tool:timestamp:${key}`;

  const notify = (message: string, isError = false) => {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = isError ? 'error' : 'visible';
    window.setTimeout(() => { toast.dataset.state = ''; }, 2400);
  };

  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const query = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector);
  const queryAll = <T extends HTMLElement>(selector: string) => Array.from(root.querySelectorAll<T>(selector));

  const nowValue = query<HTMLOutputElement>('[data-now-value]');
  const nowUnitButtons = queryAll<HTMLButtonElement>('[data-now-unit]');
  const nowToggle = query<HTMLButtonElement>('[data-now-toggle]');
  const nowToggleLabel = query<HTMLElement>('[data-now-toggle-label]');
  const toggleIcons: Record<string, HTMLElement | null> = {
    running: query<HTMLElement>('[data-toggle="running"]'),
    paused: query<HTMLElement>('[data-toggle="paused"]')
  };
  const nowCopy = query<HTMLButtonElement>('[data-now-copy]');
  const zoneSelects = queryAll<HTMLSelectElement>('[data-zone]');

  const epochInput = query<HTMLInputElement>('[data-epoch-input]');
  const epochUnitSelect = query<HTMLSelectElement>('[data-epoch-unit]');
  const epochNowButton = query<HTMLButtonElement>('[data-epoch-now]');
  const epochConvertButton = query<HTMLButtonElement>('[data-epoch-convert]');
  const epochResults = query<HTMLElement>('[data-epoch-results]');
  const epochError = query<HTMLElement>('[data-epoch-error]');

  const dateInput = query<HTMLInputElement>('[data-date-input]');
  const dateNowButton = query<HTMLButtonElement>('[data-date-now]');
  const dateConvertButton = query<HTMLButtonElement>('[data-date-convert]');
  const dateResults = query<HTMLElement>('[data-date-results]');
  const dateError = query<HTMLElement>('[data-date-error]');

  const batchInput = query<HTMLTextAreaElement>('[data-batch-input]');
  const batchUnitSelect = query<HTMLSelectElement>('[data-batch-unit]');
  const batchConvertButton = query<HTMLButtonElement>('[data-batch-convert]');
  const batchResults = query<HTMLElement>('[data-batch-results]');
  const batchSummary = query<HTMLElement>('[data-batch-summary]');

  let timeZone = localStorage.getItem(storageKey('zone')) || localTimeZone();
  let nowUnit: TimeUnit = localStorage.getItem(storageKey('now-unit')) === 'milliseconds' ? 'milliseconds' : 'seconds';
  let running = true;
  let timer = 0;

  const labels = {
    copy: zh ? '复制' : 'Copy',
    copied: zh ? '已复制' : 'Copied'
  };

  const showError = (host: HTMLElement | null, message: string) => {
    if (!host) return;
    host.textContent = message;
    host.hidden = false;
  };
  const clearError = (host: HTMLElement | null) => {
    if (!host) return;
    host.textContent = '';
    host.hidden = true;
  };

  /** Renders label/value rows, each with its own copy button. */
  const renderRows = (host: HTMLElement | null, rows: ResultRow[]) => {
    if (!host) return;
    host.textContent = '';
    for (const row of rows) {
      const item = element('div', 'ts-result');
      const button = element('button', 'ts-result-copy', labels.copy);
      button.type = 'button';
      button.dataset.copy = row.value;
      item.append(
        element('span', 'ts-result-label', row.label[locale]),
        element('code', 'ts-result-value', row.value),
        button
      );
      host.append(item);
    }
  };

  // ---- current timestamp -------------------------------------------------

  const renderNow = () => {
    if (!nowValue) return;
    const epoch = Date.now();
    nowValue.textContent = nowUnit === 'seconds' ? String(Math.floor(epoch / 1000)) : String(epoch);
  };

  const restartTimer = () => {
    window.clearInterval(timer);
    renderNow();
    if (!running) return;
    timer = window.setInterval(renderNow, nowUnit === 'milliseconds' ? 50 : 1000);
  };

  const setNowUnit = (unit: TimeUnit) => {
    nowUnit = unit;
    localStorage.setItem(storageKey('now-unit'), unit);
    for (const button of nowUnitButtons) button.setAttribute('aria-pressed', String(button.dataset.nowUnit === unit));
    restartTimer();
  };

  for (const button of nowUnitButtons) {
    button.addEventListener('click', () => setNowUnit(button.dataset.nowUnit === 'milliseconds' ? 'milliseconds' : 'seconds'));
  }

  nowToggle?.addEventListener('click', () => {
    running = !running;
    if (nowToggleLabel) nowToggleLabel.textContent = running ? (zh ? '暂停' : 'Pause') : (zh ? '继续' : 'Resume');
    if (toggleIcons.running) toggleIcons.running.hidden = !running;
    if (toggleIcons.paused) toggleIcons.paused.hidden = running;
    restartTimer();
  });

  nowCopy?.addEventListener('click', async () => {
    const epoch = Date.now();
    await navigator.clipboard.writeText(nowUnit === 'seconds' ? String(Math.floor(epoch / 1000)) : String(epoch));
    notify(labels.copied);
  });

  // ---- time zone ---------------------------------------------------------

  const applyTimeZone = (zone: string, persist = true) => {
    timeZone = zone;
    if (persist) localStorage.setItem(storageKey('zone'), zone);
    for (const select of zoneSelects) select.value = zone;
    convertEpoch();
    convertDate();
    convertBatch();
  };

  for (const select of zoneSelects) {
    select.addEventListener('change', () => applyTimeZone(select.value));
  }

  // ---- timestamp -> date and time ---------------------------------------

  const readUnit = (select: HTMLSelectElement | null): TimeUnit =>
    select?.value === 'milliseconds' ? 'milliseconds' : 'seconds';

  function convertEpoch() {
    const unit = readUnit(epochUnitSelect);
    const { epochMs, error } = parseTimestamp(epochInput?.value ?? '', unit);
    if (epochMs === undefined) {
      showError(epochError, error?.[locale] ?? '');
      renderRows(epochResults, []);
      return;
    }
    clearError(epochError);
    renderRows(epochResults, describeEpoch(epochMs, timeZone, locale, Date.now()));
  }

  epochConvertButton?.addEventListener('click', () => {
    localStorage.setItem(storageKey('epoch-input'), epochInput?.value ?? '');
    localStorage.setItem(storageKey('epoch-unit'), readUnit(epochUnitSelect));
    convertEpoch();
  });

  epochNowButton?.addEventListener('click', () => {
    if (!epochInput) return;
    const unit = readUnit(epochUnitSelect);
    epochInput.value = unit === 'seconds' ? String(Math.floor(Date.now() / 1000)) : String(Date.now());
    localStorage.setItem(storageKey('epoch-input'), epochInput.value);
    convertEpoch();
  });

  epochUnitSelect?.addEventListener('change', () => convertEpoch());

  // ---- date and time -> timestamp ---------------------------------------

  function convertDate() {
    const { wall, error } = parseWallClock(dateInput?.value ?? '');
    if (!wall) {
      showError(dateError, error?.[locale] ?? '');
      renderRows(dateResults, []);
      return;
    }
    clearError(dateError);
    const epochMs = wallClockToEpoch(wall, timeZone);
    const rows: ResultRow[] = [
      { key: 'seconds', label: { en: 'Seconds', zh: '秒' }, value: String(Math.floor(epochMs / 1000)) },
      { key: 'milliseconds', label: { en: 'Milliseconds', zh: '毫秒' }, value: String(epochMs) },
      { key: 'weekday', label: { en: 'Weekday', zh: '星期' }, value: weekdayLabel(wall.weekday, locale) },
      { key: 'iso', label: { en: 'ISO 8601', zh: 'ISO 8601' }, value: new Date(epochMs).toISOString() },
      { key: 'relative', label: { en: 'Relative to now', zh: '相对现在' }, value: relativeTime(epochMs, Date.now(), locale) }
    ];
    renderRows(dateResults, rows);
  }

  dateConvertButton?.addEventListener('click', () => {
    localStorage.setItem(storageKey('date-input'), dateInput?.value ?? '');
    convertDate();
  });

  dateNowButton?.addEventListener('click', () => {
    if (!dateInput) return;
    dateInput.value = formatWallClock(epochToWallClock(Date.now(), timeZone));
    localStorage.setItem(storageKey('date-input'), dateInput.value);
    convertDate();
  });

  dateInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      dateConvertButton?.click();
    }
  });

  // ---- batch -------------------------------------------------------------

  function convertBatch() {
    if (!batchInput) return;
    const unit = readUnit(batchUnitSelect);
    const { epochs, invalid } = parseTimestampBatch(batchInput.value, unit);
    const now = Date.now();

    if (batchResults) batchResults.textContent = '';
    if (batchSummary) batchSummary.textContent = '';

    if (epochs.length === 0 && invalid.length === 0) {
      if (batchSummary) batchSummary.textContent = zh ? '没有可转换的时间戳。' : 'No timestamps to convert.';
      return;
    }

    if (batchSummary) {
      const parts = [`${epochs.length} ${zh ? '条结果' : 'results'}`];
      if (invalid.length > 0) parts.push(`${zh ? '无法解析' : 'could not parse'}: ${invalid.slice(0, 3).join(', ')}${invalid.length > 3 ? '…' : ''}`);
      batchSummary.textContent = parts.join(' · ');
      batchSummary.dataset.tone = invalid.length > 0 ? 'warning' : 'ok';
    }
    if (!batchResults) return;

    const table = element('table', 'ts-batch-table');
    const head = element('thead');
    const headRow = element('tr');
    for (const label of ['#', zh ? '时间戳' : 'Timestamp', zh ? '日期时间' : 'Date and time', zh ? '星期' : 'Weekday', zh ? '相对现在' : 'Relative']) {
      headRow.append(element('th', undefined, label));
    }
    head.append(headRow);
    const body = element('tbody');
    epochs.forEach((epochMs, index) => {
      const wall = epochToWallClock(epochMs, timeZone);
      const row = element('tr');
      row.append(
        element('td', 'ts-batch-index', String(index + 1)),
        element('td', 'ts-batch-code', String(Math.floor(epochMs / 1000))),
        element('td', 'ts-batch-code', formatWallClock(wall)),
        element('td', undefined, weekdayLabel(wall.weekday, locale)),
        element('td', 'ts-batch-muted', relativeTime(epochMs, now, locale))
      );
      body.append(row);
    });
    table.append(head, body);
    batchResults.append(table);
  }

  batchConvertButton?.addEventListener('click', () => {
    localStorage.setItem(storageKey('batch-input'), batchInput?.value ?? '');
    localStorage.setItem(storageKey('batch-unit'), readUnit(batchUnitSelect));
    convertBatch();
  });

  batchUnitSelect?.addEventListener('change', () => convertBatch());

  // ---- shared copy handler ----------------------------------------------

  root.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-copy]');
    if (!target) return;
    const value = target.dataset.copy ?? '';
    void navigator.clipboard.writeText(value).then(() => notify(labels.copied));
  });

  // ---- bootstrap ---------------------------------------------------------

  const savedEpochInput = localStorage.getItem(storageKey('epoch-input'));
  if (epochInput && savedEpochInput !== null) epochInput.value = savedEpochInput;
  const savedEpochUnit = localStorage.getItem(storageKey('epoch-unit'));
  if (epochUnitSelect && savedEpochUnit) epochUnitSelect.value = savedEpochUnit;
  const savedBatchUnit = localStorage.getItem(storageKey('batch-unit'));
  if (batchUnitSelect && savedBatchUnit) batchUnitSelect.value = savedBatchUnit;

  const savedDateInput = localStorage.getItem(storageKey('date-input'));
  if (dateInput) dateInput.value = savedDateInput ?? formatWallClock(epochToWallClock(Date.now(), timeZone));

  const savedBatchInput = localStorage.getItem(storageKey('batch-input'));
  if (batchInput) {
    batchInput.value = savedBatchInput ?? [
      String(Math.floor(Date.now() / 1000)),
      String(Math.floor(Date.now() / 1000) - 86400),
      String(Math.floor(Date.now() / 1000) + 604800)
    ].join('\n');
  }

  for (const button of nowUnitButtons) button.setAttribute('aria-pressed', String(button.dataset.nowUnit === nowUnit));
  restartTimer();
  applyTimeZone(timeZone, false);
}
