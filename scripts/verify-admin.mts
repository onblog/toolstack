/**
 * 后台管理的纯规则断言（`server/lib/admin-rules.ts` + `server/lib/auth.ts` 的令牌部分）。
 *
 * 后台是全站权限最高的入口（能看 IP、能删评论），所以这里断言的重点不是「功能能跑」，
 * 而是几条**安全不变量**：
 *
 * 1. 登录失败计数按 15 分钟窗口派生，且窗口边界是确定的（放行/锁定的分界不能偏一格）；
 * 2. 凭据比对是常数时间的，并且「用户名错」与「口令错」返回同一种结果（不给试探反馈）；
 * 3. LIKE 通配符必须被转义 —— 不转义时 `q=%` 等于给了后台一个全表扫描入口；
 * 4. 前台令牌与后台令牌**互不相认**（判别字段不同），且后台令牌在服务端判过期
 *    （cookie 的 Max-Age 只是浏览器提示，不是安全边界）；
 * 5. 凭据存储（2026-10-24）：账号口令从 wrangler secret 搬进 D1，页面上可改。
 *    所以这里断言口令**只以 PBKDF2 派生值存在**、校验对坏数据不抛错、并且两条
 *    边界（用户名形状、新口令长度）挡住明显不该接受的输入；后台 cookie 仍是 host-only
 *    （Set-Cookie 里绝不能出现 `Domain=`）。
 *
 * 数据库查询与 HTTP 行为在 `scripts/smoke-api.mjs` 里对着真实 Worker 验，这里只覆盖
 * 不需要 D1 的部分。
 */

import {
  ADMIN_COOKIE,
  ADMIN_COOKIE_PATH,
  DEFAULT_ADMIN_PASSWORD,
  DEFAULT_ADMIN_USERNAME,
  hashAdminPassword,
  normaliseAdminUsername,
  validateAdminPassword,
  verifyAdminPassword,
  ADMIN_LOGIN_MAX_FAILS,
  ADMIN_LOGIN_WINDOW_MS,
  ADMIN_QUEUE_DEFAULT,
  ADMIN_QUEUE_STATUSES,
  ADMIN_SEARCH_MAX,
  ADMIN_SESSION_MAX_AGE,
  LEGACY_ADMIN_COOKIE_PATH,
  adminAttemptsLeft,
  adminLoginWindow,
  constantTimeEqual,
  isAdminSessionCurrent,
  nextCredentialTimestamp,
  escapeLike,
  normaliseQueueStatus,
  normaliseSearch,
  normaliseToolFilter,
  readAdminCredentials,
  recentWindowStartIso,
  secondsUntilNextAdminWindow,
  toAdminComment,
  utcDayStartIso,
  type AdminCommentRow
} from '../server/lib/admin-rules.ts';
import {
  ADMIN_TOKEN_KIND,
  adminCookie,
  clearAdminCookie,
  clearLegacyAdminCookie,
  clearSessionCookies,
  sessionCookie,
  sessionCookieHeaders,
  signAdminToken,
  signToken,
  verifyAdminToken,
  verifyToken
} from '../server/lib/auth.ts';
import {
  CLIENT_COOKIE_PATH,
  SESSION_COOKIE,
  parseCookies
} from '../server/lib/rules.ts';

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n         expected ${e}\n         actual   ${a}`);
  }
};

/* -------------------------------------------------------------------------- */
/* 登录失败窗口                                                                */
/* -------------------------------------------------------------------------- */

// 2026-10-10T14:37:00Z → 桶起点 14:30。手算：14:37 落在 [14:30, 14:45) 内。
const T = (iso: string) => Date.parse(iso);

check('the window is 15 minutes', ADMIN_LOGIN_WINDOW_MS, 15 * 60 * 1000);
check('the failure cap is five', ADMIN_LOGIN_MAX_FAILS, 5);

check('a mid-window instant buckets to the quarter hour', adminLoginWindow(T('2026-10-10T14:37:00Z')), '2026-10-10T14:30');
check('the bucket start is inclusive', adminLoginWindow(T('2026-10-10T14:30:00Z')), '2026-10-10T14:30');
// 14:44:59.999 仍在同一桶（毫秒不能把它推走）；14:45:00.000 才换桶
check('the last millisecond stays in the bucket', adminLoginWindow(T('2026-10-10T14:44:59.999Z')), '2026-10-10T14:30');
check('the next quarter starts a new bucket', adminLoginWindow(T('2026-10-10T14:45:00.000Z')), '2026-10-10T14:45');
check('a midnight instant uses the day boundary', adminLoginWindow(T('2026-10-10T00:00:00Z')), '2026-10-10T00:00');
check('the format sorts as a string', adminLoginWindow(T('2026-10-10T14:30:00Z')) < adminLoginWindow(T('2026-10-10T15:00:00Z')), true);

// 秒数必须落在 1..900：0 会让 `Retry-After: 0` 变成「立刻重试」，超界说明算错了桶
check('seconds until the next window at the bucket start', secondsUntilNextAdminWindow(T('2026-10-10T14:30:00Z')), 900);
check('seconds until the next window one minute in', secondsUntilNextAdminWindow(T('2026-10-10T14:31:00Z')), 840);
check('seconds are never zero', secondsUntilNextAdminWindow(T('2026-10-10T14:44:59.999Z')) > 0, true);

check('five failures leave nothing', adminAttemptsLeft(5), 0);
check('four failures leave one', adminAttemptsLeft(4), 1);
check('no failures leave five', adminAttemptsLeft(0), 5);
check('a negative count is treated as none', adminAttemptsLeft(-3), 5);
check('an absurd count still leaves nothing', adminAttemptsLeft(99), 0);

/* -------------------------------------------------------------------------- */
/* 凭据比对                                                                    */
/* -------------------------------------------------------------------------- */

check('equal strings match', await constantTimeEqual('hunter2', 'hunter2'), true);
check('different strings do not', await constantTimeEqual('hunter2', 'hunter3'), false);
check('a prefix does not match', await constantTimeEqual('hunter', 'hunter2'), false);
check('empty strings match each other', await constantTimeEqual('', ''), true);
check('empty does not match a non-empty string', await constantTimeEqual('', 'a'), false);
// 非 ASCII 与长短差异都要走同一条路径（实现先做 SHA-256，长度不参与分支）
check('multi-byte characters compare by bytes', await constantTimeEqual('口令一', '口令一'), true);
check('a changed multi-byte character is caught', await constantTimeEqual('口令一', '口令二'), false);
check('a very long mismatch is caught', await constantTimeEqual('a'.repeat(1000), `${'a'.repeat(999)}b`), false);

check('missing fields become empty strings', readAdminCredentials({}), { username: '', password: '' });
check('non-string fields are ignored', readAdminCredentials({ username: 42, password: null }), { username: '', password: '' });
check('a long username is truncated', readAdminCredentials({ username: 'u'.repeat(300) }).username.length, 128);
check('a long password is truncated', readAdminCredentials({ password: 'p'.repeat(1000) }).password.length, 512);

/* -------------------------------------------------------------------------- */
/* 队列过滤                                                                    */
/* -------------------------------------------------------------------------- */

// 没有 'deleted' 档：删除是物理删除，库里不存在已删除的评论
check('the queue statuses are fixed', [...ADMIN_QUEUE_STATUSES], ['pending', 'rejected', 'approved', 'all']);
check('the retired deleted queue falls back', normaliseQueueStatus('deleted'), 'all');
check('the default queue shows every comment', ADMIN_QUEUE_DEFAULT, 'all');
check('a known status is kept', normaliseQueueStatus('rejected'), 'rejected');
check('the status is case insensitive', normaliseQueueStatus('APPROVED'), 'approved');
check('surrounding spaces are ignored', normaliseQueueStatus('  all  '), 'all');
check('an unknown status falls back', normaliseQueueStatus('nonsense'), 'all');
check('a missing status falls back', normaliseQueueStatus(null), 'all');
check('a non-string status falls back', normaliseQueueStatus(7), 'all');

check('a normal tool slug is kept', normaliseToolFilter('json-diff'), 'json-diff');
check('the tool slug is lowercased', normaliseToolFilter('JSON-Diff'), 'json-diff');
check('an empty tool means all pages', normaliseToolFilter(''), '');
check('a path-like tool filter is dropped', normaliseToolFilter('../etc'), '');
check('a tool filter with spaces is dropped', normaliseToolFilter('a b'), '');
check('a non-string tool filter is dropped', normaliseToolFilter({}), '');

check('a search term is trimmed', normaliseSearch('  广告  '), '广告');
check('control characters are stripped', normaliseSearch('a\u0000b\u001fc'), 'abc');
check('a long search term is capped', normaliseSearch('x'.repeat(200)).length, ADMIN_SEARCH_MAX);
check('an empty search stays empty', normaliseSearch('   '), '');
check('a non-string search is empty', normaliseSearch(undefined), '');

// 转义：不转义时 `%` 会匹配全表、`_` 会匹配任意单字符
check('percent is escaped', escapeLike('%'), '\\%');
check('underscore is escaped', escapeLike('_'), '\\_');
check('backslash is escaped', escapeLike('\\'), '\\\\');
// 顺序陷阱：反斜杠必须**先**替换，否则 `\%` 会被处理成 `\\%`（转义符反被转义）
check('the backslash is escaped first', escapeLike('\\%'), '\\\\\\%');
check('a normal string is untouched', escapeLike('广告 100%'), '广告 100\\%');
check('the wildcards in a sentence are escaped', escapeLike('a_b%c'), 'a\\_b\\%c');

/* -------------------------------------------------------------------------- */
/* 后台形状                                                                    */
/* -------------------------------------------------------------------------- */

const row: AdminCommentRow = {
  id: 7,
  tool: 'json-diff',
  parent_id: 3,
  user_id: 11,
  username: 'octocat',
  avatar_url: null,
  content: '这条有问题',
  status: 'approved',
  ip: '203.0.113.9',
  country: 'CN',
  city: 'Beijing',
  created_at: '2026-10-10T14:37:00.000Z',
  parent_content: '父评论',
  parent_status: 'approved',
  parent_author: 'someone'
};

const shaped = toAdminComment(row);
check('the id survives', shaped.id, 7);
check('the tool slug is carried for the cross-page queue', shaped.tool, 'json-diff');
check('the raw status is exposed to the console', shaped.status, 'approved');
check('the ip is exposed to the console', shaped.ip, '203.0.113.9');
check('the location is localised for the chinese console', shaped.location, '中国 · 北京');
check('the raw country is still there', shaped.country, 'CN');
check('the parent quote is built from an approved parent', shaped.parent, { author: 'someone', content: '父评论' });
check('a pinyin-free identity is used for the avatar', shaped.avatar.initial, 'O');
check('the timestamp is passed through as iso', shaped.createdAt, '2026-10-10T14:37:00.000Z');

// 父评论不是 approved 时只给墓碑：与公开列表同一条规则，不回作者与内容
const tombstoned = toAdminComment({ ...row, parent_status: 'rejected' });
check('a non-approved parent becomes a tombstone', tombstoned.parent, { deleted: true });
check(
  'the tombstone does not leak the parent content',
  JSON.stringify(tombstoned.parent).includes('父评论'),
  false
);
check('a top level comment has no parent', toAdminComment({ ...row, parent_id: null }).parent, null);
check('a missing ip is null', toAdminComment({ ...row, ip: null }).ip, null);
// 6 个小时偏移：UTC 的北京 = +8，这里用的是 places.ts 的词典（北京 → 北京）
check('an unknown country degrades gracefully', typeof toAdminComment({ ...row, country: 'ZZ', city: null }).location, 'string');

/* -------------------------------------------------------------------------- */
/* 概览的时间窗口                                                              */
/* -------------------------------------------------------------------------- */

// 2026-10-10T14:37:00Z 的当天起点固定是 T00:00:00.000Z（与 utcDay 同一口径）
check('the day start is midnight utc', utcDayStartIso(T('2026-10-10T14:37:00Z')), '2026-10-10T00:00:00.000Z');
check('the day start ignores the clock', utcDayStartIso(T('2026-10-10T00:00:01Z')), '2026-10-10T00:00:00.000Z');
check('the day start crosses month ends', utcDayStartIso(T('2026-11-01T05:00:00Z')), '2026-11-01T00:00:00.000Z');
// 7 天前同一时刻（滚动窗口，不是「7 个自然日」）
check('the recent window is a rolling seven days', recentWindowStartIso(T('2026-10-10T14:37:00Z')), '2026-10-03T14:37:00.000Z');
check('the recent window can be resized', recentWindowStartIso(T('2026-10-10T14:37:00Z'), 1), '2026-10-09T14:37:00.000Z');

/* -------------------------------------------------------------------------- */
/* 令牌互不相认（安全不变量）                                                  */
/* -------------------------------------------------------------------------- */

const SECRET = 'verify-admin-secret';
const NOW = T('2026-10-10T14:37:00Z');

const userToken = await signToken({ uid: 42, iat: Math.floor(NOW / 1000) }, SECRET);
check('a user token verifies as a user token', (await verifyToken(userToken, SECRET))?.uid, 42);
// 前台令牌里没有 `k`，所以后台校验必须拒
check('a user token is not an admin token', await verifyAdminToken(userToken, SECRET, NOW), null);
check('a user token is not an admin token even with a different secret order', await verifyAdminToken(userToken, SECRET, NOW + 1000), null);

const ADMIN_VERSION = '2026-10-24T00:00:00.000Z';
const adminToken = await signAdminToken(SECRET, ADMIN_VERSION, NOW);
check('the admin token kind is admin', ADMIN_TOKEN_KIND, 'admin');
check('an admin token verifies', (await verifyAdminToken(adminToken, SECRET, NOW))?.k, 'admin');
// 后台令牌里没有 `uid`，所以前台校验必须拒
check('an admin token is not a user token', await verifyToken(adminToken, SECRET), null);

check('a token signed with another secret is refused', await verifyAdminToken(adminToken, 'other-secret', NOW), null);
check('a tampered token is refused', await verifyAdminToken(`x${adminToken}`, SECRET, NOW), null);
check('a truncated token is refused', await verifyAdminToken(adminToken.slice(0, -4), SECRET, NOW), null);
check('a token without a signature is refused', await verifyAdminToken('abc', SECRET, NOW), null);
check('a missing token is refused', await verifyAdminToken(undefined, SECRET, NOW), null);
check('an empty token is refused', await verifyAdminToken('', SECRET, NOW), null);

// 服务端判过期：cookie 的 Max-Age 只是浏览器提示，拿令牌自己设个长期 cookie 也得失效
const justBefore = NOW + ADMIN_SESSION_MAX_AGE * 1000 - 1000;
const justAfter = NOW + ADMIN_SESSION_MAX_AGE * 1000 + 1000;
check('a fresh admin token is accepted one second before expiry', (await verifyAdminToken(adminToken, SECRET, justBefore))?.k, 'admin');
check('an expired admin token is refused', await verifyAdminToken(adminToken, SECRET, justAfter), null);
// 超前的时间戳（伪造成未来签发的令牌）同样拒掉，否则能绕过过期判断
check('a token issued in the future is refused', await verifyAdminToken(await signAdminToken(SECRET, ADMIN_VERSION, NOW + 3600_000), SECRET, NOW), null);
check('a 30 second clock skew is tolerated', (await verifyAdminToken(await signAdminToken(SECRET, ADMIN_VERSION, NOW + 30_000), SECRET, NOW))?.k, 'admin');
check('the session window is twelve hours', ADMIN_SESSION_MAX_AGE, 12 * 60 * 60);

/*
 * 凭据版本：改密 / 改账号后旧令牌必须立即失效。
 *
 * 后台没有会话表可以删，这一条只能靠版本比对兑现 —— 所以把它当成安全不变量钉住：
 * 1. 令牌里带着签发时的版本，且能原样读回来；
 * 2. 版本与凭据行不一致时**不算当前会话**（这是"改密即失效"的全部机制）；
 * 3. 空版本不算当前会话（防止一条坏令牌把 `'' === ''` 蒙过去）；
 * 4. 写入用的新时间戳必须严格大于旧值 —— 相等会让旧令牌原地复活。
 */
check('the admin token carries the credential version', (await verifyAdminToken(adminToken, SECRET, NOW))?.v, ADMIN_VERSION);
check('a session whose version matches the credential row is current', isAdminSessionCurrent(ADMIN_VERSION, ADMIN_VERSION), true);
check('a session signed before the credentials changed is stale', isAdminSessionCurrent(ADMIN_VERSION, '2026-10-24T00:00:01.000Z'), false);
check('an empty version never counts as current', isAdminSessionCurrent('', ''), false);

const sameMillisecond = '2026-10-24T08:00:00.000Z';
check('a credential change always advances the version', nextCredentialTimestamp(sameMillisecond, Date.parse(sameMillisecond)), '2026-10-24T08:00:00.001Z');
check('the version never moves backwards', nextCredentialTimestamp(sameMillisecond, Date.parse(sameMillisecond) - 1000), '2026-10-24T08:00:00.001Z');
check('a later change uses the wall clock', nextCredentialTimestamp(sameMillisecond, Date.parse(sameMillisecond) + 5000), '2026-10-24T08:00:05.000Z');

/* -------------------------------------------------------------------------- */
/* cookie 作用域                                                               */
/* -------------------------------------------------------------------------- */

check('the session cookie is scoped to the client prefix', sessionCookie('t').includes(`Path=${CLIENT_COOKIE_PATH}`), true);
check('the client cookie path is /api/client', CLIENT_COOKIE_PATH, '/api/client');

/*
 * 域名分离（2026-10-12）后的两条命门：
 * ① 后台 cookie 的 Path 是 `/`（子域上只有后台，路径再收窄只剩负收益）；
 * ② **绝不能出现 `Domain=`** —— 一旦写成 `.example.com`，后台 cookie 会跟着主站的每个
 *    请求发出去，域名分离当场作废。这条断言是唯一能在本地拦住它的东西。
 */
check('the admin cookie path is the subdomain root', ADMIN_COOKIE_PATH, '/');
check('the admin cookie lives at path=/', adminCookie('t').includes('Path=/;'), true);
check('the admin cookie is not scoped to the old api prefix', adminCookie('t').includes(LEGACY_ADMIN_COOKIE_PATH), false);
check('the admin cookie carries no Domain attribute (host-only)', /Domain=/i.test(adminCookie('t')), false);
check('the client session cookie carries no Domain attribute either', /Domain=/i.test(sessionCookie('t')), false);
check('the legacy admin path keeps its historical value', LEGACY_ADMIN_COOKIE_PATH, '/api/admin');
check('clearing the legacy admin cookie targets the old path', clearLegacyAdminCookie().includes('Path=/api/admin'), true);
check('the admin cookie name differs from the session cookie', ADMIN_COOKIE === SESSION_COOKIE, false);
check('the admin cookie is httpOnly', adminCookie('t').includes('HttpOnly'), true);
check('the admin cookie is secure', adminCookie('t').includes('Secure'), true);
check('the admin cookie is SameSite=Lax', adminCookie('t').includes('SameSite=Lax'), true);
check('the admin cookie expires with the session window', adminCookie('t').includes(`Max-Age=${ADMIN_SESSION_MAX_AGE}`), true);

/**
 * 会话下发必须是**两条** cookie：新的窄作用域会话 + 清掉历史上 `Path=/` 的那条。
 * 少第二条时，老浏览器里会一直留着一条 `Path=/` 的会话 —— 「收紧作用域」就只是嘴上说说。
 */
const issued = sessionCookieHeaders('tok');
check('issuing a session sends two cookies', issued.length, 2);
check('the first is the new scoped session', issued[0].includes('Path=/api/client') && issued[0].startsWith(`${SESSION_COOKIE}=tok`), true);
check('the second expires the legacy path=/ cookie', issued[1].includes('Path=/;') && issued[1].includes('Max-Age=0'), true);
check('the legacy clear carries no value', issued[1].startsWith(`${SESSION_COOKIE}=;`), true);

const cleared = clearSessionCookies();
check('logging out clears both paths', cleared.length, 2);
check('the scoped cookie is cleared', cleared[0].includes('Path=/api/client') && cleared[0].includes('Max-Age=0'), true);
check('the legacy cookie is cleared too', cleared[1].includes('Path=/;') && cleared[1].includes('Max-Age=0'), true);
check('clearing the admin cookie targets its own path', clearAdminCookie().startsWith(`${ADMIN_COOKIE}=;`) && clearAdminCookie().includes('Path=/;'), true);
check('clearing the admin cookie carries no value', clearAdminCookie().startsWith(`${ADMIN_COOKIE}=;`), true);

/* -------------------------------------------------------------------------- */
/* 凭据存储（PBKDF2）                                                          */
/* -------------------------------------------------------------------------- */

/*
 * 后台账号口令 2026-10-24 起存在 D1，页面上可改。最要紧的一条不变量是：
 * **库里永远不出现明文**。哈希串自带算法与迭代数，所以将来调高迭代数不会让旧口令失效。
 */
check('the initial username is admin', DEFAULT_ADMIN_USERNAME, 'admin');
check('the initial password is admin', DEFAULT_ADMIN_PASSWORD, 'admin');

const hashA = await hashAdminPassword('correct horse');
check('the hash carries its algorithm', hashA.startsWith('pbkdf2$'), true);
check('the hash has four segments', hashA.split('$').length, 4);
check('the hash records ten thousand rounds', hashA.split('$')[1], '10000');
check('the hash does not contain the password', hashA.includes('correct horse'), false);
check('two hashes of the same password differ (random salt)', hashA === (await hashAdminPassword('correct horse')), false);

check('the right password verifies', await verifyAdminPassword('correct horse', hashA), true);
check('a wrong password fails', await verifyAdminPassword('correct hors', hashA), false);
check('an empty password fails', await verifyAdminPassword('', hashA), false);
// 坏数据不能把登录打成 500，只能判成「不匹配」
check('a malformed hash fails closed', await verifyAdminPassword('x', 'not-a-hash'), false);
check('an unknown algorithm fails closed', await verifyAdminPassword('x', 'scrypt$1000$a$b'), false);
check('a truncated hash fails closed', await verifyAdminPassword('x', 'pbkdf2$1000$abc'), false);
check('a too-low iteration count fails closed', await verifyAdminPassword('x', 'pbkdf2$10$YWJj$YWJj'), false);

console.log('credential input rules');
check('a normal username is accepted', normaliseAdminUsername(' martin '), 'martin');
check('dots and dashes are allowed', normaliseAdminUsername('site-admin.v2'), 'site-admin.v2');
check('a too-short username is rejected', normaliseAdminUsername('ab'), null);
check('a too-long username is rejected', normaliseAdminUsername('a'.repeat(33)), null);
check('spaces inside a username are rejected', normaliseAdminUsername('a b'), null);
check('a non-string username is rejected', normaliseAdminUsername(7), null);
check('an eight-character password is accepted', validateAdminPassword('12345678'), '12345678');
check('a seven-character password is rejected', validateAdminPassword('1234567'), null);
check('a whitespace-only password is rejected', validateAdminPassword('        '), null);
check('a very long password is rejected', validateAdminPassword('a'.repeat(129)), null);
check('a non-string password is rejected', validateAdminPassword(null), null);

// 同名不同 Path 的 cookie 在浏览器里共存：解析（Node 侧的手工 jar）与浏览器的取法一致
check('cookie parsing keeps the last duplicate', parseCookies('a=1; a=2').a, '2');

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
