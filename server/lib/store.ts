/**
 * D1 访问层。所有 SQL 集中在这里，`index.ts` 只编排业务流程。
 *
 * 约定：
 * - 时间统一存 ISO 字符串（UTC）；评论另有 `created_day`（YYYY-MM-DD）供按天统计。
 *   字符串排序即时间排序，D1/SQLite 上不需要额外转换。
 * - 唯一性靠数据库约束兜底，不靠先查后插 —— 并发下那样会漏。用户的唯一键是 `github_id`
 *   （见 upsertGithubUser）；**用户名不是唯一键**，因为 GitHub 上名字可以被改名腾出来给别人。
 */

import { pageInfo, toPublicComment, type CommentRow, type PageInfo, type PageRequest, type PublicComment } from './rules.ts';
import type { AdminCommentRow } from './admin-rules.ts';
import type { PlaceLocale } from './places.ts';
import { parseCount } from './pv.ts';
import { formatSensitiveWordExport, type SensitiveWordEntry } from './sensitive-words.ts';

export interface UserRow {
  id: number;
  /** GitHub 用户 id：身份锚点，唯一性认它。 */
  github_id: number;
  /** GitHub login，展示用；改名后下次登录同步。 */
  username: string;
  /**
   * GitHub 账号的 primary 邮箱（`user:email` scope，只取已验证的地址）。
   *
   * 登录时同步，用户取消邮箱授权或读取失败时为 null —— **不阻断登录**。
   * 只用于账号识别与运维联系：评论区不展示、接口不返回、日志不记录。
   */
  email: string | null;
  avatar_url: string | null;
  created_at: string;
  last_login_at: string;
}

const first = async <T>(statement: D1PreparedStatement): Promise<T | null> => {
  const result = await statement.first<T>();
  return result ?? null;
};

/* -------------------------------------------------------------------------- */
/* 用户                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * 按 `github_id` upsert 用户，返回落库后的行。
 *
 * 用 `ON CONFLICT(github_id)` 而不是「先查再插」：并发下先查后插会撞唯一约束。
 * 每次登录都把 username / avatar_url / email 同步一遍 —— GitHub 上改了名、换了头像
 * 或换了主邮箱，下次登录就跟上了（评论作者名是 JOIN 出来的，旧评论也会显示新名字）。
 *
 * ⚠️ `email` 用 `COALESCE(excluded.email, toolstack_users.email)`：本次没拿到邮箱时
 * **保留上一次的值**，而不是被 null 覆盖。用户偶发取消邮箱授权不该让库里已有的联系方式丢失。
 */
export const upsertGithubUser = async (
  db: D1Database,
  input: { githubId: number; username: string; email: string | null; avatarUrl: string | null; now: string }
): Promise<UserRow | null> => {
  await db
    .prepare(
      `INSERT INTO toolstack_users (github_id, username, email, avatar_url, created_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(github_id) DO UPDATE SET
         username      = excluded.username,
         email         = COALESCE(excluded.email, toolstack_users.email),
         avatar_url    = excluded.avatar_url,
         last_login_at = excluded.last_login_at`
    )
    .bind(input.githubId, input.username, input.email, input.avatarUrl, input.now, input.now)
    .run();

  return first<UserRow>(db.prepare('SELECT * FROM toolstack_users WHERE github_id = ?').bind(input.githubId));
};

export const findUserById = async (
  db: D1Database,
  id: number
): Promise<Pick<UserRow, 'id' | 'username' | 'avatar_url'> | null> =>
  first<Pick<UserRow, 'id' | 'username' | 'avatar_url'>>(
    db.prepare('SELECT id, username, avatar_url FROM toolstack_users WHERE id = ?').bind(id)
  );

/* -------------------------------------------------------------------------- */
/* 评论                                                                        */
/* -------------------------------------------------------------------------- */

export const countCommentsForUserToday = async (db: D1Database, userId: number, day: string): Promise<number> => {
  const row = await first<{ total: number }>(
    db.prepare('SELECT COUNT(*) AS total FROM toolstack_comments WHERE user_id = ? AND created_day = ?').bind(userId, day)
  );
  return row?.total ?? 0;
};

export const insertComment = async (
  db: D1Database,
  input: {
    tool: string;
    userId: number;
    parentId: number | null;
    content: string;
    status: string;
    ip: string | null;
    country: string | null;
    city: string | null;
    now: string;
    day: string;
  }
): Promise<number> => {
  const result = await db
    .prepare(
      `INSERT INTO toolstack_comments (tool, user_id, parent_id, content, status, ip, country, city, created_at, created_day)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      input.tool,
      input.userId,
      input.parentId,
      input.content,
      input.status,
      input.ip,
      input.country,
      input.city,
      input.now,
      input.day
    )
    .run();
  return Number(result.meta.last_row_id ?? 0);
};

/** 父评论必须存在、属于同一个页面，且已公开（status = approved）—— 否则回复会挂到看不见的地方。 */
export const findVisibleParent = (
  db: D1Database,
  parentId: number,
  tool: string
): Promise<{ id: number; parent_id: number | null } | null> =>
  first<{ id: number; parent_id: number | null }>(
    db
      .prepare("SELECT id, parent_id FROM toolstack_comments WHERE id = ? AND tool = ? AND status = 'approved'")
      .bind(parentId, tool)
  );

const COMMENT_SELECT = `
  SELECT c.id, c.parent_id, c.user_id, c.content, c.country, c.city, c.created_at, c.status,
         u.username, u.avatar_url,
         p.content AS parent_content,
         p.status  AS parent_status,
         pu.username AS parent_author
  FROM toolstack_comments c
  JOIN toolstack_users u ON u.id = c.user_id
  LEFT JOIN toolstack_comments p ON p.id = c.parent_id
  LEFT JOIN toolstack_users pu ON pu.id = p.user_id
`;

export interface CommentPage {
  page: PageInfo;
  items: PublicComment[];
}

/**
 * 分页读取某个页面下**全部**已通过的评论（顶层与各层回复拉平，最新的在前）。
 *
 * 展示模型是扁平的：每条只要展示「自己 + 直接父内容」，所以不需要按 parent_id 分组查询，
 * 也不需要递归 —— 回复套多少层都只是多了几次 LEFT JOIN 取父内容。列表里永远不出现被
 * 删除的评论本身；它们只会在别人的父引用里以「已删除」出现。
 */
export const listComments = async (
  db: D1Database,
  tool: string,
  request: PageRequest,
  locale: PlaceLocale = 'en',
  viewerId: number | null = null,
  now: number = Date.now()
): Promise<CommentPage> => {
  const totalRow = await first<{ total: number }>(
    db.prepare("SELECT COUNT(*) AS total FROM toolstack_comments WHERE tool = ? AND status = 'approved'").bind(tool)
  );
  const page = pageInfo(totalRow?.total ?? 0, request);

  const rows = await db
    .prepare(
      `${COMMENT_SELECT}
       WHERE c.tool = ? AND c.status = 'approved'
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT ? OFFSET ?`
    )
    .bind(tool, page.pageSize, page.offset)
    .all<CommentRow>();

  return {
    page,
    items: (rows.results ?? []).map((row) => toPublicComment(row, locale, viewerId, now))
  };
};

/**
 * 取一条评论用于删除判定（含 tool / user_id / created_at / parent_id）。
 *
 * 不取 `status`：物理删除之后，删除权限只看「是不是本人 + 在不在 24 小时窗口内」，
 * 状态跟这条路径已经没有关系了。
 */
export const findCommentForDelete = async (
  db: D1Database,
  id: number
): Promise<{ id: number; tool: string; user_id: number; created_at: string; parent_id: number | null } | null> =>
  first(db.prepare('SELECT id, tool, user_id, created_at, parent_id FROM toolstack_comments WHERE id = ?').bind(id));

/**
 * 物理删除时每条语句最多绑多少个 id。
 *
 * D1 对单条语句的绑定参数有上限，整楼 id 多到一定程度就得切开；**切开的语句仍然放进
 * 同一个 `batch`**，所以原子性不受影响。
 */
const DELETE_BIND_CHUNK = 90;

/**
 * 物理删除一条评论及其整楼回复。
 *
 * 这里是**硬删除**：行不再留在库里。整楼一起删是唯一自洽的做法 —— 回复的 `parent_id`
 * 挂在它的 id 上，只删父行既会被外键 RESTRICT 拦下，也会留下指向空节点的孤儿。
 *
 * 为什么要「先把 parent_id 置空、再删行」两步：外键是立即检查的，直接 DELETE 父行会当场
 * 报错；先把整楼的 parent_id 解开，删除就没有引用了。两步（含切块后的每一条语句）都在
 * 同一个 `batch` 里，而 D1 的 batch 是一个事务，所以不会留下「父引用断了但行还在」的中间态。
 *
 * 递归 CTE 兜任意深度，不假设「只允许两层回复」。
 *
 * 返回实际删掉的行数（含自身与全部回复），调用方用它写日志。
 */
export const deleteCommentTree = async (db: D1Database, id: number): Promise<number> => {
  const { results } = await db
    .prepare(
      `WITH RECURSIVE tree(id) AS (
         SELECT id FROM toolstack_comments WHERE id = ?
         UNION
         SELECT c.id FROM toolstack_comments c JOIN tree t ON c.parent_id = t.id
       )
       SELECT id FROM tree`
    )
    .bind(id)
    .all<{ id: number }>();

  const ids = (results ?? []).map((row) => row.id);
  if (ids.length === 0) return 0;

  const marks = (count: number): string => new Array(count).fill('?').join(', ');
  const statements: D1PreparedStatement[] = [];

  for (let i = 0; i < ids.length; i += DELETE_BIND_CHUNK) {
    const chunk = ids.slice(i, i + DELETE_BIND_CHUNK);
    statements.push(
      db.prepare(`UPDATE toolstack_comments SET parent_id = NULL WHERE id IN (${marks(chunk.length)})`).bind(...chunk)
    );
  }
  for (let i = 0; i < ids.length; i += DELETE_BIND_CHUNK) {
    const chunk = ids.slice(i, i + DELETE_BIND_CHUNK);
    statements.push(db.prepare(`DELETE FROM toolstack_comments WHERE id IN (${marks(chunk.length)})`).bind(...chunk));
  }

  await db.batch(statements);
  return ids.length;
};

/** 刚写入的那条评论，用来在响应里直接回给前端做即时展示。 */
export const getCommentById = async (db: D1Database, id: number): Promise<CommentRow | null> =>
  first<CommentRow>(db.prepare(`${COMMENT_SELECT} WHERE c.id = ?`).bind(id));

/* -------------------------------------------------------------------------- */
/* 工具页浏览计数                                                              */
/* -------------------------------------------------------------------------- */

/**
 * 某工具浏览 +1，返回自增后的值。
 *
 * 单条 `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`：自增与回读在同一个语句里完成，
 * 并发下不会出现「两个请求都读到 5、都写回 6」那种丢计数（这正是 KV 版本的老毛病）。
 *
 * 调用方必须先过 `isToolSlug()`：这个函数不校验，任何人都能往表里塞脏行。
 * `updated_at` 只用于运维排查，不参与任何判定。
 */
export const bumpPvCount = async (db: D1Database, tool: string, now: string): Promise<number> => {
  const row = await first<{ count: number }>(
    db
      .prepare(
        `INSERT INTO toolstack_pv (tool, count, updated_at) VALUES (?, 1, ?)
         ON CONFLICT(tool) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at
         RETURNING count`
      )
      .bind(tool, now)
  );
  return parseCount(row?.count);
};

/** 单个工具的累计浏览数（工具页展示用）。没有行就是 0 次。 */
export const readPvCount = async (db: D1Database, tool: string): Promise<number> => {
  const row = await first<{ count: number }>(db.prepare('SELECT count FROM toolstack_pv WHERE tool = ?').bind(tool));
  return parseCount(row?.count);
};

/**
 * 全站浏览量表（首页排序用）：一条 SQL 拿全，不再像 KV 那样按工具发 N 次读。
 *
 * 只返回 `count > 0` 的行 —— 没被访问过的工具本来就不建行，前端按 0 处理。
 */
export const readPvCounts = async (db: D1Database): Promise<Record<string, number>> => {
  const { results } = await db
    .prepare('SELECT tool, count FROM toolstack_pv WHERE count > 0')
    .all<{ tool: string; count: number }>();
  const counts: Record<string, number> = {};
  for (const row of results ?? []) counts[row.tool] = parseCount(row.count);
  return counts;
};

/* -------------------------------------------------------------------------- */
/* 评论敏感词                                                                  */
/* -------------------------------------------------------------------------- */

export type SensitiveWordHit = { word: string; category: string };

export type SensitiveWordStats = {
  total: number;
  categories: Array<{ category: string; count: number }>;
};

/**
 * 扫描一段**已规范化**的评论（调用方先跑 `normalizeForMatch`）。
 *
 * 用一条 `instr` 全表扫描而不是把词表读进 Worker 建索引：
 * 评论接口频率极低（工具站一天几十条），5000 行扫描是毫秒级；没有缓存也就没有
 * 「上传了却不生效」的问题。`LIMIT 1` 因为只关心「有没有命中」，不统计命中几处。
 */
export const scanSensitiveWord = async (
  db: D1Database,
  normalized: string
): Promise<SensitiveWordHit | null> => {
  if (normalized === '') return null;
  return first<SensitiveWordHit>(
    db
      .prepare('SELECT word, category FROM toolstack_sensitive_words WHERE instr(?, word) > 0 LIMIT 1')
      .bind(normalized)
  );
};

export const sensitiveWordStats = async (db: D1Database): Promise<SensitiveWordStats> => {
  const countRow = await first<{ n: number }>(db.prepare('SELECT COUNT(*) AS n FROM toolstack_sensitive_words'));
  const { results } = await db
    .prepare('SELECT category, COUNT(*) AS n FROM toolstack_sensitive_words GROUP BY category ORDER BY n DESC')
    .all<{ category: string; n: number }>();
  return {
    total: countRow?.n ?? 0,
    categories: results.map((row) => ({ category: row.category, count: row.n }))
  };
};

/**
 * 单条 INSERT 的行数：D1 对**单条查询**的绑定参数上限是 **100**，这里每行 4 个参数
 * （word / category / source / created_at），所以最多 25 行。取 20 行（80 参数）留余量。
 *
 * ⚠️ 这个数字踩过坑：早先写的是 100 行（400 参数），小词表（2 行）一切正常，
 * 2202 词的真实词表一传就 `D1_ERROR: too many SQL variables`，接口回 500，
 * 后台只能看到「上传失败」。词表越大越必炸，而它恰恰是唯一的使用形态。
 */
export const SENSITIVE_ROWS_PER_INSERT = 20;

/**
 * 整份覆盖词表：先清空，再分批插入。
 *
 * 管理员的语义是「这份文件就是全部词」，增量合并会让删词变得不可能。
 * 批数由 `SENSITIVE_WORD_LIMIT`（5000）兜住，最多 50 条语句。
 */
export const replaceSensitiveWords = async (
  db: D1Database,
  entries: SensitiveWordEntry[],
  now: string
): Promise<void> => {
  const statements: D1PreparedStatement[] = [db.prepare('DELETE FROM toolstack_sensitive_words')];
  for (let i = 0; i < entries.length; i += SENSITIVE_ROWS_PER_INSERT) {
    const chunk = entries.slice(i, i + SENSITIVE_ROWS_PER_INSERT);
    const values = chunk.map(() => '(?, ?, ?, ?)').join(', ');
    statements.push(
      db
        .prepare(`INSERT INTO toolstack_sensitive_words (word, category, source, created_at) VALUES ${values}`)
        .bind(...chunk.flatMap((entry) => [entry.word, entry.category, entry.source, now]))
    );
  }
  await db.batch(statements);
};

/** 清空词表（后台「停用」）：之后所有评论都不再被词表拦截。 */
export const clearSensitiveWords = async (db: D1Database): Promise<void> => {
  await db.prepare('DELETE FROM toolstack_sensitive_words').run();
};

/**
 * 导出当前词表：按分类分组、`# 分类名` 声明，**格式与上传一致**，下载后可直接再上传。
 *
 * 优先输出上传时的原始写法（`source`），它可读性更好，也避免把规范化后的词当成新词
 * 再传一遍；`source` 缺失时回落规范化后的 `word`。
 */
export const exportSensitiveWords = async (db: D1Database): Promise<string> => {
  const { results } = await db
    .prepare('SELECT word, category, source FROM toolstack_sensitive_words ORDER BY category, word')
    .all<{ word: string; category: string; source: string | null }>();
  return formatSensitiveWordExport(results);
};

/* -------------------------------------------------------------------------- */
/* 后台：登录失败计数                                                          */
/* -------------------------------------------------------------------------- */

/**
 * 窗口键必须与 `admin-rules.ts` 的 `adminLoginWindow` 一致（15 分钟的 UTC 桶）。
 *
 * 作用域用 `ip:<地址>`，窗口长度 15 分钟，清理条件是 `window < ?`。
 */
const adminScopeForIp = (ip: string | null): string => `ip:${ip && ip !== '' ? ip : 'unknown'}`;

/** 当前窗口里这个 IP 已经失败了几次。 */
export const readAdminFails = async (db: D1Database, window: string, ip: string | null): Promise<number> => {
  const row = await first<{ count: number }>(
    db.prepare('SELECT count FROM toolstack_admin_login_fail WHERE window = ? AND scope = ?').bind(window, adminScopeForIp(ip))
  );
  return row?.count ?? 0;
};

/**
 * 记一次登录失败，并顺手删掉更早窗口的行（`window` 是主键首列，一次索引范围删）。
 *
 * ⚠️ 只在**凭据错误**时调用。限流命中时不能再记 —— 否则被锁定的 IP 每被拒一次就把
 * 自己的窗口续满，锁会无限延长（本来 15 分钟自动解封就永远不会发生）。
 */
export const bumpAdminFail = async (
  db: D1Database,
  window: string,
  ip: string | null,
  now: string
): Promise<void> => {
  const bump = db
    .prepare(
      `INSERT INTO toolstack_admin_login_fail (window, scope, count, updated_at) VALUES (?, ?, 1, ?)
       ON CONFLICT(window, scope) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at`
    )
    .bind(window, adminScopeForIp(ip), now);
  await db.batch([bump, db.prepare('DELETE FROM toolstack_admin_login_fail WHERE window < ?').bind(window)]);
};

/** 登录成功后清掉本窗口的失败计数：成功即证明是本人，不该继续背着「3 次失败」。 */
export const clearAdminFails = async (db: D1Database, window: string, ip: string | null): Promise<void> => {
  await db
    .prepare('DELETE FROM toolstack_admin_login_fail WHERE window = ? AND scope = ?')
    .bind(window, adminScopeForIp(ip))
    .run();
};

/* -------------------------------------------------------------------------- */
/* 后台：评论列表                                                              */
/* -------------------------------------------------------------------------- */

/**
 * 后台列表的查询列。比公开列表多两类：`tool`（列表跨页面）、`ip`（排查刷子）。
 *
 * 父内容仍用 LEFT JOIN 取直接父 —— 与前台展示模型一致（扁平、只看直接父）。
 * `moderation` 列不再读取：审核已下线，它只是历史行里的一段 JSON。
 */
const ADMIN_COMMENT_SELECT = `
  SELECT c.id, c.tool, c.parent_id, c.user_id, c.content, c.status,
         c.ip, c.country, c.city, c.created_at,
         u.username, u.avatar_url,
         p.content AS parent_content,
         p.status  AS parent_status,
         pu.username AS parent_author
  FROM toolstack_comments c
  JOIN toolstack_users u ON u.id = c.user_id
  LEFT JOIN toolstack_comments p ON p.id = c.parent_id
  LEFT JOIN toolstack_users pu ON pu.id = p.user_id
`;

export interface AdminCommentQuery {
  /** `pending` / `rejected` / `approved`；`all` 表示不过滤。没有 `deleted`：删除是物理删。 */
  status: string;
  /** 空的表示全部页面。 */
  tool: string;
  /** 已在纯规则里转义过的 LIKE 关键词（含 `%` 包裹），空的表示不按内容过滤。 */
  like: string;
  page: PageRequest;
}

/** 后台队列：按状态/页面/内容过滤 + 分页，最新的在前。 */
export const listCommentsForAdmin = async (
  db: D1Database,
  query: AdminCommentQuery
): Promise<{ page: PageInfo; items: AdminCommentRow[] }> => {
  // 动态拼两个固定片段（不是拼用户输入）：所有值仍然走 bind
  const where: string[] = [];
  if (query.status !== 'all') where.push('c.status = ?');
  if (query.tool !== '') where.push('c.tool = ?');
  if (query.like !== '') where.push("c.content LIKE ? ESCAPE '\\'");
  // 有过滤条件时计数也要带同样的条件，否则分页总数会对不上（「第 3 页空白」那种怪现象）
  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const binds: unknown[] = [];
  if (query.status !== 'all') binds.push(query.status);
  if (query.tool !== '') binds.push(query.tool);
  if (query.like !== '') binds.push(query.like);

  const totalRow = await first<{ total: number }>(
    db.prepare(`SELECT COUNT(*) AS total FROM toolstack_comments c ${clause}`).bind(...binds)
  );
  const page = pageInfo(totalRow?.total ?? 0, query.page);

  const rows = await db
    .prepare(`${ADMIN_COMMENT_SELECT} ${clause} ORDER BY c.created_at DESC, c.id DESC LIMIT ? OFFSET ?`)
    .bind(...binds, page.pageSize, page.offset)
    .all<AdminCommentRow>();

  return { page, items: rows.results ?? [] };
};

/** 各状态各有多少条（一次 GROUP BY 拿全，后台的状态页签上要显示徽标数字）。 */
export const countCommentsByStatus = async (db: D1Database): Promise<Record<string, number>> => {
  const rows = await db.prepare('SELECT status, COUNT(*) AS total FROM toolstack_comments GROUP BY status').all<{
    status: string;
    total: number;
  }>();
  const out: Record<string, number> = {};
  for (const row of rows.results ?? []) out[row.status] = row.total;
  return out;
};

/** 删除前取 tool / status，用于日志 —— 需要知道删掉的是哪一页的哪条。 */
export const findCommentBrief = async (
  db: D1Database,
  id: number
): Promise<{ id: number; tool: string; status: string } | null> =>
  first<{ id: number; tool: string; status: string }>(
    db.prepare('SELECT id, tool, status FROM toolstack_comments WHERE id = ?').bind(id)
  );

/* -------------------------------------------------------------------------- */
/* 后台：概览                                                                  */
/* -------------------------------------------------------------------------- */

/** 注册用户总数。不含任何系统账号 —— 用户表里本来就只有 GitHub 登录过的真人。 */
export const countUsers = async (db: D1Database): Promise<number> => {
  const row = await first<{ total: number }>(db.prepare('SELECT COUNT(*) AS total FROM toolstack_users'));
  return row?.total ?? 0;
};

/** 某个时间点之后的评论条数（今日新增 / 最近 7 天）。 */
export const countCommentsSince = async (db: D1Database, sinceIso: string): Promise<number> => {
  const row = await first<{ total: number }>(
    db.prepare('SELECT COUNT(*) AS total FROM toolstack_comments WHERE created_at >= ?').bind(sinceIso)
  );
  return row?.total ?? 0;
};

/** 最近 N 天评论最多的几个工具页面。 */
export const topToolsSince = async (
  db: D1Database,
  sinceIso: string,
  limit: number
): Promise<{ tool: string; total: number }[]> => {
  const rows = await db
    .prepare('SELECT tool, COUNT(*) AS total FROM toolstack_comments WHERE created_at >= ? GROUP BY tool ORDER BY total DESC, tool ASC LIMIT ?')
    .bind(sinceIso, limit)
    .all<{ tool: string; total: number }>();
  return rows.results ?? [];
};

/* -------------------------------------------------------------------------- */
/* 后台凭据                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * 后台凭据行（单行表 `toolstack_admin_credentials`）。
 *
 * 2026-10-24 起后台账号口令存在库里，页面自己就能改 —— 不再是只有运维才能改的 secret。
 */
export interface AdminCredentialRow {
  username: string;
  password_hash: string;
  must_change: number;
  /**
   * 最后一次写凭据的时间（ISO 字符串）。它同时充当**后台会话版本**：
   * 令牌里记着签发时的这个值，改密/改账号后这里变了，旧令牌下一跳就失效。
   * 不单独开一列版本号，是因为 `server/schema.sql` 靠整份幂等 DDL 对齐结构，
   * 而 SQLite 没有 `ADD COLUMN IF NOT EXISTS`，加列会让"可重复执行"这条约定失效。
   */
  updated_at: string;
}

export const readAdminCredentialRow = async (db: D1Database): Promise<AdminCredentialRow | null> =>
  db
    .prepare('SELECT username, password_hash, must_change, updated_at FROM toolstack_admin_credentials WHERE id = 1')
    .first<AdminCredentialRow>();

/**
 * 写入凭据（首次种数据与后续修改共用）。
 * `must_change` 由调用方决定：种初始口令时给 1，用户自己改完给 0。
 */
export const saveAdminCredentials = async (
  db: D1Database,
  input: { username: string; passwordHash: string; mustChange: boolean; now: string }
): Promise<void> => {
  await db
    .prepare(
      `INSERT INTO toolstack_admin_credentials (id, username, password_hash, must_change, updated_at)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         username = excluded.username,
         password_hash = excluded.password_hash,
         must_change = excluded.must_change,
         updated_at = excluded.updated_at`
    )
    .bind(input.username, input.passwordHash, input.mustChange ? 1 : 0, input.now)
    .run();
};
