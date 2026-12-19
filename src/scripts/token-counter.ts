import { ACCURACY_NOTE, analyse, estimateTokens, tokenModels } from '../lib/token-estimate';

const root = document.querySelector<HTMLElement>('[data-token-counter]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const input = root.querySelector<HTMLTextAreaElement>('[data-input]');
  const modelSelect = root.querySelector<HTMLSelectElement>('[data-model]');
  const totalHost = root.querySelector<HTMLElement>('[data-total]');
  const accuracyHost = root.querySelector<HTMLElement>('[data-accuracy]');
  const disclaimerHost = root.querySelector<HTMLElement>('[data-disclaimer]');
  const statsHost = root.querySelector<HTMLElement>('[data-stats]');
  const windowLabel = root.querySelector<HTMLElement>('[data-window-label]');
  const windowBar = root.querySelector<HTMLElement>('[data-window-bar]');
  const costHost = root.querySelector<HTMLElement>('[data-cost]');
  const compareHost = root.querySelector<HTMLElement>('[data-compare]');
  const outputTokens = root.querySelector<HTMLInputElement>('[data-output-tokens]');
  const sampleButton = root.querySelector<HTMLButtonElement>('[data-sample]');
  const clearButton = root.querySelector<HTMLButtonElement>('[data-clear]');

  const SAMPLE = zh
    ? '请把下面这段说明改写成更简洁的版本，保持原意不变。\n\n在 Cloudflare Pages 上部署 Astro 站点时，构建命令为 npm run build，输出目录是 dist。'
    : 'Summarise the following article in three bullet points.\n\nThe deployment finished without errors, but the health check kept failing for about two minutes.';

  const number = new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US');

  /** Small amounts need more decimals to stay meaningful. */
  const usd = (value: number) => {
    if (value === 0) return zh ? '未定价' : 'not priced';
    if (value < 0.001) return `$${value.toFixed(6)}`;
    if (value < 0.01) return `$${value.toFixed(5)}`;
    if (value < 1) return `$${value.toFixed(4)}`;
    return `$${value.toFixed(2)}`;
  };

  const writeRows = (host: HTMLElement | null, data: Array<[string, string, string?]>) => {
    if (!host) return;
    host.textContent = '';
    for (const [label, value, tone] of data) {
      const row = document.createElement('div');
      row.className = 'ip-summary-row';
      if (tone) row.dataset.tone = tone;
      const name = document.createElement('span');
      name.textContent = label;
      const code = document.createElement('code');
      code.textContent = value;
      row.append(name, code);
      host.append(row);
    }
  };

  const currentModel = () => tokenModels[modelSelect?.value ?? 'gpt-4o'] ?? tokenModels['gpt-4o'];

  const compute = () => {
    const text = input?.value ?? '';
    // An empty box has a zero cost, which is not the same as a free model.
    const filled = text.trim() !== '';
    const money = (value: number) => (filled ? usd(value) : '—');
    const model = currentModel();
    const tokens = estimateTokens(text, model);
    const f = analyse(text);

    if (totalHost) totalHost.textContent = number.format(tokens);
    if (accuracyHost) {
      accuracyHost.textContent =
        model.confidence === 'measured'
          ? `${zh ? '实测校准' : 'calibrated'} ${ACCURACY_NOTE.measured}`
          : `${zh ? '粗略估算' : 'rough'} ${ACCURACY_NOTE.approximate}`;
    }
    if (disclaimerHost) {
      disclaimerHost.textContent =
        model.confidence === 'measured'
          ? zh
            ? '不加载任何分词器：权重是针对真实 tiktoken 输出离线拟合的，中位误差约 8%。'
            : 'No tokenizer is loaded: the weights were fitted offline against real tiktoken output, with roughly 8% median error.'
          : zh
            ? '该模型的分词器不开源，这里是按最接近的词表推算的粗略值，误差可能到 25% —— 要精确数字请用厂商官方接口。'
            : 'This vendor does not publish its tokenizer, so this is a rough value from the closest open vocabulary — error can reach 25%. Use the vendor API for exact counts.';
    }

    if (statsHost) {
      const bytes = new TextEncoder().encode(text).length;
      const lines = text === '' ? 0 : text.split('\n').length;
      statsHost.innerHTML = '';
      const entries: Array<[string, string]> = [
        [zh ? '字符' : 'Chars', number.format(f.chars)],
        [zh ? '字节' : 'Bytes', number.format(bytes)],
        [zh ? '单词' : 'Words', number.format(f.words)],
        [zh ? '汉字/假名' : 'CJK', number.format(f.cjk)],
        [zh ? '数字' : 'Digits', number.format(f.digits)],
        [zh ? '行' : 'Lines', number.format(lines)]
      ];
      for (const [label, value] of entries) {
        const item = document.createElement('span');
        item.innerHTML = `${label} <b>${value}</b>`;
        statsHost.append(item);
      }
    }

    const used = model.contextWindow > 0 ? (tokens / model.contextWindow) * 100 : 0;
    if (windowLabel) {
      windowLabel.textContent = `${number.format(tokens)} / ${number.format(model.contextWindow)} (${used.toFixed(2)}%)`;
    }
    if (windowBar) {
      windowBar.style.width = `${Math.min(100, used)}%`;
      windowBar.parentElement!.dataset.state = used > 100 ? 'warn' : '';
    }

    const expected = Number(outputTokens?.value ?? '0') || 0;
    const inputCost = (tokens / 1_000_000) * model.pricing.input;
    const outputCost = (expected / 1_000_000) * model.pricing.output;
    writeRows(costHost, [
      [zh ? '输入成本' : 'Input cost', money(inputCost)],
      [zh ? '输出成本' : 'Output cost', expected > 0 ? money(outputCost) : filled ? (zh ? '填入输出 token 后计算' : 'enter output tokens') : '—'],
      [zh ? '合计' : 'Total', money(inputCost + outputCost), filled && outputCost > 0 ? 'warn' : ''],
      [
        zh ? '是否超窗口' : 'Fits window',
        !filled ? '—' : used > 100 ? (zh ? `超出 ${(used - 100).toFixed(1)}%` : `over by ${(used - 100).toFixed(1)}%`) : zh ? '可以放下' : 'fits',
        !filled ? '' : used > 100 ? 'warn' : 'good'
      ]
    ]);

    const compare: Array<[string, string, string?]> = [];
    for (const [id, candidate] of Object.entries(tokenModels)) {
      const count = estimateTokens(text, candidate);
      const price = (count / 1_000_000) * candidate.pricing.input;
      const mark = candidate.confidence === 'measured' ? '' : zh ? '（粗估）' : ' (rough)';
      compare.push([`${id}${mark}`, `${number.format(count)} · ${money(price)}`]);
    }
    writeRows(compareHost, compare);
  };

  let timer: number | undefined;
  const schedule = () => {
    window.clearTimeout(timer);
    // Large pastes should not block typing.
    timer = window.setTimeout(compute, 200);
  };

  input?.addEventListener('input', schedule);
  modelSelect?.addEventListener('change', compute);
  outputTokens?.addEventListener('input', compute);

  sampleButton?.addEventListener('click', () => {
    if (input) input.value = SAMPLE;
    compute();
  });
  clearButton?.addEventListener('click', () => {
    if (input) input.value = '';
    if (outputTokens) outputTokens.value = '0';
    compute();
  });

  compute();
}

export {};
