import {
  DEFAULT_WHOIS_DOMAIN,
  RDAP_BASE,
  daysUntil,
  describeRole,
  describeStatus,
  eppStatuses,
  eventLabels,
  findEvent,
  formatStamp,
  normaliseDomain,
  parseWhois,
  rdapUrl,
  roleLabels,
  type WhoisResult
} from '../src/lib/whois.ts';

/**
 * Guards the WHOIS/RDAP layer.
 *
 * The risky parts are input normalisation (people paste whole URLs) and the
 * flattening of an RDAP document, which is a real shape captured from
 * `rdap.org` rather than an invented one — a renamed RDAP field would otherwise
 * only show up as an empty panel in the browser.
 */

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ${e}\n       actual   ${a}`);
  }
};

const section = (title: string) => console.log(`\n${title}`);

section('domain normalisation');
check('already bare', normaliseDomain('example.com'), 'example.com');
check('lower-cased', normaliseDomain('EXAMPLE.COM'), 'example.com');
check('scheme and path stripped', normaliseDomain('https://example.com/path?x=1#frag'), 'example.com');
check('www stripped', normaliseDomain('www.example.com'), 'example.com');
check('userinfo and port stripped', normaliseDomain('https://user:pass@example.com:8080/a/b'), 'example.com');
check('trailing dot stripped', normaliseDomain('example.com.'), 'example.com');
check('whitespace trimmed', normaliseDomain('  example.com  '), 'example.com');
check('subdomain kept (no PSL reduction)', normaliseDomain('mail.example.co.uk'), 'mail.example.co.uk');
check('empty is rejected', normaliseDomain(''), null);
check('blank is rejected', normaliseDomain('   '), null);
check('spaces are rejected', normaliseDomain('not a domain'), null);
check('single label is rejected', normaliseDomain('localhost'), null);
check('missing tld is rejected', normaliseDomain('example'), null);
check('leading hyphen is rejected', normaliseDomain('-bad.com'), null);
check('one-letter tld is rejected', normaliseDomain('example.c'), null);
check('double dot is rejected', normaliseDomain('a..com'), null);
check('an IDN becomes punycode', /^xn--[a-z0-9-]+\.tw$/.test(normaliseDomain('中文.tw') ?? ''), true);
// `www.` is stripped first, so the result is the punycode label alone.
check('an IDN with a www prefix becomes bare punycode', normaliseDomain('www.测试.com'), 'xn--0zwm56d.com');
check('the .tw IDN converts exactly', normaliseDomain('中文.tw'), 'xn--fiq228c.tw');

section('rdap url');
check('base', RDAP_BASE, 'https://rdap.org/domain/');
check('simple', rdapUrl('example.com'), 'https://rdap.org/domain/example.com');
check('punycode survives', rdapUrl('xn--fiq228c.tw'), 'https://rdap.org/domain/xn--fiq228c.tw');

// A trimmed but genuine rdap.org document for a .com domain.
const fixture = {
  objectClassName: 'domain',
  handle: '2138514_DOMAIN_COM-VRSN',
  ldhName: 'GOOGLE.COM',
  status: ['client delete prohibited', 'client transfer prohibited', 'server update prohibited'],
  events: [
    { eventAction: 'registration', eventDate: '1997-09-15T04:00:00Z' },
    { eventAction: 'expiration', eventDate: '2028-09-14T04:00:00Z' },
    { eventAction: 'last changed', eventDate: '2019-09-09T15:39:04Z' },
    { eventAction: 'last update of RDAP database', eventDate: '2026-09-29T05:06:13Z' }
  ],
  nameservers: [{ ldhName: 'NS1.GOOGLE.COM' }, { ldhName: 'NS2.GOOGLE.COM' }],
  entities: [
    {
      roles: ['registrar'],
      vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['fn', {}, 'text', 'MarkMonitor Inc.']]]
    },
    { roles: ['registrant'], vcardArray: ['vcard', [['version', {}, 'text', '4.0']]] }
  ],
  secureDNS: { delegationSigned: false }
};

section('rdap parsing');
const parsed: WhoisResult = parseWhois(fixture);
check('status is registered', parsed.status, 'registered');
check('status codes are lower-cased', parsed.statuses, ['client delete prohibited', 'client transfer prohibited', 'server update prohibited']);
check('handle kept', parsed.handle, '2138514_DOMAIN_COM-VRSN');
check('nameservers are lower-cased', parsed.nameservers, ['ns1.google.com', 'ns2.google.com']);
check('dnssec read', parsed.dnssec, false);
check('events flattened', parsed.events.length, 4);
check('event action is lower-cased for lookup', findEvent(parsed, 'registration')?.date, '1997-09-15T04:00:00Z');
check('mixed-case action still matches', findEvent(parsed, 'last update of rdap database')?.date, '2026-09-29T05:06:13Z');
check('unknown action misses', findEvent(parsed, 'nope'), undefined);
// The registrant entity carries no `fn`, so it must be dropped rather than
// rendered as a nameless row.
check('entities keep only named ones', parsed.entities, [{ roles: ['registrar'], name: 'MarkMonitor Inc.' }]);
check('raw document is preserved', (parsed.raw as Record<string, unknown>).handle, '2138514_DOMAIN_COM-VRSN');

section('rdap parsing tolerates gaps');
const empty = parseWhois({});
check('no status codes', empty.statuses, []);
check('no events', empty.events, []);
check('no nameservers', empty.nameservers, []);
check('no entities', empty.entities, []);
check('dnssec unknown rather than false', empty.dnssec, null);
const junk = parseWhois(null);
check('null document does not throw', [junk.status, junk.events.length], ['registered', 0]);
check('malformed events are dropped', parseWhois({ events: [{ eventAction: 'registration' }, 'x'] }).events, []);

section('dates');
check('whole days ahead', daysUntil('2026-01-01T00:00:00Z', new Date('2025-12-31T00:00:00Z')), 1);
check('same instant', daysUntil('2026-01-01T00:00:00Z', new Date('2026-01-01T00:00:00Z')), 0);
check('past is negative', daysUntil('2025-12-31T00:00:00Z', new Date('2026-01-01T00:00:00Z')), -1);
check('unparsable is null', daysUntil('not a date', new Date()), null);
check('stamp format', formatStamp('2026-09-29T05:06:13Z'), '2026-09-29 05:06 UTC');
check('stamp passes through junk', formatStamp('n/a'), 'n/a');

section('epp statuses');
check('lock reads as ok', describeStatus('client transfer prohibited').tone, 'ok');
check('hold reads as a warning', describeStatus('client hold').tone, 'warn');
check('pending reads as info', describeStatus('pending transfer').tone, 'info');
check('unknown code is reported as such', describeStatus('brand new code').label.zh, '未收录的状态码');
check('every key is lower-case', Object.keys(eppStatuses).every((key) => key === key.toLowerCase()), true);
check('every entry has both languages', Object.values(eppStatuses).every((entry) => entry.label.en !== '' && entry.label.zh !== ''), true);
check('every entry has a known tone', Object.values(eppStatuses).every((entry) => ['ok', 'info', 'warn'].includes(entry.tone)), true);
check('transfer blocked is covered', 'client transfer prohibited' in eppStatuses, true);
check('redemption period is covered', 'redemption period' in eppStatuses, true);

section('roles and events');
check('registrar label', describeRole('registrar').zh, '注册商');
check('unknown role falls back to the raw value', describeRole('nope').zh, 'nope');
check('event labels are unique', new Set(eventLabels.map((event) => event.action)).size, eventLabels.length);
check('default domain is set', DEFAULT_WHOIS_DOMAIN, 'github.com');
check('default domain normalises', normaliseDomain(DEFAULT_WHOIS_DOMAIN), 'github.com');

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
