/**
 * 工具页浏览量的**纯规则**；SQL 在 `store.ts`（`bumpPvCount` / `readPvCount` / `readPvCounts`）。
 *
 * 2026-11-24 之前这部分存在 Workers KV（键 `toolstack:pv:<slug>`），换到 D1 的原因：
 *
 * - KV 免费版只给 **1,000 次写/天**，而且按**账号**累计 —— `common` 命名空间还被
 *   与其他项目共用。一次工具页浏览 = 1 次 `get` + 1 次 `put` = 1 次写，
 *   等于全站每天只够 1000 个 PV；2026-11-24 到 16:00 已经用掉 518 次（日常 100~250）。
 * - KV 是最终一致的，`get` 之后再 `put` 的读改写在并发下会丢计数。
 * - 首页要按访问量重排全站，KV 得发 115 次 `get`；D1 一条 `SELECT` 就够。
 *
 * D1 免费额度是 10 万行写 / 500 万行读每天，一次浏览只写 1 行（高 100 倍）；自增是单语句
 * `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`，天然原子，不再丢计数。
 *
 * **同一个工具不区分中英文**：表里只有规范 slug（`json-formatter`），没有 locale，
 * 所以 `/zh/json-formatter` 与 `/en/json-formatter` 读写同一行。
 *
 * 去重仍在浏览器（localStorage 记 slug → visitorId），服务端只负责 +1，不存访客。
 */

import { tools } from '../../src/data/tools.ts';

/** 键的安全形状：小写、数字、连字符。真实工具名都符合，也顺手挡住脏值。 */
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** 全站工具名集合：只给**真实存在**的工具记数，避免别人往表里刷出垃圾行。 */
const TOOL_SLUGS = new Set(tools.map((tool) => tool.slug));

/** 是否是本站真实工具。计数与读取两侧都用它兜底。 */
export const isToolSlug = (value: unknown): value is string =>
  typeof value === 'string' && SLUG_PATTERN.test(value) && TOOL_SLUGS.has(value);

/**
 * 把从 D1 取出的计数归一成非负整数。
 *
 * 列本身是 `INTEGER`，理论上就是数字；但 `first<T>()` 的类型是**断言**不是校验，
 * 一旦哪天表结构或驱动行为变了（返回字符串 / null / 负数），首页排序会安静地排歪。
 * 所以入口统一过一遍：任何异常都当 0。
 */
export const parseCount = (raw: unknown): number => {
  const parsed = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
};
