import {
  CONTENT_MAX,
  DELETE_WINDOW_HOURS,
  DELETE_WINDOW_MS,
  canDeleteOwnComment,
  DAILY_COMMENT_LIMIT,
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  avatarFor,
  clearCookie,
  codePoints,
  decodeTokenPayload,
  encodeTokenPayload,
  normalisePage,
  pageInfo,
  parseCookies,
  serializeCookie,
  toPublicComment,
  utcDay,
  validateContent,
  validateToolKey,
  CLIENT_IP_MAX_LENGTH,
  clientIpFrom,
  originAllowedFor,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_MAX_AGE,
  GITHUB_AUTHORIZE_URL,
  GITHUB_SCOPE,
  buildAuthorizeUrl,
  challengeFor,
  clearOAuthStateCookie,
  decodeOAuthState,
  encodeOAuthState,
  oauthStateCookie,
  randomToken,
  safeNext
} from '../server/lib/rules.ts';
import {
  CITY_NAMES,
  cityKey,
  joinPlace,
  localeFromAcceptLanguage,
  localiseCity,
  localiseCountry,
  localisePlace,
  resolvePlaceLocale
} from '../server/lib/places.ts';
import { isCredentialError, isGithubStub, githubConfigured, readTokenPayload, stubProfile } from '../server/lib/github.ts';
import { REDACTED, buildLogRecord, createLogger, describeError, isSensitiveKey, maskIp, redactFields, snippet } from '../server/lib/logger.ts';

/**
 * Guards the comment API's pure rules.
 *
 * The D1 queries are exercised against a real local Worker (see server/README.md),
 * so this file covers what can be checked without them: the input limits, pagination
 * clamping, the avatar derivation, cookie/token round trips and the OAuth helpers.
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

section('limits');
check('content ceiling', CONTENT_MAX, 140);
check('daily comment limit', DAILY_COMMENT_LIMIT, 10);
check('page size default', PAGE_SIZE_DEFAULT, 10);
check('page size ceiling', PAGE_SIZE_MAX, 50);

section('content');
check('a normal sentence', validateContent('这个工具很好用'), { ok: true, value: '这个工具很好用' });
check('surrounding whitespace is trimmed', validateContent('  hi  '), { ok: true, value: 'hi' });
check('empty is rejected', validateContent('   '), { ok: false, code: 'content-empty' });
check('140 characters pass', validateContent('好'.repeat(140)).ok, true);
check('141 characters fail', validateContent('好'.repeat(141)), { ok: false, code: 'content-too-long' });
check('an emoji counts as one character', codePoints('😀').length, 1);
check('140 emoji pass', validateContent('😀'.repeat(140)).ok, true);
check('non-string input is rejected', validateContent(undefined), { ok: false, code: 'content-empty' });

section('tool key');
check('a slug', validateToolKey('json-diff'), { ok: true, value: 'json-diff' });
check('uppercase is folded', validateToolKey('JSON-Diff'), { ok: true, value: 'json-diff' });
check('spaces are trimmed', validateToolKey('  json-diff '), { ok: true, value: 'json-diff' });
check('empty is rejected', validateToolKey(''), { ok: false, code: 'tool-invalid' });
check('a path is rejected', validateToolKey('a/b'), { ok: false, code: 'tool-invalid' });
check('traversal is rejected', validateToolKey('../etc'), { ok: false, code: 'tool-invalid' });
check('underscores are rejected', validateToolKey('a_b'), { ok: false, code: 'tool-invalid' });
check('a leading dash is rejected', validateToolKey('-a'), { ok: false, code: 'tool-invalid' });
check('sixty four characters pass', validateToolKey('a'.repeat(64)).ok, true);
check('sixty five characters fail', validateToolKey('a'.repeat(65)), { ok: false, code: 'tool-invalid' });

section('pagination');
check('defaults', normalisePage(undefined, undefined), { page: 1, pageSize: PAGE_SIZE_DEFAULT, offset: 0 });
check('page two offsets by one page', normalisePage(2, 10), { page: 2, pageSize: 10, offset: 10 });
check('page zero clamps to one', normalisePage(0, 10).page, 1);
check('a negative page clamps to one', normalisePage(-5, 10).page, 1);
check('an oversized page size clamps', normalisePage(1, 9999).pageSize, PAGE_SIZE_MAX);
check('a zero page size falls back to the default', normalisePage(1, 0).pageSize, PAGE_SIZE_DEFAULT);
check('nonsense falls back', normalisePage('abc', 'xyz'), { page: 1, pageSize: PAGE_SIZE_DEFAULT, offset: 0 });
check('page info totals', pageInfo(45, normalisePage(2, 20)), {
  page: 2,
  pageSize: 20,
  offset: 20,
  total: 45,
  pages: 3,
  hasPrev: true,
  hasNext: true
});
check('the last page has no next', pageInfo(45, normalisePage(3, 20)).hasNext, false);
check('the first page has no prev', pageInfo(45, normalisePage(1, 20)).hasPrev, false);
check('an empty set still reports one page', pageInfo(0, normalisePage(1, 20)).pages, 1);
check('a negative total is floored', pageInfo(-3, normalisePage(1, 20)).total, 0);
check('a fractional total is floored', pageInfo(9.7, normalisePage(1, 20)).total, 9);

section('avatars');
check('chinese takes the first character', avatarFor('张三丰').initial, '张');
check('latin is upper cased', avatarFor('toolstack').initial, 't'.toUpperCase());
check('an already upper case letter stays', avatarFor('TOOLSTACK').initial, 'T');
check('digits are kept', avatarFor('123abc').initial, '1');
// 头像形状多了 url 字段（GitHub 头像；没登录或对方没头像时为 null）
check('empty input falls back', avatarFor('   '), { initial: '?', hue: 210, url: null });
check(
  'a github avatar url is carried through',
  avatarFor('octocat', 'https://avatars.githubusercontent.com/u/1?v=4').url,
  'https://avatars.githubusercontent.com/u/1?v=4'
);
check('the hue is in range', avatarFor('toolstack').hue >= 0 && avatarFor('toolstack').hue < 360, true);
check('the hue is stable', avatarFor('toolstack').hue, avatarFor('toolstack').hue);
check('different names usually differ', avatarFor('alice').hue !== avatarFor('bob').hue, true);
check('case does not change the hue', avatarFor('TOOLSTACK').hue, avatarFor('toolstack').hue);
check('an emoji name does not crash', typeof avatarFor('😀ok').initial, 'string');

section('dates');
check('utc day format', /^\d{4}-\d{2}-\d{2}$/.test(utcDay()), true);
check('utc day is derived from the given date', utcDay(new Date('2026-09-29T23:59:59Z')), '2026-09-29');

section('session token payload');
const payload = { uid: 42, iat: 1_700_000_000 };
check('round trip', decodeTokenPayload(encodeTokenPayload(payload)), payload);
check('a tampered payload fails to parse', decodeTokenPayload('not-base64!!'), null);
check('a json array is rejected', decodeTokenPayload(btoa('[1,2]')), null);
check('a missing uid is rejected', decodeTokenPayload(btoa('{"iat":1}')), null);
check('a non-numeric uid is rejected', decodeTokenPayload(btoa('{"uid":"a","iat":1}')), null);
check('a zero uid is rejected', decodeTokenPayload(btoa('{"uid":0,"iat":1}')), null);
check('a fractional uid is floored', decodeTokenPayload(btoa('{"uid":2.9,"iat":1}'))?.uid, 2);
check('unicode survives the round trip', decodeTokenPayload(encodeTokenPayload({ uid: 1, iat: 1 })), { uid: 1, iat: 1 });

section('cookies');
const cookie = serializeCookie('toolstack_session', 'abc.def', { maxAge: 34560000 });
check('the cookie carries the name and value', cookie.startsWith('toolstack_session=abc.def'), true);
check('the cookie is scoped to the site', cookie.includes('Path=/'), true);
check('the cookie is http only', cookie.includes('HttpOnly'), true);
check('the cookie is secure', cookie.includes('Secure'), true);
check('the cookie is same site lax', cookie.includes('SameSite=Lax'), true);
check('the cookie carries the max age', cookie.includes('Max-Age=34560000'), true);
check('clearing sets a zero max age', clearCookie('toolstack_session').includes('Max-Age=0'), true);
// 清 cookie 的 Path 必须与下发时一致：浏览器按 (name, domain, path) 三元组区分，
// 用 Path=/ 去清一个 Path=/api/client 的 cookie 是清不掉的（会留下一条同名空 cookie）。
check(
  'clearing honours an explicit path',
  clearCookie('toolstack_session', '/api/client'),
  'toolstack_session=; Path=/api/client; Max-Age=0; HttpOnly; Secure; SameSite=Lax'
);
check('clearing without a path still defaults to /', clearCookie('toolstack_session'), 'toolstack_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax');
check('parsing an empty header', parseCookies(null), {});
check('parsing a single cookie', parseCookies('a=1'), { a: '1' });
check('parsing several cookies', parseCookies('a=1; b=2'), { a: '1', b: '2' });
check('the last duplicate wins', parseCookies('a=1; a=2'), { a: '2' });
check('a cookie without a value parses', parseCookies('a='), { a: '' });
check('an entry without an equals sign is skipped', parseCookies('junk; a=1'), { a: '1' });
check('values with dots survive', parseCookies('toolstack_session=abc.def'), { toolstack_session: 'abc.def' });

section('github oauth');
// 授权 URL：整条字符串比较（前缀断言不算验证）
check(
  'the authorize url',
  buildAuthorizeUrl({
    clientId: 'Iv1abcdef',
    redirectUri: 'https://example.com/api/client/auth/github/callback',
    state: 'STATE123',
    challenge: 'CHALLENGE123'
  }),
  `${GITHUB_AUTHORIZE_URL}?client_id=Iv1abcdef&redirect_uri=https%3A%2F%2Fexample.com%2Fapi%2Fclient%2Fauth%2Fgithub%2Fcallback&scope=read%3Auser+user%3Aemail&state=STATE123&code_challenge=CHALLENGE123&code_challenge_method=S256`
);
// 读公开资料 + 已验证邮箱：邮箱只落库用于识别与运维联系，不对外展示；不要任何写权限
check('the scope reads profile and email', GITHUB_SCOPE, 'read:user user:email');
check(
  'the email scope is requested',
  buildAuthorizeUrl({ clientId: 'a', redirectUri: 'https://x/y', state: 's', challenge: 'c' }).includes('user%3Aemail'),
  true
);

// PKCE 用 RFC 7636 附录 B 的官方测试向量，不自己编
check(
  'the pkce challenge matches the rfc 7636 vector',
  await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
  'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
);

// state / verifier 是 32 字节随机串的 base64url：长度 43，且每次都不同
const tokenA = randomToken();
const tokenB = randomToken();
check('random tokens are 43 chars', tokenA.length, 43);
check('random tokens are url safe', /^[A-Za-z0-9_-]+$/.test(tokenA), true);
check('two random tokens differ', tokenA === tokenB, false);

// 状态 cookie：编解码往返，并且 next 在解码时还会再过滤一遍
const stateValue = { state: 'st', verifier: 'vf', next: '/zh/json-diff' };
check('state round trip', decodeOAuthState(encodeOAuthState(stateValue)), stateValue);
check(
  'an offsite next is neutralised on decode',
  decodeOAuthState(encodeOAuthState({ ...stateValue, next: 'https://evil.com' }))?.next,
  '/'
);
check('garbage decodes to null', decodeOAuthState('not-base64-json'), null);
check('an empty value decodes to null', decodeOAuthState(undefined), null);
check('a payload without state decodes to null', decodeOAuthState(btoa('{"verifier":"v"}').replace(/=+$/, '')), null);
check('the state cookie name', OAUTH_STATE_COOKIE, 'toolstack_oauth');
check('the state cookie is short lived', OAUTH_STATE_MAX_AGE, 600);
check(
  'the state cookie is http only and lax',
  /HttpOnly/i.test(oauthStateCookie('x')) && /SameSite=Lax/i.test(oauthStateCookie('x')),
  true
);
check('clearing the state cookie expires it', /Max-Age=0/.test(clearOAuthStateCookie()), true);

// 开放重定向防线：只放行站内绝对路径
check('a normal path is kept', safeNext('/zh/json-diff'), '/zh/json-diff');
check('a path with query is kept', safeNext('/zh/json-diff?page=2'), '/zh/json-diff?page=2');
check('a protocol relative url is refused', safeNext('//evil.com'), '/');
check('an absolute url is refused', safeNext('https://evil.com'), '/');
check('a backslash trick is refused', safeNext('/\\evil.com'), '/');
check('a newline is refused', safeNext('/a\nb'), '/');
check('an empty next falls back to the root', safeNext(''), '/');
check('a non-string next falls back', safeNext(null), '/');
check('a relative path without a slash falls back', safeNext('zh/json-diff'), '/');

// 桩模式：本地与 CI 不请求 github.com，身份由 code 稳定推导
check('stub is off by default', isGithubStub({}), false);
check('stub is off for an explicit zero', isGithubStub({ GITHUB_STUB: '0' }), false);
check('stub is on for 1', isGithubStub({ GITHUB_STUB: '1' }), true);
const stubA = stubProfile('stub-abc');
check('the stub profile is stable', stubProfile('stub-abc'), stubA);
check('the stub profile differs per code', stubProfile('stub-xyz').id === stubA.id, false);
check('the stub login is a safe slug', /^stub-[0-9a-f]{6}$/.test(stubA.login), true);
check('the stub has no avatar so the initials fallback is exercised', stubA.avatarUrl, null);
check('configured without credentials is false', githubConfigured({}), false);
check('configured with only a client id is false', githubConfigured({ GITHUB_CLIENT_ID: 'x' }), false);
check('configured with both is true', githubConfigured({ GITHUB_CLIENT_ID: 'x', GITHUB_CLIENT_SECRET: 'y' }), true);
check('the stub needs no credentials', githubConfigured({ GITHUB_STUB: '1' }), true);

// token 端点正文的四种真实形状：GitHub 用 HTTP 200 + error 字段表示失败，只看状态码会误判
check('a token payload yields the token', readTokenPayload({ access_token: 'gho_x', token_type: 'bearer' }), { ok: true, token: 'gho_x' });
check('a bad code is reported as an error', readTokenPayload({ error: 'bad_verification_code' }), { ok: false, error: 'bad_verification_code' });
check(
  'wrong client credentials are reported as an error',
  readTokenPayload({ error: 'incorrect_client_credentials' }),
  { ok: false, error: 'incorrect_client_credentials' }
);
check('an empty body is an error', readTokenPayload({}), { ok: false, error: 'unknown' });
check('null is an error', readTokenPayload(null), { ok: false, error: 'unknown' });
check('an empty token string is an error', readTokenPayload({ access_token: '' }), { ok: false, error: 'unknown' });

// 「我们配错了」与「用户侧问题」必须分开：文案不同，回跳参数也不同
check('wrong credentials are a server-side error', isCredentialError('incorrect_client_credentials'), true);
check('a redirect_uri mismatch is a server-side error', isCredentialError('redirect_uri_mismatch'), true);
check('an unsupported grant type is a server-side error', isCredentialError('unsupported_grant_type'), true);
check('a 4xx from the endpoint is a server-side error', isCredentialError('http-401'), true);
check('an expired/used code is the user\'s problem', isCredentialError('bad_verification_code'), false);
check('a 5xx is not treated as a configuration error', isCredentialError('http-503'), false);
check('an unknown error is not treated as a configuration error', isCredentialError('unknown'), false);

section('delete window');
// 纯判定：只能删自己的、且不超 24 小时。边界值两侧都要测
const now = Date.parse('2026-09-29T12:00:00.000Z');
const mine = (hoursAgo: number) => ({ user_id: 7, created_at: new Date(now - hoursAgo * 3600_000).toISOString() });
check('the window is 24 hours', DELETE_WINDOW_HOURS, 24);
check('the window in milliseconds', DELETE_WINDOW_MS, 86400000);
check('just posted can be deleted', canDeleteOwnComment(mine(0), 7, now), true);
check('23 hours ago can still be deleted', canDeleteOwnComment(mine(23), 7, now), true);
check('23h59m is still inside', canDeleteOwnComment(mine(23.99), 7, now), true);
check('exactly 24 hours is still inside (inclusive)', canDeleteOwnComment(mine(24), 7, now), true);
check('one minute past is refused', canDeleteOwnComment({ user_id: 7, created_at: new Date(now - DELETE_WINDOW_MS - 60_000).toISOString() }, 7, now), false);
check('someone else never can', canDeleteOwnComment(mine(0), 8, now), false);
check('an anonymous visitor never can', canDeleteOwnComment(mine(0), null, now), false);
check('a clock skew into the future is treated as just posted', canDeleteOwnComment({ user_id: 7, created_at: new Date(now + 3600_000).toISOString() }, 7, now), true);
check('an unparsable timestamp refuses', canDeleteOwnComment({ user_id: 7, created_at: 'not-a-date' }, 7, now), false);

const baseRow = {
  id: 5, parent_id: null, user_id: 7, username: 'toolstack', content: 'hi',
  country: 'CN', city: 'Beijing', created_at: new Date(now - 3600_000).toISOString(), status: 'approved'
};
check('the author sees the delete flag', toPublicComment(baseRow, 'en', 7, now).canDelete, true);
check('a visitor does not', toPublicComment(baseRow, 'en', 8, now).canDelete, false);
check('an anonymous visitor does not', toPublicComment(baseRow, 'en', null, now).canDelete, false);
check('an old comment cannot be deleted', toPublicComment({ ...baseRow, created_at: new Date(now - 25 * 3600_000).toISOString() }, 'en', 7, now).canDelete, false);

section('parent quote');
/*
 * 展示模型是扁平的：每条评论只带「自己 + 直接父内容」。父评论被删除（或还没通过审核）时
 * 只回 `{ deleted: true }` —— 不返回被删的作者与内容，这是硬要求：删除后回复处展示的
 * 父内容永远只能是「已删除」。
 */
const replyRow = (over: Partial<typeof baseRow & { parent_content: string; parent_status: string; parent_author: string }> = {}) => ({
  ...baseRow,
  id: 6,
  parent_id: 5,
  content: 'me too',
  parent_content: 'hi',
  parent_status: 'approved',
  parent_author: 'toolstack',
  ...over
});
check('a root comment has no parent quote', toPublicComment(baseRow, 'en', 7, now).parent, null);
check('a reply quotes its approved parent', toPublicComment(replyRow(), 'en', 7, now).parent, { author: 'toolstack', content: 'hi' });
check('a reply to a deleted parent shows the tombstone', toPublicComment(replyRow({ parent_status: 'deleted' }), 'en', 7, now).parent, { deleted: true });
check('a reply to a pending parent shows the tombstone', toPublicComment(replyRow({ parent_status: 'pending' }), 'en', 7, now).parent, { deleted: true });
check('a reply to a rejected parent shows the tombstone', toPublicComment(replyRow({ parent_status: 'rejected' }), 'en', 7, now).parent, { deleted: true });
// 关键的一条：被删父评论的原文一个字符都不能出现在响应里
check(
  'the deleted parent content is not leaked',
  JSON.stringify(toPublicComment(replyRow({ parent_status: 'deleted', parent_content: 'SECRET' }), 'en', 7, now)),
  JSON.stringify(toPublicComment(replyRow({ parent_status: 'deleted', parent_content: 'OTHER' }), 'en', 7, now))
);
// 回复可以再被回复：孙子评论的父就是那条回复本身，照样只展示它的直接父
check(
  'a reply to a reply quotes its own direct parent',
  (() => {
    const grandchild = { ...baseRow, id: 7, parent_id: 6, content: 'deep', parent_content: 'me too', parent_status: 'approved', parent_author: 'bob' };
    const item = toPublicComment(grandchild, 'en', 7, now);
    return [item.parentId, item.parent];
  })(),
  [6, { author: 'bob', content: 'me too' }]
);

section('presentation');
check('the location is localised by the model itself', (() => {
  return toPublicComment({
    id: 1, parent_id: null, status: 'approved',
      user_id: 1, username: 'a', content: 'x',
    country: 'JP', city: 'Tokyo', created_at: 'now'
  }, 'zh').location;
})(), '日本 · 东京');
check('the raw country code is still exposed', (() => {
  return toPublicComment({
    id: 1, parent_id: null, status: 'approved',
      user_id: 1, username: 'a', content: 'x',
    country: 'JP', city: 'Tokyo', created_at: 'now'
  }, 'zh').country;
})(), 'JP');

section('place names');
check('chinese country name', localiseCountry('CN', 'zh'), '中国');
check('chinese country name for the us', localiseCountry('US', 'zh'), '美国');
check('english country name', localiseCountry('CN', 'en'), 'China');
check('a lower case code still works', localiseCountry('cn', 'zh'), '中国');
// Intl.DisplayNames 对未分配的代码返回本地化的「未知地区」占位符（而不是原码）；
// 原码仍然在 PublicComment.country 里保留着，排查时不会丢信息
check('an unknown code falls back to the localised placeholder', localiseCountry('ZZ', 'zh'), '未知地区');
check('and in english too', localiseCountry('ZZ', 'en'), 'Unknown Region');
check('an empty code yields nothing', localiseCountry('', 'zh'), '');
check('a null code yields nothing', localiseCountry(null, 'zh'), '');
// 港澳台用表里的短名，而不是 Intl 的长正式名
check('hong kong uses the short name', localiseCountry('HK', 'zh'), '中国香港');
check('macao uses the short name', localiseCountry('MO', 'zh'), '中国澳门');
check('taiwan uses the short name', localiseCountry('TW', 'zh'), '中国台湾');
// 城国会出现国家与城市同名，只显示一次
check('a city state is not repeated', joinPlace('新加坡', '新加坡'), '新加坡');
check('a city state through localisePlace', localisePlace('SG', 'Singapore', 'zh').location, '新加坡');
check('a country and city that differ are both kept', joinPlace('中国', '北京'), '中国 · 北京');
check('chinese city name', localiseCity('Beijing', 'zh'), '北京');
check('singapore city in chinese', localiseCity('Singapore', 'zh'), '新加坡');
check('chinese city name for hangzhou', localiseCity('Hangzhou', 'zh'), '杭州');
check('city matching is case insensitive', localiseCity('bEiJiNg', 'zh'), '北京');
check('an apostrophe is normalised away', localiseCity("Xi'an", 'zh'), '西安');
check('english keeps the original spelling', localiseCity('Beijing', 'en'), 'Beijing');
check('an unknown city falls back to the original', localiseCity('Springfield', 'zh'), 'Springfield');
check('an empty city yields nothing', localiseCity('', 'zh'), '');
check('the whole place in chinese', localisePlace('CN', 'Beijing', 'zh'), { country: '中国', city: '北京', location: '中国 · 北京' });
check('the whole place in english', localisePlace('CN', 'Beijing', 'en'), { country: 'China', city: 'Beijing', location: 'China · Beijing' });
check('a country without a city', localisePlace('CN', null, 'zh').location, '中国');
check('nothing at all', localisePlace(null, null, 'zh').location, '');
check('the city key strips spaces', cityKey('New York'), 'newyork');
check('the city key strips apostrophes', cityKey("Xi'an"), 'xian');
check('the city key strips hyphens', cityKey('Ho-Chi-Minh'), 'hochiminh');
// 词典键必须已经是归一化形式，否则永远查不到 —— 这条是防呆
check('every dictionary key is already normalised', Object.keys(CITY_NAMES).every((key) => cityKey(key) === key), true);
check('the dictionary has a useful size', Object.keys(CITY_NAMES).length > 100, true);
check('every dictionary value is chinese', Object.values(CITY_NAMES).every((value) => /[\u4e00-\u9fff]/.test(value)), true);
check('locale resolution accepts zh-cn', resolvePlaceLocale('zh-CN'), 'zh');
check('locale resolution accepts en-us', resolvePlaceLocale('en-US'), 'en');
check('locale resolution accepts a bare language', resolvePlaceLocale('zh'), 'zh');
check('locale resolution rejects nonsense', resolvePlaceLocale('fr'), 'en');
check('locale resolution handles a missing value', resolvePlaceLocale(null), 'en');
check('accept-language picks the first preference', localeFromAcceptLanguage('zh-CN,zh;q=0.9,en;q=0.8'), 'zh');
check('accept-language with english first', localeFromAcceptLanguage('en-US,en;q=0.9'), 'en');
check('a missing accept-language falls back', localeFromAcceptLanguage(null), 'en');
check('join with both parts', joinPlace('CN', 'Beijing'), 'CN · Beijing');
check('join with only a country', joinPlace('CN', ''), 'CN');
check('join with only a city', joinPlace('', 'Beijing'), 'Beijing');
check('join with nothing', joinPlace('', ''), '');
check('join drops blank parts', joinPlace('  ', 'Beijing'), 'Beijing');
check(
  'a public comment exposes the author and avatar',
  (() => {
    const item = toPublicComment({
      id: 7,
      parent_id: null,
      status: 'approved',
      user_id: 1,
      username: 'toolstack',
      content: 'hi',
      country: 'CN',
      city: 'Beijing',
      created_at: '2026-09-29T00:00:00.000Z'
    });
    return [item.id, item.author, item.avatar.initial, item.content, item.location, item.parent];
  })(),
  // 默认 locale 是 en，所以国家被本地化成 China（原始码在 country 字段里）
  [7, 'toolstack', 'T', 'hi', 'China · Beijing', null]
);
// 展示是扁平的：回复不会嵌在父节点里，公开形状里没有 replies 字段
check(
  'the public shape has no replies field',
  'replies' in toPublicComment(replyRow(), 'en', 7, now),
  false
);
check('the parent id is still exposed for the client', toPublicComment(replyRow(), 'en', 7, now).parentId, 5);
// IP 是需求明确要求「不通过接口返回」的字段
check(
  'the public shape has no ip field',
  'ip' in
    toPublicComment({
      id: 1,
      parent_id: null,
      user_id: 1,
      status: 'approved',
      username: 'a',
      content: 'x',
      country: 'CN',
      city: 'Beijing',
      created_at: 'now'
    }),
  false
);

section('logging');
// 日志是排查线上问题的唯一线索，字段名/裁剪/脱敏错了会让日志变成噪音
const record = buildLogRecord('info', '请求完成', 'request.done', { method: 'GET', status: 200, empty: undefined });
check('the record keeps level, event and code', [record.level, record.event, record.code], ['info', '请求完成', 'request.done']);
check('fields are merged in', [record.method, record.status], ['GET', 200]);
check('undefined fields are dropped', 'empty' in record, false);
check('a long string is truncated', String(buildLogRecord('info', 'x', 'y', { value: 'a'.repeat(500) }).value).length <= 201, true);
check('a long string keeps a marker', String(buildLogRecord('info', 'x', 'y', { value: 'a'.repeat(500) }).value).endsWith('…'), true);
check('a short string is untouched', buildLogRecord('info', 'x', 'y', { value: 'short' }).value, 'short');
check('numbers pass through', buildLogRecord('info', 'x', 'y', { n: 3.14159 }).n, 3.14159);

check('ipv4 is masked on the last octet', maskIp('203.0.113.42'), '203.0.113.x');
check('another ipv4', maskIp('1.2.3.4'), '1.2.3.x');
check('a password field is redacted', buildLogRecord('info', 'x', 'y', { password: 'hunter2' }).password, REDACTED);
check('a password hash field is redacted', buildLogRecord('info', 'x', 'y', { passwordHash: 'abc' }).passwordHash, REDACTED);
check('a snake case secret is redacted', buildLogRecord('info', 'x', 'y', { api_secret: 'abc' }).api_secret, REDACTED);
check('a token is redacted', buildLogRecord('info', 'x', 'y', { sessionToken: 'abc' }).sessionToken, REDACTED);
check('a cookie is redacted', buildLogRecord('info', 'x', 'y', { cookie: 'a=b' }).cookie, REDACTED);
check('authorization is redacted', buildLogRecord('info', 'x', 'y', { authorization: 'Bearer x' }).authorization, REDACTED);
check('a normal field is left alone', buildLogRecord('info', 'x', 'y', { username: '张三' }).username, '张三');
check('the field name check is case insensitive', isSensitiveKey('PASSWORD'), true);
check('hyphens and underscores are normalised', isSensitiveKey('api-secret'), true);
check('a field merely containing a pattern matches', isSensitiveKey('userPasswordHash'), true);
check('an unrelated name does not match', isSensitiveKey('tool'), false);
check('the redaction keeps the key so the shape is stable', Object.keys(redactFields({ password: 'x' })), ['password']);
check('redactFields does not mutate the input', (() => { const input = { password: 'x' }; redactFields(input); return input.password; })(), 'x');

check('ipv6 keeps three groups', maskIp('2001:db8:1234:5678:9abc::1'), '2001:db8:1234::x');
check('a missing ip is unknown', maskIp(null), 'unknown');
check('an empty ip is unknown', maskIp(''), 'unknown');
check('a malformed ip is unknown', maskIp('not-an-ip'), 'unknown');

check('a short snippet is unchanged', snippet('你好'), '你好');
check('a long snippet is cut', snippet('好'.repeat(60)).length, 41);
check('the snippet keeps a marker', snippet('好'.repeat(60)).endsWith('…'), true);

const described = describeError(new Error('炸了'));
check('an error keeps its name', described.errorName, 'Error');
check('an error keeps its message', described.errorMessage, '炸了');
check('an error keeps a stack', typeof described.stack, 'string');
check('a non-error is described too', describeError('字符串错误').errorMessage, '字符串错误');
check('the stack is capped', String(describeError(new Error('x')).stack).length <= 600, true);

// 子日志器要能叠加上下文，否则每条业务日志都得手写 requestId
const captured: string[] = [];
const spy = createLogger({ requestId: 'r-1' });
const child = spy.child({ tool: 'json-diff' });
check('a child logger exists', typeof child.info, 'function');
void captured;

/* --------------------------------------------------------- 客户端身份与来源 */

section('client identity and origin');
// IP 只认 Cloudflare 注入的头；XFF 那类头客户端能自己塞，用来伪造限流身份，一律不看
check('a plain ipv4 passes through', clientIpFrom('106.120.6.83'), '106.120.6.83');
check('an ipv6 passes through', clientIpFrom('2001:db8::1'), '2001:db8::1');
check('an ipv4-mapped ipv6 passes through', clientIpFrom('::ffff:106.120.6.83'), '::ffff:106.120.6.83');
check('surrounding whitespace is trimmed', clientIpFrom(' 106.120.6.83 '), '106.120.6.83');
check('missing is null', clientIpFrom(null), null);
check('undefined is null', clientIpFrom(undefined), null);
check('empty is null', clientIpFrom(''), null);
check('whitespace only is null', clientIpFrom('   '), null);
// 畸形值必须归零到 null（调用方会把它并进 ip:unknown 桶），否则一个怪头就能凭空造出新额度桶
check('a comma-separated chain is refused', clientIpFrom('1.2.3.4, 5.6.7.8'), null);
check('letters outside hex are refused', clientIpFrom('evil.example.com'), null);
check('a header-injection attempt is refused', clientIpFrom('1.2.3.4\r\nx: y'), null);
check('an over-long value is refused', clientIpFrom('1'.repeat(CLIENT_IP_MAX_LENGTH + 1)), null);
check('the length cap is the ipv6 maximum', CLIENT_IP_MAX_LENGTH, 45);

const site = 'https://example.com,https://www.example.com';
check('the site origin is allowed', originAllowedFor('https://example.com', site), true);
check('the second listed origin is allowed', originAllowedFor('https://www.example.com', site), true);
check('a foreign origin is refused', originAllowedFor('https://evil.com', site), false);
// 没有 Origin 的同源 fetch 不能因此被拒
check('an absent origin is allowed', originAllowedFor(null, site), true);
check('an empty allow-list allows everything', originAllowedFor('https://evil.com', ''), true);
console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
