/**
 * 后台管理的纯规则：登录限流窗口、凭据比对、队列过滤、审计解析与后台评论形状。
 *
 * 与 `rules.ts` 的分工一样 —— 这里**不碰 IO**，所有函数都能被 `scripts/verify-admin.mts`
 * 用 node 直接断言。编排（读 D1、发 cookie、写日志）留在 `index.ts`，SQL 留在 `store.ts`。
 *
 * 后台身份与前台身份是两套东西，刻意不共用：
 * - 前台：GitHub OAuth，cookie `toolstack_session`、`Path=/api/client`；
 * - 后台：库里的用户名 + PBKDF2 口令（见 `toolstack_admin_credentials`），
 *   cookie `toolstack_admin`、`Path=/`、host-only。
 *
 * 后台挂在主站 `/admin` 路径下，靠「两套令牌格式不通用 + 接口路径分开」隔离。
 * 代价是主站一旦被 XSS，后台会话就在同一 origin 里。
 */

import { avatarFor, type Avatar } from './rules.ts';
import { localisePlace, type PlaceLocale } from './places.ts';

/* -------------------------------------------------------------------------- */
/* 凭据与会话                                                                  */
/* -------------------------------------------------------------------------- */

/** 后台会话 cookie。名字与前台那一个必须不同，否则两套会话会互相覆盖。 */
export const ADMIN_COOKIE = 'toolstack_admin';
/**
 * 后台 cookie 的作用域：`Path=/`，**且绝不设 `Domain`**（host-only）。
 *
 * 用户明确要求写成 `/`。代价是它会被主站的**每个**请求带上 —— 包括公开页面与
 * `/api/client/*`，所以后台令牌必须与前台的**格式不通用**（见 auth.ts 的 `k` 字段），
 * 否则一次「前台会话被误当后台」的漏洞就成立了。真正不能写的是 `Domain=.example.com`：
 * 那会让 www 也收到它，白白扩大泄漏面。
 */
export const ADMIN_COOKIE_PATH = '/';

/**
 * 旧版后台 cookie 的 `Path`（历史值，2026-10-10 ~ 2026-10-12）。
 *
 * 只用于清理：`clearLegacyAdminCookie()` 必须逐字用它，否则清不掉那条旧 cookie
 * （浏览器按 `(name, domain, path)` 三元组区分 cookie，路径差一个字符就是两条）。
 * **不要再拿它当现行作用域** —— 现行值是上面的 `/`。
 */
export const LEGACY_ADMIN_COOKIE_PATH = '/api/admin';
/**
 * 后台会话时长：12 小时，**不滑动续期**。
 *
 * 前台会话刻意做了滑动续期（等价于不过期），因为访客不该被反复要求登录；后台正相反：
 * 这是一个能删评论、能看 IP 的高权入口，固定时长意味着「忘了登出」不会变成永久后门。
 * 代价是连续使用满 12 小时后要重新登录一次，可以接受。
 */
export const ADMIN_SESSION_MAX_AGE = 12 * 60 * 60;

/* -------------------------------------------------------------------------- */
/* 登录失败限流                                                                */
/* -------------------------------------------------------------------------- */

/**
 * 失败计数的口径：**每 IP 每 15 分钟窗口最多 5 次失败**，超出直接 429，不再比对凭据。
 *
 * 为什么落在 D1 而不是 KV：本项目没有 KV 绑定，而且 KV 是最终一致的（并发下计数会漏），
 * 免费版的边缘速率规则又只有 1 条、计数周期固定 10 秒，表达不了 15 分钟这个口径。
 * 表结构是 `{window, scope}` 主键 + 写入时清旧窗口，
 * 所以这里直接复用同一套窗口思路，只是窗口长度不同。
 *
 * 为什么用「窗口」而不是「锁定到期时间」：窗口是无状态的纯函数派生（不需要存
 * `locked_until`），而且天然自带解封 —— 15 分钟一过桶就换了，不需要清理任务。
 */
export const ADMIN_LOGIN_MAX_FAILS = 5;
export const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;

/**
 * 15 分钟窗口的桶键：`2026-10-10T14:30`。
 *
 * 用 UTC ISO 前缀
 * 是为了让字符串比较就是时间比较（D1 里靠 `window < ?` 清旧窗口）。
 */
export const adminLoginWindow = (now: number = Date.now()): string => {
  const bucket = Math.floor(now / ADMIN_LOGIN_WINDOW_MS) * ADMIN_LOGIN_WINDOW_MS;
  return new Date(bucket).toISOString().slice(0, 16);
};

/** 距离当前窗口结束还有多少秒 —— 就是 429 响应里 `retry-after` 的值。 */
export const secondsUntilNextAdminWindow = (now: number = Date.now()): number =>
  Math.ceil((Math.floor(now / ADMIN_LOGIN_WINDOW_MS) * ADMIN_LOGIN_WINDOW_MS + ADMIN_LOGIN_WINDOW_MS - now) / 1000);

/** 这个 IP 在当前窗口还剩几次尝试机会（已用满就是 0，调用方据此回 429）。 */
export const adminAttemptsLeft = (fails: number): number => Math.max(0, ADMIN_LOGIN_MAX_FAILS - Math.max(0, fails));

/* -------------------------------------------------------------------------- */
/* 凭据比对                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * 常数时间字符串比较。
 *
 * 直接 `a === b` 会在第一个不同的字符处提前返回，比较耗时因此随「匹配了多少前缀」变化 ——
 * 攻击者可以据此逐字符试探出口令。这里先把两边都喂给 SHA-256（固定 32 字节），
 * 再对**摘要**做无短路累积异或：比较长度与内容都不再泄漏信息。
 *
 * 先哈希还有个附带好处：长度不同的输入也不会通过循环边界泄漏长度。
 */
export const constantTimeEqual = async (left: string, right: string): Promise<boolean> => {
  const encoder = new TextEncoder();
  const [leftDigest, rightDigest] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(left)),
    crypto.subtle.digest('SHA-256', encoder.encode(right))
  ]);
  const a = new Uint8Array(leftDigest);
  const b = new Uint8Array(rightDigest);
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a[index] ^ b[index];
  return diff === 0;
};

/** 初始账号与口令。只在库里没有凭据行时用来种数据，之后一切以库为准。 */
export const DEFAULT_ADMIN_USERNAME = 'admin';
export const DEFAULT_ADMIN_PASSWORD = 'admin';

/** 用户名与口令的长度/形状限制。口令下限 8 位只约束**新设**的口令（初始那个是种子）。 */
export const ADMIN_USERNAME_MAX = 32;
export const ADMIN_USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,32}$/;
export const ADMIN_PASSWORD_MIN = 8;
export const ADMIN_PASSWORD_MAX = 128;

/**
 * PBKDF2 迭代次数。**1 万轮**（2026-10-24 用户定的）。
 *
 * 迭代次数写进哈希串里，所以这个数字随时能改：旧口令按它自己记录的轮数校验，
 * 新设/新改的口令才用当前值。改这里不会让任何已有口令失效。
 *
 * 为什么不是十万轮：这是跑在 Worker 里的登录接口，十万轮会明显抬高单次请求的 CPU 时间，
 * 而后台只有一个账户、还有「每 IP 每 15 分钟 5 次」的限流兜底，1 万轮已经远高于
 * 明文或裸哈希，性价比更好。
 */
const ADMIN_PBKDF2_ITERATIONS = 10_000;

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

const fromBase64 = (value: string): Uint8Array => {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
};

const deriveAdminBits = async (password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
};

/**
 * 口令 → `pbkdf2$<迭代>$<盐b64>$<摘要b64>`。
 *
 * 用 PBKDF2 而不是裸 SHA-256：后台口令是人选的短串，加盐 + 多轮迭代能显著抬高离线爆破
 * 成本。盐每次随机，所以同一个口令两次生成的串不同 —— 断言里不能比字符串，只能验证。
 */
export const hashAdminPassword = async (password: string, iterations = ADMIN_PBKDF2_ITERATIONS): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await deriveAdminBits(password, salt, iterations);
  return `pbkdf2$${iterations}$${toBase64(salt)}$${toBase64(bits)}`;
};

/** 校验口令。串格式不对一律 false（不抛错，避免一条坏数据把登录打成 500）。 */
export const verifyAdminPassword = async (password: string, stored: string): Promise<boolean> => {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number.parseInt(parts[1], 10);
  if (!Number.isFinite(iterations) || iterations < 1000) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = fromBase64(parts[2]);
    expected = fromBase64(parts[3]);
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length !== 32) return false;
  const actual = await deriveAdminBits(password, salt, iterations);
  let diff = 0;
  for (let index = 0; index < expected.length; index += 1) diff |= actual[index] ^ expected[index];
  return diff === 0;
};

/** 用户名规范化：去空白、限长、限字符集；不合规返回 null。 */
export const normaliseAdminUsername = (input: unknown): string | null => {
  const value = typeof input === 'string' ? input.trim() : '';
  if (!ADMIN_USERNAME_PATTERN.test(value) || value.length > ADMIN_USERNAME_MAX) return null;
  return value;
};

/**
 * 新口令校验：8–128 位、不能全是空白。**故意不查复杂度**（大小写/符号），
 * 长度才是真正有效的因子，而这条规则要写在页面上让人看懂。
 */
export const validateAdminPassword = (input: unknown): string | null => {
  const value = typeof input === 'string' ? input : '';
  if (value.trim().length === 0) return null;
  if (value.length < ADMIN_PASSWORD_MIN || value.length > ADMIN_PASSWORD_MAX) return null;
  return value;
};

/** 从请求体里取凭据：字段缺失一律当空串（照样走完整比对，不提前返回）。 */
export const readAdminCredentials = (body: Record<string, unknown>): { username: string; password: string } => ({
  username: typeof body.username === 'string' ? body.username.slice(0, 128) : '',
  password: typeof body.password === 'string' ? body.password.slice(0, 512) : ''
});

/* -------------------------------------------------------------------------- */
/* 会话与凭据版本                                                              */
/* -------------------------------------------------------------------------- */

/**
 * 后台会话是否仍与当前凭据匹配。
 *
 * 后台令牌是**无状态签名令牌**，服务端没有会话表可以删，所以"改密后旧会话立即失效"
 * 只能靠版本比对：令牌里带着签发时的凭据版本（凭据行的 `updated_at`），而库里那份
 * 只要改过账号或口令就会变。对不上就是旧会话 —— 哪怕签名、过期时间都完全合法。
 *
 * 这一点比"等 12 小时自然过期"重要得多：口令泄漏后的第一件事是改口令止血，
 * 如果旧令牌还能用，改口令就只是给攻击者添了点麻烦而已。
 */
export const isAdminSessionCurrent = (tokenVersion: string, credentialUpdatedAt: string): boolean =>
  tokenVersion !== '' && tokenVersion === credentialUpdatedAt;

/**
 * 下一次写凭据时用的时间戳（同时充当新的会话版本）。
 *
 * 必须**严格递增**：两次修改落在同一毫秒时，`new Date().toISOString()` 会给出同一个值，
 * 版本不变 → 旧会话原地复活。所以相同或更早时统一 +1ms。
 * 走一次 HTTP 改密要先跑一次 PBKDF2（毫秒级），实际上几乎撞不上，但版本相等会让安全
 * 承诺失效，不值得赌。
 */
export const nextCredentialTimestamp = (previous: string, now: number = Date.now()): string => {
  const previousMs = Date.parse(previous);
  const at = Number.isFinite(previousMs) && now <= previousMs ? previousMs + 1 : now;
  return new Date(at).toISOString();
};

/* -------------------------------------------------------------------------- */
/* 队列过滤                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * 后台评论列表的状态档位。
 *
 * 2026-10-25 起 AI 审核下线，新评论**落库即 `approved`**，所以默认档是 `all`：
 * 打开后台就该看到最新评论。`pending` / `rejected` 只为查看历史遗留数据保留。
 *
 * **没有 `deleted` 档**：删除走物理删除（连整楼一起删），库里不会存在已删除的评论。
 * 旧链接里的 `?status=deleted` 会回落到默认档。
 */
export const ADMIN_QUEUE_STATUSES = ['pending', 'rejected', 'approved', 'all'] as const;

export type AdminQueueStatus = (typeof ADMIN_QUEUE_STATUSES)[number];

export const ADMIN_QUEUE_DEFAULT: AdminQueueStatus = 'all';

/** 认不出的状态一律回落默认档，不报错 —— 后台是人的入口，不该因为 URL 脏值白屏。 */
export const normaliseQueueStatus = (input: unknown): AdminQueueStatus => {
  const value = typeof input === 'string' ? input.trim().toLowerCase() : '';
  return (ADMIN_QUEUE_STATUSES as readonly string[]).includes(value)
    ? (value as AdminQueueStatus)
    : ADMIN_QUEUE_DEFAULT;
};

/** 后台默认每页 20 条（比前台评论区的 10 条多），上限仍取共享的 PAGE_SIZE_MAX = 50。 */
export const ADMIN_PAGE_SIZE_DEFAULT = 20;

/** 搜索词上限：超过就当没搜，避免把超长串拼进 LIKE 扫全表。 */
export const ADMIN_SEARCH_MAX = 60;

/**
 * 转义 LIKE 的通配符。
 *
 * `q=%` 不转义的话会匹配全表（等于给了后台一个「随便扫」的入口），`_` 会匹配任意单字符。
 * 反斜杠必须**第一个**替换，否则后面补进去的转义符会被再转义一次。SQL 侧统一写
 * `LIKE ? ESCAPE '\'`。
 */
export const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (char) => `\\${char}`);

/** 规范化搜索词：去空白与控制字符、截断到上限；空的表示不按内容过滤。 */
export const normaliseSearch = (input: unknown): string => {
  const raw = typeof input === 'string' ? input : '';
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return cleaned.slice(0, ADMIN_SEARCH_MAX);
};

/** `tool` 过滤：认不出形如 `json-diff` 的值就当「全部页面」，与状态档位一样不报错。 */
export const normaliseToolFilter = (input: unknown): string => {
  const raw = typeof input === 'string' ? input.trim().toLowerCase() : '';
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(raw) ? raw : '';
};

/* -------------------------------------------------------------------------- */
/* 后台评论形状                                                                */
/* -------------------------------------------------------------------------- */

/** 后台列表用的行形状（`store.ts` 的 ADMIN_COMMENT_SELECT 与之对应）。 */
export interface AdminCommentRow {
  id: number;
  tool: string;
  parent_id: number | null;
  user_id: number;
  username: string;
  avatar_url?: string | null;
  content: string;
  status: string;
  ip: string | null;
  country: string | null;
  city: string | null;
  created_at: string;
  parent_content?: string | null;
  parent_status?: string | null;
  parent_author?: string | null;
}

/**
 * 后台里的评论形状。
 *
 * 与公开的 `PublicComment` 有两处**故意不同**：
 * 1. **带 `ip`**：公开接口有断言守着「不返回 IP」，但后台排查刷子时 IP 是首要线索，
 *    而这是站点自己的库、只发给已登录的管理员。
 * 2. **带原始 `status`**：新评论恒为 `approved`，但历史行里可能还是 pending / rejected，
 *    后台要能如实显示它们。
 *
 * `tool` 也带上了 —— 列表是跨页面的，不显示 slug 就分不清这条评论挂在哪。
 */
export interface AdminComment {
  id: number;
  tool: string;
  parentId: number | null;
  parent: { deleted: true } | { author: string; content: string } | null;
  userId: number;
  author: string;
  avatar: Avatar;
  content: string;
  status: string;
  ip: string | null;
  country: string | null;
  city: string | null;
  location: string;
  createdAt: string;
}

export const toAdminComment = (row: AdminCommentRow, locale: PlaceLocale = 'zh'): AdminComment => ({
  id: row.id,
  tool: row.tool,
  parentId: row.parent_id,
  // 与前台同一条规则：父评论不是 approved 就只回一个「已删除」标记，不回它的作者与内容。
  // 物理删除之后这种情况只来自「父评论还没过审 / 被驳回」，不再是「父评论被删」。
  parent:
    row.parent_id === null
      ? null
      : row.parent_status === 'approved'
        ? { author: row.parent_author ?? '', content: row.parent_content ?? '' }
        : { deleted: true },
  userId: row.user_id,
  author: row.username,
  avatar: avatarFor(row.username, row.avatar_url ?? null),
  content: row.content,
  status: row.status,
  ip: row.ip ?? null,
  country: row.country ?? null,
  city: row.city ?? null,
  location: localisePlace(row.country, row.city, locale).location,
  createdAt: row.created_at
});

/* -------------------------------------------------------------------------- */
/* 概览统计                                                                    */
/* -------------------------------------------------------------------------- */

/** 概览里「最近 N 天」这个窗口。 */
export const ADMIN_RECENT_DAYS = 7;

/** UTC 当天的起点 ISO 串（`2026-10-10T00:00:00.000Z`），与 `utcDay` 同一口径、可直接比较。 */
export const utcDayStartIso = (now: number = Date.now()): string =>
  `${new Date(now).toISOString().slice(0, 10)}T00:00:00.000Z`;

/** 最近 N 天的起点 ISO 串，用于「最近 7 天评论数」。 */
export const recentWindowStartIso = (now: number = Date.now(), days = ADMIN_RECENT_DAYS): string =>
  new Date(now - days * 24 * 60 * 60 * 1000).toISOString();

/** 概览里「评论最多的工具」取前几名。 */
export const ADMIN_TOP_TOOLS = 5;
