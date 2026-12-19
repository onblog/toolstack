/**
 * 扫描器入口闸门的纯规则断言。
 *
 * 判据来自 2026-11-18 的线上统计：404 集中在 WordPress 探测、点文件与备份后缀；
 * 另外两类 UA（`nginx-ssl early hints`、`fl2 early hints`）全天只拿到 504。
 * 这里同时钉住「必须拦」与「绝不能误伤」两组路径 —— 误伤的代价是把正常工具页
 * 或接口变成 404，比多接几个探测请求严重得多。
 */

import { isScannerPath, isScannerUserAgent, scannerResponseFor } from '../server/lib/scanner-guard.ts';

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

/** 昨天真实出现过、必须被 404 的探测路径。 */
const SCAN_PATHS = [
  '/wp-admin/',
  '/wp-login.php',
  '/wp-content/plugins/about.php',
  '/wp-includes/customize/chosen.php',
  '/index.php',
  '/db.php',
  '/.env',
  '/config/.env',
  '/.env.example',
  '/.git/config',
  '/.docker/config.json',
  '/.aws/credentials',
  '/.dockercfg',
  '/phpmyadmin/',
  '/cgi-bin/php',
  '/xmlrpc.php',
  '/actuator/env',
  '/telescope/requests',
  '/_profiler/phpinfo',
  '/database.sql',
  '/backup.old',
  '/config.swp',
  '/*.auto.tfvars',
  '/Dockerfile'
];

/** 正常工具页与接口，一个都不能被误伤。 */
const ALLOWED_PATHS = [
  '/',
  '/zh/json-formatter',
  '/en/mermaid-editor/',
  '/admin',
  '/api',
  '/api/health',
  '/api/pv',
  '/api/client/comments',
  '/api/client/auth/github',
  '/api/admin/session',
  '/site.webmanifest',
  '/sitemap.xml',
  '/robots.txt',
  '/_astro/index.abc123.js',
  '/.well-known/security.txt'
];

console.log('scan paths');
for (const pathname of SCAN_PATHS) check(`block ${pathname}`, isScannerPath(pathname), true);

console.log('legit paths');
for (const pathname of ALLOWED_PATHS) check(`allow ${pathname}`, isScannerPath(pathname), false);

console.log('user agents');
check('bad ua: nginx-ssl', isScannerUserAgent('nginx-ssl early hints'), true);
check('bad ua: fl2 (case-insensitive)', isScannerUserAgent('FL2 Early Hints'), true);
check('empty ua allowed', isScannerUserAgent(null), false);
check('empty string allowed', isScannerUserAgent(''), false);
check(
  'chrome allowed',
  isScannerUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  ),
  false
);
check('googlebot allowed', isScannerUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), false);

console.log('responses');
const botRequest = new Request('https://example.com/', { headers: { 'User-Agent': 'fl2 early hints' } });
const botResponse = scannerResponseFor(botRequest, '/');
check('bot ua status', botResponse?.status, 403);
check('bot ua cache-control', botResponse?.headers.get('Cache-Control'), 'no-store');
check('bot ua x-robots-tag', /noindex/.test(botResponse?.headers.get('X-Robots-Tag') ?? ''), true);

const scanRequest = new Request('https://example.com/wp-login.php', {
  headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
});
const scanResponse = scannerResponseFor(scanRequest, '/wp-login.php');
check('scan path status', scanResponse?.status, 404);

const normalRequest = new Request('https://example.com/zh/json-formatter', {
  headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }
});
check('normal request passes through', scannerResponseFor(normalRequest, '/zh/json-formatter'), null);

console.log(failures === 0 ? '\nAll scanner guard checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
