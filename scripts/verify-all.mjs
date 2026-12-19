#!/usr/bin/env node
/**
 * 一次跑完全部纯断言脚本（`verify:*`）。
 *
 * 仓库**不使用 GitHub CI**：部署由 Cloudflare Workers Build 在 push 后自动完成，
 * 推送前的一切校验都在本地跑。这个脚本就是那份「全量回归」的入口 —— 以前它是 CI 里的
 * 一段 shell 循环，现在收进来，保证在 macOS / Linux / Windows 上行为一致、退出码可靠。
 *
 *   npm run verify:all
 *
 * 约定：本脚本自己不在 `verify:` 前缀里（否则会递归调用自己）。
 * 判定成功沿用各脚本的输出（`all checks passed` / `All checks passed.`，大小写不敏感）。
 */

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const scripts = Object.keys(pkg.scripts ?? {})
  .filter((name) => name.startsWith('verify:') && name !== 'verify:all')
  .sort();

if (scripts.length === 0) {
  console.error('没有找到任何 verify:* 脚本');
  process.exit(1);
}

/** 跑一个 npm script，返回 { ok, tail }；输出实时透传，便于失败时定位。 */
const run = (name) =>
  new Promise((resolve) => {
    const child = spawn('npm', ['run', name, '--silent'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const collect = (chunk) => {
      output += chunk.toString();
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('close', (code) => {
      const lines = output.trimEnd().split('\n');
      const tail = lines[lines.length - 1] ?? '';
      resolve({ ok: code === 0 && /checks passed/i.test(output), tail, code });
    });
  });

const started = Date.now();
const failures = [];
for (const name of scripts) {
  const result = await run(name);
  // 每个脚本只回显最后一行：单个脚本的输出可能很长，全量扫描时反而看不清哪个红了
  console.log(`  ${result.ok ? 'ok  ' : 'FAIL'} ${name.padEnd(28)} ${result.tail.slice(0, 80)}`);
  if (!result.ok) failures.push({ name, tail: result.tail, code: result.code });
}

const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(`\n共 ${scripts.length} 个断言脚本，用时 ${seconds}s`);

if (failures.length > 0) {
  console.log('\n失败的脚本：');
  for (const failure of failures) console.log(`  - ${failure.name}（退出码 ${failure.code}）：${failure.tail}`);
  process.exit(1);
}
console.log('all checks passed（全部脚本）');
