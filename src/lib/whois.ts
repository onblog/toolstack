/**
 * Domain registration lookup (WHOIS) over RDAP.
 *
 * Classic WHOIS is a plain-text protocol on TCP port 43, which a browser cannot
 * speak at all. RDAP is ICANN's mandated replacement — HTTPS + JSON — and the
 * public endpoints answer with `Access-Control-Allow-Origin: *`, so the query
 * runs straight from the page with no proxy server.
 *
 * That also makes this the one tool on the site that talks to a third party:
 * `rdap.org` sees the domain being looked up. The workspace says so on the page
 * rather than reusing the usual "runs locally" note.
 *
 * Everything here is pure so it can be asserted from Node; the network call
 * lives in `src/scripts/whois.ts`.
 */

export const RDAP_BASE = 'https://rdap.org/domain/';

export const rdapUrl = (domain: string): string => `${RDAP_BASE}${encodeURIComponent(domain)}`;

/**
 * Reduces whatever the user pasted to a bare host name: strips the scheme, any
 * path/query/hash, userinfo, port, a trailing dot and a leading `www.`, then
 * converts an internationalised name to its ASCII (punycode) form because that
 * is what registries answer for.
 *
 * Deliberately does NOT reduce a subdomain to its registrable domain — that
 * needs the Public Suffix List. Querying `mail.example.co.uk` simply fails, and
 * the error message says as much.
 */
export const normaliseDomain = (input: string): string | null => {
  let host = (input ?? '').trim().toLowerCase();
  if (host === '') return null;

  host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  host = host.split(/[/?#]/)[0];
  host = host.slice(host.lastIndexOf('@') + 1);
  host = host.replace(/:\d+$/, '');
  host = host.replace(/\.+$/, '');
  host = host.replace(/^www\./, '');
  if (host === '') return null;

  const ascii = toAscii(host);
  // At least two labels, each starting and ending alphanumeric, hyphens allowed
  // inside. The final label has to be at least two characters.
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(ascii)) return null;
  return ascii;
};

/** `new URL` performs the IDNA conversion in both Node and the browser. */
const toAscii = (host: string): string => {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return host;
  }
};

export interface WhoisEvent {
  action: string;
  date: string;
}

export interface WhoisEntity {
  roles: string[];
  name: string;
}

export type WhoisStatus = 'registered' | 'available' | 'unsupported';

export interface WhoisResult {
  status: WhoisStatus;
  /** EPP status codes, lower-cased as RDAP returns them. */
  statuses: string[];
  events: WhoisEvent[];
  nameservers: string[];
  entities: WhoisEntity[];
  dnssec: boolean | null;
  handle: string;
  /** The untouched RDAP document, for the raw view. */
  raw: unknown;
}

const vcardName = (entity: Record<string, unknown>): string => {
  const vcard = entity.vcardArray;
  if (!Array.isArray(vcard) || !Array.isArray(vcard[1])) return '';
  for (const field of vcard[1] as unknown[]) {
    if (Array.isArray(field) && field[0] === 'fn' && typeof field[3] === 'string') return field[3];
  }
  return '';
};

/**
 * Flattens an RDAP document into the handful of fields a resume-free lookup
 * page actually shows. `available` and `unsupported` are produced by the caller
 * from the HTTP status, since RDAP answers 404 for a name that is not
 * registered and 501/other codes for a TLD with no RDAP service.
 */
export const parseWhois = (data: unknown): WhoisResult => {
  const doc = (data ?? {}) as Record<string, unknown>;

  const events: WhoisEvent[] = Array.isArray(doc.events)
    ? (doc.events as Record<string, unknown>[])
        .map((event) => ({
          action: typeof event.eventAction === 'string' ? event.eventAction : '',
          date: typeof event.eventDate === 'string' ? event.eventDate : ''
        }))
        .filter((event) => event.action !== '' && event.date !== '')
    : [];

  const nameservers: string[] = Array.isArray(doc.nameservers)
    ? (doc.nameservers as Record<string, unknown>[])
        .map((server) => (typeof server.ldhName === 'string' ? server.ldhName.toLowerCase() : ''))
        .filter((name) => name !== '')
    : [];

  const entities: WhoisEntity[] = Array.isArray(doc.entities)
    ? (doc.entities as Record<string, unknown>[])
        .map((entity) => ({
          roles: Array.isArray(entity.roles) ? (entity.roles as string[]) : [],
          name: vcardName(entity)
        }))
        .filter((entity) => entity.name !== '')
    : [];

  const secureDns = doc.secureDNS as Record<string, unknown> | undefined;

  return {
    status: 'registered',
    statuses: Array.isArray(doc.status) ? (doc.status as string[]).map((value) => value.toLowerCase()) : [],
    events,
    nameservers,
    entities,
    dnssec: secureDns ? secureDns.delegationSigned === true : null,
    handle: typeof doc.handle === 'string' ? doc.handle : '',
    raw: data
  };
};

/* ------------------------------------------------------------------- events */

/** RDAP event actions, in the order the page shows them. */
export const eventLabels: Array<{ action: string; label: { en: string; zh: string } }> = [
  { action: 'registration', label: { en: 'Registered', zh: '注册时间' } },
  { action: 'expiration', label: { en: 'Expires', zh: '到期时间' } },
  { action: 'last changed', label: { en: 'Last changed', zh: '最后变更' } },
  { action: 'last update of rdap database', label: { en: 'Registry updated', zh: '注册局数据更新' } },
  { action: 'transfer', label: { en: 'Transferred', zh: '转移时间' } },
  { action: 'reregistration', label: { en: 'Re-registered', zh: '重新注册' } }
];

export const findEvent = (result: WhoisResult, action: string): WhoisEvent | undefined =>
  result.events.find((event) => event.action.toLowerCase() === action);

/**
 * Whole days from `now` to an ISO timestamp, floored. Negative once the date has
 * passed.
 */
export const daysUntil = (iso: string, now: Date): number | null => {
  const target = Date.parse(iso);
  if (Number.isNaN(target)) return null;
  return Math.floor((target - now.getTime()) / 86_400_000);
};

/* -------------------------------------------------------------- epp statuses */

export interface EppStatus {
  label: { en: string; zh: string };
  tone: 'ok' | 'info' | 'warn';
}

/**
 * The EPP status codes a registry may return (RFC 5731 §2.3 and ICANN's list).
 * Several of them look alarming but are routine lock flags, so the tone matters
 * as much as the text.
 */
export const eppStatuses: Record<string, EppStatus> = {
  active: { label: { en: 'Delegated and working', zh: '已生效，正常解析' }, tone: 'ok' },
  inactive: { label: { en: 'Registered but not delegated to any nameserver', zh: '已注册但未配置名称服务器' }, tone: 'warn' },
  'client transfer prohibited': { label: { en: 'Registrar lock: transfer blocked (routine)', zh: '注册商锁定：禁止转出（常规保护）' }, tone: 'ok' },
  'client update prohibited': { label: { en: 'Registrar lock: updates blocked', zh: '注册商锁定：禁止更新' }, tone: 'ok' },
  'client delete prohibited': { label: { en: 'Registrar lock: deletion blocked', zh: '注册商锁定：禁止删除' }, tone: 'ok' },
  'client renew prohibited': { label: { en: 'Registrar lock: renewal blocked', zh: '注册商锁定：禁止续费' }, tone: 'warn' },
  'client hold': { label: { en: 'Held by the registrar — the name does not resolve', zh: '注册商暂停：域名不解析' }, tone: 'warn' },
  'server transfer prohibited': { label: { en: 'Registry lock: transfer blocked', zh: '注册局锁定：禁止转出' }, tone: 'ok' },
  'server update prohibited': { label: { en: 'Registry lock: updates blocked', zh: '注册局锁定：禁止更新' }, tone: 'ok' },
  'server delete prohibited': { label: { en: 'Registry lock: deletion blocked', zh: '注册局锁定：禁止删除' }, tone: 'ok' },
  'server renew prohibited': { label: { en: 'Registry lock: renewal blocked', zh: '注册局锁定：禁止续费' }, tone: 'warn' },
  'server hold': { label: { en: 'Held by the registry — the name does not resolve', zh: '注册局暂停：域名不解析' }, tone: 'warn' },
  'pending create': { label: { en: 'Creation in progress', zh: '创建处理中' }, tone: 'info' },
  'pending delete': { label: { en: 'Scheduled for deletion', zh: '即将删除' }, tone: 'warn' },
  'pending renew': { label: { en: 'Renewal in progress', zh: '续费处理中' }, tone: 'info' },
  'pending transfer': { label: { en: 'Transfer in progress', zh: '转移处理中' }, tone: 'info' },
  'pending update': { label: { en: 'Update in progress', zh: '更新处理中' }, tone: 'info' },
  'redemption period': { label: { en: 'Deleted, still recoverable by the owner', zh: '已删除，原持有人仍可赎回' }, tone: 'warn' },
  'auto renew period': { label: { en: 'Auto-renew grace period', zh: '自动续费宽限期' }, tone: 'info' },
  'transfer period': { label: { en: 'Post-transfer lock period', zh: '转移后的锁定期' }, tone: 'info' }
};

export const describeStatus = (code: string): EppStatus =>
  eppStatuses[code] ?? { label: { en: 'Unrecognised status code', zh: '未收录的状态码' }, tone: 'info' };

/* -------------------------------------------------------------- entity roles */

export const roleLabels: Record<string, { en: string; zh: string }> = {
  registrar: { en: 'Registrar', zh: '注册商' },
  registrant: { en: 'Registrant', zh: '注册人' },
  administrative: { en: 'Admin contact', zh: '管理联系人' },
  technical: { en: 'Tech contact', zh: '技术联系人' },
  abuse: { en: 'Abuse contact', zh: '滥用举报' },
  billing: { en: 'Billing contact', zh: '账单联系人' },
  sponsoring: { en: 'Sponsoring registrar', zh: '赞助注册商' }
};

export const describeRole = (role: string): { en: string; zh: string } =>
  roleLabels[role] ?? { en: role, zh: role };

/* ------------------------------------------------------------------- output */

/** `2026-09-29 13:06 UTC` — stable across locales, which a resume-free page wants. */
export const formatStamp = (iso: string): string => {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return `${new Date(parsed).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
};

export const DEFAULT_WHOIS_DOMAIN = 'github.com';
