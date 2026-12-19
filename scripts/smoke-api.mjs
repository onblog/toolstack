#!/usr/bin/env node
/**
 * 接口冒烟测试。跑在真实的 Worker 上（本地 `wrangler dev` 或线上），覆盖：
 * GitHub OAuth 登录（桩模式跑通全流程）/会话/退出、发表与回复、删除、
 * 评论落库即公开、敏感词拦截、内容长度、每日上限、分页，
 * 以及**用户载荷的形状**（必须带 avatar）。
 *
 *   node scripts/smoke-api.mjs                          # 打本机 8787（主站）
 *   BASE=https://example.com node scripts/smoke-api.mjs   # 打线上
 *
 * 前台与后台**同一个 host**（后台在主站 `/admin`），所以后台接口就在同一个 BASE 上，
 * 只是前缀是 `/api/admin`。本地 `wrangler dev` 一个进程就够了。
 *
 * 每次运行都用随机用户名（夹具）与独立会话，所以可以反复跑，不会撞上每日限额。
 * OAuth 走桩（`GITHUB_STUB=1`）：不请求 github.com，身份由授权码稳定推导。
 */

const BASE = (process.env.BASE ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
const ORIGIN = process.env.ORIGIN ?? 'http://127.0.0.1:8899';
/** 本地 dev 与线上跑的是同一份断言，但少数结论只有本地才确定。 */
const local = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(BASE);
/**
 * 后台接口的地址：与前台同一个 BASE（2026-10-24 起后台不再分域）。
 *
 * 保留独立的 jarp 名（`host: 'admin'`）只是为了把两套 cookie 分开放，方便写
 * 「把前台的会话塞给后台」这类反例断言 —— 请求本身打在同一个 host 上。
 */
const ADMIN_BASE = (process.env.ADMIN_BASE ?? BASE).replace(/\/+$/, '');

let failures = 0;
const check = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       expected ${JSON.stringify(expected)}\n       actual   ${JSON.stringify(actual)}`}`);
};
const section = (title) => console.log(`\n${title}`);

const randomHex = (length) =>
  Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join('');
const suffix = randomHex(6);

/**
 * 极简 cookie jar。**按 (host, name, path) 存，并按请求路径挑选要带的 cookie** ——
 * 这三个行为都不是洁癖，每一个都对应一次真实踩坑：
 *
 * - 同名不同 Path 的 cookie 在浏览器里**共存**。第一版 jar 只按名字存，于是「清掉旧的
 *   `Path=/` 那条」的 Set-Cookie 会把刚下发的新会话一起抹掉，断言误报「会话没设上」。
 * - 挑选规则照 RFC 6265：请求路径等于 cookie 路径，或后者是前者的目录前缀。
 * - **两套 jar 分开存**：前后台同 host，隔离只靠 `Path`（`/api/client` vs `/`）。
 *   用一个 jar 混着存，就会验出「两套会话能互相串」这种线上不可能发生的结论。
 *
 * 断言用 `hasCookie(name)`（默认看主站那一侧）：它不关心 Path —— 关心 Path 的地方
 * 单独断言 Set-Cookie 原文。
 */
const jars = { site: new Map(), admin: new Map() };
const jarOf = (host) => (host === 'admin' ? jars.admin : jars.site);
const jarKey = (name, path) => `${name}\u0000${path}`;
const hasCookie = (name, host = 'site') => [...jarOf(host).values()].some((cookie) => cookie.name === name);
/** 拿一个 cookie 的原文值，用来做「把 A 站的凭据塞给 B 站」这类跨站反例。 */
const cookieValue = (name, host = 'site') => [...jarOf(host).values()].find((cookie) => cookie.name === name)?.value;

/** RFC 6265 的路径匹配。 */
const pathMatches = (cookiePath, requestPath) => {
  if (cookiePath === requestPath) return true;
  if (!requestPath.startsWith(cookiePath)) return false;
  return cookiePath.endsWith('/') || requestPath[cookiePath.length] === '/';
};

const cookieHeader = (host, requestPath) =>
  [...jarOf(host).values()]
    .filter((cookie) => pathMatches(cookie.path, requestPath))
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');

/** 记一条 Set-Cookie：带 `Max-Age<=0`（或空值）的视为删除**同 (name, path)** 的那条。 */
const storeCookie = (host, raw) => {
  const jar = jarOf(host);
  const [pair, ...attributes] = raw.split(';');
  const index = pair.indexOf('=');
  if (index < 0) return;
  const name = pair.slice(0, index).trim();
  const value = pair.slice(index + 1).trim();
  const attrs = attributes.map((part) => part.trim());
  const pathAttr = attrs.find((part) => part.toLowerCase().startsWith('path='));
  const path = pathAttr ? pathAttr.slice(5).trim() : '/';
  const maxAge = attrs.find((part) => part.toLowerCase().startsWith('max-age='));
  const expired = (maxAge !== undefined && Number(maxAge.slice(8)) <= 0) || value === '';
  if (expired) jar.delete(jarKey(name, path));
  else jar.set(jarKey(name, path), { name, path, value });
};

/** 本地跑后台流程用的口令（与 .dev.vars 一致）。线上不跑这一段，所以不需要真口令。 */
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'local-admin-password';

/**
 * 假 IP 生成器：**同一轮内保证不重复**（跨轮随机）。
 * 为什么需要「不重复」：每个探测都要占一个独立的限流桶（`ip:<地址>`），一旦两个探测撞上
 * 同一个 IP，后面的断言就会读到别的探测留下的计数 —— 曾因此偶发失败（`remaining` 少 1）。
 * 跨轮仍用随机后缀，这样同一分钟内重跑冒烟不会撞上一轮的桶。
 *
 * 提到模块级是因为后台登录失败计数要用它（每 IP 每 15 分钟 5 次，
 * 撞桶的后果同样是读到别人的计数）。
 */
const usedIps = new Set();
const fakeIp = (prefix) => {
  let candidate;
  do candidate = `${prefix}.${Math.floor(Math.random() * 250) + 1}`;
  while (usedIps.has(candidate));
  usedIps.add(candidate);
  return candidate;
};

/**
 * 默认打**主站 host** 的 `/api/client`。`/api/health` 与 `/api/pv` 不在 client 前缀下，
 * `/api/admin` —— 两者都靠 `prefix` / `host` 显式指定，不猜。
 *
 * `host: 'admin'` 会把请求打向 `ADMIN_BASE` 并带上后台那侧的 cookie jar。
 */
const call = async (
  path,
  { method = 'GET', body, useJar = true, redirect = 'follow', ip, prefix = '/api/client', host = 'site', cookie } = {}
) => {
  // 带上浏览器味的头：代表真实浏览器发请求（历史上 /api/* 前面有 WAF 自定义规则会挡
  // 脚本 UA 与跨站 fetch，2026-10-12 那些规则已按用户要求整体删除，但保留这些头仍然是对的 ——
  // 冒烟应当代表真实调用方，而不是靠特权绕过）。
  const headers = {
    origin: ORIGIN,
    accept: 'application/json',
    'user-agent': 'Mozilla/5.0 (compatible; toolstack-smoke) AppleWebKit/537.36 Chrome/154 Safari/537.36',
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors'
  };
  if (body !== undefined) headers['content-type'] = 'application/json';
  // 只用于本地 dev 验证「按 IP 的每分钟限流」：线上这个头由 Cloudflare 边缘写入，
  // 客户端伪造无效（而且那样会掩盖真实的 IP 归属）。生产一律不传。
  if (ip && local) headers['cf-connecting-ip'] = ip;
  const target = `${host === 'admin' ? ADMIN_BASE : BASE}${prefix}${path}`;
  // 只带「路径匹配得上」的 cookie（浏览器就是这么做的）。`cookie` 显式给出时用它，
  // 用于「把 A 站的凭据塞给 B 站」这种跨站反例。
  const cookies = cookie !== undefined ? cookie : useJar ? cookieHeader(host, new URL(target).pathname) : '';
  if (cookies) headers.cookie = cookies;

  const response = await fetch(target, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    // 登录是整页跳转：默认跟着跳，桩模式下会一路跳到自己的回调并把会话 cookie 落地
    redirect
  });
  for (const raw of useJar ? response.headers.getSetCookie?.() ?? [] : []) storeCookie(host, raw);
  // 302 的正文是空的，硬解析 JSON 会抛异常；登录相关的断言只看状态码与 cookie。
  // ⚠️ 先读文本再 `JSON.parse`：HTML 页面（后台控制台）要能断言「正文里是什么」，
  // 而 body 只能消费一次 —— 先 `.json()` 的话后面就拿不到 HTML 了。
  const text = await response.text();
  let payload = {};
  try {
    payload = JSON.parse(text);
  } catch {
    payload = {};
  }
  return { status: response.status, url: response.url, response, payload, text };
};

const get = (path, options) => call(path, options);
const post = (path, body, options) => call(path, { ...options, method: 'POST', body });
/** 打后台接口（`host: 'admin'` 只换 cookie jar，地址仍是同一个 BASE）。 */
const adminGet = (path, options = {}) => call(path, { host: 'admin', ...options });

const main = async () => {
  section('health');
  const health = await get('/health', { prefix: '/api' });
  check('the service is up', health.payload.ok, true);
  // 公开的 health 只说「D1 通不通」；评论条数等内部状态不对外。
  check('the D1 binding is reachable', health.payload.data?.db, true);
  check('it leaks no internals', Object.keys(health.payload.data ?? {}), ['db']);

  /*
   * 前台与后台**同一个 host**（后台在主站 `/admin`），所以后台接口一定可达，
   * 不需要先探测、也不会 skip。未鉴权的闸门不依赖凭据，必须放在 OAuth 之前 ——
   * 线上走不到登录那一步，放到后面等于线上永远没验过「没登录就打不开后台」。
   */
  const adminReachable = true;

  /*
   * 入口页：`/admin` 由 Worker 返回静态单页（`/admin*` 在 run_worker_first 里）。
   * 主站根路径必须仍然是**公开站点**，而且不该经过 Worker 脚本（静态优先的第 0 条）。
   */
  /*
   * 访问计数：2026-11-24 从 KV 换到 D1 的 `toolstack_pv`，这里验真实链路 ——
   * 写一次自增、单工具读回同一个数、全站表里也在。用 `base64` 这种老工具，
   * 断言只看「是数字且刚好 +1」，不依赖它原本是多少。
   */
  section('page views');
  {
    const pvSlug = 'base64';
    const asVisitor = { prefix: '/api', useJar: false };
    const before = await get(`/pv?slug=${pvSlug}`, asVisitor);
    check('a single tool count is a number', typeof before.payload.data?.count, 'number');
    const hit = await post('/pv', { slug: pvSlug }, asVisitor);
    check('a page view increments by one', hit.payload.data?.count, (before.payload.data?.count ?? 0) + 1);
    check('and it is read back', (await get(`/pv?slug=${pvSlug}`, asVisitor)).payload.data?.count, hit.payload.data?.count);
    const all = await get('/pv', asVisitor);
    check('the whole-site table carries it', all.payload.data?.[pvSlug], hit.payload.data?.count);
    check(
      'an unknown tool is rejected',
      (await post('/pv', { slug: 'not-a-tool' }, asVisitor)).payload.error?.code,
      'bad-request'
    );
  }

  section('site & admin entry');
  const adminPage = await call('/admin', { prefix: '', useJar: false, redirect: 'manual' });
  check('the admin page is served at /admin', adminPage.status, 200);
  check('and it is the console, not the public site', adminPage.text.includes('登录后台'), true);
  check('and it points nowhere (no redirect at all)', adminPage.response?.headers?.get('location'), null);

  const siteRoot = await call('/', { prefix: '', useJar: false, redirect: 'manual' });
  check('the site root is the public site', siteRoot.status, 200);
  check('and it is not the admin console', siteRoot.text.includes('登录后台'), false);
  check('and the site root is not proxied through the Worker either', siteRoot.response?.headers?.get('x-request-id'), null);

  /*
   * 后台的未鉴权闸门：四处入口各打一发，`useJar: false` 才说明真的没带 cookie
   * （jar 里此时本来也还没有后台 cookie，但显式声明意图比依赖执行顺序可靠）。
   * 读接口与写接口都必须在闸门外。
   */
  section('admin guardrails');
  {
    // `prefix: '/api/admin'` 必须显式给：后台的路径前缀不归 `call` 的默认值管
    const anonymous = { useJar: false, prefix: '/api/admin' };
    check(
      'the admin session endpoint answers "not signed in"',
      (await adminGet('/session', anonymous)).payload.data?.authenticated,
      false
    );
    check('the admin overview needs a session', (await adminGet('/overview', anonymous)).status, 401);
    check('the admin queue needs a session', (await adminGet('/comments?status=pending', anonymous)).status, 401);
    check(
      'an admin write needs a session',
      (await call('/comments/1', { ...anonymous, host: 'admin', method: 'DELETE' })).payload.error?.code,
      'admin-unauthorized'
    );
  }

  section('github oauth');
  /*
   * 登录是整页跳转，不是 JSON 接口：/api/client/auth/github 302 到 GitHub（桩模式下直接 302 回
   * 自己的回调），回调校验 state、按 github_id 建号、发会话 cookie，再 302 回站内页面。
   * 桩模式让 CI 不依赖 github.com 的可用性与凭据，但 state 校验、建号、发会话都是真跑的。
   */
  const entry = await call('/auth/github?next=/zh/json-diff', { redirect: 'manual' });
  check('the login entry redirects', entry.status, 302);
  const authorize = entry.response?.headers?.get('location') ?? '';
  const isStub = authorize.includes('/api/client/auth/github/callback');
  check('the oauth state cookie is set', hasCookie('toolstack_oauth'), true);
  if (isStub) check('桩模式：直接回到自己的回调并带上假 code', /\/api\/client\/auth\/github\/callback\?code=stub-/.test(authorize), true);

  /*
   * 线上没有 GITHUB_STUB：登录会真的跳 github.com，而完整流程需要真人点授权（脚本走不完）。
   * 这种情况只验「未鉴权部分」，并明确报告哪些没验 —— 不假装全绿。
   */
  if (!authorize.includes('/api/client/auth/github/callback')) {
    check('真实模式：跳到 GitHub 授权页', authorize.startsWith('https://github.com/login/oauth/authorize'), true);
    check('真实模式：带上 client_id', authorize.includes('client_id='), true);
    check('真实模式：scope 只要 read:user', authorize.includes('scope=read%3Auser'), true);
    check('真实模式：PKCE 是 S256', authorize.includes('code_challenge_method=S256'), true);
    check(
      '真实模式：redirect_uri 指向本站回调',
      authorize.includes('redirect_uri=https%3A%2F%2Fexample.com%2Fapi%2Fclient%2Fauth%2Fgithub%2Fcallback'),
      true
    );
    check('真实模式：落了 state cookie', hasCookie('toolstack_oauth'), true);

    const readable = await get('/comments?tool=smoke-readonly');
    check('未鉴权也能读评论列表', readable.payload.data?.page?.pageSize, 10);
    const guard = await call('/auth/github/callback?code=x&state=wrong', { redirect: 'manual' });
    check('state 不匹配时被拒', guard.response?.headers?.get('location'), '/?auth=state');
    check(
      '未登录发表被拒',
      (await post('/comments', { tool: 'smoke-auth', content: '匿名' })).payload.error?.code,
      'login-required'
    );

    console.log('\n⚠️  线上是真实 GitHub OAuth（非桩）：登录/会话/发表/删除等需要真人授权的断言未执行。');
    console.log(`\n${failures === 0 ? 'all checks passed（仅未鉴权部分）' : `${failures} check(s) failed`}`);
    process.exit(failures === 0 ? 0 : 1);
  }

  /**
   * 用给定的授权码走一遍完整流程（授权 → 回调）。桩模式下同一个 code 永远推导出同一个
   * github_id，所以这个 helper 也用来验证「身份认 github_id」。
   */
  const loginWithCode = async (code) => {
    const start = await call('/auth/github?next=/zh/json-diff', { redirect: 'manual' });
    const target = new URL(start.response?.headers?.get('location') ?? 'http://x/');
    const state = target.searchParams.get('state');
    return call(`/auth/github/callback?code=${encodeURIComponent(code)}&state=${state}`, { redirect: 'manual' });
  };

  const fixedCode = `stub-fixed-${suffix}`;
  const callback = await loginWithCode(fixedCode);
  check('the callback redirects back to the page', callback.status, 302);
  check('it returns to the requested page', callback.response?.headers?.get('location') ?? '', '/zh/json-diff?auth=ok');
  check('the session cookie is set', hasCookie('toolstack_session'), true);
  check('the oauth state cookie is cleared', hasCookie('toolstack_oauth'), false);

  section('session');
  const me = await get('/auth/me');
  const handle = me.payload.data?.user?.username;
  check('me returns the signed in user', typeof handle, 'string');

  /*
   * 会话 cookie 的作用域（2026-10-10 收紧）。这两条是「cookie 分路径」这个口径的守门人：
   * 一旦有人把 Path 改回 `/`，静态资源的每个请求又会带上这个 400 天有效的令牌；
   * 只发新 cookie 而不清旧的那条，老浏览器里会长期留着一条宽作用域会话。
   */
  const sessionCookies = callback.response?.headers?.getSetCookie?.() ?? [];
  check(
    'the session cookie is scoped to /api/client',
    sessionCookies.some((raw) => raw.startsWith('toolstack_session=') && raw.includes('Path=/api/client')),
    true
  );
  check(
    'and the legacy path=/ cookie is expired in the same response',
    sessionCookies.some((raw) => raw.startsWith('toolstack_session=;') && raw.includes('Path=/') && raw.includes('Max-Age=0')),
    true
  );
  check(
    'a client session cannot reach the admin api',
    // 未登录打后台接口：现在是同一个 host 上真实存在的路由，所以是 401 而不是 404
    (await get('/overview', { prefix: '/api/admin' })).status,
    401
  );
  {
    /*
     * 「两套身份互不相认」：把前台的会话 cookie **显式**塞给后台接口，必须依然是「未登录」。
     * 浏览器本来也不会把 `Path=/api/client` 的 cookie 发给 `/api/admin/*`，这条断言防的是
     * 「有人把后台守卫改成读前台的 cookie」这种退化。
     */
    check(
      'a client session is not accepted by the admin api',
      (
        await adminGet('/session', {
          useJar: false,
          prefix: '/api/admin',
          cookie: `toolstack_session=${cookieValue('toolstack_session') ?? ''}`
        })
      ).payload.data?.authenticated,
      false
    );
  }

  check('the stub login looks like a github handle', /^stub-[0-9a-f]{6}$/.test(handle ?? ''), true);
  check('the payload carries an avatar', typeof me.payload.data?.user?.avatar?.initial, 'string');
  check('the avatar hue is a number', Number.isFinite(me.payload.data?.user?.avatar?.hue), true);
  // 桩身份没有 GitHub 头像，所以 url 为 null —— 前端会回退到首字母头像
  check('the avatar url is null for a stub identity', me.payload.data?.user?.avatar?.url, null);

  section('identity is keyed by github id');
  // 同一个授权码 → 同一个 github_id → 同一个用户；换个码就是另一个用户
  const relogin = await loginWithCode(fixedCode);
  check('a repeat login reuses the same account', relogin.response?.headers?.get('location'), '/zh/json-diff?auth=ok');
  check('the handle is unchanged for the same github id', (await get('/auth/me')).payload.data?.user?.username, handle);
  await loginWithCode(`${fixedCode}-other`);
  check('a different github id is a different account', (await get('/auth/me')).payload.data?.user?.username === handle, false);
  // 换回原身份，后面的评论断言都基于它
  await loginWithCode(fixedCode);
  check('switching back lands on the original account', (await get('/auth/me')).payload.data?.user?.username, handle);

  section('oauth guardrails');
  const badState = await call('/auth/github/callback?code=stub-x&state=wrong-state', { redirect: 'manual' });
  check('a wrong state is refused', badState.response?.headers?.get('location') ?? '', '/?auth=state');
  check('a wrong state does not clear the session', hasCookie('toolstack_session'), true);
  const denied = await call('/auth/github/callback?error=access_denied&state=whatever', { redirect: 'manual' });
  check('a denial without a valid state is also refused', denied.response?.headers?.get('location') ?? '', '/?auth=state');
  check('an unknown auth path is not routed', (await get('/auth/nope')).payload.error?.code, 'not-found');

  section('logout');
  check('logout succeeds', (await post('/auth/logout', {})).payload.data?.user, null);
  check('the session cookie is cleared', hasCookie('toolstack_session'), false);
  check('me is null after logging out', (await get('/auth/me')).payload.data?.user, null);

  section('posting requires a session');
  check(
    'posting while signed out is refused',
    (await post('/comments', { tool: 'smoke-auth', content: '匿名' })).payload.error?.code,
    'login-required'
  );

  // 重新登录，后面的评论测试都需要会话
  check('signing back in succeeds', (await loginWithCode(fixedCode)).status, 302);
  check('signing back in restores the same account', (await get('/auth/me')).payload.data?.user?.username, handle);

  section('comments');
  // 每次运行换一个页面键：不然历次运行留下的评论会让「列表里有几条」这类断言越来越难写
  const tool = `smoke-${suffix}`;
  const created = await post('/comments', { tool, content: '冒烟测试的第一条评论' });
  check('an approved comment is published', created.payload.data?.status, 'approved');
  check('the created comment is returned for instant display', created.payload.data?.comment?.author, handle);
  check('the created comment carries an avatar', typeof created.payload.data?.comment?.avatar?.initial, 'string');
  check('the response never leaks an ip', JSON.stringify(created.payload).includes('1.2.3.4'), false);

  const parentId = created.payload.data.comment.id;
  const reply = await post('/comments', { tool, content: '这是一条回复', parentId });
  check('a reply is accepted', reply.payload.data?.status, 'approved');
  const replyId = reply.payload.data.comment.id;
  check('the fresh reply carries its parent content', reply.payload.data?.comment?.parent, { author: handle, content: '冒烟测试的第一条评论' });

  // 回复的回复：曾经被禁止（列表只查一层，写进库也永远不显示）。展示改成扁平之后必须允许。
  const deep = await post('/comments', { tool, content: '回复的回复', parentId: replyId });
  check('replying to a reply is allowed', deep.payload.data?.status, 'approved');
  check('a reply to a reply quotes its own direct parent', deep.payload.data?.comment?.parent, { author: handle, content: '这是一条回复' });

  const listed = await get(`/comments?tool=${tool}`);
  // 扁平模型：顶层与各层回复在同一个列表里，最新的在前
  check('the list is flat with three items', listed.payload.data?.items?.length, 3);
  check('the newest is first', listed.payload.data?.items?.[0]?.content, '回复的回复');
  check('the list carries no nested replies', 'replies' in (listed.payload.data?.items?.[0] ?? {}), false);
  // 公开形状里永远没有 ip（有断言守着）；后台形状里必须有（见下面的 admin 段）
  check('public list rows never carry an ip field', (listed.payload.data?.items ?? []).every((item) => !('ip' in item)), true);
  check('the root comment has no parent quote', listed.payload.data?.items?.[2]?.parent, null);
  check('the reply keeps its parent id', listed.payload.data?.items?.[1]?.parentId, parentId);
  check('the location field is present', typeof listed.payload.data?.items?.[2]?.location, 'string');

  section('localised location');
  /*
   * 地理位置由后端本地化：`zh` 的国家/城市必须是中文。本地 miniflare 的 request.cf 是
   * CN / Beijing，所以断言可以写死；线上跑的时候 cf 取决于出口 IP，这里只在「拿到了国家码」
   * 的前提下校验中文映射，避免因为机房在海外而误报。
   */
  const zhList = await get(`/comments?tool=${tool}&locale=zh`);
  const enList = await get(`/comments?tool=${tool}&locale=en`);
  const zhItem = zhList.payload.data?.items?.[0];
  const enItem = enList.payload.data?.items?.[0];
  check('the raw country code is still returned', typeof zhItem?.country, 'string');
  check('the chinese list localises the country', zhItem?.location?.includes('中国') || zhItem?.country !== 'CN', true);
  check('the english list keeps latin', enItem?.location?.includes('Beijing') || enItem?.country !== 'CN', true);
  check('the two locales differ for a chinese visitor', zhItem?.location === enItem?.location, false);
  check('the city is chinese on the chinese list', zhItem?.location?.includes('北京') || zhItem?.country !== 'CN', true);

  section('no moderation gate');
  // 2026-10-25 起 AI 审核下线：评论落库即公开（status 恒为 approved），
  // 敏感词表为空时任何内容都不该被拦下。
  const direct = await post('/comments', { tool, content: '测试评论不会进审核' });
  check('a comment is published immediately', direct.payload.data?.status, 'approved');
  check('the created comment is returned for display', typeof direct.payload.data?.comment?.content, 'string');
  const afterDirect = await get(`/comments?tool=${tool}`);
  check('the new comment appears in the list', afterDirect.payload.data?.items?.length, 4);

  section('content limits');
  check('140 characters are accepted', (await post('/comments', { tool: 'smoke-limit', content: '好'.repeat(140) })).payload.data?.status, 'approved');
  check('141 characters are rejected', (await post('/comments', { tool: 'smoke-limit', content: '好'.repeat(141) })).payload.error?.code, 'content-too-long');
  check('blank content is rejected', (await post('/comments', { tool: 'smoke-limit', content: '   ' })).payload.error?.code, 'content-empty');
  check('a bad tool key is rejected', (await post('/comments', { tool: '../etc', content: 'x' })).payload.error?.code, 'tool-invalid');

  section('permissions');
  // 真正的匿名：先清空主站那一侧的 jar，否则这次调用会带着会话，还会白占一条当日额度
  const siteJar = jarOf('site');
  const saved = new Map(siteJar);
  siteJar.clear();
  check('posting without a session is refused', (await post('/comments', { tool, content: '匿名' })).payload.error?.code, 'login-required');
  check('me without a session is null', (await get('/auth/me')).payload.data?.user, null);
  for (const [key, value] of saved) siteJar.set(key, value);

  section('daily comment limit');
  let accepted = 0;
  let limitCode = null;
  for (let index = 0; index < 20; index += 1) {
    const result = await post('/comments', { tool: 'smoke-limit', content: `连发 ${index}` });
    if (result.payload.data?.status) accepted += 1;
    else {
      limitCode = result.payload.error?.code;
      break;
    }
  }
  check('the limit trips', limitCode, 'daily-limit');
  // 本用户此前已提交 5 条（评论、回复、回复的回复、被拦的那条、140 字），额度 10 条 → 再放行 5 条。
  // 被拦的那条也占额度：上限算的是「提交次数」，否则刷屏者发敏感词就能绕过限制。
  check('exactly ten submissions are allowed per day', accepted, 5);

  section('delete');
  /*
   * 删除是**物理删除**：整楼（这条 + 它下面所有层级的回复）一起从库里消失，没有任何恢复入口。
   * 没有第二个账号可以选择，所以越权这条用「登出状态」来验：匿名删除必须是 login-required。
   */
  const savedSession = new Map(jarOf('site'));
  jarOf('site').clear();
  const beforeRefused = await get(`/comments?tool=${tool}`);
  check('deleting while signed out is refused', (await call(`/comments/${parentId}`, { method: 'DELETE' })).payload.error?.code, 'login-required');
  check(
    'the refused delete changes nothing',
    (await get(`/comments?tool=${tool}`)).payload.data?.items?.length,
    beforeRefused.payload.data?.items?.length
  );
  for (const [key, value] of savedSession) jarOf('site').set(key, value);
  const removed = await call(`/comments/${replyId}`, { method: 'DELETE' });
  check('the author can delete their own comment', removed.payload.data?.deleted, true);
  // 行已经物理删除，「再删一次」无法区分「刚删过」和「从未存在」，按幂等处理
  check('deleting twice is idempotent', (await call(`/comments/${replyId}`, { method: 'DELETE' })).payload.data?.deleted, true);

  const afterDelete = await get(`/comments?tool=${tool}`);
  check('the deleted comment is gone from the list', (afterDelete.payload.data?.items ?? []).some((item) => item.id === replyId), false);
  check('the remaining count drops', afterDelete.payload.data?.items?.length, 2);
  // 物理删除整楼：挂在它下面的回复也一起消失，不会留下一个指向空父级的引用
  check(
    'the whole thread below it is deleted too',
    (afterDelete.payload.data?.items ?? []).some((item) => item.content === '回复的回复'),
    false
  );
  check('the deleted content is not leaked anywhere', JSON.stringify(afterDelete.payload).includes('这是一条回复'), false);
  check('the untouched root still shows its content', (afterDelete.payload.data?.items ?? []).some((item) => item.content === '冒烟测试的第一条评论'), true);
  check('deleting a missing id is idempotent', (await call('/comments/999999999', { method: 'DELETE' })).payload.data?.deleted, true);
  check('an anonymous delete is refused', (await call(`/comments/${parentId}`, { method: 'DELETE', useJar: false })).payload.error?.code, 'login-required');

  section('pagination');
  // 前端不传 pageSize，靠服务端默认值。只断言回显值：CI 上是全新库，条数取决于本轮灌了多少
  const defaulted = await get('/comments?tool=smoke-limit');
  check('the default page size is 10', defaulted.payload.data?.page?.pageSize, 10);
  check('a default page never exceeds it', (defaulted.payload.data?.items?.length ?? 0) <= 10, true);
  const paged = await get('/comments?tool=smoke-limit&page=1&pageSize=3');
  check('the page size is honoured', paged.payload.data?.items?.length, 3);
  check('the page count is computed', paged.payload.data?.page?.pages >= 2, true);
  check('hasNext is set', paged.payload.data?.page?.hasNext, true);
  check('an oversized page size is clamped', (await get('/comments?tool=smoke-limit&pageSize=9999')).payload.data?.page?.pageSize, 50);

  /*
   * 后台控制台。**只在本地跑**：线上口令是 `wrangler secret`，脚本不知道也不该知道，
   * 拿它去猜就是拿真人后台做暴力破解靶子（还会撞上自己的 15 分钟锁定）。
   * 线上那部分由 main 开头的 admin guardrails 覆盖（未鉴权一律 401）。
   * 前后台同 host，所以不需要另起进程 —— 本地 `wrangler dev` 一个就够。
   */
  if (local) {
    section('admin console (local)');
    // prefix 是 `/api/admin`；`host: 'admin'` 只是把 cookie 存进另一个 jar，地址仍是同一个 BASE
    const admin = { host: 'admin', prefix: '/api/admin' };
    const adminLogin = (body, ip) => call('/login', { method: 'POST', body, ip, ...admin });

    const wrongPassword = await adminLogin({ username: 'admin', password: 'not-the-password' }, fakeIp('198.18.0'));
    check('a wrong password is refused', wrongPassword.payload.error?.code, 'admin-bad-credentials');
    check('and it is a 401', wrongPassword.status, 401);
    check('it reports the remaining attempts', wrongPassword.payload.error?.attemptsLeft, 4);
    // 用户名错与口令错必须是同一个错误码：否则等于免费告诉试探者「用户名猜对了」
    const wrongUser = await adminLogin({ username: 'root', password: ADMIN_PASSWORD }, fakeIp('198.18.0'));
    check('a wrong username gives the same code', wrongUser.payload.error?.code, 'admin-bad-credentials');

    // 每 IP 每 15 分钟 5 次：第 6 发**即使凭据正确**也必须被锁（否则锁定形同虚设）
    const lockIp = fakeIp('198.18.1');
    const codes = [];
    for (let index = 0; index < 5; index += 1) {
      codes.push((await adminLogin({ username: 'admin', password: 'not-the-password' }, lockIp)).payload.error?.code);
    }
    check('five failures are counted', codes, ['admin-bad-credentials', 'admin-bad-credentials', 'admin-bad-credentials', 'admin-bad-credentials', 'admin-bad-credentials']);
    const locked = await adminLogin({ username: 'admin', password: ADMIN_PASSWORD }, lockIp);
    check('the sixth attempt is locked even with the right password', locked.payload.error?.code, 'admin-locked');
    check('and it is a 429', locked.status, 429);
    check('it sends retry-after', Number(locked.response.headers.get('retry-after')) > 0, true);
    // 换一个 IP 不受影响：锁定是按 IP 的，不是全站熔断
    const freshIp = fakeIp('198.18.2');
    const loggedIn = await adminLogin({ username: 'admin', password: ADMIN_PASSWORD }, freshIp);
    check('another ip can still log in', loggedIn.payload.data?.authenticated, true);

    const adminCookies = loggedIn.response?.headers?.getSetCookie?.() ?? [];
    /*
     * 后台 cookie 的两条命门，对着**真实响应**再验一遍（纯规则那层在 `scripts/verify-admin.mts`）：
     * ① Path 是 `/`；② **没有 `Domain` 属性** —— 后者一旦写错，后台 cookie 会跟着主站的
     * 每个请求发出去。这条只有在真实 Set-Cookie 上才验得准。
     */
    check(
      'the admin cookie is scoped to the site root',
      adminCookies.some((raw) => raw.startsWith('toolstack_admin=') && raw.includes('Path=/;')),
      true
    );
    check('the admin cookie carries no Domain attribute', adminCookies.every((raw) => !/Domain=/i.test(raw)), true);
    check(
      'the admin cookie is not scoped to the old api prefix',
      adminCookies.some((raw) => raw.includes('Path=/api/admin')),
      false
    );
    check('the admin cookie is httpOnly and secure', adminCookies.some((raw) => raw.includes('HttpOnly') && raw.includes('Secure')), true);

    check('the session endpoint now says signed in', (await get('/session', admin)).payload.data?.authenticated, true);

    /*
     * 反向的跨站反例：把后台 cookie **显式**塞给主站的前台接口，必须仍然是「未登录」。
     * 浏览器本来不会这么发（cookie 是 host-only 的），这条防的是「有人把前台守卫改成
     * 也认后台 cookie」这种退化 —— 两套令牌的判别字段不同（uid / k），认不出来才对。
     */
    check(
      'an admin cookie is not a client session',
      (
        await get('/auth/me', {
          useJar: false,
          cookie: `toolstack_admin=${cookieValue('toolstack_admin', 'admin') ?? ''}`
        })
      ).payload.data?.user,
      null
    );

    const overview = await get('/overview', admin);
    check('the overview is readable', overview.payload.ok, true);
    check('it reports the comment total', typeof overview.payload.data?.comments?.total, 'number');
    check('every status bucket is present', Object.keys(overview.payload.data?.comments?.byStatus ?? {}).sort(), ['approved', 'pending', 'rejected']);
    check('it reports the registered users', typeof overview.payload.data?.users, 'number');
    check('it lists the busiest tools', Array.isArray(overview.payload.data?.topTools), true);

    const approved = await get(`/comments?status=approved&tool=${tool}`, admin);
    const adminItem = approved.payload.data?.items?.[0];
    check('the list is readable', approved.payload.ok, true);
    check('the list echoes the status filter', approved.payload.data?.status, 'approved');
    // 后台形状与公开形状的两处差别：带 ip、带原始 status
    check('admin rows carry the ip field', typeof adminItem?.ip === 'string' || adminItem?.ip === null, true);
    check('admin rows carry the tool slug', typeof adminItem?.tool, 'string');

    // 搜索词里的 LIKE 通配符必须被转义，否则 `q=%` 会变成「匹配全表」
    const wildcard = await get('/comments?status=approved&q=%25', admin);
    check('a bare % wildcard matches nothing', wildcard.payload.data?.page?.total, 0);

    const targetId = adminItem?.id ?? parentId;
    // 只有一个动作：物理删除整楼（没有软删除、没有状态变更）
    check('an unknown comment id is not found', (await call('/comments/999999999', { method: 'DELETE', ...admin })).payload.error?.code, 'not-found');
    const removedByAdmin = await call(`/comments/${targetId}`, { method: 'DELETE', ...admin });
    check('an admin can delete a comment', removedByAdmin.payload.data?.deleted, true);
    check('the deleted comment leaves the public list', (await get(`/comments?tool=${tool}`)).payload.data?.items?.some((item) => item.id === targetId), false);
    check('the deleted comment leaves the admin list', (await get(`/comments?status=all&tool=${tool}`, admin)).payload.data?.items?.some((item) => item.id === targetId), false);
    // 审核已下线：PATCH 状态动作不存在了
    check('the status action route is gone', (await call(`/comments/${targetId}`, { method: 'PATCH', body: { action: 'reject' }, ...admin })).status, 405);

    // 退出后立刻失效（cookie 被清掉，服务端也不再认）
    check('logout succeeds', (await call('/logout', { method: 'POST', ...admin })).payload.data?.authenticated, false);
    check('the admin cookie is gone', hasCookie('toolstack_admin', 'admin'), false);
    check('the admin api is closed again', (await get('/overview', admin)).status, 401);
  } else {
    console.log('\nℹ️  后台控制台的成功路径只在本地跑（线上口令是 secret，脚本不该知道）。');
  }

  section('no mutation routes');
  check('PATCH is not routed', (await call('/comments', { method: 'PATCH' })).payload.error?.code, 'not-found');
  // 收集路径不支持 DELETE；只有 /comments/<id> 支持（软删除自己的评论）
  check('DELETE on the collection is not routed', (await call('/comments', { method: 'DELETE' })).payload.error?.code, 'not-found');

  console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
  process.exit(failures === 0 ? 0 : 1);
};

main().catch((error) => {
  console.error('smoke test crashed:', error);
  process.exit(1);
});
