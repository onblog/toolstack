import {
  daysUntil,
  describeRole,
  describeStatus,
  findEvent,
  formatStamp,
  normaliseDomain,
  parseWhois,
  rdapUrl,
  type WhoisResult
} from '../lib/whois';

/**
 * WHOIS workspace.
 *
 * Unlike every other tool on the site this one needs the network: RDAP is an
 * HTTPS service, so the lookup goes out to `rdap.org` and the page says so
 * above the form instead of showing the usual "runs locally" note.
 *
 * All RDAP values are written with `textContent`. The document comes from a
 * third party, so nothing from it may be interpolated into HTML.
 */

const root = document.querySelector<HTMLElement>('[data-whois]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const form = root.querySelector<HTMLFormElement>('[data-whois-form]');
  const input = root.querySelector<HTMLInputElement>('[data-whois-input]');
  const submit = root.querySelector<HTMLButtonElement>('[data-whois-submit]');
  const errorBox = root.querySelector<HTMLElement>('[data-whois-error]');
  const busy = root.querySelector<HTMLElement>('[data-whois-busy]');
  const resultHost = root.querySelector<HTMLElement>('[data-whois-result]');
  const domainOut = root.querySelector<HTMLElement>('[data-whois-domain]');
  const badge = root.querySelector<HTMLElement>('[data-whois-badge]');
  const subOut = root.querySelector<HTMLElement>('[data-whois-sub]');
  const datesOut = root.querySelector<HTMLElement>('[data-whois-dates]');
  const entitiesWrap = root.querySelector<HTMLElement>('[data-whois-entities-wrap]');
  const entitiesOut = root.querySelector<HTMLElement>('[data-whois-entities]');
  const nsWrap = root.querySelector<HTMLElement>('[data-whois-ns-wrap]');
  const nsOut = root.querySelector<HTMLElement>('[data-whois-ns]');
  const statusWrap = root.querySelector<HTMLElement>('[data-whois-status-wrap]');
  const statusOut = root.querySelector<HTMLElement>('[data-whois-status]');
  const rawOut = root.querySelector<HTMLElement>('[data-whois-raw]');
  const copyButton = root.querySelector<HTMLButtonElement>('[data-whois-copy]');
  const rawSection = root.querySelector<HTMLElement>('[data-whois-raw-section]');

  let current: WhoisResult | null = null;

  const setError = (message: string) => {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.hidden = message === '';
  };

  const setBusy = (on: boolean) => {
    if (busy) busy.hidden = !on;
    if (submit) submit.disabled = on;
  };

  const clearList = (host: HTMLElement | null) => {
    if (host) host.textContent = '';
  };

  const row = (term: string, value: string, tone?: string) => {
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    dd.textContent = value;
    if (tone) dd.dataset.tone = tone;
    return [dt, dd];
  };

  const showResult = () => {
    if (resultHost) resultHost.hidden = false;
  };

  /** Registered domain: the full document is available. */
  const renderRegistered = (domain: string, result: WhoisResult) => {
    current = result;
    if (domainOut) domainOut.textContent = String((result.raw as Record<string, unknown>).ldhName ?? domain);
    if (badge) {
      badge.textContent = text('Registered', '已注册');
      badge.dataset.tone = 'ok';
    }
    if (subOut) {
      const dnssec = result.dnssec;
      subOut.textContent =
        dnssec === null
          ? text('DNSSEC: not reported', 'DNSSEC：未提供')
          : dnssec
            ? text('DNSSEC: signed', 'DNSSEC：已签名')
            : text('DNSSEC: not signed', 'DNSSEC：未签名');
    }

    // Dates, with a day count on the expiry so the number means something.
    clearList(datesOut);
    const now = new Date();
    for (const action of ['registration', 'expiration', 'last changed', 'last update of rdap database', 'transfer']) {
      const event = findEvent(result, action);
      if (!event) continue;
      const labels = {
        registration: text('Registered', '注册时间'),
        expiration: text('Expires', '到期时间'),
        'last changed': text('Last changed', '最后变更'),
        'last update of rdap database': text('Registry updated', '注册局数据更新'),
        transfer: text('Transferred', '转移时间')
      } as Record<string, string>;
      const remaining = action === 'expiration' ? daysUntil(event.date, now) : null;
      const suffix =
        remaining === null
          ? ''
          : remaining >= 0
            ? text(` · ${remaining} days left`, ` · 剩余 ${remaining} 天`)
            : text(` · expired ${Math.abs(remaining)} days ago`, ` · 已过期 ${Math.abs(remaining)} 天`);
      const tone = remaining === null ? undefined : remaining < 0 ? 'bad' : remaining < 30 ? 'warn' : 'ok';
      datesOut?.append(...row(labels[action] ?? action, formatStamp(event.date) + suffix, tone));
    }

    clearList(entitiesOut);
    if (entitiesOut) {
      for (const entity of result.entities) {
        for (const role of entity.roles.length ? entity.roles : ['']) {
          entitiesOut.append(...row(describeRole(role)[zh ? 'zh' : 'en'], entity.name));
        }
      }
    }
    if (entitiesWrap) entitiesWrap.hidden = result.entities.length === 0;

    clearList(nsOut);
    if (nsOut) {
      for (const server of result.nameservers) {
        const li = document.createElement('li');
        li.textContent = server;
        nsOut.append(li);
      }
    }
    if (nsWrap) nsWrap.hidden = result.nameservers.length === 0;

    clearList(statusOut);
    if (statusOut) {
      for (const code of result.statuses) {
        const described = describeStatus(code);
        const li = document.createElement('li');
        li.dataset.tone = described.tone;
        const code_ = document.createElement('code');
        code_.textContent = code;
        const span = document.createElement('span');
        span.textContent = described.label[zh ? 'zh' : 'en'];
        li.append(code_, span);
        statusOut.append(li);
      }
    }
    if (statusWrap) statusWrap.hidden = result.statuses.length === 0;

    if (rawOut) rawOut.textContent = JSON.stringify(result.raw, null, 2);
    if (rawSection) rawSection.hidden = false;
    showResult();
  };

  /** 404: RDAP has no record, which is how "not registered" is reported. */
  const renderSimple = (
    domain: string,
    tone: 'ok' | 'warn',
    title: string,
    note: string,
    httpStatus?: number
  ) => {
    current = null;
    if (domainOut) domainOut.textContent = domain;
    if (badge) {
      badge.textContent = title;
      badge.dataset.tone = tone;
    }
    if (subOut) subOut.textContent = note;
    clearList(datesOut);
    clearList(entitiesOut);
    clearList(nsOut);
    clearList(statusOut);
    // Clear the raw view as well: hiding it is not enough, or expanding it would
    // show the previous domain's document.
    if (rawOut) rawOut.textContent = '';
    if (entitiesWrap) entitiesWrap.hidden = true;
    if (nsWrap) nsWrap.hidden = true;
    if (statusWrap) statusWrap.hidden = true;
    if (rawSection) rawSection.hidden = true;
    if (httpStatus && subOut) subOut.textContent = `${note} (HTTP ${httpStatus})`;
    showResult();
  };

  const query = async (raw: string) => {
    const domain = normaliseDomain(raw);
    if (!domain) {
      setError(
        text(
          'That does not look like a domain. Enter a name such as example.com — a subdomain has to be the registrable one, since registries answer per registration, not per host.',
          '这看起来不是一个域名。请输入 example.com 这样的名字；子域名需要填可注册的那一层，因为注册局的记录是按注册域而不是按主机名给出的。'
        )
      );
      if (resultHost) resultHost.hidden = true;
      return;
    }

    setError('');
    setBusy(true);

    try {
      const response = await fetch(rdapUrl(domain), { headers: { accept: 'application/rdap+json' } });

      if (response.status === 404) {
        renderSimple(
          domain,
          'ok',
          text('Available', '可以注册'),
          text('No registration record was found for this name.', '没有查到该域名的注册记录。')
        );
        return;
      }

      if (!response.ok) {
        renderSimple(
          domain,
          'warn',
          text('No RDAP service', '无 RDAP 服务'),
          text(
            'This registry does not answer RDAP queries. Some country-code domains still only offer port-43 WHOIS, which a browser cannot reach.',
            '该注册局不提供 RDAP 查询。部分国家域名至今只支持 43 端口的 WHOIS，浏览器无法访问。'
          ),
          response.status
        );
        return;
      }

      renderRegistered(domain, parseWhois(await response.json()));
    } catch (cause) {
      setError(
        text(
          `The lookup failed: ${cause instanceof Error ? cause.message : String(cause)}. rdap.org may be unreachable from your network.`,
          `查询失败：${cause instanceof Error ? cause.message : String(cause)}。可能是你的网络无法访问 rdap.org。`
        )
      );
      if (resultHost) resultHost.hidden = true;
    } finally {
      setBusy(false);
    }
  };

  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    void query(input?.value ?? '');
  });

  copyButton?.addEventListener('click', async () => {
    if (!current || !copyButton) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(current.raw, null, 2));
      const original = copyButton.textContent;
      copyButton.textContent = text('Copied', '已复制');
      window.setTimeout(() => {
        copyButton.textContent = original;
      }, 1500);
    } catch {
      setError(text('Could not write to the clipboard.', '无法写入剪贴板。'));
    }
  });

  // Look the default domain up on arrival so the panel is never an empty shell.
  void query(input?.value ?? '');
}
