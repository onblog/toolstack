/**
 * 每个工具页都必须有自己的工作区组件。
 *
 * 这条守卫针对的是一个真实发生过的问题：以前 `[tool].astro` 里有个
 * `dedicatedWorkspaces[slug] ?? ToolWorkspace` 兜底，51 个工具悄悄落进同一个双栏
 * 编辑器模板，看起来「都有页面」，实际全是同一个形状。现在兜底已经删掉（缺一个就
 * 构建失败），这个脚本再补一道静态检查：
 *
 *   1. `tools` 里的每个 slug 都在 `dedicatedWorkspaces` 里注册过；
 *   2. 没有指向不存在工具的多余注册；
 *   3. 通用壳 `ToolWorkspace` 没有被偷偷加回来。
 */

import { readFileSync } from 'node:fs';

import { tools } from '../src/data/tools.ts';

const PAGE = new URL('../src/pages/[locale]/[tool].astro', import.meta.url);
const source = readFileSync(PAGE, 'utf8');

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) {
    failures += 1;
    console.log(`       expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
};

/*
 * 检查前先剥掉注释：这个文件里保留了一段解释「以前为什么有通用兜底」的注释，
 * 里面自然会出现 `ToolWorkspace` 这个词 —— 不剥注释会把说明文字当成代码。
 */
const stripComments = (text: string): string =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*)/.test(line))
    .join('\n');

const code = stripComments(source);
const block = code.slice(code.indexOf('const dedicatedWorkspaces'), code.indexOf('const Workspace ='));
const registered = Array.from(block.matchAll(/^\s*'?([a-z0-9-]+)'?:\s*([A-Za-z]\w*)/gm)).map((match) => ({
  slug: match[1],
  component: match[2]
}));

const slugs = tools.map((tool) => tool.slug);
const registeredSlugs = registered.map((entry) => entry.slug);

console.log('coverage');
check('the registry is not empty', registered.length > 0, true);
check('every tool has a workspace', slugs.filter((slug) => !registeredSlugs.includes(slug)), []);
check('no workspace is registered for a missing tool', registeredSlugs.filter((slug) => !slugs.includes(slug)), []);
check('no slug is registered twice', registeredSlugs.length - new Set(registeredSlugs).size, 0);

console.log('no generic fallback');
check('the generic shell is gone', /ToolWorkspace/.test(block), false);
check('the resolver does not fall back', /\?\?\s*ToolWorkspace/.test(code), false);
check('the resolver throws instead', /工具页缺少工作区组件/.test(code), true);

console.log('shared components are reused, not copied');
check(
  'text-diff and json-diff share one component',
  registered.filter((entry) => entry.slug === 'json-diff' || entry.slug === 'text-diff').map((entry) => entry.component),
  ['DiffWorkspace', 'DiffWorkspace']
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall checks passed');
