/**
 * 评论区的共同限额 —— **前后端唯一来源**。
 *
 * 过去站点与后端是两个独立的包（`page/` 与 `worker/`），谁也不能引用谁，于是限流常量各存
 * 一份，靠一条「跨包漂移断言」守住两边一致。合并成单一 Worker 项目之后这种重复没有再存在的
 * 理由：服务端规则、前端交互（输入框 maxlength、删除按钮的时间窗文案）与断言脚本全部从这里取。
 *
 * 约束：本文件必须是**纯常量**，不导入任何东西 —— 它同时被 Worker 运行时、浏览器打包
 * （Astro/Vite）和 Node 直跑的断言脚本（原生类型剥离）加载，尤其要注意后者的规则：
 * 断言脚本链路里出现的相对导入必须带 `.ts` 扩展名。
 */

/** 「不超过 140 个字」按码位算，中文一个字算一个。 */
export const CONTENT_MAX = 140;

/** 每个用户每日（UTC）最多发表的评论数。服务端拒绝第 11 条起（含被敏感词拦下的）。 */
export const DAILY_COMMENT_LIMIT = 10;

/**
 * 允许作者删除自己评论的时间窗。超出后服务端拒绝；前端只是把按钮藏起来，
 * 判定始终以服务端为准。
 */
export const DELETE_WINDOW_HOURS = 24;
export const DELETE_WINDOW_MS = DELETE_WINDOW_HOURS * 60 * 60 * 1000;

/**
 * 列表一页的条数：默认 10 条（评论区混排顶层与各层回复，10 条一屏读起来刚好），
 * 上限 50 —— 显式传更大的值会被 `normalisePage` 钳制，避免被人拿去扫库。
 */
export const PAGE_SIZE_MAX = 50;
export const PAGE_SIZE_DEFAULT = 10;
