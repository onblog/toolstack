/**
 * 评论区的客户端常量与纯展示函数。
 *
 * 限额常量直接取自 `shared/comment-limits.ts` —— 前后端唯一来源，不再有第二份副本。
 * 登录走 GitHub OAuth，所以这里也没有用户名与密码的规则：那些约束由 GitHub 负责。
 */

export { CONTENT_MAX, DELETE_WINDOW_HOURS, DELETE_WINDOW_MS } from '../../shared/comment-limits.ts';
import { CONTENT_MAX, DELETE_WINDOW_HOURS } from '../../shared/comment-limits.ts';

/** 后端 `error.code` → 面向用户的文案。逻辑层只回错误码，文案都在这。 */
const ERROR_TEXT: Record<string, { en: string; zh: string }> = {
  'content-empty': { en: 'Write something first.', zh: '先写点什么吧。' },
  'content-too-long': { en: `Comments are limited to ${CONTENT_MAX} characters.`, zh: `评论不能超过 ${CONTENT_MAX} 个字。` },
  'tool-invalid': { en: 'This page cannot take comments.', zh: '这个页面不接受评论。' },
  'origin-not-allowed': { en: 'Request blocked for security reasons.', zh: '请求来源不被允许。' },
  // OAuth 登录状态一律由 `?auth=` 带回来（页面整页重载），这四条是给用户看的说法
  'auth-unavailable': { en: 'GitHub sign-in is not available right now.', zh: 'GitHub 登录暂时不可用。' },
  'auth-failed': { en: 'GitHub sign-in failed — please try again.', zh: 'GitHub 登录失败，请重试。' },
  'auth-denied': { en: 'GitHub sign-in was cancelled.', zh: '你取消了 GitHub 授权。' },
  'auth-state': { en: 'That sign-in attempt expired — please try again.', zh: '这次登录已过期，请重新登录。' },
  'auth-ok': { en: 'Signed in with GitHub.', zh: '已用 GitHub 登录。' },
  'login-required': { en: 'Log in first.', zh: '请先登录。' },
  'parent-invalid': { en: 'That comment is no longer available to reply to.', zh: '要回复的评论已不可用。' },
  'not-owner': { en: 'You can only delete your own comments.', zh: '只能删除自己的评论。' },
  'delete-window-expired': {
    en: `Comments can only be deleted within ${DELETE_WINDOW_HOURS} hours.`,
    zh: `评论只能在 ${DELETE_WINDOW_HOURS} 小时内删除。`
  },
  'daily-limit': { en: 'You have reached the daily comment limit.', zh: '今天的评论条数已达上限。' },
  // 敏感词命中：提示刻意笼统，不告诉用户命中哪一类（否则等于把词表结构告诉刷词的人）
  'banned-content': { en: 'Your comment contains inappropriate content. Please revise and retry.', zh: '评论包含不当内容，请修改后再试。' },
  'not-found': { en: 'Not found.', zh: '接口不存在。' },
  'internal-error': { en: 'Something went wrong on the server.', zh: '服务端出错了。' },
  network: { en: 'Network problem — please retry.', zh: '网络异常，请重试。' }
};

export const commentErrorText = (code: string, locale: 'en' | 'zh'): string => {
  const entry = ERROR_TEXT[code];
  if (!entry) return locale === 'zh' ? '操作失败，请重试。' : 'Something went wrong.';
  return entry[locale];
};

/** 头像默认色相，与后端 avatarFor 的兜底值一致（中灰蓝）。 */
export const AVATAR_FALLBACK_HUE = 210;

/**
 * 头像底色。色相由后端算好（同一个名字永远同一个颜色），这里只负责拼成 CSS。
 * 非有限值要挡住：`Math.round(NaN) % 360` 还是 NaN，拼出来是 `hsl(NaN …)`，
 * 浏览器会整条丢弃，头像就变成没有颜色。
 */
export const avatarColour = (hue: number): string => {
  const safe = Number.isFinite(hue) ? hue : AVATAR_FALLBACK_HUE;
  return `hsl(${((Math.round(safe) % 360) + 360) % 360} 58% 42%)`;
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * 相对时间。纯函数，`now` 可注入，所以能在 Node 里断言 —— 时间相关的显示最容易因为
 * 时区或取整写错，而它又天天出现在页面上。
 */
export const formatCommentTime = (iso: string, locale: 'en' | 'zh', now: Date = new Date()): string => {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  const elapsed = now.getTime() - time;
  const zh = locale === 'zh';

  if (elapsed < 0) return zh ? '刚刚' : 'just now';
  if (elapsed < MINUTE) return zh ? '刚刚' : 'just now';
  if (elapsed < HOUR) {
    const minutes = Math.floor(elapsed / MINUTE);
    return zh ? `${minutes} 分钟前` : `${minutes} min ago`;
  }
  if (elapsed < DAY) {
    const hours = Math.floor(elapsed / HOUR);
    return zh ? `${hours} 小时前` : `${hours} h ago`;
  }
  if (elapsed < 30 * DAY) {
    const days = Math.floor(elapsed / DAY);
    return zh ? `${days} 天前` : `${days} d ago`;
  }
  // 超过一个月就给绝对日期，比「63 天前」有用
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/**
 * 回复引用的直接父内容。展示模型是**扁平**的：不管回复套了多少层，每条只展示
 * 「自己 + 直接父内容」，所以只可能有这两种形状。父评论不能公开时（还没过审 / 被驳回）
 * 后端只回 `{ deleted: true }` —— 不返回那位作者的昵称与内容。
 *
 * 注意 `deleted` 在这里是**渲染标记**，不是数据库状态：评论删除走物理删除，父行连同它的
 * 回复一起消失，所以线上不会因为「父评论被删」走到这里；这个标记覆盖的是「父评论未通过审核」。
 */
export type CommentParent = { deleted: true } | { author: string; content: string };

/**
 * 父引用的标签文案。纯函数，能在 Node 里断言。
 *
 * 父评论不能公开时标签固定为「回复的评论已删除」：读者的视角只需要知道「原文看不到了」，
 * 具体是没过审还是被删掉不展开解释。
 */
export const parentQuoteLabel = (parent: CommentParent, locale: 'en' | 'zh'): string => {
  if ('deleted' in parent) {
    return locale === 'zh' ? '回复的评论已删除' : 'Replying to a deleted comment';
  }
  return locale === 'zh' ? `回复 ${parent.author}` : `Replying to ${parent.author}`;
};

/** 可见父评论的引用内容，用于拼在标签后面（渲染时由 CSS 截断）。 */
export const parentQuoteBody = (parent: CommentParent): string => ('deleted' in parent ? '' : parent.content);

/** 已登录用户在头部显示的名字与头像，与列表里保持同一套渲染。 */
export interface ViewerIdentity {
  username: string;
  avatar: { initial: string; hue: number; url: string | null };
}

/** 键盘上的 ⌘/Ctrl + Enter 直接发表 —— 输入两行以上时鼠标去点按钮很别扭。 */
export const isSubmitShortcut = (event: { key: string; metaKey: boolean; ctrlKey: boolean }): boolean =>
  event.key === 'Enter' && (event.metaKey || event.ctrlKey);
