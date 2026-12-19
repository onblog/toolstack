import {
  cronDialects,
  describeField,
  formatRelative,
  formatRunTime,
  nextRuns,
  parseSchedule,
  summarizeSchedule,
  type Bi,
  type CronDialect,
  type CronLocale
} from '../lib/cron';

const RUN_COUNT = 7;
const DIALECTS: CronDialect[] = ['linux', 'spring', 'quartz'];

const presets: Record<CronDialect, Array<{ expression: string; label: Bi }>> = {
  linux: [
    { expression: '*/5 * * * *', label: { en: 'Every 5 minutes', zh: '每 5 分钟' } },
    { expression: '0 * * * *', label: { en: 'Hourly', zh: '每小时' } },
    { expression: '0 9 * * 1-5', label: { en: 'Weekdays at 09:00', zh: '工作日 9:00' } },
    { expression: '0 0 1 * *', label: { en: 'First day of month', zh: '每月 1 日' } },
    { expression: '0 0 L * *', label: { en: 'Last day of month', zh: '每月最后一天' } },
    { expression: '30 2 * * 0', label: { en: 'Sunday at 02:30', zh: '每周日 2:30' } }
  ],
  spring: [
    { expression: '0 * * * * *', label: { en: 'Every minute', zh: '每分钟' } },
    { expression: '0 0 9 * * MON-FRI', label: { en: 'Weekdays at 09:00', zh: '工作日 9:00' } },
    { expression: '0 0 0 1 * *', label: { en: 'First day of month', zh: '每月 1 日' } },
    { expression: '0 0 12 * * ?', label: { en: 'Noon every day', zh: '每天中午 12:00' } },
    { expression: '30 0 8 ? * MON', label: { en: 'Monday at 08:00:30', zh: '每周一 8:00:30' } },
    { expression: '0 0 6 1 1 *', label: { en: 'New year at 06:00', zh: '元旦 6:00' } }
  ],
  quartz: [
    { expression: '0 0 12 * * ?', label: { en: 'Noon every day', zh: '每天中午 12:00' } },
    { expression: '0 0 18 L * ?', label: { en: 'Last day of month', zh: '每月最后一天' } },
    { expression: '0 0 18 ? * MON-FRI', label: { en: 'Weekdays at 18:00', zh: '工作日 18:00' } },
    { expression: '0 0 8 ? * MON#1', label: { en: 'First Monday', zh: '每月第 1 个周一' } },
    { expression: '0 0 8 LW * ?', label: { en: 'Last workday', zh: '每月最后一个工作日' } },
    { expression: '0 0 0 1 1 ? 2030', label: { en: '1 Jan 2030', zh: '2030 年元旦' } }
  ]
};

const workspace = document.querySelector<HTMLElement>('[data-crontab]');

if (workspace) {
  const locale: CronLocale = workspace.dataset.locale === 'zh' ? 'zh' : 'en';
  const zh = locale === 'zh';
  const input = workspace.querySelector<HTMLInputElement>('.crontab-input')!;
  const runButton = workspace.querySelector<HTMLButtonElement>('[data-crontab-run]');
  const fieldsHost = workspace.querySelector<HTMLElement>('[data-crontab-fields]')!;
  const presetsHost = workspace.querySelector<HTMLElement>('[data-crontab-presets]')!;
  const alertsHost = workspace.querySelector<HTMLElement>('[data-crontab-alerts]')!;
  const resultHost = workspace.querySelector<HTMLElement>('[data-crontab-result]')!;
  const summaryHost = workspace.querySelector<HTMLElement>('[data-crontab-summary]')!;
  const runsHost = workspace.querySelector<HTMLElement>('[data-crontab-runs]')!;
  const emptyHost = workspace.querySelector<HTMLElement>('[data-crontab-empty]')!;
  const copyButton = workspace.querySelector<HTMLButtonElement>('[data-crontab-copy]');
  const dialectNote = workspace.querySelector<HTMLElement>('[data-dialect-note]');
  const dialectButtons = Array.from(workspace.querySelectorAll<HTMLButtonElement>('.crontab-dialect'));
  const panels = Array.from(workspace.querySelectorAll<HTMLElement>('[data-crontab-panel]'));
  const toast = document.querySelector<HTMLElement>('.toast');

  const inputKey = 'toolstack:tool:crontab:input';
  const dialectKey = 'toolstack:tool:crontab:dialect';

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

  const savedDialect = localStorage.getItem(dialectKey) as CronDialect | null;
  let dialect: CronDialect = savedDialect && DIALECTS.includes(savedDialect) ? savedDialect : 'linux';
  let lastRunTimes: string[] = [];

  const persist = () => {
    localStorage.setItem(inputKey, input.value);
    localStorage.setItem(dialectKey, dialect);
  };

  const renderPresets = () => {
    presetsHost.textContent = '';
    const current = input.value.trim().replace(/\s+/g, ' ');
    for (const preset of presets[dialect]) {
      const chip = element('button', 'crontab-chip', preset.label[locale]);
      chip.type = 'button';
      chip.title = preset.expression;
      chip.dataset.expression = preset.expression;
      chip.setAttribute('aria-pressed', preset.expression === current ? 'true' : 'false');
      chip.addEventListener('click', () => {
        input.value = preset.expression;
        persist();
        render();
        input.focus();
      });
      presetsHost.append(chip);
    }
  };

  const render = () => {
    const expression = input.value.trim();
    const schedule = parseSchedule(expression, dialect);
    const specs = cronDialects[dialect].fields;

    input.setAttribute('aria-invalid', schedule.valid ? 'false' : 'true');

    fieldsHost.textContent = '';
    for (const spec of specs) {
      const field = schedule.fields[spec.key];
      const card = element('div', 'crontab-field');
      if (field.error) card.dataset.state = 'error';
      const head = element('div', 'crontab-field-head');
      head.append(
        element('span', 'crontab-field-name', spec.label[locale]),
        element('span', 'crontab-field-range', `${spec.min}-${spec.max}`)
      );
      card.append(
        head,
        element('code', 'crontab-field-value', field.raw === '' ? '—' : field.raw),
        element('p', 'crontab-field-text', field.error ? field.error[locale] : describeField(field, spec, locale))
      );
      fieldsHost.append(card);
    }

    alertsHost.textContent = '';
    const alerts = [
      ...schedule.errors.map((error) => ({ error, tone: 'error' })),
      ...schedule.warnings.map((warning) => ({ error: warning, tone: 'warning' }))
    ];
    alertsHost.hidden = alerts.length === 0;
    for (const alert of alerts) {
      const node = element('p', 'crontab-alert', alert.error[locale]);
      node.dataset.tone = alert.tone;
      alertsHost.append(node);
    }

    if (!schedule.valid) {
      resultHost.hidden = true;
      lastRunTimes = [];
      renderPresets();
      return;
    }

    const now = new Date();
    const runs = nextRuns(schedule, now, RUN_COUNT);
    summaryHost.textContent = summarizeSchedule(schedule, locale);
    runsHost.textContent = '';
    emptyHost.hidden = runs.length > 0;
    if (runs.length === 0) {
      emptyHost.textContent = zh
        ? '该表达式在未来 8 年内没有匹配的执行时间。'
        : 'No matching run time was found within the next 8 years.';
    }

    lastRunTimes = runs.map((date) => formatRunTime(date, locale, schedule.hasSeconds));
    runs.forEach((date, index) => {
      const item = element('li', 'crontab-run-item');
      item.append(
        element('span', 'crontab-run-index', `${index + 1}.`),
        element('span', 'crontab-run-time', lastRunTimes[index]),
        element('span', 'crontab-run-relative', formatRelative(date, now, locale))
      );
      runsHost.append(item);
    });

    resultHost.hidden = false;
    renderPresets();
  };

  const applyDialect = (next: CronDialect, keepInput = false) => {
    dialect = next;
    for (const button of dialectButtons) {
      button.setAttribute('aria-pressed', button.dataset.dialect === next ? 'true' : 'false');
    }
    if (dialectNote) dialectNote.textContent = cronDialects[next].note[locale];
    for (const panel of panels) panel.hidden = panel.dataset.crontabPanel !== next;

    const specs = cronDialects[next].fields;
    const required = specs.filter((spec) => spec.required).length;
    const tokens = input.value.trim() === '' ? [] : input.value.trim().split(/\s+/);
    if (!keepInput && (tokens.length < required || tokens.length > specs.length)) {
      input.value = cronDialects[next].example;
    }
    persist();
    render();
  };

  for (const button of dialectButtons) {
    button.addEventListener('click', () => applyDialect(button.dataset.dialect as CronDialect));
  }

  let debounce = 0;
  input.addEventListener('input', () => {
    window.clearTimeout(debounce);
    debounce = window.setTimeout(() => { persist(); render(); }, 160);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    window.clearTimeout(debounce);
    persist();
    render();
  });

  const runNow = () => {
    window.clearTimeout(debounce);
    persist();
    render();
    resultHost.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  runButton?.addEventListener('click', runNow);

  copyButton?.addEventListener('click', async () => {
    if (lastRunTimes.length === 0) return;
    await navigator.clipboard.writeText(lastRunTimes.join('\n'));
    notify(zh ? '执行时间已复制' : 'Run times copied');
  });

  const savedInput = localStorage.getItem(inputKey);
  if (savedInput !== null) input.value = savedInput;
  applyDialect(dialect, savedInput !== null);
}
