import {
  httpStatuses,
  statusCount,
  statusGroups,
  statusesOfClass,
  type HttpStatusClass
} from '../src/lib/http-status.ts';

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

console.log('coverage');
check('total codes', httpStatuses.length, 72);
check('classes present', statusGroups.map((group) => group.klass), [1, 2, 3, 4, 5]);
// 4xx 与 5xx 含厂商扩展（nginx 444/499、Cloudflare 520-527）
check('per class counts', statusGroups.map((group) => statusCount(group.klass)), [4, 10, 8, 31, 19]);
check(
  'per class counts sum to total',
  statusGroups.reduce((total, group) => total + statusCount(group.klass), 0),
  httpStatuses.length
);

console.log('structure');
const codes = httpStatuses.map((entry) => entry.code);
check('codes are unique', codes.length, new Set(codes).size);
const standard = httpStatuses.filter((entry) => !entry.vendor).map((entry) => entry.code);
const vendor = httpStatuses.filter((entry) => entry.vendor).map((entry) => entry.code);
check('standard codes ascending', [...standard].sort((a, b) => a - b), standard);
check('vendor codes ascending and grouped per class', [...vendor].sort((a, b) => a - b), vendor);
check('vendor codes come last', codes.slice(standard.length), vendor);
check('codes within 100-599', codes.filter((code) => code < 100 || code > 599), []);
check(
  'class matches first digit',
  httpStatuses.filter((entry) => Math.floor(entry.code / 100) !== Number(String(entry.code)[0])).map((entry) => entry.code),
  []
);

console.log('text completeness');
const missingText: string[] = [];
for (const entry of httpStatuses) {
  for (const field of ['name', 'summary'] as const) {
    if (!entry[field].en.trim() || !entry[field].zh.trim()) missingText.push(`${entry.code}.${field}`);
  }
  if (entry.hint && (!entry.hint.en.trim() || !entry.hint.zh.trim())) missingText.push(`${entry.code}.hint`);
  if (entry.summary.en.includes('TODO') || entry.summary.zh.includes('TODO')) missingText.push(`${entry.code}.summary.todo`);
}
check('every entry has both locales', missingText, []);

const errorCodesWithoutHint = httpStatuses
  .filter((entry) => entry.code >= 400 && !entry.hint)
  .map((entry) => entry.code);
check('every 4xx/5xx carries a hint', errorCodesWithoutHint, []);

console.log('vendor extensions');
const vendors = httpStatuses.filter((entry) => entry.vendor).map((entry) => `${entry.code}:${entry.vendor}`);
check('vendor codes tagged', vendors, [
  '444:nginx', '499:nginx',
  '520:Cloudflare', '521:Cloudflare', '522:Cloudflare', '523:Cloudflare',
  '524:Cloudflare', '525:Cloudflare', '526:Cloudflare', '527:Cloudflare'
]);

console.log('names of well known codes');
const known: Record<number, string> = {
  100: 'Continue',
  101: 'Switching Protocols',
  200: 'OK',
  201: 'Created',
  204: 'No Content',
  206: 'Partial Content',
  301: 'Moved Permanently',
  302: 'Found',
  303: 'See Other',
  304: 'Not Modified',
  307: 'Temporary Redirect',
  308: 'Permanent Redirect',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  410: 'Gone',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  418: "I'm a teapot",
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  451: 'Unavailable For Legal Reasons',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
  511: 'Network Authentication Required'
};
const nameMismatch = Object.entries(known)
  .map(([code, name]) => {
    const entry = httpStatuses.find((item) => item.code === Number(code));
    return entry && entry.name.en === name ? null : `${code}: 期望 ${name}，实际 ${entry?.name.en ?? '缺失'}`;
  })
  .filter(Boolean);
check('names match the RFC wording', nameMismatch, []);

console.log('lookup helpers');
check('class 4 contains 404', statusesOfClass(4).some((entry) => entry.code === 404), true);
check('class 5 contains 503', statusesOfClass(5).some((entry) => entry.code === 503), true);
check('class 1 has only 1xx', statusesOfClass(1).every((entry) => entry.code < 200), true);
check('count matches filter', statusCount(3), statusesOfClass(3).length);
const klass: HttpStatusClass = 2;
check('narrowed class works', statusCount(klass) > 0, true);

console.log(failures === 0 ? '\nAll HTTP status checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
