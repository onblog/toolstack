import {
  citiesIn,
  countiesIn,
  entriesInCity,
  entriesInProvince,
  normalisePostcode,
  postcodeFor,
  provinceList,
  searchByPostcode
} from '../lib/postcode';

/**
 * Postcode workspace.
 *
 * The place → postcode direction is three linked dropdowns rather than a text
 * field: the data has 31 provinces, 344 cities and 2957 districts, so free text
 * would have to cope with 「北京」/「北京市」/「北京市朝阳」and every typo in
 * between, and would silently return nothing for most of them. Choosing from
 * lists removes that whole class of failure.
 *
 * The reverse direction keeps a text field, because 2861 postcodes cannot be
 * enumerated in a select.
 */

const root = document.querySelector<HTMLElement>('[data-postcode]');
const TABLE_LIMIT = 60;

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const modeButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-mode-value]'));
  const panels = Array.from(root.querySelectorAll<HTMLElement>('[data-panel]'));

  const provinceSelect = root.querySelector<HTMLSelectElement>('[data-province]');
  const citySelect = root.querySelector<HTMLSelectElement>('[data-city]');
  const countySelect = root.querySelector<HTMLSelectElement>('[data-county]');
  const answerLabel = root.querySelector<HTMLElement>('[data-answer-label]');
  const answerValue = root.querySelector<HTMLElement>('[data-answer-value]');
  const answerCopy = root.querySelector<HTMLButtonElement>('[data-answer-copy]');
  const regionRows = root.querySelector<HTMLElement>('[data-region-rows]');
  const regionNote = root.querySelector<HTMLElement>('[data-region-note]');

  const codeForm = root.querySelector<HTMLFormElement>('[data-code-form]');
  const codeInput = root.querySelector<HTMLInputElement>('[data-code-input]');
  const codeError = root.querySelector<HTMLElement>('[data-code-error]');
  const codeAnswer = root.querySelector<HTMLElement>('[data-code-answer]');
  const codeAnswerLabel = root.querySelector<HTMLElement>('[data-code-answer-label]');
  const codeAnswerValue = root.querySelector<HTMLElement>('[data-code-answer-value]');
  const codeRows = root.querySelector<HTMLElement>('[data-code-rows]');
  const codeNote = root.querySelector<HTMLElement>('[data-code-note]');

  let province = '';
  let city = '';
  let county = '';

  const setSelect = (
    select: HTMLSelectElement | null,
    options: string[],
    placeholder: string,
    selected: string
  ) => {
    if (!select) return;
    select.textContent = '';
    const head = document.createElement('option');
    head.value = '';
    head.textContent = placeholder;
    select.append(head);
    for (const option of options) {
      const item = document.createElement('option');
      item.value = option;
      item.textContent = option;
      if (option === selected) item.selected = true;
      select.append(item);
    }
    select.disabled = options.length === 0;
  };

  const fillRows = (
    host: HTMLElement | null,
    entries: Array<{ province: string; city: string; county: string; postcode: string }>
  ) => {
    if (!host) return;
    host.textContent = '';
    for (const entry of entries.slice(0, TABLE_LIMIT)) {
      const tr = document.createElement('tr');
      for (const value of [entry.province, entry.city, entry.county, entry.postcode]) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      host.append(tr);
    }
  };

  const renderRegion = () => {
    setSelect(citySelect, province === '' ? [] : citiesIn(province), text('Choose a city', '请选择市'), city);
    setSelect(
      countySelect,
      province === '' || city === '' ? [] : countiesIn(province, city).map((entry) => entry.county),
      text('Choose a district', '请选择区县'),
      county
    );

    const postcode = province && city && county ? postcodeFor(province, city, county) : null;
    if (answerLabel) {
      answerLabel.textContent =
        postcode === null
          ? province === ''
            ? text('Pick a province to begin', '先选择省份')
            : text('Keep narrowing down', '继续选择下一级')
          : `${province} ${city} ${county}`;
    }
    if (answerValue) answerValue.textContent = postcode ?? '—';
    if (answerCopy) answerCopy.hidden = postcode === null;

    if (county && postcode) {
      fillRows(regionRows, [{ province, city, county, postcode }]);
    } else if (city) {
      fillRows(regionRows, entriesInCity(province, city));
    } else if (province) {
      fillRows(regionRows, entriesInProvince(province));
    } else {
      fillRows(regionRows, []);
    }

    if (regionNote) {
      if (county) {
        regionNote.textContent = text('Matched from the district you picked.', '按所选的区县定位。');
      } else if (city) {
        regionNote.textContent = text(
          `All districts in ${city}.`,
          `${city} 下共 ${countiesIn(province, city).length} 个区县。`
        );
      } else if (province) {
        const total = entriesInProvince(province).length;
        regionNote.textContent =
          total > TABLE_LIMIT
            ? text(
                `${province} has ${total} districts; showing the first ${TABLE_LIMIT}. Pick a city to narrow it down.`,
                `${province} 共 ${total} 条记录，只列出前 ${TABLE_LIMIT} 条；选择城市可以进一步查看。`
              )
            : text(`${province} has ${total} districts.`, `${province} 共 ${total} 条记录。`);
      } else {
        regionNote.textContent = text(
          'Choose a province, then a city, then a district.',
          '依次选择省、市、区县即可得到邮编。'
        );
      }
    }
  };

  // Seed the first province so the panel is never three empty boxes.
  const firstProvince = provinceList()[0] ?? '';
  setSelect(provinceSelect, provinceList(), text('Choose a province', '请选择省市'), firstProvince);
  province = firstProvince;
  const firstCity = citiesIn(province)[0] ?? '';
  city = firstCity;
  const firstCounty = countiesIn(province, city)[0]?.county ?? '';
  county = firstCounty;
  renderRegion();

  provinceSelect?.addEventListener('change', () => {
    province = provinceSelect.value;
    city = citiesIn(province)[0] ?? '';
    county = countiesIn(province, city)[0]?.county ?? '';
    renderRegion();
  });

  citySelect?.addEventListener('change', () => {
    city = citySelect.value;
    county = countiesIn(province, city)[0]?.county ?? '';
    renderRegion();
  });

  countySelect?.addEventListener('change', () => {
    county = countySelect.value;
    renderRegion();
  });

  answerCopy?.addEventListener('click', async () => {
    if (!answerCopy) return;
    const value = answerValue?.textContent ?? '';
    if (!/^\d{6}$/.test(value)) return;
    const original = answerCopy.textContent;
    try {
      await navigator.clipboard.writeText(value);
      answerCopy.textContent = text('Copied', '已复制');
    } catch {
      /* clipboard unavailable; the value is on screen anyway */
    }
    window.setTimeout(() => {
      answerCopy.textContent = original;
    }, 1400);
  });

  /* ------------------------------------------------------------ 邮编反查 */

  const setCodeError = (message: string) => {
    if (!codeError) return;
    codeError.textContent = message;
    codeError.hidden = message === '';
  };

  const queryCode = (raw: string) => {
    const code = normalisePostcode(raw);
    if (!code) {
      setCodeError(text('A postcode is six digits.', '邮编是 6 位数字。'));
      if (codeAnswer) codeAnswer.hidden = true;
      fillRows(codeRows, []);
      if (codeNote) codeNote.textContent = '';
      return;
    }

    setCodeError('');
    const found = searchByPostcode(code);
    if (codeAnswer) codeAnswer.hidden = false;
    if (codeAnswerLabel) codeAnswerLabel.textContent = code;
    if (codeAnswerValue) {
      codeAnswerValue.textContent = found.length > 0 ? String(found.length) : '0';
    }
    fillRows(codeRows, found);
    if (codeNote) {
      codeNote.textContent =
        found.length > 1
          ? text('This postcode covers more than one district.', '该邮编覆盖多个区县。')
          : found.length === 1
            ? text('Matched by postcode.', '按邮编匹配。')
            : text(
                'No entry for this postcode. The table holds one representative postcode per district, so a district may use another one — and some codes are shared by districts not listed here.',
                '没有收录该邮编。本表每个区县只保留一个代表邮编，某个区县可能使用另一个邮编；也有一部分邮编由未列出的区县共用。'
              );
    }
  };

  codeForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    queryCode(codeInput?.value ?? '');
  });

  queryCode(codeInput?.value ?? '100093');

  /* ---------------------------------------------------------------- tabs */

  const activateMode = (id: string) => {
    for (const button of modeButtons) {
      const on = button.dataset.modeValue === id;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-selected', String(on));
    }
    for (const panel of panels) panel.hidden = panel.dataset.panel !== id;
  };

  for (const button of modeButtons) {
    button.addEventListener('click', () => activateMode(button.dataset.modeValue ?? 'region'));
  }
}
