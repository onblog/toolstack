/**
 * 会话令牌。规则与编解码在 `rules.ts`，身份来源（GitHub OAuth）在 `github.ts`，
 * 后台凭据在 `admin-rules.ts`。
 *
 * 这里有**两种**令牌，刻意做成互不相认：
 * - 前台用户令牌 `{uid, iat}`，cookie `toolstack_session` / `Path=/api/client`；
 * - 后台管理令牌 `{k:'admin', iat}`，cookie `toolstack_admin` / `Path=/`（后台挂在主站 `/admin`）。
 *
 * 两者的判别字段不同（`uid` vs `k`），且各自的校验函数**只认自己的那个**：
 * 拿用户令牌打后台接口会因为没有 `k` 被拒，拿后台令牌打前台接口会因为没有 `uid` 被拒。
 * 这不只是形式上的分隔 —— 它保证「给评论用的会话」永远不会被当成管理员凭据，
 * 即使将来有人把两个 cookie 的作用域改宽了，越权也仍然不成立。
 *
 * 前后台同 host 之后，两者的隔离**只剩 cookie 的 `Path`**：`Path=/` 的后台 cookie 会随
 * 前台的请求一起发出去（浏览器无法阻止），所以后台写接口照旧校验 `Origin`，而且
 * `toolstack_admin` 的 `Domain` 属性绝不能写（见 `admin-rules.ts`）。
 *
 * 前台没有密码、没有哈希、没有比对（密码体系整体删掉了，用户改用 GitHub OAuth）。
 * 后台那一个固定口令的比对在 `admin-rules.ts` 的 `adminCredentialsMatch`。
 */

import {
  CLIENT_COOKIE_PATH,
  SESSION_MAX_AGE,
  SESSION_COOKIE,
  base64urlDecode,
  base64urlEncode,
  clearCookie,
  decodeTokenPayload,
  encodeTokenPayload,
  parseCookies,
  serializeCookie,
  type TokenPayload
} from './rules.ts';
import {
  ADMIN_COOKIE,
  ADMIN_COOKIE_PATH,
  ADMIN_SESSION_MAX_AGE,
  LEGACY_ADMIN_COOKIE_PATH
} from './admin-rules.ts';

const subtle = crypto.subtle;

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

/* -------------------------------------------------------------------------- */
/* 令牌签发与校验                                                              */
/* -------------------------------------------------------------------------- */

const hmacKey = async (secret: string): Promise<CryptoKey> =>
  subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

const sign = async (body: string, secret: string): Promise<string> => {
  const signature = new Uint8Array(await subtle.sign('HMAC', await hmacKey(secret), new TextEncoder().encode(body)));
  return `${body}.${toBase64url(signature)}`;
};

/**
 * 校验签名，通过就返回**未解析**的令牌体。
 *
 * 返回字符串而不是解析后的对象，是因为两种令牌的载荷形状不同（`{uid,iat}` / `{k,iat}`），
 * 各自解析、各自校验判别字段才不会串味。签名不通过时一律 null。
 */
const verifiedBody = async (token: string | undefined, secret: string): Promise<string | null> => {
  if (!token) return null;
  const index = token.lastIndexOf('.');
  if (index <= 0) return null;
  const body = token.slice(0, index);
  const signature = token.slice(index + 1);
  try {
    const valid = await subtle.verify(
      'HMAC',
      await hmacKey(secret),
      fromBase64url(signature) as unknown as BufferSource,
      new TextEncoder().encode(body)
    );
    if (!valid) return null;
  } catch {
    return null;
  }
  return body;
};

/* -------------------------------------------------------------------------- */
/* 前台会话（GitHub 身份）                                                     */
/* -------------------------------------------------------------------------- */

export const signToken = async (payload: TokenPayload, secret: string): Promise<string> =>
  sign(encodeTokenPayload(payload), secret);

export const verifyToken = async (token: string | undefined, secret: string): Promise<TokenPayload | null> => {
  const body = await verifiedBody(token, secret);
  // 只在签名通过之后才解析载荷：先解析等于把未验证的数据当输入
  return body === null ? null : decodeTokenPayload(body);
};

export const sessionCookie = (token: string): string =>
  serializeCookie(SESSION_COOKIE, token, {
    maxAge: SESSION_MAX_AGE,
    sameSite: 'Lax',
    httpOnly: true,
    secure: true,
    path: CLIENT_COOKIE_PATH
  });

/**
 * 下发前台会话时的**两条** Set-Cookie：新的窄作用域会话 + 清掉历史上 `Path=/` 的那条。
 *
 * 第二条是本次作用域收紧的收尾动作（原因见 `rules.ts` 的 `CLIENT_COOKIE_PATH`）：
 * 同名不同 Path 的 cookie 在浏览器里共存，不清掉旧的就等于没收紧。老用户第一次
 * 带着旧 cookie 回来时，这次请求照旧认得他的身份，响应里同时把旧 cookie 清掉、
 * 换上窄作用域的新 cookie —— 所以**不需要重新登录**。
 */
export const sessionCookieHeaders = (token: string): string[] => [
  sessionCookie(token),
  clearCookie(SESSION_COOKIE, '/')
];

/** 退出登录：两个 Path 都要清，漏一个就会留下一条「空但存在」的 cookie。 */
export const clearSessionCookies = (): string[] => [
  clearCookie(SESSION_COOKIE, CLIENT_COOKIE_PATH),
  clearCookie(SESSION_COOKIE, '/')
];

export const readSessionToken = (request: Request): string | undefined =>
  parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];

/* -------------------------------------------------------------------------- */
/* 后台会话（固定口令，只有这个人）                                            */
/* -------------------------------------------------------------------------- */

/**
 * 后台令牌载荷。判别字段是字符串 `k` 而不是用户令牌的 `uid` —— 见文件头的说明：
 * 两个校验函数各认各的，令牌无法跨用途冒用。
 */
export interface AdminTokenPayload {
  k: 'admin';
  /**
   * 凭据版本：签发那一刻凭据行的 `updated_at`。
   *
   * 后台会话是**无状态签名令牌**，服务端没有会话表可删，所以"改了口令就让旧会话失效"
   * 只能靠这个字段：改密 / 改账号都会刷新凭据行的 `updated_at`，旧令牌里的版本与库里
   * 对不上，下一次请求就 401（见 server/lib/admin-rules.ts 的 `isAdminSessionCurrent`）。
   */
  v: string;
  /** 签发时间（秒）。 */
  iat: number;
}

export const ADMIN_TOKEN_KIND = 'admin';

/** 允许的时钟偏差（秒）：签发时间比服务器时间超前超过它就当作伪造。 */
const ADMIN_CLOCK_SKEW_SECONDS = 60;

/** 版本串长度上限：`updated_at` 是 ISO 时间戳，正常 24 个字符；超长的直接当伪造。 */
const ADMIN_VERSION_MAX_LENGTH = 64;

export const signAdminToken = async (
  secret: string,
  credentialVersion: string,
  now: number = Date.now()
): Promise<string> => {
  const payload: AdminTokenPayload = {
    k: ADMIN_TOKEN_KIND,
    v: credentialVersion,
    iat: Math.floor(now / 1000)
  };
  return sign(base64urlEncode(JSON.stringify(payload)), secret);
};

/**
 * 校验后台令牌。除了签名与判别字段，还**在服务端判过期**。
 *
 * cookie 的 `Max-Age` 只是给浏览器的提示，攻击者拿到令牌后完全可以自己设一个长期 cookie
 * 继续用。所以 12 小时这个承诺必须由服务端兑现：`iat` 距今超过 `ADMIN_SESSION_MAX_AGE`
 * 直接作废。超前的时间戳同理（容许 60 秒偏差），避免伪造未来时间的令牌绕过过期判断。
 *
 * 这里只验"令牌本身可信 + 未过期 + 版本字段形状合法"；**版本是否仍与库里的凭据一致**
 * 由调用方比对（需要一次 D1 读），`isAdmin` 会做这一步。
 */
export const verifyAdminToken = async (
  token: string | undefined,
  secret: string,
  now: number = Date.now()
): Promise<AdminTokenPayload | null> => {
  const body = await verifiedBody(token, secret);
  if (body === null) return null;
  try {
    const parsed = JSON.parse(base64urlDecode(body)) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { k, v, iat } = parsed as Partial<AdminTokenPayload>;
    if (k !== ADMIN_TOKEN_KIND) return null;
    if (typeof v !== 'string' || v === '' || v.length > ADMIN_VERSION_MAX_LENGTH) return null;
    if (typeof iat !== 'number' || !Number.isFinite(iat)) return null;
    const issuedAt = Math.floor(iat);
    const nowSeconds = Math.floor(now / 1000);
    if (issuedAt - nowSeconds > ADMIN_CLOCK_SKEW_SECONDS) return null;
    if (nowSeconds - issuedAt > ADMIN_SESSION_MAX_AGE) return null;
    return { k: ADMIN_TOKEN_KIND, v, iat: issuedAt };
  } catch {
    return null;
  }
};

/**
 * 后台 cookie：host-only、`Path=/`、HttpOnly、Secure、12 小时。
 * 2026-10-24 起后台挂在主站 `/admin`，于是它和前台 cookie 落在同一个 host 上 ——
 * 两者靠**令牌格式**区分（用户令牌是 `{uid, iat}`，后台令牌是 `{k:'admin', v, iat}`），
 * 任一侧被当成另一侧都会因为字段不匹配而验签失败。
 *
 * `SameSite` 用 Lax（与前台一致）：Lax 挡住跨站 POST 与跨站 fetch 携带 cookie，而写接口
 * 另有一道 Origin 校验；改用 Strict 换不来实质收益，却会让「从别处点链接回后台」这种正常
 * 路径变得难以解释。真正把后台与前台隔开的是 **host**（cookie 不带 `Domain` 属性）
 * 加上令牌判别字段。
 */
export const adminCookie = (token: string): string =>
  serializeCookie(ADMIN_COOKIE, token, {
    maxAge: ADMIN_SESSION_MAX_AGE,
    sameSite: 'Lax',
    httpOnly: true,
    secure: true,
    path: ADMIN_COOKIE_PATH
  });

export const clearAdminCookie = (): string => clearCookie(ADMIN_COOKIE, ADMIN_COOKIE_PATH);

/**
 * 旧版后台 cookie 曾落在 `/api/admin` 路径上（现在统一是 `Path=/`）。
 *
 * 浏览器可能同时持两条：新 cookie 在 `/`、旧的那条只在 `/api/admin/*` 下发送。
 * 服务端只按新路径读，旧 cookie 已经没人认 —— 但让它烂在用户浏览器里没意义，
 * 就在 `/admin*` 的响应里顺手清掉。
 */
export const clearLegacyAdminCookie = (): string => clearCookie(ADMIN_COOKIE, LEGACY_ADMIN_COOKIE_PATH);

export const readAdminToken = (request: Request): string | undefined =>
  parseCookies(request.headers.get('cookie'))[ADMIN_COOKIE];

export { base64urlDecode, base64urlEncode };
