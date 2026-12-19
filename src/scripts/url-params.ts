const root = document.querySelector<HTMLElement>('[data-url-params]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const urlInput = root.querySelector<HTMLInputElement>('[data-url]');
  const rows = root.querySelector<HTMLElement>('[data-rows]');
  const output = root.querySelector<HTMLElement>('[data-output]');
  const toast = document.querySelector<HTMLElement>('.toast');

  const TRACKERS = /^(utm_|fbclid$|gclid$|dclid$|msclkid$|mc_cid$|mc_eid$|igshid$|spm$|scm$|ref$|ref_src$)/i;
  let pairs: Array<[string, string]> = [];

  const parse = () => {
    const raw = urlInput?.value.trim() ?? '';
    if (raw === '') {
      pairs = [];
      return '';
    }
    try {
      const url = new URL(raw);
      pairs = Array.from(url.searchParams.entries());
      return '';
    } catch {
      return zh ? 'URL 格式不正确。' : 'That URL could not be parsed.';
    }
  };

  const rebuild = () => {
    const raw = urlInput?.value.trim() ?? '';
    try {
      const url = new URL(raw);
      const params = new URLSearchParams();
      for (const [key, value] of pairs) if (key !== '') params.append(key, value);
      url.search = params.toString();
      return url.toString();
    } catch {
      return '';
    }
  };

  const render = (error: string) => {
    if (!rows) return;
    rows.textContent = '';
    for (const [index, [key, value]] of pairs.entries()) {
      const row = document.createElement('div');
      row.className = 'sp-row';

      const keyInput = document.createElement('input');
      keyInput.className = 'sp-input';
      keyInput.value = key;
      keyInput.setAttribute('aria-label', zh ? '参数名' : 'Parameter name');
      keyInput.addEventListener('input', () => {
        pairs[index] = [keyInput.value, pairs[index][1]];
        paint();
      });

      const valueInput = document.createElement('input');
      valueInput.className = 'sp-input';
      valueInput.value = value;
      valueInput.setAttribute('aria-label', zh ? '参数值' : 'Parameter value');
      valueInput.addEventListener('input', () => {
        pairs[index] = [pairs[index][0], valueInput.value];
        paint();
      });

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = zh ? '删除' : 'Remove';
      remove.addEventListener('click', () => {
        pairs.splice(index, 1);
        paint();
      });

      row.append(keyInput, valueInput, remove);
      rows.append(row);
    }

    if (output) {
      output.textContent = error !== '' ? error : rebuild();
      output.dataset.tone = error !== '' ? 'error' : 'ok';
    }
  };

  const paint = () => render('');

  const reload = () => {
    const error = parse();
    render(error);
  };

  urlInput?.addEventListener('input', reload);
  root.querySelector('[data-add]')?.addEventListener('click', () => {
    pairs.push(['', '']);
    paint();
  });
  root.querySelector('[data-sort]')?.addEventListener('click', () => {
    pairs = pairs.slice().sort((left, right) => left[0].localeCompare(right[0]));
    paint();
  });
  root.querySelector('[data-strip]')?.addEventListener('click', () => {
    pairs = pairs.filter(([key]) => !TRACKERS.test(key));
    paint();
  });
  root.querySelector('[data-copy]')?.addEventListener('click', () => {
    const value = output?.textContent ?? '';
    if (value === '') return;
    void navigator.clipboard.writeText(value).then(() => {
      if (!toast) return;
      toast.textContent = zh ? '已复制' : 'Copied';
      toast.dataset.state = 'visible';
      window.setTimeout(() => { toast.dataset.state = ''; }, 2000);
    });
  });

  reload();
}

export {};
