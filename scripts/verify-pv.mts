/**
 * 访问计数的**纯规则**断言（SQL 在 `server/lib/store.ts`，端到端由 `scripts/smoke-api.mjs` 覆盖）。
 *
 * 2026-11-24 之前这里还断言 KV 的键名与读改写；换成 D1 的 `toolstack_pv` 之后，
 * 需要纯函数守住的只剩两处 —— 两处出错都不会抛异常，只会安静地把事情做坏：
 *
 * 1. `isToolSlug` 是写接口的唯一闸门。放宽了，任何人都能往表里刷垃圾行；
 * 2. `parseCount` 是读侧兜底。错了，首页「按访问量」排序会悄悄排歪（0 分被当成有分、
 *    脏值被当成大数），页面不报错，只是榜单不对。
 */

import { tools } from '../src/data/tools.ts';
import { isToolSlug, parseCount } from '../server/lib/pv.ts';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) {
    failures += 1;
    console.log(`       expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
};

console.log('tool slugs');
check('slugs are unique', new Set(tools.map((tool) => tool.slug)).size, tools.length);
// 每个真实工具都必须能通过写接口的闸门，否则那个工具的浏览量永远是 0
check(
  'every real tool passes isToolSlug',
  tools.filter((tool) => !isToolSlug(tool.slug)).map((tool) => tool.slug),
  []
);
console.log(`       (${tools.length} tools)`);

console.log('slug validation');
check('a real tool is accepted', isToolSlug('json-formatter'), true);
check('a real short tool is accepted', isToolSlug('base64'), true);
check('an unknown slug is rejected', isToolSlug('not-a-tool'), false);
check('a non string is rejected', isToolSlug(42), false);
check('uppercase is rejected', isToolSlug('JSON-FORMATTER'), false);
check('empty is rejected', isToolSlug(''), false);
check('an over-long slug is rejected', isToolSlug('a'.repeat(41)), false);

console.log('count normalisation');
check('null counts as zero', parseCount(null), 0);
check('undefined counts as zero', parseCount(undefined), 0);
check('an empty string counts as zero', parseCount(''), 0);
check('garbage counts as zero', parseCount('abc'), 0);
check('negative clamps to zero', parseCount('-7'), 0);
check('zero stays zero', parseCount(0), 0);
check('a number string parses', parseCount('42'), 42);
check('an integer passes through', parseCount(42), 42);
check('a float is truncated', parseCount(3.9), 3);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall checks passed');
