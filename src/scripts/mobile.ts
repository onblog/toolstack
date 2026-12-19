import {
  CARRIER_DETAIL,
  DEFAULT_MOBILE,
  MOBILE_DATA_URL,
  describeRegion,
  formatMobile,
  lookupMobile,
  normaliseMobile,
  type MobileLookup
} from '../lib/mobile';

/**
 * Mobile attribution workspace.
 *
 * The number never leaves the browser, but the lookup table does have to arrive:
 * `phone.dat` is 4.45 MB (about 1.1 MB over the wire once compressed) and is
 * fetched lazily on the first lookup, then kept for the session and served from
 * the browser cache afterwards. The panel says so instead of leaving the user
 * staring at a spinner wondering why the first query feels slow.
 */

const root = document.querySelector<HTMLElement>('[data-mobile]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const form = root.querySelector<HTMLFormElement>('[data-mobile-form]');
  const input = root.querySelector<HTMLInputElement>('[data-mobile-input]');
  const submit = root.querySelector<HTMLButtonElement>('[data-mobile-submit]');
  const errorBox = root.querySelector<HTMLElement>('[data-mobile-error]');
  const busy = root.querySelector<HTMLElement>('[data-mobile-busy]');
  const busyText = root.querySelector<HTMLElement>('[data-mobile-busy-text]');
  const result = root.querySelector<HTMLElement>('[data-mobile-result]');
  const numberOut = root.querySelector<HTMLElement>('[data-mobile-number]');
  const carrierOut = root.querySelector<HTMLElement>('[data-mobile-carrier]');
  const carrierNote = root.querySelector<HTMLElement>('[data-mobile-carrier-note]');
  const prefixOut = root.querySelector<HTMLElement>('[data-mobile-prefix]');
  const regionList = root.querySelector<HTMLElement>('[data-mobile-regions]');
  const regionWrap = root.querySelector<HTMLElement>('[data-mobile-regions-wrap]');
  const regionNote = root.querySelector<HTMLElement>('[data-mobile-region-note]');
  const copyButton = root.querySelector<HTMLButtonElement>('[data-mobile-copy]');

  let loaded: ArrayBuffer | null = null;
  let pending: Promise<ArrayBuffer> | null = null;
  let lastSummary = '';

  const setError = (message: string) => {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.hidden = message === '';
  };

  const setBusy = (on: boolean, message = '') => {
    if (busy) busy.hidden = !on;
    if (on && busyText) busyText.textContent = message;
    if (submit) submit.disabled = on;
  };

  /** Fetched once per page load; the browser cache covers later visits. */
  const loadData = (): Promise<ArrayBuffer> => {
    if (loaded) return Promise.resolve(loaded);
    pending ??= fetch(MOBILE_DATA_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((buffer) => {
        loaded = buffer;
        return buffer;
      })
      .catch((cause) => {
        pending = null;
        throw cause;
      });
    return pending;
  };

  const renderHit = (digits: string, hit: MobileLookup) => {
    const detail = CARRIER_DETAIL[hit.carrier];

    if (numberOut) numberOut.textContent = formatMobile(digits);
    if (carrierOut) {
      carrierOut.textContent = detail ? detail[zh ? 'zh' : 'en'] : hit.carrier;
      carrierOut.dataset.carrier = hit.carrier;
    }
    if (carrierNote) carrierNote.textContent = hit.carrier;
    if (prefixOut) prefixOut.textContent = String(hit.prefix);

    for (const element of regionList?.querySelectorAll('li') ?? []) element.remove();
    if (regionList) {
      for (const region of hit.regions) {
        const li = document.createElement('li');
        const place = document.createElement('strong');
        place.textContent = region.province === region.city ? region.province : `${region.province} ${region.city}`;
        const meta = document.createElement('span');
        const bits: string[] = [];
        if (region.postcode) bits.push(text(`Postcode ${region.postcode}`, `邮编 ${region.postcode}`));
        if (region.areaCode) bits.push(text(`Area code ${region.areaCode}`, `区号 ${region.areaCode}`));
        meta.textContent = bits.join(' · ');
        li.append(place);
        if (meta.textContent) li.append(meta);
        regionList.append(li);
      }
    }
    if (regionWrap) regionWrap.hidden = hit.regions.length === 0;
    if (regionNote) {
      // `truncated` means the stored record hit the format's 100-byte cap, so
      // there were more candidates than the three shown — say "at least".
      const count = hit.regions.length;
      const atLeast = hit.truncated ? text('at least ', '至少 ') : '';
      const capped = hit.truncated
        ? text(' (the stored record hit the format cap)', '（原始记录超出格式上限被截断）')
        : '';
      regionNote.textContent =
        count > 1
          ? text(
              `The index is keyed on seven digits, and ${hit.prefix} spans ${atLeast}${count} areas${capped} — the number itself decides which one applies, so treat these as candidates.`,
              `号段库按前 7 位索引，${hit.prefix} ${atLeast}覆盖 ${count} 个地区${capped}；具体落在哪一处取决于号码本身，因此以下为候选范围。`
            )
          : text('Matched on the first seven digits.', '按前 7 位号段匹配。');
    }

    lastSummary = [
      formatMobile(digits),
      detail ? detail[zh ? 'zh' : 'en'] : hit.carrier,
      ...hit.regions.map((region) => describeRegion(region, ' '))
    ].join(' | ');

    if (result) result.hidden = false;
  };

  const renderMiss = (digits: string) => {
    if (numberOut) numberOut.textContent = formatMobile(digits);
    if (carrierOut) {
      carrierOut.textContent = text('Not in the table', '号段库未收录');
      carrierOut.dataset.carrier = '异常';
    }
    if (carrierNote) carrierNote.textContent = '';
    if (prefixOut) prefixOut.textContent = digits.slice(0, 7);
    for (const element of regionList?.querySelectorAll('li') ?? []) element.remove();
    if (regionWrap) regionWrap.hidden = true;
    if (regionNote) {
      regionNote.textContent = text(
        'This prefix has no record. The table covers mainland mobile numbers; very new prefixes may not be included yet.',
        '该号段没有记录。号段库覆盖中国大陆手机号，很新的号段可能尚未收录。'
      );
    }
    lastSummary = `${formatMobile(digits)} | ${text('not found', '未收录')}`;
    if (result) result.hidden = false;
  };

  /** Empties the panel so a hidden result cannot linger in the DOM. */
  const clearResult = () => {
    if (numberOut) numberOut.textContent = '';
    if (carrierOut) {
      carrierOut.textContent = '';
      delete carrierOut.dataset.carrier;
    }
    if (carrierNote) carrierNote.textContent = '';
    if (prefixOut) prefixOut.textContent = '';
    for (const element of regionList?.querySelectorAll('li') ?? []) element.remove();
    if (regionWrap) regionWrap.hidden = true;
    if (regionNote) regionNote.textContent = '';
    lastSummary = '';
    if (result) result.hidden = true;
  };

  const query = async (raw: string) => {
    const digits = normaliseMobile(raw);
    if (!digits) {
      clearResult();
      setError(
        text(
          'Enter a mainland mobile number: 11 digits starting with 1, second digit 3–9. Landlines and service numbers are not in this table.',
          '请输入中国大陆手机号：1 开头的 11 位数字，第二位为 3–9。座机与服务号码不在号段库范围内。'
        )
      );
      return;
    }

    setError('');

    try {
      if (!loaded) {
        setBusy(true, text('Loading the prefix table (4.4 MB, first time only)…', '正在加载号段库（约 4.4 MB，仅首次）…'));
      } else {
        setBusy(true, text('Looking up…', '查询中…'));
      }
      const buffer = await loadData();
      const hit = lookupMobile(buffer, digits);
      if (hit) renderHit(digits, hit);
      else renderMiss(digits);
    } catch (cause) {
      setError(
        text(
          `The prefix table could not be loaded: ${cause instanceof Error ? cause.message : String(cause)}.`,
          `号段库加载失败：${cause instanceof Error ? cause.message : String(cause)}。`
        )
      );
      clearResult();
    } finally {
      setBusy(false);
    }
  };

  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    void query(input?.value ?? '');
  });

  copyButton?.addEventListener('click', async () => {
    if (!copyButton || lastSummary === '') return;
    try {
      await navigator.clipboard.writeText(lastSummary);
      const original = copyButton.textContent;
      copyButton.textContent = text('Copied', '已复制');
      window.setTimeout(() => {
        copyButton.textContent = original;
      }, 1500);
    } catch {
      setError(text('Could not write to the clipboard.', '无法写入剪贴板。'));
    }
  });

  void query(input?.value ?? DEFAULT_MOBILE);
}
