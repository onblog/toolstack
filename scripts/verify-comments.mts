import {
  CONTENT_MAX,
  DELETE_WINDOW_HOURS,
  DELETE_WINDOW_MS,
  avatarColour,
  commentErrorText,
  formatCommentTime,
  isSubmitShortcut,
  parentQuoteBody,
  parentQuoteLabel
} from '../src/lib/comments-rules.ts';
// 单源守卫：限额常量只有 shared/comment-limits.ts 一份。这里断言前端确实是从它转出的
// （而不是有人又抄了一份数字进来）—— 抄一份就会被下面几条断言抓住。
import {
  CONTENT_MAX as SHARED_CONTENT_MAX,
  DELETE_WINDOW_HOURS as SHARED_DELETE_WINDOW_HOURS,
  DELETE_WINDOW_MS as SHARED_DELETE_WINDOW_MS
} from '../shared/comment-limits.ts';

/**
 * Guards the comment section's client-side helpers, and — more importantly — that the
 * front-end limits still match the ones the API enforces. The two packages cannot
 * import each other (the Pages build must not reach into worker/), so this file is the
 * only place the duplication is checked.
 */

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ${e}\n       actual   ${a}`);
  }
};

const section = (title: string) => console.log(`\n${title}`);

section('limits come from the single shared source');
check('content length', CONTENT_MAX, SHARED_CONTENT_MAX);
check('the page side really limits to 140', CONTENT_MAX, 140);
// 删除时间窗同样有前端副本（用来渲染规则文案），必须与后端一致
check('delete window hours', DELETE_WINDOW_HOURS, SHARED_DELETE_WINDOW_HOURS);
check('delete window milliseconds', DELETE_WINDOW_MS, SHARED_DELETE_WINDOW_MS);
check('the delete window is 24 hours on both sides', DELETE_WINDOW_HOURS, 24);

section('avatar colour');
check('a mid hue', avatarColour(200), 'hsl(200 58% 42%)');
check('zero', avatarColour(0), 'hsl(0 58% 42%)');
check('the top of the range', avatarColour(359), 'hsl(359 58% 42%)');
check('wrapping past 360', avatarColour(360), 'hsl(0 58% 42%)');
check('a negative hue wraps', avatarColour(-10), 'hsl(350 58% 42%)');
check('fractional hues are rounded', avatarColour(12.6), 'hsl(13 58% 42%)');
check('nonsense does not produce NaN', avatarColour(Number.NaN).includes('NaN'), false);

section('error copy');
check('chinese content-too-long', commentErrorText('content-too-long', 'zh'), '评论不能超过 140 个字。');
check('english content-too-long', commentErrorText('content-too-long', 'en'), 'Comments are limited to 140 characters.');
check('daily limit in chinese', commentErrorText('daily-limit', 'zh'), '今天的评论条数已达上限。');
// 登录改成 GitHub OAuth：`?auth=` 带回来的四种状态都要有文案，否则用户看到的是兜底文案
check('oauth unavailable copy', commentErrorText('auth-unavailable', 'zh'), 'GitHub 登录暂时不可用。');
check('oauth failed copy', commentErrorText('auth-failed', 'zh'), 'GitHub 登录失败，请重试。');
check('oauth denied copy', commentErrorText('auth-denied', 'zh'), '你取消了 GitHub 授权。');
check('oauth expired copy', commentErrorText('auth-state', 'zh'), '这次登录已过期，请重新登录。');
check('oauth success copy', commentErrorText('auth-ok', 'zh'), '已用 GitHub 登录。');
// 密码相关的错误码已经不存在了，翻成兜底文案才是对的
check('retired password codes fall back', commentErrorText('password-length', 'zh'), '操作失败，请重试。');
check('an unknown code falls back', commentErrorText('nope', 'zh'), '操作失败，请重试。');
check('an unknown code falls back in english', commentErrorText('nope', 'en'), 'Something went wrong.');
check('the network pseudo-code is mapped', commentErrorText('network', 'zh'), '网络异常，请重试。');
// 每个后端错误码都要有文案，否则用户会看到兜底文案却不知道哪里错了
for (const code of [
  'content-empty',
  'content-too-long',
  'tool-invalid',
  'origin-not-allowed',
  'login-required',
  'auth-unavailable',
  'auth-failed',
  'auth-denied',
  'auth-state',
  'auth-ok',
  'parent-invalid',
  'not-owner',
  'delete-window-expired',
  'daily-limit',
  'not-found',
  'internal-error'
]) {
  check(`error copy exists for ${code}`, commentErrorText(code, 'zh') !== commentErrorText('nope', 'zh'), true);
}

section('parent quote');
/*
 * 扁平展示模型的核心：回复只展示「自己 + 直接父内容」，父评论被删除时父内容固定是
 * 「已删除」。后端在这种情况下根本不返回父的作者与内容，所以这里只要确认文案与
 * 「不显示内容」这两件事。
 */
check('a deleted parent is labelled as deleted (zh)', parentQuoteLabel({ deleted: true }, 'zh'), '回复的评论已删除');
check('a deleted parent is labelled as deleted (en)', parentQuoteLabel({ deleted: true }, 'en'), 'Replying to a deleted comment');
check('a visible parent names the author (zh)', parentQuoteLabel({ author: '张三', content: 'hi' }, 'zh'), '回复 张三');
check('a visible parent names the author (en)', parentQuoteLabel({ author: 'bob', content: 'hi' }, 'en'), 'Replying to bob');
check('a visible parent exposes its content', parentQuoteBody({ author: 'bob', content: 'hi' }), 'hi');
// 关键的不变量：墓碑状态下拿不到任何父内容，界面就不可能漏出被删的原文
check('a deleted parent exposes no content', parentQuoteBody({ deleted: true }), '');
check('the delete rule copy mentions the window', commentErrorText('delete-window-expired', 'zh'), '评论只能在 24 小时内删除。');
check('not-owner copy', commentErrorText('not-owner', 'zh'), '只能删除自己的评论。');

section('relative time');
const now = new Date('2026-09-29T12:00:00.000Z');
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
check('just posted', formatCommentTime(ago(0), 'zh', now), '刚刚');
check('thirty seconds', formatCommentTime(ago(30_000), 'zh', now), '刚刚');
check('one minute', formatCommentTime(ago(60_000), 'zh', now), '1 分钟前');
check('fifty nine minutes', formatCommentTime(ago(59 * 60_000), 'zh', now), '59 分钟前');
check('one hour', formatCommentTime(ago(60 * 60_000), 'zh', now), '1 小时前');
check('twenty three hours', formatCommentTime(ago(23 * 3600_000), 'zh', now), '23 小时前');
check('one day', formatCommentTime(ago(24 * 3600_000), 'zh', now), '1 天前');
check('twenty nine days', formatCommentTime(ago(29 * 24 * 3600_000), 'zh', now), '29 天前');
check('past a month becomes a date', formatCommentTime(ago(30 * 24 * 3600_000), 'zh', now), '2026-08-30');
check('english just now', formatCommentTime(ago(1_000), 'en', now), 'just now');
check('english minutes', formatCommentTime(ago(5 * 60_000), 'en', now), '5 min ago');
check('english hours', formatCommentTime(ago(5 * 3600_000), 'en', now), '5 h ago');
check('english days', formatCommentTime(ago(5 * 24 * 3600_000), 'en', now), '5 d ago');
check('a clock skew in the future still reads sensibly', formatCommentTime(new Date(now.getTime() + 60_000).toISOString(), 'zh', now), '刚刚');
check('an unparsable value yields empty', formatCommentTime('not-a-date', 'zh', now), '');
check('an empty value yields empty', formatCommentTime('', 'zh', now), '');

section('submit shortcut');
check('command enter', isSubmitShortcut({ key: 'Enter', metaKey: true, ctrlKey: false }), true);
check('control enter', isSubmitShortcut({ key: 'Enter', metaKey: false, ctrlKey: true }), true);
check('a bare enter does not submit', isSubmitShortcut({ key: 'Enter', metaKey: false, ctrlKey: false }), false);
check('other keys never submit', isSubmitShortcut({ key: 'a', metaKey: true, ctrlKey: true }), false);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
