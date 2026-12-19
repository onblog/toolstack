import { existsSync } from 'node:fs';
import { rename, rm, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

/**
 * Collapses the sitemap into a single `/sitemap.xml`.
 *
 * `@astrojs/sitemap` always emits `sitemap-index.xml` plus numbered chunks, even
 * when the chunking is pointless: the protocol only forces it past 50,000 URLs
 * or 50 MB, and this site has ~190. The index is a directory that contains no
 * URLs itself, which is why Search Console shows "—" for its discovered-URL
 * count and everything lands under the child sitemap instead. One file is
 * simpler for both humans and crawlers.
 *
 * `sitemap-0.xml` is already the `<urlset>` we want, so it is renamed rather
 * than rebuilt. If the site ever does grow past the limit and several chunks
 * appear, this deliberately leaves the index structure alone instead of
 * silently dropping every chunk after the first.
 */
const singleSitemap = () => ({
  name: 'single-sitemap',
  hooks: {
    'astro:build:done': async ({ dir, logger }) => {
      const outDir = fileURLToPath(dir);
      const first = join(outDir, 'sitemap-0.xml');
      const index = join(outDir, 'sitemap-index.xml');
      const target = join(outDir, 'sitemap.xml');

      if (!existsSync(first)) return;

      const chunks = (await readdir(outDir)).filter((name) => /^sitemap-\d+\.xml$/.test(name));
      if (chunks.length > 1) {
        logger.warn(`sitemap has ${chunks.length} chunks, keeping the index structure`);
        return;
      }

      await rename(first, target);
      await rm(index, { force: true });
      logger.info('sitemap.xml written as a single file');
    }
  }
});

const siteUrl = (process.env.SITE_URL ?? '').trim();
if (!siteUrl) {
  // 不写死域名，但也不许静默降级：没设 SITE_URL 时全站 canonical 与 sitemap 都会变成
  // localhost，这种页面被收录等于白做。构建日志里必须看得到这一行。
  console.warn('[toolstack] SITE_URL is not set — canonical/sitemap will point at localhost.');
}

export default defineConfig({
  // 站点根地址来自构建环境，仓库里不写死线上域名。
  site: siteUrl || 'http://localhost:4321',
  output: 'static',
  // Order matters: this integration's build hook has to run after the sitemap
  // plugin has written its files.
  integrations: [
    sitemap({
      // 排除首页切片（它另有 singleSitemap 处理）与后台页。
      // 后台是内部工具、页面里没有任何数据，被收录只会让搜索结果出现一个空壳；
      // 页面 meta 也标了 noindex，robots.txt 另有 Disallow。三处都要 —— 少一处
      // 都可能让它进索引（例如被别处直接链接时，meta 与 robots 才是真正生效的那两道）。
      // 2026-10 改版：中文首页搬到站点根 `/`，`/zh/` 由 `_redirects` 301 到根。
      // 所以 sitemap 里要**排除 `/zh/`**（它只是个重定向源，收进去会被 Search Console
      // 报「已提交的网址带有重定向」），同时保留根 `/`。
      filter: (page) => !/\/zh\/$/.test(page) && !/\/admin\/?$/.test(page)
    }),
    singleSitemap()
  ]
});
