/**
 * 评论区的全部纯规则：输入校验、分页、头像、令牌与 cookie 编解码。
 *
 * 这一层不碰 D1、不碰 fetch、不碰 crypto —— 加密与网络在 `auth.ts` 里，
 * 因此本文件可以直接被 Node 加载并用 `npm run verify` 逐条断言。
 */

/* -------------------------------------------------------------------------- */
/* 限制                                                                        */
/* -------------------------------------------------------------------------- */

import { localisePlace, type PlaceLocale } from './places.ts';
// 限额常量的唯一来源在 shared/：前端（输入框 maxlength、删除时间窗文案）与断言脚本也读同一份
import {
  CONTENT_MAX,
  DAILY_COMMENT_LIMIT,
  DELETE_WINDOW_HOURS,
  DELETE_WINDOW_MS,
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX
} from '../../shared/comment-limits.ts';

// 服务端模块一直从本文件取这些常量（`import { PAGE_SIZE_MAX } from './rules.ts'`），
// 这里原样再导出，调用方不用改
export { CONTENT_MAX, DAILY_COMMENT_LIMIT, DELETE_WINDOW_HOURS, DELETE_WINDOW_MS, PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX };

/* -------------------------------------------------------------------------- */
/* 客户端身份与来源                                                            */
/* -------------------------------------------------------------------------- */

/**
 * 客户端 IP 的**唯一来源**是 Cloudflare 注入的 `cf-connecting-ip`。
 *
 * 绝不读 `x-forwarded-for` / `x-real-ip`：那两个头客户端可以自己塞，用来伪造限流身份 ——
 * 换一个假 IP 就等于重开每分钟的额度。Cloudflare 会用自己的值覆盖 `cf-connecting-ip`，
 * 所以只有它可信。⚠️ 曾经还有一条边缘 WAF 规则专门拦「自带这些头」的请求，2026-10-12 已随
 * WAF 整体删除 —— 现在「只认这一个头」本身就是唯一的保护，别在任何地方改成读 XFF。
 *
 * 值不合形（超长、含逗号或别的字符）时返回 null，于是这些请求共用 `ip:unknown` 一个桶：
 * 宁可信不过，也不要让一个畸形的头凭空造出一个新额度桶。
 */
export const CLIENT_IP_MAX_LENGTH = 45; // IPv6 全展开 39 个字符，加 IPv4 映射前缀最多 45

export const clientIpFrom = (cfConnectingIp: string | null | undefined): string | null => {
  const value = (cfConnectingIp ?? '').trim();
  if (value === '' || value.length > CLIENT_IP_MAX_LENGTH) return null;
  return /^[0-9a-fA-F:.]+$/.test(value) ? value : null;
};

/**
 * 来源校验：白名单命中即放行。
 *
 * 写接口（评论）不接受浏览器扩展的跨域来源，避免扩大 CSRF 面。
 */
export const originAllowedFor = (origin: string | null | undefined, allowed: string): boolean => {
  if (!origin) return true; // 同源 fetch 在部分场景不带 Origin，不能因此拒绝
  if (allowed.trim() === '') return true;
  return allowed.split(',').map((part) => part.trim()).includes(origin);
};

/* -------------------------------------------------------------------------- */
/* 主机名                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * 请求主机名的归一化：小写、去端口。
 *
 * 后台与前台同 host（后台在主站 `/admin`），「这次请求落在哪一侧」不再按 host 判定。
 * 这个函数留着是因为日志里仍然需要归一化的 host，而且端口必须去掉 —— cookie 的
 * 隔离维度是 host 而非 port。
 */
export const normaliseHost = (raw: string | null | undefined): string =>
  (raw ?? '').trim().toLowerCase().split(':')[0] ?? '';

/* -------------------------------------------------------------------------- */
/* 校验                                                                        */
/* -------------------------------------------------------------------------- */

export type ValidationCode = 'content-empty' | 'content-too-long' | 'tool-invalid';

export type Validation<T> = { ok: true; value: T } | { ok: false; code: ValidationCode };

/** 按码位切分，避免把 emoji 或代理对算成两个字。 */
export const codePoints = (value: string): string[] => Array.from(value ?? '');

export const validateContent = (input: unknown): Validation<string> => {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (raw === '') return { ok: false, code: 'content-empty' };
  if (codePoints(raw).length > CONTENT_MAX) return { ok: false, code: 'content-too-long' };
  return { ok: true, value: raw };
};

/**
 * 页面键就是工具 slug。限定字符集是为了让评论只能挂到站内形如 `json-diff` 的页面上，
 * 不区分中英文 —— `/zh/json-diff` 与 `/en/json-diff` 共用同一条会话。
 */
export const validateToolKey = (input: unknown): Validation<string> => {
  const raw = typeof input === 'string' ? input.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(raw)) return { ok: false, code: 'tool-invalid' };
  return { ok: true, value: raw };
};

/* -------------------------------------------------------------------------- */
/* 分页                                                                        */
/* -------------------------------------------------------------------------- */

export interface PageRequest {
  page: number;
  pageSize: number;
  offset: number;
}

export interface PageInfo extends PageRequest {
  total: number;
  pages: number;
  hasPrev: boolean;
  hasNext: boolean;
}

/** 页码与页大小都做钳制：`page=0`、`pageSize=9999` 这类输入不该让查询失控。 */
export const normalisePage = (page: unknown, pageSize: unknown): PageRequest => {
  const size = Math.min(PAGE_SIZE_MAX, Math.max(1, Math.floor(Number(pageSize)) || PAGE_SIZE_DEFAULT));
  const index = Math.max(1, Math.floor(Number(page)) || 1);
  return { page: index, pageSize: size, offset: (index - 1) * size };
};

export const pageInfo = (total: number, request: PageRequest): PageInfo => {
  const safeTotal = Math.max(0, Math.floor(total) || 0);
  const pages = Math.max(1, Math.ceil(safeTotal / request.pageSize));
  return {
    ...request,
    total: safeTotal,
    pages,
    hasPrev: request.page > 1,
    hasNext: request.page < pages
  };
};

/* -------------------------------------------------------------------------- */
/* 头像                                                                        */
/* -------------------------------------------------------------------------- */

export interface Avatar {
  /** 首个字符：中文取第一个字，英文取大写首字母。 */
  initial: string;
  /** 0–359 的色相，前端渲染成 hsl(hue 62% 45%) 的圆形底色。 */
  hue: number;
  /**
   * GitHub 头像地址，登录用户才有。前端优先加载它，加载失败（或没登录）就回退到
   * initial + hue 画的首字母圆 —— 两种头像尺寸一致，不会跳动。
   */
  url: string | null;
}

const AVATAR_FALLBACK: Avatar = { initial: '?', hue: 210, url: null };

/**
 * 头像：优先用 GitHub 的 avatar_url（登录用户），没有就回退到「首字母 + 稳定配色」。
 *
 * 回退头像是纯计算：颜色由用户名推导，不存库、不发请求，同一个名字永远同一种颜色。
 * 两种形状一起返回，前端只认 `url` 有没有值。
 */
export const avatarFor = (username: string, url: string | null = null): Avatar => {
  const points = codePoints((username ?? '').trim());
  if (points.length === 0) return { ...AVATAR_FALLBACK, url };

  const first = points[0];
  const initial = /[a-z]/.test(first) ? first.toUpperCase() : first;

  // 散列基于折叠后的名字：颜色代表的是「这个身份」，不该因为写成 Toolstack 还是 toolstack
  // 就换一种颜色。简单 32 位 djb2 变体，只求分布均匀，不做加密用途。
  let hash = 5381;
  for (const point of username.trim().toLowerCase()) {
    hash = ((hash << 5) + hash + point.codePointAt(0)!) >>> 0;
  }
  return { initial, hue: hash % 360, url };
};

/* -------------------------------------------------------------------------- */
/* GitHub OAuth                                                                */
/* -------------------------------------------------------------------------- */

/**
 * 登录只走 GitHub OAuth，不再有自建的用户名 + 密码。
 *
 * scope 是 `read:user user:email`：公开资料 + 账号的邮箱列表（用来落库一份可靠的联系方式）。
 * 邮箱**只用于账号识别与运维联系**，绝不用于营销；拿到的 access token 依然
 * **用完即弃**（取完身份与邮箱就丢，不落库）—— 我们不需要代表用户做任何事。
 *
 * 为什么邮箱不要 `/user` 里的 `email` 字段：那个字段只有在用户把邮箱设为公开时才有值，
 * 绝大多数人是 null。要拿到 primary email 必须带 `user:email` 并读 `/user/emails`。
 */
export const GITHUB_SCOPE = 'read:user user:email';
export const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
export const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
export const GITHUB_USER_URL = 'https://api.github.com/user';
/** 邮箱列表端点：需要 `user:email` scope，否则 404。 */
export const GITHUB_EMAILS_URL = 'https://api.github.com/user/emails';
/** GitHub API 强制要求 User-Agent，缺了直接 403。 */
export const GITHUB_USER_AGENT = 'toolstack-comments';

/**
 * 登录过程中的一次性状态，放在短时效 cookie 里：
 * - `state`：防 CSRF，回调时与 URL 里的 state 比对；
 * - `verifier`：PKCE，换 token 时回传（GitHub 官方推荐做法）；
 * - `next`：登录成功后回到哪个站内路径。
 */
export const OAUTH_STATE_COOKIE = 'toolstack_oauth';
/** 10 分钟：够走完 GitHub 授权页，又短到几乎没有被利用的窗口。 */
export const OAUTH_STATE_MAX_AGE = 600;

export interface OAuthState {
  state: string;
  verifier: string;
  next: string;
}

const toBase64url = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64url = (value: string): Uint8Array => {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
};

/** 32 字节随机串的 base64url 形式，同时够格当 state 与 PKCE verifier（43–128 字符）。 */
export const randomToken = (): string => toBase64url(crypto.getRandomValues(new Uint8Array(32)));

/** PKCE：challenge = base64url(SHA-256(verifier))，方法固定 S256。 */
export const challengeFor = async (verifier: string): Promise<string> =>
  toBase64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));

/**
 * `next` 只允许**站内绝对路径**：`/zh/json-diff` 可以，`//evil.com`、`https://evil.com`、
 * 含反斜杠或换行的都不行 —— 否则登录接口就是一个开放重定向跳板。兜底回首页。
 */
export const safeNext = (input: unknown): string => {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (raw === '' || raw[0] !== '/') return '/';
  if (raw.startsWith('//') || raw.includes('\\') || raw.includes('\n') || raw.includes('\r')) return '/';
  return raw;
};

/** 授权 URL。纯函数，断言可以直接比整条字符串。 */
export const buildAuthorizeUrl = (input: {
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}): string => {
  const url = new URL(GITHUB_AUTHORIZE_URL);
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('scope', GITHUB_SCOPE);
  url.searchParams.set('state', input.state);
  url.searchParams.set('code_challenge', input.challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
};

/** 状态 cookie 的值：整块 JSON 再 base64url，对 cookie 来说是一串不透明字符。 */
export const encodeOAuthState = (value: OAuthState): string =>
  toBase64url(new TextEncoder().encode(JSON.stringify(value)));

export const decodeOAuthState = (raw: string | undefined): OAuthState | null => {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(fromBase64url(raw)));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const candidate = parsed as Record<string, unknown>;
    if (typeof candidate.state !== 'string' || typeof candidate.verifier !== 'string') return null;
    if (candidate.state === '' || candidate.verifier === '') return null;
    return { state: candidate.state, verifier: candidate.verifier, next: safeNext(candidate.next) };
  } catch {
    return null;
  }
};

export const oauthStateCookie = (value: string): string =>
  serializeCookie(OAUTH_STATE_COOKIE, value, {
    maxAge: OAUTH_STATE_MAX_AGE,
    sameSite: 'Lax',
    httpOnly: true,
    secure: true
  });

export const clearOAuthStateCookie = (): string =>
  serializeCookie(OAUTH_STATE_COOKIE, '', { maxAge: 0, sameSite: 'Lax', httpOnly: true, secure: true });

/* -------------------------------------------------------------------------- */
/* 日期                                                                        */
/* -------------------------------------------------------------------------- */

/** UTC 日期（YYYY-MM-DD）。限额与额度都以 UTC 零点为界，和 Workers AI 的重置时间一致。 */
export const utcDay = (date: Date = new Date()): string => date.toISOString().slice(0, 10);

/* -------------------------------------------------------------------------- */
/* 会话令牌与 cookie                                                           */
/* -------------------------------------------------------------------------- */

export interface TokenPayload {
  /** 用户 id。 */
  uid: number;
  /** 签发时间（秒）。 */
  iat: number;
}

export const base64urlEncode = (value: string): string => {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const base64urlDecode = (value: string): string => {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
};

export const encodeTokenPayload = (payload: TokenPayload): string => base64urlEncode(JSON.stringify(payload));

/** 解出载荷；结构不对就返回 null，让调用方按未登录处理。 */
export const decodeTokenPayload = (encoded: string): TokenPayload | null => {
  try {
    const parsed = JSON.parse(base64urlDecode(encoded)) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { uid, iat } = parsed as Partial<TokenPayload>;
    if (typeof uid !== 'number' || !Number.isFinite(uid) || uid <= 0) return null;
    if (typeof iat !== 'number' || !Number.isFinite(iat)) return null;
    return { uid: Math.floor(uid), iat: Math.floor(iat) };
  } catch {
    return null;
  }
};

export const SESSION_COOKIE = 'toolstack_session';
/**
 * 前台会话 cookie 的作用域。
 *
 * 2026-10-10 由 `Path=/` 收紧到这里。收益是**静态资源请求不再携带会话 cookie**：
 * 之前每个工具页、每张图片、每份 CSS 的请求都带着一个 400 天有效的会话令牌，
 * 一旦哪个第三方资源被引进来（或哪次请求进了代理日志），令牌的暴露面就比必要的大得多。
 *
 * ⚠️ 换 Path 不等于旧 cookie 消失：同名不同 Path 的 cookie 在浏览器里**共存**，
 * 旧的那条（`Path=/`）仍然会跟着 `/api/client/*` 一起发。所以签发新 cookie 时必须
 * 顺手把旧 Path 的那条清掉（见 `auth.ts` 的 `sessionCookieHeaders`），否则「收紧作用域」
 * 只是嘴上说说。清掉旧 cookie 不影响登录态：本次请求已经用旧 cookie 认出了身份，
 * 响应里同时下发新 Path 的会话。
 */
export const CLIENT_COOKIE_PATH = '/api/client';
/**
 * 400 天是浏览器对 cookie 生命周期的硬上限（Chrome 已把上限收到 400 天），
 * 所以「永久不过期」的做法是：cookie 取满 400 天，且每次带会话访问都重新签发一遍
 * （滑动续期），只要偶尔来一次就不会掉登录。
 */
export const SESSION_MAX_AGE = 400 * 24 * 60 * 60;

export interface CookieOptions {
  maxAge?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'Lax' | 'Strict' | 'None';
  path?: string;
}

export const serializeCookie = (name: string, value: string, options: CookieOptions = {}): string => {
  const parts = [`${name}=${value}`, `Path=${options.path ?? '/'}`];
  if (options.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(options.maxAge)}`);
  if (options.httpOnly !== false) parts.push('HttpOnly');
  if (options.secure !== false) parts.push('Secure');
  parts.push(`SameSite=${options.sameSite ?? 'Lax'}`);
  return parts.join('; ');
};

/**
 * 过期一个 cookie。
 *
 * `path` 必须与当初下发的那个一致 —— 浏览器按 (name, domain, path) 三元组区分 cookie，
 * 用 `Path=/` 去清一个 `Path=/api/client` 的 cookie 是**清不掉的**（会留下一条同名空 cookie，
 * 下次又得区分它是空的还是真的）。默认值保持 `/` 以兼容历史调用。
 */
export const clearCookie = (name: string, path = '/'): string =>
  `${name}=; Path=${path === '' ? '/' : path}; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

/** 解析 Cookie 头。同名取最后一个，与浏览器行为一致。 */
export const parseCookies = (header: string | null): Record<string, string> => {
  const jar: Record<string, string> = {};
  if (!header) return jar;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (name === '') continue;
    jar[name] = part.slice(index + 1).trim();
  }
  return jar;
};

/* -------------------------------------------------------------------------- */
/* 设备指纹                                                                    */
/* -------------------------------------------------------------------------- */
/* 展示模型                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * 回复引用的父内容。
 *
 * 展示模型是**扁平**的：不管回复套了多少层，每条只展示「自己 + 直接父内容」。
 * 父评论已被作者删除时，这里只回 `{ deleted: true }` —— 不返回父的作者与内容，
 * 既不泄漏被删内容，也避免暴露「是谁删了什么」。
 */
export type CommentParent = { deleted: true } | { author: string; content: string };

export interface PublicComment {
  id: number;
  parentId: number | null;
  /** 直接父内容；顶层评论为 null。 */
  parent: CommentParent | null;
  /** 当前访问者能否删除这条（本人 + 在时间窗内）。由服务端算好，前端据此显示按钮。 */
  canDelete: boolean;
  author: string;
  avatar: Avatar;
  content: string;
  /** 国家与城市来自 request.cf；IP 按需求不返回。 */
  country: string | null;
  city: string | null;
  /** 「国家 · 城市」拼好的展示串，缺项自动省略；由 toPublicComment 统一生成。 */
  location: string;
  createdAt: string;
}

export interface CommentRow {
  id: number;
  parent_id: number | null;
  user_id: number;
  username: string;
  /** JOIN 出来的 GitHub 头像地址（登录用户才有）。 */
  avatar_url?: string | null;
  /** 用于判定能否删除；列表查询里也会用到。 */
  status: string;
  /** LEFT JOIN 出来的父评论内容与状态，用于渲染引用。 */
  parent_content?: string | null;
  parent_status?: string | null;
  parent_author?: string | null;
  content: string;
  country: string | null;
  city: string | null;
  created_at: string;
}

/**
 * 能否删除：必须是作者本人，且没超出时间窗。
 *
 * 时间取服务端的 `created_at`，不信客户端时钟；`created_at` 解析不出来时按「不能删」
 * 处理（宁可少一个按钮，也不要放行删掉别人的东西）。
 */
export const canDeleteOwnComment = (
  row: { user_id: number; created_at: string },
  viewerId: number | null,
  now: number = Date.now()
): boolean => {
  if (viewerId === null || row.user_id !== viewerId) return false;
  const created = Date.parse(row.created_at);
  if (!Number.isFinite(created)) return false;
  const elapsed = now - created;
  // 未来时间（时钟偏差）按 0 处理，否则会出现「刚发的评论已过窗口」
  return (elapsed < 0 ? 0 : elapsed) <= DELETE_WINDOW_MS;
};

/** 父引用：父评论可见就给作者与内容，已删除就只给一个标记。 */
export const buildCommentParent = (row: CommentRow): CommentParent | null => {
  if (row.parent_id === null) return null;
  if (row.parent_status !== 'approved') return { deleted: true };
  return { author: row.parent_author ?? '', content: row.parent_content ?? '' };
};

export const toPublicComment = (
  row: CommentRow,
  locale: PlaceLocale = 'en',
  viewerId: number | null = null,
  now: number = Date.now()
): PublicComment => ({
  id: row.id,
  parentId: row.parent_id,
  parent: buildCommentParent(row),
  canDelete: canDeleteOwnComment(row, viewerId, now),
  author: row.username,
  avatar: avatarFor(row.username, row.avatar_url ?? null),
  content: row.content,
  // country / city 保留原始值（国家是 ISO 码、城市是拉丁拼写），location 才是给人看的
  country: row.country ?? null,
  city: row.city ?? null,
  location: localisePlace(row.country, row.city, locale).location,
  createdAt: row.created_at
});
