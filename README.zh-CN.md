<p align="center">
  <img src="./public/icon.svg" width="104" height="104" alt="工具栈 Toolstack" />
</p>

<h1 align="center">工具栈 · Toolstack</h1>

<p align="center">
  <b>🇨🇳 中文</b> · <a href="./README.md">🇺🇸 English</a>
</p>

<p align="center">
  一个免费的在线工具箱，<b>7 个分类、111 个工具</b>，覆盖 JSON、编码、文本、计算器、开发者工具、图片与 PDF。<br />
  工具输入只留在浏览器里 —— <b>你粘贴或上传的内容不会发送到服务器</b>。
</p>

<p align="center">
  <a href="https://tools.wordtk.com">在线体验</a> ·
  <a href="#它是什么">它是什么</a> ·
  <a href="#界面">界面</a> ·
  <a href="#本地开发">本地开发</a> ·
  <a href="#部署到-cloudflare">部署</a> ·
  <a href="#目录结构">目录结构</a> ·
  <a href="#协议">协议</a>
</p>

<p align="center">
  <img alt="license" src="https://img.shields.io/badge/license-AGPL--3.0--only-6b7280?style=flat-square">
  <img alt="runtime" src="https://img.shields.io/badge/runtime-Cloudflare_Workers-f38020?style=flat-square">
  <img alt="database" src="https://img.shields.io/badge/database-D1-2f7d52?style=flat-square">
  <img alt="tools" src="https://img.shields.io/badge/tools-111-0b7a68?style=flat-square">
</p>

<p align="center">
  <a href="https://tools.wordtk.com">
    <img
      src="./docs/assets/home-zh.webp"
      alt="工具栈首页 —— 搜索框、热门工具与 111 个工具的目录，浅色界面"
      width="880"
    />
  </a>
</p>

<p align="center"><sub>上图就是实际首页 —— <a href="https://tools.wordtk.com">点这里直接试</a>，无需注册登录。</sub></p>

---

## 它是什么

工具栈是一个**静态优先**的在线工具箱。绝大多数工具都是浏览器侧的纯前端实现：格式化、互转、哈希、图片处理、PDF 与日常计算全部在本地完成。唯一需要联网的功能是可选的评论区、匿名浏览量统计，以及站长使用的后台管理。

| 分类 | 工具数 | 示例 |
| --- | ---: | --- |
| JSON | 11 | JSON 格式化、JSON 对比、JSON 转 TypeScript / Go / Python / Java |
| 编码 | 13 | Base64、URL 编码、Unicode 转义、字体处理 |
| 文本 | 17 | 大小写转换、文本对比、Markdown 转 HTML、正则测试 |
| 计算器 | 16 | 单位换算、个税、贷款、日期、节假日、进制、颜色 |
| 开发者 | 25 | SQL 格式化、Crontab、JWT、UUID、`.gitignore`、User-Agent、WHOIS |
| 图片 | 20 | 压缩、裁剪、九宫格切图、二维码、条码、水印、favicon、抠图 |
| PDF | 9 | 合并、拆分、整理、水印、页码、图片 ↔ PDF、文字提取 |

## 界面

<p align="center">
  <img
    src="./docs/assets/json-formatter-zh.webp"
    alt="JSON 格式化与校验 —— 左侧输入、右侧格式化结果，上方是格式化 / 压缩 / 校验操作"
    width="880"
  />
</p>

<p align="center"><sub>每个工具都有自己的工作区，不是一套通用输入框套壳。</sub></p>

## 特点

- **本地优先** —— 工具输入没有上传接口；刷新页面，数据就消失。
- **原生双语** —— 中文是默认语言，英文在 `/en/` 下，切换语言不会制造重复的 SEO 路由。
- **静态优先的 Worker** —— `astro build` 产物由 Workers Static Assets 直接提供，命中静态文件时不执行 Worker 脚本；只有 `/api/*` 与 `/admin*` 进入后端。
- **评论区** —— GitHub OAuth 登录、按页面展示评论、发布后 24 小时内可物理删除，敏感词表由后台 `/admin` 维护。
- **轻量浏览量** —— D1 一行一个工具，中英文页共用同一个数字。
- **默认不加载第三方统计** —— Cloudflare Web Analytics 与 Google AdSense 只在构建环境显式配置后启用。

## 本地开发

要求：Node.js 20+、npm；部署需要 Cloudflare 账号。

```bash
npm install
npm run dev                    # wrangler dev，默认 http://127.0.0.1:8787
SITE_URL=https://example.com npm run build
npm run check                  # 站点配置守卫 + Astro/TypeScript 检查
npm run verify:all             # 全部纯断言脚本
```

D1、GitHub OAuth、密钥、构建命令与自定义域名的完整配置见：

- [自托管指南（中文）](./docs/zh-CN/self-hosting.md)
- [Self-hosting (English)](./docs/en/self-hosting.md)

## 部署到 Cloudflare

生产部署通过 **Cloudflare Workers Builds** 在推送到 `master` 后自动完成，不使用 GitHub Actions。

```bash
# Workers Builds 中的构建命令
npm run check:server && npm run build
```

在构建环境设置 `SITE_URL`（例如 `https://example.com`），在 Cloudflare 控制台绑定自定义域名，并用 `wrangler secret put` 配置 Worker 密钥。`wrangler.toml` 已关闭 `workers_dev` 与 `preview_urls`，不会出现重复的 `workers.dev` 入口。

## 目录结构

```text
src/                 Astro 页面、浏览器侧工具逻辑、双语界面
public/              静态资源：图标、字体、wasm/数据文件、重定向
server/              Worker 接口：评论、OAuth、浏览量、后台
shared/              前后端共用常量
scripts/             纯断言脚本、冒烟测试与构建辅助
docs/{en,zh-CN}/     文档、设计说明与截图
site.json            公开站点元数据的唯一来源
wrangler.toml        Worker 配置：静态资源、D1 绑定、Observability
```

## 隐私

工具输入只在浏览器里处理。评论区会保存 GitHub 登录信息、可选的 primary 邮箱（仅用于账号识别与必要的站务联系，不展示、不由接口返回）、评论内容，以及用于限流的 IP 与地理位置信息。完整说明见站内隐私政策（`/zh/privacy` 或 `/en/privacy`）。

## 贡献

欢迎使用中文或英文提交 Issue 与 Pull Request。请先阅读 [CONTRIBUTING.md](./CONTRIBUTING.md) 与 [SECURITY.md](./SECURITY.md)。

## 协议

采用 [AGPL-3.0-only](./LICENSE)，并提供商业授权双轨，详见 [COMMERCIAL.md](./COMMERCIAL.md)。

个人与开源使用免费；闭源商业分发或商业服务请联系作者获取商业授权。
