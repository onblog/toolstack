/**
 * Toolstack 的接口层：前台（评论、OAuth、访问计数）与后台管理。
 *
 * 所有路由都在 `/api/` 之下（与站点约定一致），与静态产物同属一个 Worker、同一个源：
 * 登录 cookie 是第一方 cookie，不需要 CORS，也不怕 Safari 拦第三方 cookie。
 *
 * 后台挂在主站 `/admin` 路径下，与前台共用同一 host。隔离靠两层：cookie 令牌格式
 * 不通用（`k:'admin'` vs 用户 `uid`），以及接口路径分开（`/api/admin/*` 与 `/api/client/*`）。
 *
 * 后台凭据（用户名 + PBKDF2 口令）存在 D1 的 `toolstack_admin_credentials`，页面自己可改；
 * 初始值 `admin` / `admin`，首次读取时由服务端种下。
 *
 * 接口一览（响应统一是 `{ ok: true, data }` / `{ ok: false, error: { code } }`）：
 *
 *   GET    /api/health                       探活（只看 D1 通不通）
 *   POST   /api/pv                           工具页浏览量 +1（前端按工具 slug 去重）
 *   GET    /api/pv                           全站浏览量表（首页排序用）
 *   GET    /api/pv?slug=<slug>               单个工具的浏览量（工具页展示用）
 *   GET    /api/client/auth/me               当前登录用户（未登录返回 user: null）
 *   GET    /api/client/auth/github           跳 GitHub 授权（顶层导航）
 *   GET    /api/client/auth/github/callback  OAuth 回调
 *   POST   /api/client/auth/logout           清除会话 cookie
 *   GET    /api/client/comments              分页读取已通过的评论与回复
 *   POST   /api/client/comments              发表评论或回复
 *   DELETE /api/client/comments/:id          作者本人 24 小时内软删
 *
 *   GET    /api/admin/session                会话状态（含用户名与是否仍是初始口令）
 *   POST   /api/admin/login                  用户名 + 口令登录
 *   POST   /api/admin/logout                 退出
 *   PATCH  /api/admin/credentials            改用户名 / 改口令（需当前口令）
 *   GET    /api/admin/overview               概览统计
 *   GET    /api/admin/comments               评论列表（分页 / 按页面 / 按内容）
 *   DELETE /api/admin/comments/:id           删除（物理删除整楼）
 */


import {
  DAILY_COMMENT_LIMIT,
  DELETE_WINDOW_HOURS,
  avatarFor,
  buildAuthorizeUrl,
  challengeFor,
  clearOAuthStateCookie,
  clientIpFrom,
  decodeOAuthState,
  encodeOAuthState,
  normalisePage,
  OAUTH_STATE_COOKIE,
  oauthStateCookie,
  originAllowedFor,
  parseCookies,
  randomToken,
  safeNext,
  toPublicComment,
  utcDay,
  validateContent,
  validateToolKey,
  canDeleteOwnComment,
  type ValidationCode
} from './lib/rules.ts';
import {
  adminCookie,
  clearAdminCookie,
  clearLegacyAdminCookie,
  clearSessionCookies,
  readAdminToken,
  readSessionToken,
  sessionCookieHeaders,
  signAdminToken,
  signToken,
  verifyAdminToken,
  verifyToken
} from './lib/auth.ts';
import {
  ADMIN_PAGE_SIZE_DEFAULT,
  ADMIN_QUEUE_STATUSES,
  ADMIN_RECENT_DAYS,
  ADMIN_SESSION_MAX_AGE,
  ADMIN_TOP_TOOLS,
  adminAttemptsLeft,
  adminLoginWindow,
  constantTimeEqual,
  hashAdminPassword,
  isAdminSessionCurrent,
  nextCredentialTimestamp,
  normaliseAdminUsername,
  validateAdminPassword,
  verifyAdminPassword,
  ADMIN_PASSWORD_MIN,
  DEFAULT_ADMIN_PASSWORD,
  DEFAULT_ADMIN_USERNAME,
  escapeLike,
  normaliseQueueStatus,
  normaliseSearch,
  normaliseToolFilter,
  readAdminCredentials,
  recentWindowStartIso,
  secondsUntilNextAdminWindow,
  toAdminComment,
  utcDayStartIso,
  type AdminQueueStatus
} from './lib/admin-rules.ts';
import {
  exchangeCode,
  fetchPrimaryEmail,
  fetchProfile,
  githubConfigured,
  isCredentialError,
  isGithubStub,
  stubProfile
} from './lib/github.ts';
import { localeFromAcceptLanguage, resolvePlaceLocale, type PlaceLocale } from './lib/places.ts';
import { createLogger, describeError, maskIp, type Logger } from './lib/logger.ts';
import { isToolSlug } from './lib/pv.ts';
import { scannerResponseFor } from './lib/scanner-guard.ts';
import {
  bumpAdminFail,
  bumpPvCount,
  clearAdminFails,
  countCommentsByStatus,
  countCommentsForUserToday,
  countCommentsSince,
  countUsers,
  findCommentBrief,
  findCommentForDelete,
  findUserById,
  findVisibleParent,
  getCommentById,
  insertComment,
  listComments,
  listCommentsForAdmin,
  readAdminFails,
  readPvCount,
  readPvCounts,
  deleteCommentTree,
  topToolsSince,
  readAdminCredentialRow,
  saveAdminCredentials,
  upsertGithubUser,
  scanSensitiveWord,
  sensitiveWordStats,
  type SensitiveWordStats,
  replaceSensitiveWords,
  clearSensitiveWords,
  exportSensitiveWords
} from './lib/store.ts';
import {
  normalizeForMatch,
  parseSensitiveWordList,
  sensitiveCategoryLabel,
  SENSITIVE_WORD_LIMIT
} from './lib/sensitive-words.ts';

export interface Env {
  DB: D1Database;
  /**
   * 静态资源绑定（Workers Static Assets）。全站只有一处主动用它：后台 host 上的
   * `/admin*` —— 那里资源层不会自己命中（路径进了 `run_worker_first`），由 Worker
   * 把那张静态单页取出来返回。其余静态资源照旧由资源层直接返回，不进脚本。
   */
  ASSETS: Fetcher;
  SESSION_SECRET: string;
  /** GitHub OAuth App 的 Client ID（公开值，写在 wrangler.toml 的 vars 里）。 */
  GITHUB_CLIENT_ID?: string;
  /** Client Secret，只能用 `wrangler secret put` 放。 */
  GITHUB_CLIENT_SECRET?: string;
  /** 本地与 CI 的 OAuth 桩开关，见 lib/github.ts。 */
  GITHUB_STUB?: string;
  /*
   * 后台挂在主站 `/admin` 路径下；账户与口令存在 D1 的
   * `toolstack_admin_credentials`，页面上可自行修改。
   */
  SITE_URL?: string;
  ALLOWED_ORIGIN?: string;
}

/**
 * 事件码与中文短语的唯一来源。中文是给人看的（看板上一眼认得出），
 * `code` 是给筛选与告警用的稳定英文点分标识 —— 两者都要有，缺一个都会让日志变难用。
 */
const EVENTS = {
  requestStart: ['请求开始', 'request.start'],
  requestDone: ['请求完成', 'request.done'],
  requestFailed: ['请求异常', 'request.failed'],
  requestRejected: ['请求被拒', 'request.rejected'],
  githubStart: ['开始 GitHub 登录', 'auth.github.start'],
  githubOk: ['GitHub 登录成功', 'auth.github.ok'],
  githubFailed: ['GitHub 登录失败', 'auth.github.failed'],
  viewerChecked: ['读取当前用户', 'auth.me'],
  loggedOut: ['退出登录', 'auth.logout'],
  commentCreated: ['发表评论', 'comment.created'],
  commentRejected: ['评论被拦截', 'comment.rejected'],
  commentListed: ['读取评论列表', 'comment.listed'],
  commentDeleted: ['删除评论', 'comment.deleted'],
  commentDeleteRefused: ['删除评论被拒', 'comment.delete.refused'],
  limitTripped: ['触发限额', 'limit.tripped'],
  originBlocked: ['来源校验失败', 'security.origin.blocked'],
  adminCredentialsUpdated: ['后台凭据已更新', 'admin.credentials.updated'],
  adminCredentialsRejected: ['后台凭据更新被拒', 'admin.credentials.rejected'],
  // 后台。凡是「谁在什么时候动了哪条评论」都要能查出来，所以四个动作各有独立 code。
  adminLoginOk: ['后台登录成功', 'admin.login.ok'],
  adminLoginFailed: ['后台登录失败', 'admin.login.failed'],
  adminLoginLocked: ['后台登录被限流', 'admin.login.locked'],
  adminLoginUnconfigured: ['后台口令未配置', 'admin.login.unconfigured'],
  adminLoggedOut: ['后台退出登录', 'admin.logout'],
  adminSessionChecked: ['读取后台会话', 'admin.session'],
  adminForbidden: ['后台鉴权失败', 'admin.auth.forbidden'],
  adminOverviewRead: ['读取后台概览', 'admin.overview'],
  adminQueueListed: ['读取评论列表', 'admin.comments.listed'],
  adminCommentDeleted: ['后台删除评论', 'admin.comment.deleted'],
  adminActionRefused: ['后台处置被拒', 'admin.action.refused']
} as const satisfies Record<string, readonly [string, string]>;

interface ClientContext {
  ip: string | null;
  country: string | null;
  city: string | null;
}

/** 响应选项：自定义头与要下发的 cookie（cookie 必须逐条 append，不能拼成逗号串）。 */
interface ResponseOptions {
  headers?: Record<string, string>;
  cookies?: string[];
}

const json = (payload: unknown, status = 200, options: ResponseOptions = {}): Response => {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    // 评论与后台数据都要即时可见，任何中间缓存都不能留
    'cache-control': 'no-store',
    ...options.headers
  });
  for (const cookie of options.cookies ?? []) headers.append('set-cookie', cookie);
  return new Response(JSON.stringify(payload), { status, headers });
};

const fail = (code: string, status = 400, extra: Record<string, unknown> = {}, options: ResponseOptions = {}): Response =>
  json({ ok: false, error: { code, ...extra } }, status, options);

const ok = (data: unknown, options: ResponseOptions = {}): Response => json({ ok: true, data }, 200, options);

/** 拼查询串：保留原有 query，按需要决定用 `?` 还是 `&`。 */
const withQuery = (path: string, query: string): string => `${path}${path.includes('?') ? '&' : '?'}${query}`;

/**
 * 302 跳转。登录相关的跳转一律 `no-store`：中间缓存把带 `Set-Cookie` 的响应缓存下来，
 * 等于把别人的会话发给下一个访客。
 *
 * 多个 Set-Cookie 必须用 `append` 分开写 —— 拼成一个逗号串会被浏览器当成一个 cookie。
 */
const redirectTo = (location: string, ...cookies: string[]): Response => {
  const headers = new Headers({ location, 'cache-control': 'no-store' });
  for (const cookie of cookies) headers.append('set-cookie', cookie);
  return new Response(null, { status: 302, headers });
};


/**
 * 决定返回的地理位置用哪种语言。
 *
 * 前端会显式带 `?locale=`（页面自己知道是 zh 还是 en），比猜更准 —— 用英文浏览器的
 * 用户点进中文页面时，Accept-Language 会给出 en，与页面语言不一致。没带参数时才退回
 * Accept-Language。
 */
const requestLocale = (url: URL, request: Request): PlaceLocale => {
  const explicit = url.searchParams.get('locale');
  if (explicit) return resolvePlaceLocale(explicit);
  return localeFromAcceptLanguage(request.headers.get('accept-language'));
};

/** request.cf 在 wrangler dev 下也可能是 undefined，全部按可选处理。 */
const clientContext = (request: Request): ClientContext => {
  const cf = (request as unknown as { cf?: Record<string, unknown> }).cf ?? {};
  const read = (key: string): string | null => {
    const value = cf[key];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
  };
  return {
    // 只认 Cloudflare 注入的那个头；x-forwarded-for 一律不看（见 clientIpFrom 的注释）
    ip: clientIpFrom(request.headers.get('cf-connecting-ip')),
    country: read('country'),
    city: read('city')
  };
};

const readJson = async (request: Request): Promise<Record<string, unknown>> => {
  try {
    const parsed = await request.json();
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/**
 * 写操作的来源校验。同源 + SameSite=Lax 本身已经挡住跨站表单提交，
 * 这里再比一次 Origin，作为纵深防御（特别是将来若要放开跨域时不让它悄悄生效）。
 * 规则本身在 `lib/rules.ts` 的 `originAllowedFor`（可断言），这里只取头。
 */
const originAllowed = (request: Request, env: Env): boolean =>
  originAllowedFor(request.headers.get('origin'), env.ALLOWED_ORIGIN ?? '');

const currentUserId = async (request: Request, env: Env): Promise<number | null> => {
  const payload = await verifyToken(readSessionToken(request), env.SESSION_SECRET);
  if (!payload) return null;
  const user = await findUserById(env.DB, payload.uid);
  return user ? user.id : null;
};

const validationMessage: Record<ValidationCode, string> = {
  'content-empty': '评论内容不能为空。',
  'content-too-long': '评论不能超过 140 个字。',
  'tool-invalid': '页面标识不合法。'
};

/**
 * 用户载荷的唯一来源（`/api/client/auth/me` 与登录回调都走它），形状固定为
 * `{id, username, avatar}`，前端只认这一套。
 */
const userPayload = (user: { id: number; username: string; avatar_url?: string | null }) => ({
  id: user.id,
  username: user.username,
  avatar: avatarFor(user.username, user.avatar_url ?? null)
});

/** 签发会话并写 cookie。每次带会话访问都会重签一次（滑动续期）。 */
const withSession = async (userId: number, env: Env, data: unknown): Promise<Response> => {
  const token = await signToken({ uid: userId, iat: Math.floor(Date.now() / 1000) }, env.SESSION_SECRET);
  // 两条 Set-Cookie：窄作用域的新会话 + 清掉历史上 Path=/ 的那条（见 auth.ts）
  return ok(data, { cookies: sessionCookieHeaders(token) });
};

/* -------------------------------------------------------------------------- */
/* 处理函数                                                                    */
/* -------------------------------------------------------------------------- */

const handleMe = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  const userId = await currentUserId(request, env);
  log.info(...EVENTS.viewerChecked, { signedIn: userId !== null });
  if (userId === null) return ok({ user: null });
  const user = await findUserById(env.DB, userId);
  if (!user) return ok({ user: null });
  // 滑动续期：只要还在用，cookie 就一直是新的，等价于「不过期」
  return withSession(user.id, env, { user: userPayload(user) });
};

const handleLogout = async (): Promise<Response> => ok({ user: null }, { cookies: clearSessionCookies() });

/* -------------------------------------------------------------------------- */
/* GitHub OAuth                                                                */
/* -------------------------------------------------------------------------- */

/**
 * 回跳地址固定由请求来源推导：线上是自定义域名，本地是 127.0.0.1:8787。
 *
 * ⚠️ 前缀从 `/api/auth/` 变成 `/api/client/auth/` 时，**必须先在 GitHub OAuth App 里
 * 把新地址加进 Redirect URIs**（该应用支持多个 URL：先加新的，确认登录正常再删旧的，
 * 可以无痛切换）。否则线上回调会停在 GitHub 的 `redirect_uri mismatch`。
 */
const oauthRedirectUri = (request: Request): string =>
  `${new URL(request.url).origin}/api/client/auth/github/callback`;

/**
 * 页面上的「使用 GitHub 登录」直接跳这里：签发一次性 state + PKCE，然后 302 到 GitHub。
 *
 * 失败时不回 JSON（用户是在导航，不是 fetch），而是带着 `?auth=` 回到站内页面，
 * 由评论区把原因显示成人话。
 */
const handleGithubAuthorize = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get('next'));
  if (!githubConfigured(env)) {
    log.warn(...EVENTS.githubFailed, { reason: 'not-configured' });
    return redirectTo(withQuery(next, 'auth=unavailable'));
  }

  const state = randomToken();
  const verifier = randomToken();
  const cookie = oauthStateCookie(encodeOAuthState({ state, verifier, next }));
  const stub = isGithubStub(env);
  log.info(...EVENTS.githubStart, { next, stub });

  // 桩模式：不进 github.com，直接带一个假 code 回到自己的回调，把整条链路（含 state
  // 校验与建号发会话）在本地与 CI 里跑通
  if (stub) {
    const target = new URL(oauthRedirectUri(request));
    target.searchParams.set('code', `stub-${randomToken().slice(0, 12)}`);
    target.searchParams.set('state', state);
    return redirectTo(target.toString(), cookie);
  }

  const challenge = await challengeFor(verifier);
  const authorizeUrl = buildAuthorizeUrl({
    clientId: env.GITHUB_CLIENT_ID ?? '',
    redirectUri: oauthRedirectUri(request),
    state,
    challenge
  });
  return redirectTo(authorizeUrl, cookie);
};

/**
 * GitHub 回调：校验 state → 换 token → 取身份 → 建号 → 发会话 → 回跳。
 *
 * 不校验 Origin：这一步是 GitHub 302 过来的顶层导航，带的是 GitHub 的 Origin（没有
 * 我们自己的 Origin 头），防 CSRF 靠的是 state 与 cookie 比对。
 */
const handleGithubCallback = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  const url = new URL(request.url);
  const state = decodeOAuthState(parseCookies(request.headers.get('cookie'))[OAUTH_STATE_COOKIE]);
  const clearState = clearOAuthStateCookie();

  // state 对不上就什么都不做：不回跳它给的 next（那正是要防的开放重定向）
  if (!state || state.state !== url.searchParams.get('state')) {
    log.warn(...EVENTS.githubFailed, { reason: 'state-mismatch', hadCookie: state !== null });
    return redirectTo('/?auth=state', clearState);
  }

  const deny = url.searchParams.get('error');
  if (deny) {
    log.info(...EVENTS.githubFailed, { reason: 'denied', error: deny, next: state.next });
    return redirectTo(withQuery(state.next, 'auth=denied'), clearState);
  }

  const code = url.searchParams.get('code');
  if (!code) {
    log.warn(...EVENTS.githubFailed, { reason: 'missing-code', next: state.next });
    return redirectTo(withQuery(state.next, 'auth=failed'), clearState);
  }

  let profile;
  // 邮箱是附加信息：拿不到（用户取消授权 / 接口失败）只记 null，不影响登录
  let email: string | null = null;
  if (isGithubStub(env)) {
    profile = stubProfile(code);
  } else {
    const exchanged = await exchangeCode(env, {
      code,
      verifier: state.verifier,
      redirectUri: oauthRedirectUri(request)
    });
    if (!exchanged.ok) {
      // githubError 是 GitHub 的错误码（如 bad_verification_code / incorrect_client_credentials），
      // 不是秘密 —— 记下来才能分清「凭据配错」与「用户那边码过期」
      const misconfigured = isCredentialError(exchanged.error);
      log.warn(...EVENTS.githubFailed, {
        reason: misconfigured ? 'credentials-invalid' : 'exchange-failed',
        githubError: exchanged.error,
        next: state.next
      });
      // 我们配错了 → 「暂时不可用」（重试没用）；否则是用户侧的码过期/重放 → 「请重试」
      return redirectTo(withQuery(state.next, misconfigured ? 'auth=unavailable' : 'auth=failed'), clearState);
    }
    profile = await fetchProfile(exchanged.token);
    if (profile) email = await fetchPrimaryEmail(exchanged.token);
  }
  if (!profile) {
    log.warn(...EVENTS.githubFailed, { reason: 'profile-failed', next: state.next });
    return redirectTo(withQuery(state.next, 'auth=failed'), clearState);
  }

  const now = new Date().toISOString();
  const user = await upsertGithubUser(env.DB, {
    githubId: profile.id,
    username: profile.login,
    // 只记「有没有拿到」，不记邮箱本身 —— 日志里不该出现 PII
    email,
    avatarUrl: profile.avatarUrl,
    now
  });
  if (!user) {
    log.error(...EVENTS.githubFailed, { reason: 'store-failed', githubId: profile.id });
    return redirectTo(withQuery(state.next, 'auth=failed'), clearState);
  }

  log.info(...EVENTS.githubOk, {
    userId: user.id,
    login: profile.login,
    hasEmail: email !== null,
    // 首次登录会带地理信息（与评论一样只写库、不返回）
    returning: user.created_at !== now,
    country: clientContext(request).country,
    next: state.next
  });

  const token = await signToken({ uid: user.id, iat: Math.floor(Date.now() / 1000) }, env.SESSION_SECRET);
  return redirectTo(withQuery(state.next, 'auth=ok'), clearState, ...sessionCookieHeaders(token));
};

/**
 * 工具页浏览量（UV）。
 *
 * 静态页由资源层直接返回、不进 Worker，所以计数只能由页面上的一个信标 POST 触发。
 * 好处是爬虫与预取不会执行脚本、也就不会污染计数 —— 统计到的基本是真人。
 *
 * 去重在前端 localStorage（工具 slug → visitorId），同一个工具在中文页与英文页
 * 共用一个 slug，所以两边显示的是同一个数字。服务端只负责 +1，`visitorId` 不落库。
 *
 * 计数落 D1 的 `toolstack_pv`（2026-11-24 从 KV 迁过来，原因见 `lib/pv.ts` 顶部）：
 * 一次浏览只写 1 行，自增是单语句原子操作，并发不丢数。
 *
 * 只接受 `isToolSlug()` 认得的真实工具名：否则任何人都能往表里刷出一堆脏行。
 * 公开写接口再留一道 isolate 内存限流：60 次/分钟/IP 对真人绰绰有余，
 * 冷启动会重置 —— 目标是挡脚本，不是精确配额。
 */
const PV_MAX_PER_MINUTE = 60;
const PV_WINDOW_MS = 60 * 1000;
const pvHits = new Map<string, { count: number; resetAt: number }>();

const allowPvHit = (ip: string): boolean => {
  const now = Date.now();
  const entry = pvHits.get(ip);
  if (!entry || entry.resetAt < now) {
    pvHits.set(ip, { count: 1, resetAt: now + PV_WINDOW_MS });
    return true;
  }
  if (entry.count >= PV_MAX_PER_MINUTE) return false;
  entry.count += 1;
  return true;
};

const handlePvHit = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail('bad-request', 400);
  }
  const slug = (payload as { slug?: unknown } | null)?.slug;
  if (!isToolSlug(slug)) return fail('bad-request', 400);

  const ip = clientIpFrom(request.headers.get('cf-connecting-ip')) ?? 'unknown';
  if (!allowPvHit(ip)) {
    log.warn('站内统计', 'pv.rate_limited', { slug });
    return fail('too-many-requests', 429, { retryAfter: 60 }, { headers: { 'retry-after': '60' } });
  }

  const count = await bumpPvCount(env.DB, slug, new Date().toISOString());
  log.info('站内统计', 'pv.hit', { slug, count });
  return ok({ slug, count });
};

/**
 * 浏览量表。
 *
 * 不带 `slug`：全站表，给首页排序用（一条 SQL 拿全部行），缓存 60 秒。
 * 带 `slug`：单个工具，给工具页展示用，缓存 30 秒。
 *
 * 两个分支都只读 `toolstack_pv`，与计数写入是同一张表 —— 新数据下一次请求就能看到，
 * 不像 KV 那样要等边缘缓存过期。
 */
const handlePvCounts = async (request: Request, env: Env): Promise<Response> => {
  const slug = new URL(request.url).searchParams.get('slug');
  if (slug !== null) {
    if (!isToolSlug(slug)) return fail('bad-request', 400);
    return ok(
      { slug, count: await readPvCount(env.DB, slug) },
      { headers: { 'cache-control': 'public, max-age=30' } }
    );
  }
  return ok(await readPvCounts(env.DB), { headers: { 'cache-control': 'public, max-age=60' } });
};

const handleListComments = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  const url = new URL(request.url);
  const tool = validateToolKey(url.searchParams.get('tool'));
  if (!tool.ok) return fail(tool.code, 400);
  const request_ = normalisePage(url.searchParams.get('page'), url.searchParams.get('pageSize'));

  const locale = requestLocale(url, request);
  // 查看者身份只用于算 canDelete（能否删除由服务端判定，前端不猜）
  const viewerId = await currentUserId(request, env);
  const { page, items } = await listComments(env.DB, tool.value, request_, locale, viewerId, Date.now());
  log.info(...EVENTS.commentListed, {
    tool: tool.value,
    locale,
    page: page.page,
    pageSize: page.pageSize,
    total: page.total,
    returned: items.length
  });
  return ok({
    tool: tool.value,
    page: {
      page: page.page,
      pageSize: page.pageSize,
      total: page.total,
      pages: page.pages,
      hasPrev: page.hasPrev,
      hasNext: page.hasNext
    },
    items
  });
};

const handleCreateComment = async (
  request: Request,
  env: Env,
  log: Logger,
  ctx: ExecutionContext
): Promise<Response> => {
  const url = new URL(request.url);
  if (!originAllowed(request, env)) {
    log.warn(...EVENTS.originBlocked, { path: '/api/client/comments', origin: request.headers.get('origin'), allowed: env.ALLOWED_ORIGIN ?? '' });
    return fail('origin-not-allowed', 403);
  }

  const userId = await currentUserId(request, env);
  if (userId === null) {
    log.info(...EVENTS.commentRejected, { reason: 'login-required' });
    return fail('login-required', 401);
  }

  const body = await readJson(request);
  const tool = validateToolKey(body.tool);
  if (!tool.ok) return fail(tool.code, 400, { message: validationMessage[tool.code] });
  const content = validateContent(body.content);
  if (!content.ok) return fail(content.code, 400, { message: validationMessage[content.code] });

  let parentId: number | null = null;
  if (body.parentId !== undefined && body.parentId !== null) {
    const candidate = Number(body.parentId);
    if (!Number.isInteger(candidate) || candidate <= 0) return fail('parent-invalid', 400);
    // 只能回复「同一页面下、已公开」的评论；**任意层级都可以回复**。
    // 展示是扁平的（每条只展示自己 + 直接父内容），所以回复套多少层都渲染得出来。
    const parent = await findVisibleParent(env.DB, candidate, tool.value);
    if (!parent) return fail('parent-invalid', 400);
    parentId = candidate;
  }

  const user = await findUserById(env.DB, userId);
  if (!user) return fail('login-required', 401);

  const day = utcDay();
  const now = new Date().toISOString();

  // 每日上限是明确的硬限制：这里是拒绝写入
  const postedToday = await countCommentsForUserToday(env.DB, userId, day);
  if (postedToday >= DAILY_COMMENT_LIMIT) {
    log.warn(...EVENTS.limitTripped, { limit: 'daily-comments', userId, used: postedToday, per: 'day', day });
    return fail('daily-limit', 429);
  }

  // 敏感词前置拦截：命中就**不入库、不占额度、不调模型**，直接拒绝。
  // 词表由管理员在后台整份上传（见 migrations 与 server/lib/sensitive-words.ts）。
  // 提示不告诉用户命中哪一类：那等于把词表结构泄给刷词的人。
  // 日志只记分类与长度，不记命中的词、也不记评论原文。
  const hit = await scanSensitiveWord(env.DB, normalizeForMatch(content.value));
  if (hit) {
    log.warn('评论命中敏感词', 'comment.banned-word', {
      tool: tool.value,
      userId,
      category: hit.category,
      contentLength: content.value.length
    });
    return fail('banned-content', 400);
  }

  // 2026-10-25 起不再调用 AI 审核：落库即公开（status 恒为 approved）。
  // 上面的敏感词前置拦截与每日上限仍然保留 —— 它们是硬闸门，不是「审核」。
  const client = clientContext(request);

  const id = await insertComment(env.DB, {
    tool: tool.value,
    userId,
    parentId,
    content: content.value,
    status: 'approved',
    ip: client.ip,
    country: client.country,
    city: client.city,
    now,
    day
  });

  log.info(...EVENTS.commentCreated, {
    commentId: id,
    tool: tool.value,
    userId,
    isReply: parentId !== null,
    contentLength: content.value.length,
    country: client.country,
    city: client.city
  });

  const stored = await getCommentById(env.DB, id);
  const locale = requestLocale(url, request);
  const comment = stored ? toPublicComment(stored, locale, userId) : null;

  return ok({
    status: 'approved',
    comment,
    remaining: Math.max(0, DAILY_COMMENT_LIMIT - (await countCommentsForUserToday(env.DB, userId, day)))
  });
};

/**
 * 删除自己的评论（限 24 小时内）。
 *
 * 这是唯一允许的「修改」操作：评论内容不可编辑。删除是**物理删除** —— 整楼（自己 + 挂在
 * 它下面的回复）一起从库里消失，见 `deleteCommentTree`。
 *
 * 幂等：行不存在时也当成功。物理删除之后「行不存在」无法区分「自己刚删过」和「从未存在」，
 * 而重复点击/网络重试不该报错 —— 目标状态反正已经达成。
 */
const handleDeleteComment = async (request: Request, env: Env, log: Logger, id: number): Promise<Response> => {
  if (!originAllowed(request, env)) {
    log.warn(...EVENTS.originBlocked, { path: `/api/client/comments/${id}`, origin: request.headers.get('origin'), allowed: env.ALLOWED_ORIGIN ?? '' });
    return fail('origin-not-allowed', 403);
  }

  const viewerId = await currentUserId(request, env);
  if (viewerId === null) {
    log.info(...EVENTS.commentDeleteRefused, { commentId: id, reason: 'login-required' });
    return fail('login-required', 401);
  }

  const row = await findCommentForDelete(env.DB, id);
  if (!row) {
    log.info(...EVENTS.commentDeleteRefused, { commentId: id, reason: 'not-found' });
    return ok({ id, deleted: true });
  }
  if (row.user_id !== viewerId) {
    log.warn(...EVENTS.commentDeleteRefused, { commentId: id, reason: 'not-owner', owner: row.user_id, viewer: viewerId });
    return fail('not-owner', 403);
  }
  if (!canDeleteOwnComment(row, viewerId, Date.now())) {
    log.warn(...EVENTS.commentDeleteRefused, { commentId: id, reason: 'window-expired', windowHours: DELETE_WINDOW_HOURS });
    return fail('delete-window-expired', 403);
  }

  const removed = await deleteCommentTree(env.DB, id);
  const locale = requestLocale(new URL(request.url), request);
  log.info(...EVENTS.commentDeleted, {
    commentId: id,
    tool: row.tool,
    userId: viewerId,
    wasReply: row.parent_id !== null,
    removed,
    locale
  });
  return ok({ id, deleted: true });
};

/* -------------------------------------------------------------------------- */
/* 后台管理                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * 后台身份只认 `toolstack_admin`（`Path=/`，同 host），与前台会话完全无关：
 * 前台 cookie 是 `toolstack_session`、`Path=/api/client`，两者的令牌判别字段也不同（`uid` vs `k`）。
 *
 * 三个拒绝点是三种完全不同的排查方向（未登录 / 口令没配 / 被限流），所以这里只回答
 * 「是不是管理员」，具体原因由各自的调用点打不同的日志。
 */
const isAdmin = async (request: Request, env: Env, now: number = Date.now()): Promise<boolean> => {
  const payload = await verifyAdminToken(readAdminToken(request), env.SESSION_SECRET, now);
  if (payload === null) return false;
  /*
   * 令牌签名与过期都合法，还要再比一次**凭据版本**：令牌里记着签发时的 `updated_at`，
   * 而改密 / 改账号都会刷新它。对不上说明这是一张"改凭据之前签发的旧票" ——
   * 口令泄漏后的止血动作必须立即生效，不能等 12 小时自然过期。
   *
   * 代价是每个后台请求多一次单行主键查询（~1ms）；后台只有一个账号、请求量极小，
   * 换来的是"改完即失效"这个确定结论。
   */
  const stored = await readAdminCredentialRow(env.DB);
  if (stored === null) return false;
  return isAdminSessionCurrent(payload.v, stored.updated_at);
};

/** 口令有没有配。没配就不该比对（否则「没配」会退化成「空口令能登录」）。 */
/** 后台接口的统一鉴权闸：未通过一律 401，且不返回任何数据。 */
const requireAdmin = async (request: Request, env: Env, log: Logger): Promise<Response | null> => {
  if (await isAdmin(request, env)) return null;
  log.warn(...EVENTS.adminForbidden, { reason: 'not-authenticated' });
  return fail('admin-unauthorized', 401, { message: '后台会话已失效，请重新登录。' });
};

/** 后台写操作的动作方：日志里记下 IP（打码），出事时能对上别处的痕迹。 */
const adminActor = (request: Request): { ip: string | null } => ({ ip: clientContext(request).ip });

/**
 * `POST /api/admin/login`：固定用户名 + 固定口令。
 *
 * 顺序刻意如此，每一步都能单独解释：
 * 1. **来源校验**：与评论写接口同一套纵深防御（同源 + SameSite 之外再比一次 Origin）；
 * 2. **先看限流**：被锁的 IP 连凭据都不比对 —— 既省 CPU，也不给暴力破解留下任何反馈差异；
 * 3. **再看向口令配没配**：没配就 503，绝不拿空串去比对；
 * 4. **常数时间比对**，失败才计数（限流命中时不能再记，否则锁会自我续期永不解除）。
 */
/**
 * 读后台凭据；库里还没有就**种下初始账号**（`admin` / `admin`）。
 *
 * 为什么要种而不是要求运维先跑一条 SQL：后台现在挂在主站 `/admin`，是「打开就能登录」的
 * 入口，第一次部署完却登不进去会让人以为坏了。种完之后一切以库为准，页面上可改。
 *
 * `mustChange` 只用于**提示**，不做硬拦截 —— 拦下来会让「先登进去看一眼」变成不可能，
 * 而后台本身还有 12 小时会话 + 限流兜底。
 */
const ensureAdminCredentials = async (
  db: D1Database,
  log: Logger
): Promise<{ username: string; passwordHash: string; mustChange: boolean; updatedAt: string }> => {
  const existing = await readAdminCredentialRow(db);
  if (existing) {
    return {
      username: existing.username,
      passwordHash: existing.password_hash,
      mustChange: existing.must_change === 1,
      updatedAt: existing.updated_at
    };
  }
  const passwordHash = await hashAdminPassword(DEFAULT_ADMIN_PASSWORD);
  const now = new Date().toISOString();
  await saveAdminCredentials(db, {
    username: DEFAULT_ADMIN_USERNAME,
    passwordHash,
    mustChange: true,
    now
  });
  log.warn('后台凭据已初始化', 'admin.credentials.seeded', { username: DEFAULT_ADMIN_USERNAME });
  return { username: DEFAULT_ADMIN_USERNAME, passwordHash, mustChange: true, updatedAt: now };
};

const handleAdminLogin = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  if (!originAllowed(request, env)) {
    log.warn(...EVENTS.originBlocked, { path: '/api/admin/login', origin: request.headers.get('origin'), allowed: env.ALLOWED_ORIGIN ?? '' });
    return fail('origin-not-allowed', 403);
  }

  const now = Date.now();
  const window = adminLoginWindow(now);
  const client = clientContext(request);
  const fails = await readAdminFails(env.DB, window, client.ip);
  const left = adminAttemptsLeft(fails);

  if (left <= 0) {
    const retryAfter = secondsUntilNextAdminWindow(now);
    log.warn(...EVENTS.adminLoginLocked, { window, fails, retryAfter, ip: maskIp(client.ip) });
    return fail(
      'admin-locked',
      429,
      {
        message: `尝试次数过多，请 ${Math.ceil(retryAfter / 60)} 分钟后再试。`,
        retryAfter
      },
      { headers: { 'retry-after': String(retryAfter) } }
    );
  }

  const stored = await ensureAdminCredentials(env.DB, log);
  const body = await readJson(request);
  const submitted = readAdminCredentials(body);
  /*
   * 两次校验都执行（不用 && 短路），否则「用户名错」会比「用户名对但口令错」快，
   * 等于免费告诉试探者用户名猜对了。
   */
  const usernameOk = await constantTimeEqual(submitted.username.trim(), stored.username);
  const passwordOk = await verifyAdminPassword(submitted.password.trim(), stored.passwordHash);
  const matched = usernameOk && passwordOk;

  if (!matched) {
    await bumpAdminFail(env.DB, window, client.ip, new Date(now).toISOString());
    // 只记用户名与剩余次数，绝不记口令（logger 的字段名兜底也会把 password 打成 ***）
    log.warn(...EVENTS.adminLoginFailed, {
      username: submitted.username.slice(0, 32),
      attemptsLeft: Math.max(0, left - 1),
      ip: maskIp(client.ip)
    });
    return fail('admin-bad-credentials', 401, {
      message: '用户名或口令不正确。',
      attemptsLeft: Math.max(0, left - 1)
    });
  }

  // 成功即证明是本人，清掉本窗口的失败痕迹
  await clearAdminFails(env.DB, window, client.ip);
  const token = await signAdminToken(env.SESSION_SECRET, stored.updatedAt, now);
  log.info(...EVENTS.adminLoginOk, { ip: maskIp(client.ip), maxAgeSeconds: ADMIN_SESSION_MAX_AGE });
  return ok({ authenticated: true, expiresIn: ADMIN_SESSION_MAX_AGE }, { cookies: [adminCookie(token)] });
};

/**
 * `PATCH /api/admin/credentials`：在后台里改用户名与口令。
 *
 * 必须带**当前口令**：会话 cookie 若被劫持，攻击者拿不到当前口令就改不掉凭据，
 * 也就无法把真正的管理员锁在门外。
 *
 * 改完**所有旧会话立即失效**（凭据版本变了，见 `isAdmin` 的版本比对），包括可能的
 * 其他设备；正在操作的这一张由服务端当场换发新令牌，管理员本人不会被自己的安全动作踢下线。
 * 这对"口令泄漏后改口令止血"是关键：旧票如果还能用，改口令就只是给攻击者添麻烦。
 *
 * 字段都可选：只传 `username` 就是改用户名，只传 `newPassword` 就是改口令。
 */
const handleAdminCredentialsUpdate = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  const gate = await requireAdmin(request, env, log);
  if (gate) return gate;
  if (!originAllowed(request, env)) {
    log.warn(...EVENTS.originBlocked, { path: '/api/admin/credentials', origin: request.headers.get('origin'), allowed: env.ALLOWED_ORIGIN ?? '' });
    return fail('origin-not-allowed', 403);
  }

  const stored = await ensureAdminCredentials(env.DB, log);
  const body = await readJson(request);
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  if (!(await verifyAdminPassword(currentPassword.trim(), stored.passwordHash))) {
    log.warn(...EVENTS.adminCredentialsRejected, { reason: 'bad-current-password' });
    return fail('admin-bad-credentials', 401, { message: '当前口令不正确。' });
  }

  const rawUsername = typeof body.username === 'string' ? body.username.trim() : '';
  const nextUsername = rawUsername === '' ? stored.username : normaliseAdminUsername(rawUsername);
  if (!nextUsername) {
    return fail('admin-invalid-username', 400, { message: '用户名需为 3–32 位字母、数字、点、下划线或连字符。' });
  }

  let passwordHash = stored.passwordHash;
  let passwordChanged = false;
  if (typeof body.newPassword === 'string' && body.newPassword !== '') {
    const password = validateAdminPassword(body.newPassword);
    if (!password) {
      return fail('admin-weak-password', 400, { message: `新口令需 ${ADMIN_PASSWORD_MIN}–128 位，且不能全是空白。` });
    }
    passwordHash = await hashAdminPassword(password);
    passwordChanged = true;
  }

  // 改过口令就不再是「初始口令」；只改用户名则保持原提示
  const mustChange = passwordChanged ? false : stored.mustChange;
  // 写库时间戳同时是新的会话版本：严格递增，否则同一毫秒内的两次修改会让旧令牌重新"对上"。
  const now = nextCredentialTimestamp(stored.updatedAt);
  await saveAdminCredentials(env.DB, {
    username: nextUsername,
    passwordHash,
    mustChange,
    now
  });

  // 旧令牌已随版本变更作废，给当前浏览器换发一张新的，管理员不必重新登录。
  const token = await signAdminToken(env.SESSION_SECRET, now, Date.now());
  log.info(...EVENTS.adminCredentialsUpdated, { username: nextUsername, passwordChanged, sessionsRevoked: true });
  return ok({ username: nextUsername, mustChange, passwordChanged }, { cookies: [adminCookie(token)] });
};

const handleAdminLogout = async (): Promise<Response> =>
  ok({ authenticated: false }, { cookies: [clearAdminCookie()] });

/**
 * `GET /api/admin/session`：只回答「当前会话还能不能用」。
 *
 * **不续期**（后台会话是固定 12 小时，服务端按 `iat` 判过期，见 admin-rules.ts）。
 * 页面加载时先打这一发，401/`authenticated:false` 就显示登录表单。
 */
const handleAdminSession = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  const authenticated = await isAdmin(request, env);
  log.info(...EVENTS.adminSessionChecked, { authenticated });
  if (!authenticated) return ok({ authenticated: false });
  // 顺带把用户名与「是否还在用初始口令」带回去：后台要在页面上提示尽快修改
  const stored = await ensureAdminCredentials(env.DB, log);
  return ok({ authenticated: true, username: stored.username, mustChange: stored.mustChange });
};

/** `GET /api/admin/overview`：概览统计。一次并发查完，都是带索引的简单聚合。 */
const handleAdminOverview = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  const gate = await requireAdmin(request, env, log);
  if (gate) return gate;

  const now = Date.now();
  const [statusCounts, users, today, recent, topTools] = await Promise.all([
    countCommentsByStatus(env.DB),
    countUsers(env.DB),
    countCommentsSince(env.DB, utcDayStartIso(now)),
    countCommentsSince(env.DB, recentWindowStartIso(now)),
    topToolsSince(env.DB, recentWindowStartIso(now), ADMIN_TOP_TOOLS)
  ]);

  // 三个键恒定存在（缺的补 0），前端不必为「这个状态今天还没有评论」写兜底。
  // 新评论恒为 approved；pending / rejected 只可能来自历史数据。
  const byStatus = { pending: 0, approved: 0, rejected: 0, ...statusCounts };
  const total = Object.values(byStatus).reduce((sum, count) => sum + count, 0);

  log.info(...EVENTS.adminOverviewRead, {
    total,
    today,
    users
  });

  return ok({
    comments: {
      total,
      byStatus,
      today,
      recentDays: ADMIN_RECENT_DAYS,
      recent
    },
    users,
    topTools,
    generatedAt: new Date(now).toISOString()
  });
};

/**
 * `GET /api/admin/comments`：评论列表。
 *
 * 三个过滤条件都是**认不出就回落**而不是报错：后台是人的入口，URL 里一个脏值不该让
 * 页面白屏。搜索词先按 `escapeLike` 转义再包 `%`，否则 `q=%` 会变成全表扫描。
 */
const handleAdminQueue = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  const gate = await requireAdmin(request, env, log);
  if (gate) return gate;

  const url = new URL(request.url);
  const status: AdminQueueStatus = normaliseQueueStatus(url.searchParams.get('status'));
  const tool = normaliseToolFilter(url.searchParams.get('tool'));
  const search = normaliseSearch(url.searchParams.get('q'));
  const requested = normalisePage(
    url.searchParams.get('page'),
    url.searchParams.get('pageSize') ?? ADMIN_PAGE_SIZE_DEFAULT
  );

  const { page, items } = await listCommentsForAdmin(env.DB, {
    status,
    tool,
    like: search === '' ? '' : `%${escapeLike(search)}%`,
    page: requested
  });

  log.info(...EVENTS.adminQueueListed, {
    status,
    tool: tool === '' ? 'all' : tool,
    hasSearch: search !== '',
    page: page.page,
    total: page.total,
    returned: items.length
  });

  return ok({
    status,
    statuses: ADMIN_QUEUE_STATUSES,
    tool: tool === '' ? null : tool,
    search,
    page: {
      page: page.page,
      pageSize: page.pageSize,
      total: page.total,
      pages: page.pages,
      hasPrev: page.hasPrev,
      hasNext: page.hasNext
    },
    // 后台界面是中文单语，所以地理位置直接按 zh 本地化
    items: items.map((row) => toAdminComment(row, 'zh'))
  });
};

/** 后台展示用的摘要：条数 + 分类分布，空表时给「上传即启用」的引导。 */
const sensitiveSummaryText = (stats: SensitiveWordStats): string =>
  stats.total === 0
    ? '当前没有词表：不会拦截任何评论。上传一份 txt 即可启用。'
    : `当前 ${stats.total} 个词（${stats.categories
        .map((item) => `${sensitiveCategoryLabel(item.category)} ${item.count}`)
        .join(' · ')}）。命中任意一类就拒绝评论。`;

/**
 * `GET /api/admin/sensitive-words`：当前词数、分类统计与展示用摘要。
 */
const handleAdminSensitiveWordStats = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  const gate = await requireAdmin(request, env, log);
  if (gate) return gate;
  const stats = await sensitiveWordStats(env.DB);
  return ok({ ...stats, summary: sensitiveSummaryText(stats) });
};

/**
 * `PUT /api/admin/sensitive-words`：整份覆盖词表（body: `{ text }`）。
 *
 * 上传的 txt 就是「当前全部词」，增量合并会让删词变得不可能。解析与规范化在
 * `server/lib/sensitive-words.ts`；这里只做体积闸门与落库。
 */
const handleAdminSensitiveWordUpload = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  if (!originAllowed(request, env)) {
    log.warn(...EVENTS.originBlocked, {
      path: '/api/admin/sensitive-words',
      origin: request.headers.get('origin'),
      allowed: env.ALLOWED_ORIGIN ?? ''
    });
    return fail('origin-not-allowed', 403);
  }
  const gate = await requireAdmin(request, env, log);
  if (gate) return gate;

  const body = await readJson(request);
  const text = typeof body.text === 'string' ? body.text : '';
  // 5000 词 × 平均 20 字 ≈ 100KB；512KB 足够容纳原始写法与空行，再大就是异常输入
  if (text.length > 512 * 1024) return fail('payload-too-large', 413);

  const parsed = parseSensitiveWordList(text);
  await replaceSensitiveWords(env.DB, parsed.entries, new Date().toISOString());
  log.info('敏感词表已更新', 'admin.sensitive-words.updated', {
    total: parsed.entries.length,
    skipped: parsed.skipped,
    truncated: parsed.truncated
  });
  // 重新查一次统计再回给前端：分类分布由服务端算，前端不自己拼
  const stats = await sensitiveWordStats(env.DB);
  return ok({
    total: parsed.entries.length,
    skipped: parsed.skipped,
    truncated: parsed.truncated,
    limit: SENSITIVE_WORD_LIMIT,
    summary: sensitiveSummaryText(stats)
  });
};

/**
 * `GET /api/admin/sensitive-words/export`：下载当前词表。
 *
 * 输出与上传格式一致（`# 分类名` + 每行一个词），下载后可直接再上传覆盖。
 * 用 cookie 鉴权：浏览器点链接会自带，所以不走 JSON 包装。
 */
const handleAdminSensitiveWordExport = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  const gate = await requireAdmin(request, env, log);
  if (gate) return gate;
  const text = await exportSensitiveWords(env.DB);
  const headers = new Headers({
    'content-type': 'text/plain; charset=utf-8',
    'content-disposition': 'attachment; filename="sensitive-words.txt"',
    'cache-control': 'no-store'
  });
  return new Response(text, { headers });
};

/**
 * `DELETE /api/admin/sensitive-words`：清空词表（停用拦截）。
 */
const handleAdminSensitiveWordClear = async (request: Request, env: Env, log: Logger): Promise<Response> => {
  if (!originAllowed(request, env)) {
    log.warn(...EVENTS.originBlocked, {
      path: '/api/admin/sensitive-words',
      origin: request.headers.get('origin'),
      allowed: env.ALLOWED_ORIGIN ?? ''
    });
    return fail('origin-not-allowed', 403);
  }
  const gate = await requireAdmin(request, env, log);
  if (gate) return gate;
  await clearSensitiveWords(env.DB);
  log.info('敏感词表已清空', 'admin.sensitive-words.cleared', {});
  const stats = await sensitiveWordStats(env.DB);
  return ok({ ...stats, summary: sensitiveSummaryText(stats) });
};

/**
 * `DELETE /api/admin/comments/:id`：管理员删除。
 *
 * 与作者自删**同一套落库动作**：物理删除整楼（见 `deleteCommentTree`），行不再留在库里，
 * 后台列表因此不需要「已删除」这一档。差别只在日志里记的是管理员动作，而作者自删走
 * `/api/client/comments/:id` 且限 24 小时。
 */
const handleAdminDeleteComment = async (
  request: Request,
  env: Env,
  log: Logger,
  id: number
): Promise<Response> => {
  if (!originAllowed(request, env)) {
    log.warn(...EVENTS.originBlocked, { path: `/api/admin/comments/${id}`, origin: request.headers.get('origin'), allowed: env.ALLOWED_ORIGIN ?? '' });
    return fail('origin-not-allowed', 403);
  }

  const gate = await requireAdmin(request, env, log);
  if (gate) return gate;

  const row = await findCommentBrief(env.DB, id);
  if (!row) {
    log.info(...EVENTS.adminActionRefused, { commentId: id, reason: 'not-found', action: 'delete' });
    return fail('not-found', 404);
  }

  const removed = await deleteCommentTree(env.DB, id);
  log.info(...EVENTS.adminCommentDeleted, {
    commentId: id,
    tool: row.tool,
    from: row.status,
    removed,
    ip: maskIp(adminActor(request).ip)
  });
  return ok({ id, deleted: true, changed: true });
};

/* -------------------------------------------------------------------------- */
/* 路由                                                                        */
/* -------------------------------------------------------------------------- */

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    // 入口闸门：扫描器/漏洞探测（`wp-admin`、`.env`、`*.php`…）与已知坏 UA 在这里
    // 直接回 4xx，连 logger 都不建。规则与判据见 server/lib/scanner-guard.ts。
    const scanBlocked = scannerResponseFor(request, url.pathname);
    if (scanBlocked) return scanBlocked;
    const path = url.pathname.replace(/\/+$/, '') || '/api';
    const method = request.method.toUpperCase();
    const startedAt = Date.now();
    const client = clientContext(request);

    /*
     * 2026-10-24 起**不再按 host 分前台/后台**：`admin.` 子域已下线，
     * 前台与后台都在同一个 host 上，靠路径区分（`/admin` 页面、`/api/admin/*` 接口）。
     * 于是原先成对出现的 `adminSide` 判断全部删掉了。
     */

    // 每个请求一个 id，把这次请求的所有日志串起来；trace 里也能对上。
    // `host` 也进日志：自定义域名（apex / www）与 workers.dev 预览域名落的是同一个 Worker，
    // 排查时「这次请求从哪个域名进来」是第一顺位信息。
    const requestId = crypto.randomUUID();
    const log = createLogger({
      requestId,
      method,
      path,
      host: url.host,
      ip: maskIp(client.ip),
      country: client.country,
      city: client.city
    });
    log.info(...EVENTS.requestStart, { query: url.search || undefined });

    const respond = (response: Response): Response => {
      const level = response.status >= 500 ? 'error' : response.status >= 400 ? 'warn' : 'info';
      // 先把事件对取出来再调用：直接对三元表达式做展开，TS 会丢掉元组类型
      const [event, code] = level === 'info' ? EVENTS.requestDone : EVENTS.requestRejected;
      log[level](event, code, {
        status: response.status,
        durationMs: Date.now() - startedAt
      });
      // 把 requestId 回给调用方，排查时可以直接拿去查日志
      const headers = new Headers(response.headers);
      headers.set('x-request-id', requestId);
      return new Response(response.body, { status: response.status, headers });
    };

    try {
      /*
       * 后台入口（`/admin*`）。
       *
       * 2026-10-24 起后台挂在**主站**的 `/admin` 上（`admin.` 子域已下线），所以这里不再
       * 有 host 分支：任何 host 都返回同一张静态单页。路径列进了 `run_worker_first`
       * （见 wrangler.toml），否则资源层会直接把 `dist/admin/index.html` 发出去、
       * 我们就没机会清旧 cookie。
       *
       * SPA 兜底：`/admin/<任意>` 都回同一张页面（它只有一个视图，没有客户端路由）。
       */
      if (path === '/admin' || path.startsWith('/admin/')) {
        if (method !== 'GET' && method !== 'HEAD') return respond(fail('method-not-allowed', 405));
        // 历史遗留：旧版后台 cookie 曾落在 `/api/admin` 路径上，顺手清掉
        const legacyCookies = [clearLegacyAdminCookie()];
        /*
         * 交给资源层去取那张静态单页。
         *
         * ⚠️ **不要**把路径改写成 `/admin/index.html`（本地实测踩到）：资源层的
         * `html_handling` 会把 `/admin/index.html` **307 回 `/admin/`**，而 `/admin/` 又
         * 被本 Worker 接住、再改写成 index.html —— 一个无限重定向环，浏览器报
         * 「重定向次数过多」。统一改写成目录路径 `/admin/`，索引文件由资源层自己解析。
         * SPA 兜底也顺带成立：`/admin/<任意>` 都落到同一张页面（它只有一个视图）。
         */
        const assetUrl = new URL(request.url);
        assetUrl.pathname = '/admin/';
        const assetResponse = await env.ASSETS.fetch(new Request(assetUrl, request));
        const headers = new Headers(assetResponse.headers);
        for (const cookie of legacyCookies) headers.append('set-cookie', cookie);
        return respond(new Response(assetResponse.body, { status: assetResponse.status, headers }));
      }

      /*
       * 接口路由：只按路径分，**不再按 host 分**（`admin.` 子域已于 2026-10-24 下线）。
       *
       *   /api/admin/*   后台接口，靠 `toolstack_admin` 会话鉴权
       *   其余 /api/*    前台公开接口（`/api/client/*`、`/api/pv`、`/api/health`）
       *
       * ⚠️ 旧的扁平路径（`/api/auth/*`、`/api/comments`）**不再保留别名**：
       * 同名路由留着等于两个入口两套断言。
       */

      /* ---- 后台接口（主站 /api/admin/*，靠登录会话鉴权） ------------------ */

      if (path === '/api/admin' || path.startsWith('/api/admin/')) {
        if (path === '/api/admin/session' && method === 'GET') return respond(await handleAdminSession(request, env, log));
        if (path === '/api/admin/login' && method === 'POST') return respond(await handleAdminLogin(request, env, log));
        if (path === '/api/admin/logout' && method === 'POST') return respond(await handleAdminLogout());
        if (path === '/api/admin/credentials' && method === 'PATCH') return respond(await handleAdminCredentialsUpdate(request, env, log));
        if (path === '/api/admin/overview' && method === 'GET') return respond(await handleAdminOverview(request, env, log));
        if (path === '/api/admin/comments' && method === 'GET') return respond(await handleAdminQueue(request, env, log));

        // 评论敏感词：读统计 / 整份覆盖 / 清空
        if (path === '/api/admin/sensitive-words') {
          if (method === 'GET') return respond(await handleAdminSensitiveWordStats(request, env, log));
          if (method === 'PUT') return respond(await handleAdminSensitiveWordUpload(request, env, log));
          if (method === 'DELETE') return respond(await handleAdminSensitiveWordClear(request, env, log));
          return respond(fail('method-not-allowed', 405));
        }
        // 下载词表：格式与上传一致，下载后可直接再上传覆盖
        if (path === '/api/admin/sensitive-words/export' && method === 'GET') {
          return respond(await handleAdminSensitiveWordExport(request, env, log));
        }

        // 单条评论：只保留 DELETE（物理删除整楼）。审核已下线，没有 PATCH 状态动作。
        const adminComment = /^\/api\/admin\/comments\/(\d+)$/.exec(path);
        if (adminComment) {
          const commentId = Number(adminComment[1]);
          if (method === 'DELETE') return respond(await handleAdminDeleteComment(request, env, log, commentId));
          return respond(fail('method-not-allowed', 405));
        }

        log.warn(...EVENTS.requestRejected, { reason: 'no-admin-route' });
        return respond(fail('not-found', 404));
      }

      /* ---- 前台接口（只在主站 host 上存在） ------------------------------- */

      if (path === '/api/health') {
        /*
         * 这是一个**未鉴权**的公开端点，所以它只回答「活着没」+「D1 通不通」，
         * 不回任何内部信息：
         * - 不返回评论条数：那是数据规模（公开端点不该泄漏）；
         * 内部状态仍然照常写进 Workers Logs（只有账号主人看得到），排查用日志，不用这个接口。
         * 探测用 `SELECT 1`：只验绑定通不通，不随表变大而变慢。
         */
        const probe = await env.DB.prepare('SELECT 1 AS reachable').first<{ reachable: number }>();
        log.info('健康检查', 'health.ok', {
          db: probe?.reachable === 1
        });
        return respond(ok({ db: probe?.reachable === 1 }));
      }

      // 浏览量：POST 记一次；GET 带 slug 取单个（工具页），不带 slug 取全表（首页排序）
      if (path === '/api/pv' && method === 'POST') return respond(await handlePvHit(request, env, log));
      if (path === '/api/pv' && method === 'GET') return respond(await handlePvCounts(request, env));

      if (path === '/api/client/auth/me' && method === 'GET') return respond(await handleMe(request, env, log));
      // 登录：只有 GitHub OAuth 两条（GET 顶层导航，不走 JSON 响应）
      if (path === '/api/client/auth/github' && method === 'GET') return handleGithubAuthorize(request, env, log);
      if (path === '/api/client/auth/github/callback' && method === 'GET') return handleGithubCallback(request, env, log);
      if (path === '/api/client/auth/logout' && method === 'POST') return respond(await handleLogout());

      if (path === '/api/client/comments' && method === 'GET') return respond(await handleListComments(request, env, log));
      if (path === '/api/client/comments' && method === 'POST') return respond(await handleCreateComment(request, env, log, ctx));

      // 作者自删：/api/client/comments/<id>。只允许 DELETE，且只删自己的、24 小时内
      const clientDelete = /^\/api\/client\/comments\/(\d+)$/.exec(path);
      if (clientDelete) {
        if (method === 'DELETE') return respond(await handleDeleteComment(request, env, log, Number(clientDelete[1])));
        return respond(fail('method-not-allowed', 405));
      }

      // 其余一律 404：非 /api/ 开头的请求根本不会路由到这里（那些路径都在 run_worker_first 里列了）
      log.warn(...EVENTS.requestRejected, { reason: 'no-route' });
      return respond(fail('not-found', 404));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.error(...EVENTS.requestFailed, { durationMs: Date.now() - startedAt, ...describeError(error) });
      return respond(fail('internal-error', 500, { message }));
    }
  }
} satisfies ExportedHandler<Env>;
