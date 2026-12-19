/**
 * Frozen expectations for the token estimator.
 *
 * These samples were written AFTER the weights were fitted and were never part of
 * the training corpus, so the errors measured here are genuine generalisation error
 * rather than a fit to the training data.
 *
 * Regenerate with tiktoken if the weights change.
 */

export interface TokenFixture {
  name: string;
  text: string;
  o200k: number;
  cl100k: number;
}

export const tokenFixtures: TokenFixture[] = [
  {
    name: "en-sentence",
    text: "Please summarise the following article in three bullet points.",
    o200k: 11,
    cl100k: 11
  },
  {
    name: "en-paragraph",
    text: "The deployment finished without errors, but the health check kept failing for about two minutes. It turned out the container was still starting up, so we raised the initial grace period and the flapping stopped.",
    o200k: 40,
    cl100k: 40
  },
  {
    name: "zh-sentence",
    text: "请把下面这段说明改写成更简洁的版本，保持原意不变。",
    o200k: 21,
    cl100k: 25
  },
  {
    name: "zh-paragraph",
    text: "这个页面的搜索框支持按名称、分类和关键词过滤。输入时会自动合并连续的空格，并忽略大小写差异。如果没有任何工具匹配，界面会显示一条空状态提示而不是一片空白。",
    o200k: 54,
    cl100k: 74
  },
  {
    name: "code-typescript",
    text: "interface Options {\n  model: string;\n  temperature?: number;\n}\n\nexport const createClient = ({ model, temperature = 0.7 }: Options) => ({ model, temperature });",
    o200k: 37,
    cl100k: 37
  },
  {
    name: "code-rust",
    text: "fn main() {\n    let values = vec![1, 2, 3];\n    let total: i32 = values.iter().sum();\n    println!(\"total = {}\", total);\n}",
    o200k: 39,
    cl100k: 39
  },
  {
    name: "json-api",
    text: "{\"status\":\"ok\",\"data\":{\"items\":[{\"id\":\"a1\",\"score\":0.87},{\"id\":\"b2\",\"score\":0.64}],\"cursor\":\"eyJvZmZzZXQiOjIwfQ==\"}}",
    o200k: 49,
    cl100k: 49
  },
  {
    name: "url-query",
    text: "https://search.example.com/results?q=token+counter&lang=zh-CN&page=2&per_page=25&sort=relevance#results",
    o200k: 31,
    cl100k: 30
  },
  {
    name: "log-trace",
    text: "2026-09-28T10:12:33.481Z ERROR [worker-3] job 88213 failed after 3 attempts: connect ETIMEDOUT 10.0.4.19:6379",
    o200k: 47,
    cl100k: 47
  },
  {
    name: "sql-query",
    text: "UPDATE users SET last_seen = NOW(), plan = 'pro' WHERE id IN (SELECT user_id FROM subscriptions WHERE expires_at > NOW()) RETURNING id;",
    o200k: 32,
    cl100k: 32
  },
  {
    name: "ja-sentence",
    text: "この文章を英語に翻訳して、専門用語はそのまま残してください。",
    o200k: 20,
    cl100k: 30
  },
  {
    name: "emoji-status",
    text: "构建通过 ✅ 测试全绿 🎉 已部署到生产 🚀",
    o200k: 17,
    cl100k: 24
  },
  {
    name: "digits-heavy",
    text: "INV-2026-0912 total 45800.75 tax 3664.06 net 42136.69 ref 9812736455001928",
    o200k: 33,
    cl100k: 33
  },
  {
    name: "mixed-doc",
    text: "在 Cloudflare Pages 上部署 Astro 站点时，构建命令为 `npm run build`，输出目录是 `dist`。默认分支 `main` 每次推送都会触发一次部署。",
    o200k: 46,
    cl100k: 58
  }
];
