-- Toolstack D1 schema.
--
-- Apply locally with `npm run db:local`, remotely with `npm run db:remote`.
-- All statements are idempotent (`IF NOT EXISTS`) so the schema can be applied
-- repeatedly. Tables and indexes use the `toolstack_` prefix; the database may
-- be shared with other projects, so never drop or alter tables without it.

-- 后台管理员凭据（单行表）。
--
-- 2026-10-24：后台从 `admin.` 子域搬到主站 `/admin`，同时把账号口令从 wrangler secret
-- 搬进库里 —— 原来口令只能由运维 `wrangler secret put` 修改，页面上改不了。
--
-- 为什么放 D1 而不是 KV：改口令必须**立刻**生效。KV 是最终一致的，一次口令修改可能要
-- 几十秒才在所有边缘节点上生效，那段时间里旧口令仍然能登录；D1 是强一致的，改完即生效。
--
-- 口令**只存 PBKDF2-SHA256 派生值**（格式 `pbkdf2$<迭代>$<盐b64>$<摘要b64>`），
-- 不存明文、不存可逆编码。初始账号口令都是 `admin`，由服务端在首次读取时种下，
-- 并置 `must_change=1` 提醒尽快改掉。
--
-- `updated_at` 不只是展示字段，它还是**后台会话版本**：后台令牌是签名令牌（没有会话表），
-- 里面记着签发时的 `updated_at`；改密或改账号会刷新它，旧令牌下一跳即失效。
-- 这里不另开 `credential_version` 列，是因为本文件靠整份幂等 DDL 对齐结构，
-- 而 SQLite 没有 `ADD COLUMN IF NOT EXISTS`，加列会破坏"可重复执行"这条约定。
CREATE TABLE IF NOT EXISTS toolstack_admin_credentials (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  username      TEXT    NOT NULL,
  password_hash TEXT    NOT NULL,
  -- 1 = 还在用初始口令，后台会提示修改；改过之后清零
  must_change   INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT    NOT NULL
);

-- 用户表。身份**只来自 GitHub OAuth**：不存用户名密码，也不做自建注册。
--
-- 以后不再有「忘记密码」这一类问题：密码不存在，登录就是 GitHub 授权。
--
CREATE TABLE IF NOT EXISTS toolstack_users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  -- 身份锚点：GitHub 用户 id（数字，永不改变）。用户名可以改名，所以唯一性认它不认名字。
  github_id     INTEGER NOT NULL UNIQUE,
  -- 直接展示 GitHub login。每次登录同步一次，改名后旧评论的作者名会跟着变 —— 这是想要的。
  username      TEXT    NOT NULL,
  -- GitHub 账号的 primary 邮箱（`user:email` scope，只取已验证的地址；登录时同步，可空）。
  -- 只用于账号识别与运维联系：评论区不展示、接口不返回、日志不记录。
  email         TEXT,
  -- GitHub 头像地址。前端加载它（访客 IP 因此会告知 GitHub，README 里写明了）。
  -- 图片加载失败时前端回退到按用户名生成的首字母头像，所以允许为空。
  avatar_url    TEXT,
  created_at    TEXT    NOT NULL,
  last_login_at TEXT    NOT NULL
);

-- 评论表。status 是展示与否的唯一依据：
-- 评论表。**所有新评论直接是 `approved`（公开展示）**：2026-10-25 起不再调用 AI 审核，
-- 落库即可见。`status` 列与三态保留下来，只为兼容历史数据：
--   approved 公开（现在唯一会写入的值）
--   rejected / pending 历史遗留（旧审核时代的结论），后台仍可查看与删除
-- 没有 'deleted'：删除是**物理删除**（连整楼的回复一起删，见 store.ts 的 deleteCommentTree），
-- 删完库里就不存在这条评论了，所以后台列表也没有「已删除」这一档。
CREATE TABLE IF NOT EXISTS toolstack_comments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  -- 页面键：工具 slug（如 json-diff）。中英文共用同一条会话，不带 locale。
  tool        TEXT    NOT NULL,
  user_id     INTEGER NOT NULL,
  -- 回复目标；为空表示顶层评论
  parent_id   INTEGER,
  content     TEXT    NOT NULL,
  status      TEXT    NOT NULL,
  -- 历史审核审计（旧审核时代写入的 JSON）。**不再写入**，保留只为让历史行可读；
  -- 新行该列为 NULL。
  moderation  TEXT,
  ip          TEXT,
  country     TEXT,
  city        TEXT,
  created_at  TEXT    NOT NULL,
  created_day TEXT    NOT NULL,
  FOREIGN KEY (user_id) REFERENCES toolstack_users (id),
  -- 外键是立即检查的：物理删除整楼时先解开 parent_id 再删行（见 deleteCommentTree）
  FOREIGN KEY (parent_id) REFERENCES toolstack_comments (id)
);

-- 列表查询的主路径：某个页面下已通过的评论按时间倒序
CREATE INDEX IF NOT EXISTS idx_toolstack_comments_tool_status ON toolstack_comments (tool, status, created_at DESC);
-- 回复查询与「一条评论的回复数」
CREATE INDEX IF NOT EXISTS idx_toolstack_comments_parent ON toolstack_comments (parent_id, status, created_at);
-- 每日发评论上限的统计
CREATE INDEX IF NOT EXISTS idx_toolstack_comments_user_day ON toolstack_comments (user_id, created_day);
-- 设备注册限流从 toolstack_users 表统计，这里只给评论的设备维度留个排查索引
CREATE INDEX IF NOT EXISTS idx_toolstack_comments_created ON toolstack_comments (created_at DESC);

-- ⚠️ `toolstack_moderation_usage`（旧的 Workers AI 审核用量台账）已随 AI 审核下线停用：
-- 本文件不再创建它，线上已存在的表保留不动（里面的历史用量没有别的用途，也不影响任何查询）。
-- 按本项目约定，本文件绝不 DROP 任何已有表。

-- ⚠️ `toolstack_notify_settings` 已随信鸽通知下线：本文件不再创建它，
-- 线上表已单独删除，项目约定 schema.sql 不做 DROP。

-- 评论敏感词表（后台整份上传，2026-10-24）。
--
-- 为什么放 D1 而不是随仓库分发：词表里大量是政治/色情/暴恐类词，进公开仓库既可能触发
-- 平台内容审查，也会让仓库本身变成敏感资产。管理员在后台「评论敏感词」上传 txt 整份覆盖，
-- 上传后立即生效；命中即拒绝评论（不入库）。
--
-- 匹配方式见 server/lib/store.ts 的 scanSensitiveWord：一条 `instr(?, word) > 0` 全表扫描。
-- 因为是全表扫描，上传上限压到 5000 词（server/lib/sensitive-words.ts 的 SENSITIVE_WORD_LIMIT）。
CREATE TABLE IF NOT EXISTS toolstack_sensitive_words (
  -- 规范化后的词（去空白/标点/符号、NFKC、小写），也作主键去重
  word       TEXT PRIMARY KEY,
  -- political / porn / religion / gambling / drug / violence / other
  -- 只用于后台统计与排查，判定是「命中任意一类即拦」
  category   TEXT NOT NULL DEFAULT 'other',
  -- 上传时的原始写法，后台展示用
  source     TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_toolstack_sensitive_words_category ON toolstack_sensitive_words (category);

-- 后台登录失败计数（每 IP 每 15 分钟窗口最多 5 次失败，见 server/lib/admin-rules.ts）。
--
-- 窗口键 + 作用域，窗口长度是 15 分钟，所以窗口键形如 `2026-10-10T14:30`。
-- 写入时顺手删掉更早窗口的行，解锁不需要任何清理任务 —— 窗口一换，计数器自然归零。
--
-- 为什么不用 KV：本项目没有 KV 绑定，且 KV 最终一致（并发下计数会漏）；
-- 为什么不用 WAF 速率规则：免费版只有 1 条、计数周期固定 10 秒，表达不了 15 分钟。
CREATE TABLE IF NOT EXISTS toolstack_admin_login_fail (
  window     TEXT    NOT NULL,
  scope      TEXT    NOT NULL,
  count      INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT    NOT NULL,
  PRIMARY KEY (window, scope)
);

-- 工具页浏览计数（每工具一行，2026-11-24 从 Workers KV 迁入）。
--
-- KV was replaced because its free tier allows only 1,000 writes/day and its
-- read-modify-write counters lose increments under concurrency. D1 provides
-- atomic single-statement increments and a much larger daily write allowance.
--
-- 自增是单语句 `INSERT ... ON CONFLICT(tool) DO UPDATE SET count = count + 1 RETURNING count`
-- （见 `server/lib/store.ts` 的 bumpPvCount）：原子，且不必先读一遍。
--
-- `tool` 就是工具的规范 slug，**不含 locale**：中英文页读写同一行。
-- 只有真的被访问过的工具才有行；`SELECT count` 缺行按 0 处理（读侧 parseCount）。
-- `updated_at` 只用于运维排查，不参与判定。
CREATE TABLE IF NOT EXISTS toolstack_pv (
  tool       TEXT    PRIMARY KEY,
  count      INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT    NOT NULL
);
