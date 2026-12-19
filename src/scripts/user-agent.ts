import type { Locale } from '../data/tools';
import { CATEGORY_LABELS, identify } from '../lib/user-agent';

const root = document.querySelector<HTMLElement>('[data-user-agent]');

if (root) {
  const locale = (root.dataset.locale ?? 'en') as Locale;
  const zh = locale === 'zh';
  const input = root.querySelector<HTMLTextAreaElement>('[data-input]');
  const samples = root.querySelector<HTMLElement>('[data-samples]');
  const verdict = root.querySelector<HTMLElement>('[data-verdict]');
  const table = root.querySelector<HTMLElement>('[data-table]');
  const details = root.querySelector<HTMLElement>('[data-details]');

  const writeRows = (rows: Array<[string, string, string?]>) => {
    if (!details) return;
    details.textContent = '';
    for (const [label, value, href] of rows) {
      const row = document.createElement('tr');
      const name = document.createElement('td');
      name.textContent = label;
      const cell = document.createElement('td');
      if (href) {
        const link = document.createElement('a');
        link.href = href;
        link.textContent = value;
        link.rel = 'noopener noreferrer';
        link.target = '_blank';
        cell.append(link);
      } else {
        cell.textContent = value;
      }
      row.append(name, cell);
      details.append(row);
    }
  };

  const render = () => {
    const raw = input?.value ?? '';
    if (raw.trim() === '') {
      if (verdict) {
        verdict.textContent = '';
        verdict.dataset.state = '';
      }
      if (table) table.hidden = true;
      return;
    }

    const info = identify(raw);
    if (verdict) {
      verdict.textContent = '';
      if (info.isCrawler && info.crawler) {
        verdict.dataset.state = 'crawler';
        const badge = document.createElement('span');
        badge.className = 'ua-badge';
        badge.textContent = CATEGORY_LABELS[info.crawler.category][locale];
        const name = document.createElement('strong');
        name.textContent = info.crawler.name;
        const rest = document.createElement('em');
        rest.textContent = info.crawler.operator ? (zh ? `来自 ${info.crawler.operator}` : `by ${info.crawler.operator}`) : zh ? '已识别的爬虫' : 'recognised crawler';
        verdict.append(badge, name, rest);
      } else if (info.browser) {
        verdict.dataset.state = 'browser';
        const badge = document.createElement('span');
        badge.className = 'ua-badge';
        badge.textContent = zh ? '浏览器' : 'Browser';
        const name = document.createElement('strong');
        name.textContent = info.browser.version ? `${info.browser.name} ${info.browser.version}` : info.browser.name;
        const rest = document.createElement('em');
        rest.textContent = info.browser.os ?? '';
        verdict.append(badge, name, rest);
      } else {
        verdict.dataset.state = 'unknown';
        const badge = document.createElement('span');
        badge.className = 'ua-badge';
        badge.textContent = zh ? '无法识别' : 'Unrecognised';
        const rest = document.createElement('em');
        rest.textContent = zh ? '没有匹配到已知的爬虫或浏览器。' : 'No known crawler or browser pattern matched.';
        verdict.append(badge, rest);
      }
    }

    if (table) table.hidden = false;
    if (info.isCrawler && info.crawler) {
      const crawler = info.crawler;
      const rows: Array<[string, string, string?]> = [
        [zh ? '类型' : 'Kind', zh ? '爬虫 / 机器人' : 'Crawler / bot'],
        [zh ? '名称' : 'Name', crawler.name],
        [zh ? '分类' : 'Category', CATEGORY_LABELS[crawler.category][locale]],
        [zh ? '运营方' : 'Operator', crawler.operator ?? '—'],
        [zh ? '版本' : 'Version', crawler.version ?? (zh ? '未标注' : 'not stated')],
        [zh ? '匹配片段' : 'Matched on', crawler.matched]
      ];
      if (crawler.docs) rows.push([zh ? '官方说明' : 'Documentation', crawler.docs, crawler.docs]);
      if (crawler.note) rows.push([zh ? '说明' : 'Note', crawler.note[locale]]);
      writeRows(rows);
    } else if (info.browser) {
      const browser = info.browser;
      writeRows([
        [zh ? '类型' : 'Kind', zh ? '浏览器' : 'Browser'],
        [zh ? '浏览器' : 'Browser', browser.name],
        [zh ? '版本' : 'Version', browser.version ?? '—'],
        [zh ? '渲染内核' : 'Engine', browser.engine ?? '—'],
        [zh ? '操作系统' : 'Operating system', browser.os ?? '—'],
        [zh ? '设备类型' : 'Device', browser.device === 'mobile' ? (zh ? '手机' : 'mobile') : browser.device === 'tablet' ? (zh ? '平板' : 'tablet') : (zh ? '桌面' : 'desktop')]
      ]);
    } else {
      writeRows([
        [zh ? '类型' : 'Kind', zh ? '无法识别' : 'Unrecognised'],
        [zh ? '建议' : 'Suggestion', zh ? '可能是不完整的 UA，或不属于已知的爬虫与浏览器。' : 'Possibly a truncated UA, or one this tool does not know yet.']
      ]);
    }
  };

  samples?.querySelectorAll<HTMLButtonElement>('[data-sample]').forEach((button) => {
    button.addEventListener('click', () => {
      if (input) input.value = button.dataset.sample ?? '';
      render();
    });
  });

  input?.addEventListener('input', render);

  // Start from a crawler so the point of the tool is obvious on load.
  if (input && input.value.trim() === '') {
    const crawlerSample = samples?.querySelector<HTMLButtonElement>('[data-sample]');
    const googlebot = [...(samples?.querySelectorAll<HTMLButtonElement>('[data-sample]') ?? [])].find((button) => button.textContent?.trim() === 'Googlebot');
    if (googlebot) input.value = googlebot.dataset.sample ?? '';
    else if (crawlerSample) input.value = crawlerSample.dataset.sample ?? '';
  }
  render();
}

export {};
