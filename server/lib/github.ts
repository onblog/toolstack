/**
 * GitHub OAuth 的网络调用与本地桩。
 *
 * 纯规则（授权 URL、PKCE、state 编解码、`next` 校验）在 `rules.ts`，这里只做 I/O。
 * 环境变量：
 * - `GITHUB_CLIENT_ID`：OAuth App 的 Client ID，公开值，写在 `wrangler.toml` 的 vars 里；
 * - `GITHUB_CLIENT_SECRET`：Client Secret，只能用 `wrangler secret put` 放，不进仓库；
 * - `GITHUB_STUB`：本地与 CI 的桩开关。开了就不请求 github.com，直接放行整条流程
 *   （CI 不该依赖外部服务的可用性与凭据）。
 */

import { GITHUB_EMAILS_URL, GITHUB_TOKEN_URL, GITHUB_USER_AGENT, GITHUB_USER_URL } from './rules.ts';

export interface GithubEnv {
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GITHUB_STUB?: string;
}

export interface GithubProfile {
  id: number;
  login: string;
  avatarUrl: string | null;
}

/** 桩开关：只有明确写成 0/false/空 之外的值才算开。 */
export const isGithubStub = (env: GithubEnv): boolean => {
  const value = (env.GITHUB_STUB ?? '').trim().toLowerCase();
  return value !== '' && value !== '0' && value !== 'false';
};

/** 授权流程是否可用：桩模式下不需要真凭据，真实模式两个都要有。 */
export const githubConfigured = (env: GithubEnv): boolean =>
  isGithubStub(env) || ((env.GITHUB_CLIENT_ID ?? '') !== '' && (env.GITHUB_CLIENT_SECRET ?? '') !== '');

/**
 * 桩身份：由 code 推导出稳定的假 id 与假登录名，同一次流程永远同一个身份。
 * 故意不给头像（`avatarUrl: null`），这样本地也能顺带验证首字母头像的回退分支。
 */
export const stubProfile = (code: string): GithubProfile => {
  let hash = 2166136261;
  for (const character of code) hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 16777619) >>> 0;
  return {
    id: 900_000_000 + (hash % 1_000_000),
    login: `stub-${hash.toString(16).padStart(8, '0').slice(0, 6)}`,
    avatarUrl: null
  };
};

/** token 端点的结果。失败时带上 GitHub 的 `error`，否则排查时分不清「凭据错」与「码过期」。 */
export type TokenResult = { ok: true; token: string } | { ok: false; error: string };

/**
 * 这个错误码是不是「我们这边配错了」（Client ID / Secret / redirect_uri 不对）。
 *
 * 分出来有两个用处：
 * 1. 用户看到的文案不同 —— 我们配错了就说「暂时不可用」（重试没用），用户侧的问题
 *    （授权码过期/重放）才说「请重试」；
 * 2. 线上排查时不用翻日志：这两种情况回跳的 `?auth=` 参数不一样。
 * 代价是外部能推断出「这个应用配错了」，无所谓：这既不是秘密也不是可利用的状态。
 */
export const isCredentialError = (error: string): boolean =>
  error === 'incorrect_client_credentials' ||
  error === 'redirect_uri_mismatch' ||
  error === 'unsupported_grant_type' ||
  /^http-4\d\d$/.test(error);

/**
 * 把 token 端点的正文翻成结果。
 *
 * 必须是纯函数并被断言锁住：GitHub 在「码无效 / 已用过 / 凭据不对」这些情况下返回的是
 * **HTTP 200 + `{ error: '...' }`**，只看状态码会把失败当成成功。
 */
export const readTokenPayload = (payload: unknown): TokenResult => {
  const body = (payload ?? {}) as { access_token?: unknown; error?: unknown };
  if (typeof body.access_token === 'string' && body.access_token !== '') return { ok: true, token: body.access_token };
  return { ok: false, error: typeof body.error === 'string' && body.error !== '' ? body.error : 'unknown' };
};

/**
 * 用授权码换 access token。带 PKCE 的 `code_verifier`（GitHub 2025-07 起支持并推荐）。
 *
 * 拿不到 HTTP 200 就直接算失败；200 但正文里没有 access_token 也算失败（见 readTokenPayload）。
 */
export const exchangeCode = async (
  env: GithubEnv,
  input: { code: string; verifier: string; redirectUri: string }
): Promise<TokenResult> => {
  const body = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID ?? '',
    client_secret: env.GITHUB_CLIENT_SECRET ?? '',
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.verifier
  });

  const response = await fetch(GITHUB_TOKEN_URL, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
      'user-agent': GITHUB_USER_AGENT
    },
    body
  });
  if (!response.ok) return { ok: false, error: `http-${response.status}` };

  return readTokenPayload(await response.json().catch(() => null));
};

/** 取当前 token 的身份。GitHub 要求带 User-Agent，缺了会 403。 */
export const fetchProfile = async (token: string): Promise<GithubProfile | null> => {
  const response = await fetch(GITHUB_USER_URL, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'user-agent': GITHUB_USER_AGENT,
      'x-github-api-version': '2022-11-28'
    }
  });
  if (!response.ok) return null;

  const payload = (await response.json()) as { id?: unknown; login?: unknown; avatar_url?: unknown };
  if (typeof payload.id !== 'number' || typeof payload.login !== 'string' || payload.login === '') return null;
  return {
    id: payload.id,
    login: payload.login,
    avatarUrl: typeof payload.avatar_url === 'string' && payload.avatar_url !== '' ? payload.avatar_url : null
  };
};

/**
 * 从 `/user/emails` 的响应里挑一个**可用的**邮箱。
 *
 * 三条规则，按优先级：
 * 1. `primary && verified` —— GitHub 认定的主邮箱，且已验证；
 * 2. 任意 `verified` —— 用户没把主邮箱标出来时的退路；
 * 3. 都没有则返回 null。
 *
 * **`verified: false` 的地址一律不取**：未验证的邮箱只是用户随手填的字符串，
 * 拿它当账号信息没有任何意义，还会让人误以为「已确认是本人」。
 */
export const readPrimaryEmail = (payload: unknown): string | null => {
  if (!Array.isArray(payload)) return null;
  const entries = payload.filter(
    (entry): entry is { email: string; primary?: unknown; verified?: unknown } =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as { email?: unknown }).email === 'string' &&
      (entry as { email: string }).email !== ''
  );
  const verified = entries.filter((entry) => entry.verified === true);
  const primary = verified.find((entry) => entry.primary === true);
  return (primary ?? verified[0])?.email ?? null;
};

/**
 * 取账号的 primary 邮箱。需要 `user:email` scope；任何失败都返回 null ——
 * 邮箱是**附加信息**，拿不到不该让登录失败（尤其是用户可能在授权页取消勾选邮箱权限）。
 */
export const fetchPrimaryEmail = async (token: string): Promise<string | null> => {
  const response = await fetch(GITHUB_EMAILS_URL, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'user-agent': GITHUB_USER_AGENT,
      'x-github-api-version': '2022-11-28'
    }
  });
  if (!response.ok) return null;
  return readPrimaryEmail(await response.json().catch(() => null));
};
