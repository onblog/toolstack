# 工具栈自托管指南

## 前置条件

- Node.js 20+ 与 npm
- 支持 Workers 与 D1 的 Cloudflare 账号
- 如需评论区，需要 GitHub 账号

## 1. 安装与配置

```bash
git clone https://github.com/onblog/toolstack.git
cd toolstack
npm install
```

公开联系信息集中在根目录 `site.json`，修改其中的 `contactEmail`、`author` 与 `externalLinks`。站点源地址由构建变量 `SITE_URL` 提供，不写入源码。

本地构建可复制 `.env.example` 为 `.env` 并设置 `SITE_URL`，或直接：

```bash
SITE_URL=https://example.com npm run build
```

## 2. D1 数据库

创建 D1 数据库（或复用已有数据库），然后在 `wrangler.toml` 中填写 `database_name` 与 `database_id`。本项目的表与索引统一使用 `toolstack_` 前缀。

```bash
npx wrangler d1 execute <database_name> --local --file=./server/schema.sql
npx wrangler d1 execute <database_name> --remote --file=./server/schema.sql
```

如果已有部署仍使用旧前缀，先执行一次 `server/migrations/2026-12-19-rename-prefix-to-toolstack.sql` 再部署新 Worker。

## 3. GitHub OAuth（可选，用于评论区）

1. 创建 GitHub OAuth App。
2. Authorization callback URL 填 `https://<你的域名>/api/client/auth/github/callback`（本地调试再加 `http://127.0.0.1:8787/api/client/auth/github/callback`）。
3. 把 client id 填入 `wrangler.toml` 的 `[vars]`：`GITHUB_CLIENT_ID`。
4. 执行 `npx wrangler secret put GITHUB_CLIENT_SECRET` 保存 client secret。

本地测试可使用 `GITHUB_STUB=1`，不请求 GitHub。

## 4. Worker 密钥与本地变量

```bash
printf '%s' "$(openssl rand -hex 32)" | npx wrangler secret put SESSION_SECRET
npx wrangler secret put GITHUB_CLIENT_SECRET
```

本地开发从 gitignore 的 `.dev.vars` 读取变量，例如：

```bash
SESSION_SECRET=local-only
ALLOWED_ORIGIN=http://example.com,http://127.0.0.1:8787
GITHUB_STUB=1
```

`ALLOWED_ORIGIN` 必须包含本地 `wrangler dev` 实际看到的来源（包括路由改写后的 host）。

## 5. 本地开发

```bash
npm run db:local
npm run dev
```

站点与 `/api/*` 由同一个 Worker 提供，后台地址是 `http://127.0.0.1:8787/admin`。

首次读取管理凭据时会种下默认账号 `admin` / `admin`，并标记为必须修改。请在首次进入后台后立即修改。凭据存于 `toolstack_admin_credentials` 表，口令使用 PBKDF2-SHA256 派生值。

## 6. 部署

生产部署通过 Cloudflare Workers Builds 在推送到 `master` 后自动完成：

- 构建命令：`npm run check:server && npm run build`
- 部署命令：`npx wrangler deploy`
- 构建环境变量：`SITE_URL=https://<你的域名>`
- 根目录：`/`

`wrangler.toml` 已关闭 `workers_dev` 与 `preview_urls`。在 Cloudflare 控制台绑定自定义域名；如果使用 `www`，由 Zone 级 301 规则归一到主域。

## 7. 验证

```bash
npm run check
npm run verify:all
BASE=https://<你的域名> node scripts/smoke-api.mjs
```

确认 `/robots.txt`、`/sitemap.xml`、`/favicon.ico` 均返回 200，并确认 `https://<worker>.<subdomain>.workers.dev/` 返回 404。

## 环境变量与密钥

| 名称 | 类型 | 用途 |
| --- | --- | --- |
| `SITE_URL` | 构建变量 | canonical、sitemap、robots 使用的站点源地址 |
| `GITHUB_CLIENT_ID` | `wrangler.toml` 变量 | 公开的 GitHub OAuth client id |
| `GITHUB_CLIENT_SECRET` | Worker secret | GitHub OAuth client secret |
| `SESSION_SECRET` | Worker secret | 会话与后台令牌的 HMAC 签名密钥 |
| `ALLOWED_ORIGIN` | 运行时变量 / `.dev.vars` | 写接口允许的来源，逗号分隔 |
| `GITHUB_STUB` | 运行时变量 / `.dev.vars` | 设为 `"1"` 时使用本地 OAuth 桩 |
| `PUBLIC_CF_ANALYTICS_TOKEN` | 构建变量 | 可选的 Cloudflare Web Analytics token |
| `PUBLIC_ADSENSE_CLIENT` | 构建变量 | 可选的 Google AdSense client id |

不要把任何密钥、`.dev.vars` 或生产凭据提交到仓库。
