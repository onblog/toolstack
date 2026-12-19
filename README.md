<p align="center">
  <img src="./public/icon.svg" width="104" height="104" alt="Toolstack" />
</p>

<h1 align="center">Toolstack · 工具栈</h1>

<p align="center">
  <a href="./README.zh-CN.md">🇨🇳 中文</a> · <b>🇺🇸 English</b>
</p>

<p align="center">
  A free, bilingual online toolbox with <b>111 browser-side tools</b> across JSON, encoding, text,
  calculators, developer utilities, images, and PDF.<br />
  Tool inputs stay in your browser — <b>what you paste or upload is never sent to a server</b>.
</p>

<p align="center">
  <a href="https://tools.wordtk.com">Live demo</a> ·
  <a href="#what-it-does">What it does</a> ·
  <a href="#screens">Screens</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#deploy-to-cloudflare">Deploy</a> ·
  <a href="#project-layout">Project layout</a> ·
  <a href="#license">License</a>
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
      src="./docs/assets/home-en.webp"
      alt="Toolstack home page — the search box, popular tools and the 111-tool directory in a light theme"
      width="880"
    />
  </a>
</p>

<p align="center"><sub>The live home page — <a href="https://tools.wordtk.com">try it now</a>, no sign-up required.</sub></p>

---

## What it does

Toolstack is a **static-first** toolbox. Almost every tool is plain browser-side JavaScript: formatting, converting, hashing, image editing, PDF work and everyday calculations all finish locally. The only networked features are the optional comment section, the anonymous page-view counter, and the admin console for the site owner.

| Category | Tools | Examples |
| --- | ---: | --- |
| JSON | 11 | JSON Formatter, JSON Diff, JSON to TypeScript / Go / Python / Java |
| Encoding | 13 | Base64, URL encoder, Unicode escape, fonts |
| Text | 17 | Case converter, text diff, Markdown to HTML, regex tester |
| Calculator | 16 | Units, tax, loans, dates, holidays, number bases, colors |
| Developer | 25 | SQL formatter, Crontab, JWT, UUID, `.gitignore`, User-Agent, WHOIS |
| Image | 20 | Compressor, cropper, slicer, QR, barcode, watermark, favicon, cutout |
| PDF | 9 | Merge, split, organize, watermark, page numbers, images ↔ PDF, text extraction |

## Screens

<p align="center">
  <img
    src="./docs/assets/json-formatter.webp"
    alt="JSON Formatter & Validator — input and formatted output side by side, with the Format / Minify / Validate actions above"
    width="880"
  />
</p>

<p align="center"><sub>Every tool gets its own workspace, not a generic textarea shell.</sub></p>

## Highlights

- **Local-first tools** — no upload API for tool inputs; refresh the page and the data is gone.
- **Bilingual by design** — Chinese is the default, English lives under `/en/`, and the switch never creates a duplicate SEO route.
- **Static-first Worker** — `astro build` output is served by Workers Static Assets without running the Worker script; only `/api/*` and `/admin*` enter the backend.
- **Comments** — GitHub OAuth sign-in, per-page threads, physical delete within 24 hours, and a sensitive-word list maintained from `/admin`.
- **Lightweight page views** — one D1 row per tool; the Chinese and English pages share the same counter.
- **No third-party analytics by default** — Cloudflare Web Analytics and Google AdSense are opt-in only at build time.

## Quick start

Requirements: Node.js 20+, npm, and a Cloudflare account for deployment.

```bash
npm install
npm run dev                    # wrangler dev, http://127.0.0.1:8787
SITE_URL=https://example.com npm run build
npm run check                  # site guards + Astro/TypeScript checks
npm run verify:all             # all pure assertion scripts
```

The full self-hosting guide covers D1, GitHub OAuth, secrets, build commands and custom domains:

- [Self-hosting (English)](./docs/en/self-hosting.md)
- [Self-hosting (中文)](./docs/zh-CN/self-hosting.md)

## Deploy to Cloudflare

Production deploys through **Cloudflare Workers Builds** on pushes to `master`; there is no GitHub Actions workflow.

```bash
# build command in Workers Builds
npm run check:server && npm run build
```

Set `SITE_URL` in the build environment (for example `https://example.com`), bind the custom domain in the Cloudflare dashboard, and configure the Worker secrets with `wrangler secret put`. `workers_dev` and `preview_urls` are disabled in `wrangler.toml` so no duplicate `workers.dev` origin is exposed.

## Project layout

```text
src/                 Astro pages, browser-side tool logic, bilingual UI
public/              Static assets: icons, fonts, wasm/data files, redirects
server/              Worker API: comments, OAuth, page views, admin
shared/              Constants shared by the browser and the Worker
scripts/             Pure assertion scripts, smoke tests and build helpers
docs/{en,zh-CN}/     Documentation, design notes and screenshots
site.json            Single source of truth for public site metadata
wrangler.toml        Worker configuration: assets, D1 binding, observability
```

## Privacy

Tool inputs stay in the browser. The comment section stores your GitHub login, optional primary email (used only for account identification and operational contact; never displayed or returned by the API), comment content, and IP/geo information used for rate limiting. See the in-app privacy page (`/zh/privacy` or `/en/privacy`) for the full policy.

## Contributing

Issues and pull requests are welcome in Chinese or English. Please read [CONTRIBUTING.md](./CONTRIBUTING.md) and [SECURITY.md](./SECURITY.md) first.

## License

[AGPL-3.0-only](./LICENSE) with a commercial dual license. See [COMMERCIAL.md](./COMMERCIAL.md) for commercial licensing.

Free for personal and open-source use. For closed-source commercial distribution or a commercial service, contact the author for a commercial license.
