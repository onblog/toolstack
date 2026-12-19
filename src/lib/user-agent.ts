/**
 * User-Agent identification: crawlers first, browsers second.
 *
 * Free of the DOM so the tables can be verified with plain Node
 * (see `scripts/verify-user-agent.mts`).
 *
 * The crawler pattern list is organised after the approach used by
 * `monperrus/crawler-user-agents` (MIT) and `omrilotan/isbot`: one row per bot with a
 * pattern, an operator and a documentation link. The patterns here are a curated set
 * covering the common cases rather than the full community list, since a browser-side
 * tool has to stay small.
 */

import type { Locale } from '../data/tools';

export type CrawlerCategory = 'search' | 'ai' | 'client' | 'seo' | 'security' | 'social';

export interface CrawlerPattern {
  name: string;
  pattern: RegExp;
  category: CrawlerCategory;
  /** Company or project behind it. */
  operator?: string;
  /** Where the bot documents itself. */
  docs?: string;
  note?: Record<Locale, string>;
}

export const CATEGORY_LABELS: Record<CrawlerCategory, Record<Locale, string>> = {
  search: { en: 'Search engine', zh: '搜索引擎' },
  ai: { en: 'AI training / crawling', zh: 'AI 训练与抓取' },
  client: { en: 'HTTP client / library', zh: 'HTTP 客户端与库' },
  seo: { en: 'SEO or monitoring', zh: 'SEO 与监控' },
  security: { en: 'Security scanner', zh: '安全扫描器' },
  social: { en: 'Link preview', zh: '社交平台预览' }
};

/**
 * Order matters: the first match wins. Branded bots come first and the generic HTTP
 * clients last, because a generic pattern is the greediest one. Real examples that
 * forced this order:
 *
 * - `Apache-HttpClient/4.5.14 (Java/11.0.20)` must report Apache-HttpClient, not Java
 * - `TelegramBot (like TwitterBot)` must report TelegramBot, not Twitterbot
 * - `LinkedInBot/1.0 (... Apache-HttpClient ...)` must report LinkedInBot
 * - `Applebot-Extended` must be tested before `Applebot`
 */
export const CRAWLERS: CrawlerPattern[] = [
  // ---------- Search engines ----------
  { name: 'Googlebot', pattern: /Googlebot(?:-Image|-Video|-News|-InspectionTool)?/i, category: 'search', operator: 'Google', docs: 'https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers' },
  { name: 'Google-InspectionTool', pattern: /Google-InspectionTool/i, category: 'search', operator: 'Google' },
  { name: 'GoogleOther', pattern: /GoogleOther/i, category: 'search', operator: 'Google' },
  { name: 'Storebot-Google', pattern: /Storebot-Google/i, category: 'search', operator: 'Google' },
  { name: 'AdsBot-Google', pattern: /AdsBot-Google/i, category: 'search', operator: 'Google' },
  { name: 'FeedFetcher-Google', pattern: /FeedFetcher-Google/i, category: 'search', operator: 'Google' },
  { name: 'bingbot', pattern: /bingbot|BingPreview|adidxbot|MicrosoftPreview/i, category: 'search', operator: 'Microsoft', docs: 'https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0' },
  { name: 'msnbot', pattern: /msnbot/i, category: 'search', operator: 'Microsoft' },
  { name: 'Baiduspider', pattern: /Baiduspider(?:-render|-image)?/i, category: 'search', operator: '百度', docs: 'https://ziyuan.baidu.com/college/documentinfo?id=267' },
  { name: 'Sogou spider', pattern: /Sogou (?:web|inst|news|pic) spider|SogouMobileBot/i, category: 'search', operator: '搜狗' },
  { name: '360Spider', pattern: /360Spider|HaosouSpider|HaoSouSpider/i, category: 'search', operator: '360' },
  { name: 'YisouSpider', pattern: /YisouSpider/i, category: 'search', operator: '神马搜索' },
  { name: 'PetalBot', pattern: /PetalBot/i, category: 'search', operator: '华为' },
  { name: 'YandexBot', pattern: /Yandex(?:Bot|Images|MobileBot|Video|Media)/i, category: 'search', operator: 'Yandex' },
  { name: 'DuckDuckBot', pattern: /DuckDuckBot|DuckAssistBot/i, category: 'search', operator: 'DuckDuckGo' },
  { name: 'Yahoo Slurp', pattern: /Yahoo! Slurp|Slurp China/i, category: 'search', operator: 'Yahoo' },
  { name: 'Applebot', pattern: /Applebot(?!-Extended)/i, category: 'search', operator: 'Apple', docs: 'https://support.apple.com/en-us/HT204683' },
  { name: 'NaverBot', pattern: /NaverBot|Yeti\//i, category: 'search', operator: 'Naver' },
  { name: 'SeznamBot', pattern: /SeznamBot/i, category: 'search', operator: 'Seznam' },
  { name: 'Qwantify', pattern: /Qwantify/i, category: 'search', operator: 'Qwant' },
  { name: 'Exabot', pattern: /Exabot/i, category: 'search', operator: 'Exalead' },
  { name: 'archive.org bot', pattern: /ia_archiver|archive\.org_bot/i, category: 'search', operator: 'Internet Archive' },
  // ---------- AI training and crawling ----------
  { name: 'GPTBot', pattern: /GPTBot/i, category: 'ai', operator: 'OpenAI', note: { en: 'Collects training data; can be blocked in robots.txt.', zh: '用于采集训练数据，可在 robots.txt 中封禁。' } },
  { name: 'ChatGPT-User', pattern: /ChatGPT-User/i, category: 'ai', operator: 'OpenAI', note: { en: 'Fetches a page because a user asked ChatGPT about it.', zh: '因为用户在 ChatGPT 里问了相关内容而抓取页面。' } },
  { name: 'OAI-SearchBot', pattern: /OAI-SearchBot/i, category: 'ai', operator: 'OpenAI' },
  { name: 'ClaudeBot', pattern: /ClaudeBot|Claude-Web|anthropic-ai/i, category: 'ai', operator: 'Anthropic' },
  { name: 'Google-Extended', pattern: /Google-Extended/i, category: 'ai', operator: 'Google' },
  { name: 'Applebot-Extended', pattern: /Applebot-Extended/i, category: 'ai', operator: 'Apple' },
  { name: 'Bytespider', pattern: /Bytespider/i, category: 'ai', operator: '字节跳动' },
  { name: 'PerplexityBot', pattern: /PerplexityBot|Perplexity-User/i, category: 'ai', operator: 'Perplexity' },
  { name: 'CCBot', pattern: /CCBot/i, category: 'ai', operator: 'Common Crawl', docs: 'https://commoncrawl.org/ccbot' },
  { name: 'Amazonbot', pattern: /Amazonbot/i, category: 'ai', operator: 'Amazon' },
  { name: 'meta-externalagent', pattern: /meta-externalagent|FacebookBot/i, category: 'ai', operator: 'Meta' },
  { name: 'ImagesiftBot', pattern: /ImagesiftBot/i, category: 'ai', operator: 'Imagesift' },
  { name: 'Diffbot', pattern: /Diffbot/i, category: 'ai', operator: 'Diffbot' },
  { name: 'Omgilibot', pattern: /Omgilibot|Omgili/i, category: 'ai', operator: 'Webz.io' },
  { name: 'YouBot', pattern: /YouBot/i, category: 'ai', operator: 'You.com' },
  { name: 'cohere-ai', pattern: /cohere-ai/i, category: 'ai', operator: 'Cohere' },
  // ---------- SEO and monitoring ----------
  { name: 'AhrefsBot', pattern: /AhrefsBot/i, category: 'seo', operator: 'Ahrefs' },
  { name: 'SemrushBot', pattern: /SemrushBot|SiteAuditBot|BacklinkCrawler/i, category: 'seo', operator: 'Semrush' },
  { name: 'MJ12bot', pattern: /MJ12bot/i, category: 'seo', operator: 'Majestic' },
  { name: 'DotBot', pattern: /DotBot/i, category: 'seo', operator: 'Moz' },
  { name: 'Screaming Frog', pattern: /Screaming Frog SEO Spider/i, category: 'seo', operator: 'Screaming Frog' },
  { name: 'BLEXBot', pattern: /BLEXBot/i, category: 'seo', operator: 'Webz.io' },
  { name: 'serpstatbot', pattern: /serpstatbot/i, category: 'seo' },
  { name: 'DataForSeoBot', pattern: /DataForSeoBot/i, category: 'seo' },
  { name: 'SEOkicks', pattern: /SEOkicks/i, category: 'seo' },
  { name: 'Sistrix', pattern: /Sistrix/i, category: 'seo' },
  { name: 'RyteBot', pattern: /RyteBot|linkdexbot/i, category: 'seo' },
  { name: 'UptimeRobot', pattern: /UptimeRobot/i, category: 'seo', operator: 'UptimeRobot' },
  { name: 'Pingdom', pattern: /Pingdom(?:\.com)? bot|PingdomTMS/i, category: 'seo', operator: 'Pingdom' },
  { name: 'StatusCake', pattern: /StatusCake/i, category: 'seo' },
  { name: 'Datadog Synthetics', pattern: /DatadogSynthetics|datadog-agent/i, category: 'seo', operator: 'Datadog' },
  { name: 'New Relic Synthetics', pattern: /NewRelicPinger|newrelic/i, category: 'seo', operator: 'New Relic' },
  { name: 'Lighthouse', pattern: /Chrome-Lighthouse|Lighthouse/i, category: 'seo', operator: 'Google' },
  { name: 'PageSpeed Insights', pattern: /PageSpeed Insights|Google Page Speed/i, category: 'seo', operator: 'Google' },
  // ---------- Security scanners ----------
  { name: 'Nmap', pattern: /Nmap Scripting Engine|Nmap/i, category: 'security', operator: 'Nmap' },
  { name: 'Nikto', pattern: /Nikto/i, category: 'security' },
  { name: 'sqlmap', pattern: /sqlmap/i, category: 'security' },
  { name: 'masscan', pattern: /masscan/i, category: 'security' },
  { name: 'ZGrab', pattern: /zgrab|ZMap/i, category: 'security' },
  { name: 'Censys', pattern: /CensysInspect|censys/i, category: 'security' },
  { name: 'Shodan', pattern: /Shodan/i, category: 'security' },
  { name: 'Nuclei', pattern: /Nuclei\/[\d.]|nuclei/i, category: 'security', operator: 'ProjectDiscovery' },
  { name: 'Nessus', pattern: /Nessus/i, category: 'security', operator: 'Tenable' },
  { name: 'Acunetix', pattern: /Acunetix/i, category: 'security' },
  { name: 'Netsparker', pattern: /Netsparker|Invicti/i, category: 'security' },
  { name: 'Qualys', pattern: /Qualys/i, category: 'security' },
  { name: 'WPScan', pattern: /WPScan/i, category: 'security' },
  { name: 'Arachni', pattern: /Arachni/i, category: 'security' },
  { name: 'skipfish', pattern: /skipfish/i, category: 'security' },
  // ---------- Social link previews ----------
  // Telegram's preview UA is literally `TelegramBot (like TwitterBot)`, so it has to
  // be tested before Twitterbot or it reports the wrong bot.
  { name: 'TelegramBot', pattern: /TelegramBot/i, category: 'social', operator: 'Telegram' },
  { name: 'Twitterbot', pattern: /Twitterbot/i, category: 'social', operator: 'X' },
  { name: 'facebookexternalhit', pattern: /facebookexternalhit|Facebot/i, category: 'social', operator: 'Meta' },
  { name: 'Slackbot', pattern: /Slackbot|Slack-ImgProxy|Slack-LinkExpanding/i, category: 'social', operator: 'Slack' },
  { name: 'WhatsApp', pattern: /WhatsApp\/[\d.]/i, category: 'social', operator: 'Meta' },
  { name: 'Discordbot', pattern: /Discordbot/i, category: 'social', operator: 'Discord' },
  { name: 'LinkedInBot', pattern: /LinkedInBot/i, category: 'social', operator: 'LinkedIn' },
  { name: 'Pinterestbot', pattern: /Pinterestbot|Pinterest\/[\d.]/i, category: 'social', operator: 'Pinterest' },
  { name: 'redditbot', pattern: /redditbot|Redditbot/i, category: 'social', operator: 'Reddit' },
  { name: 'SkypeUriPreview', pattern: /SkypeUriPreview/i, category: 'social', operator: 'Skype' },
  { name: 'Embedly', pattern: /Embedly/i, category: 'social' },
  { name: 'Iframely', pattern: /Iframely/i, category: 'social' },
  { name: 'BitlyBot', pattern: /BitlyBot|bitlybot/i, category: 'social' },
  { name: 'Mastodon', pattern: /http\.rb/i, category: 'social', operator: 'Mastodon', note: { en: 'Mastodon link previews use a generic Ruby HTTP client token.', zh: 'Mastodon 的链接预览使用 Ruby 的通用 HTTP 客户端标记。' } },
  // ---------- HTTP clients and libraries ----------
  { name: 'curl', pattern: /\bcurl\/[\d.]/i, category: 'client', operator: 'curl', docs: 'https://curl.se/' },
  { name: 'Wget', pattern: /\bWget\/[\d.]/i, category: 'client', operator: 'GNU' },
  { name: 'HTTPie', pattern: /HTTPie\/[\d.]/i, category: 'client' },
  { name: 'okhttp', pattern: /okhttp\/[\d.]/i, category: 'client', operator: 'Square' },
  { name: 'Apache HttpClient', pattern: /Apache-HttpClient|Jakarta Commons-HttpClient/i, category: 'client', operator: 'Apache' },
  { name: 'Java', pattern: /\bJava\/[\d._]+/i, category: 'client', note: { en: 'Matches Java/1.8 style tokens only, never JavaScript.', zh: '只匹配 Java/1.8 这类标记，不会误伤 JavaScript。' } },
  { name: 'Jersey', pattern: /\bJersey\/[\d.]/i, category: 'client' },
  { name: 'RestSharp', pattern: /RestSharp\/[\d.]/i, category: 'client' },
  { name: 'Guzzle', pattern: /GuzzleHttp\/[\d.]/i, category: 'client', operator: 'PHP' },
  { name: 'PHP', pattern: /\bPHP\/[\d.]/i, category: 'client' },
  { name: 'Symfony HttpClient', pattern: /Symfony HttpClient/i, category: 'client' },
  { name: 'python-requests', pattern: /python-requests\/[\d.]/i, category: 'client', operator: 'Python' },
  { name: 'aiohttp', pattern: /aiohttp\/[\d.]/i, category: 'client', operator: 'Python' },
  { name: 'httpx', pattern: /\bhttpx\/[\d.]/i, category: 'client', operator: 'Python' },
  { name: 'urllib', pattern: /Python-urllib\/[\d.]|urllib3\/[\d.]/i, category: 'client', operator: 'Python' },
  { name: 'Scrapy', pattern: /Scrapy\/[\d.]/i, category: 'client', operator: 'Python' },
  { name: 'Go-http-client', pattern: /Go-http-client\/[\d.]/i, category: 'client', operator: 'Go' },
  { name: 'fasthttp', pattern: /fasthttp/i, category: 'client', operator: 'Go' },
  { name: 'axios', pattern: /axios\/[\d.]/i, category: 'client', operator: 'Node.js' },
  { name: 'node-fetch', pattern: /node-fetch\/[\d.]/i, category: 'client', operator: 'Node.js' },
  { name: 'undici', pattern: /undici/i, category: 'client', operator: 'Node.js' },
  { name: 'libwww-perl', pattern: /libwww-perl\/[\d.]|LWP::Simple/i, category: 'client', operator: 'Perl' },
  { name: 'WWW-Mechanize', pattern: /WWW-Mechanize\/[\d.]/i, category: 'client', operator: 'Perl' },
  { name: 'Dart', pattern: /\bDart\/[\d.]/i, category: 'client' },
  { name: 'Faraday', pattern: /Faraday v[\d.]/i, category: 'client', operator: 'Ruby' },
  { name: 'Typhoeus', pattern: /Typhoeus/i, category: 'client', operator: 'Ruby' },
  { name: 'reqwest', pattern: /reqwest\/[\d.]/i, category: 'client', operator: 'Rust' },
  { name: 'PostmanRuntime', pattern: /PostmanRuntime\/[\d.]/i, category: 'client', operator: 'Postman' },
  { name: 'Insomnia', pattern: /Insomnia\/[\d.]/i, category: 'client' },
  { name: 'Hurl', pattern: /\bHurl\/[\d.]/i, category: 'client' },
];

export interface CrawlerMatch {
  name: string;
  category: CrawlerCategory;
  operator?: string;
  docs?: string;
  note?: Record<Locale, string>;
  /** The substring that matched, useful for showing why. */
  matched: string;
  /** Bot version when the pattern captured one. */
  version?: string;
}

export interface BrowserInfo {
  name: string;
  version?: string;
  engine?: string;
  os?: string;
  device?: 'desktop' | 'mobile' | 'tablet' | 'bot';
}

export interface UserAgentInfo {
  raw: string;
  /** True when a crawler pattern matched. */
  isCrawler: boolean;
  crawler: CrawlerMatch | null;
  browser: BrowserInfo | null;
  /** Set when nothing recognisable was found. */
  unknown: boolean;
}

/** First match wins, so the list order is part of the contract. */
export const matchCrawler = (userAgent: string): CrawlerMatch | null => {
  for (const entry of CRAWLERS) {
    const found = entry.pattern.exec(userAgent);
    if (!found) continue;
    const version = /\/(\d[\w.]*)/.exec(found[0])?.[1];
    return {
      name: entry.name,
      category: entry.category,
      operator: entry.operator,
      docs: entry.docs,
      note: entry.note,
      matched: found[0],
      version
    };
  }
  return null;
};

const BROWSERS: Array<[string, RegExp]> = [
  ['Edge', /Edg(?:e|A|iOS)?\/([\d.]+)/],
  ['Opera', /(?:OPR|Opera)\/([\d.]+)/],
  ['Samsung Internet', /SamsungBrowser\/([\d.]+)/],
  ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
  ['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/],
  ['Safari', /Version\/([\d.]+).*Safari/]
];

const ENGINES: Array<[string, RegExp]> = [
  ['Blink', /Chrome\//],
  ['Gecko', /Gecko\/|Firefox\//],
  ['WebKit', /AppleWebKit\//],
  ['Trident', /Trident\//]
];

// iOS before macOS: an iPhone UA also contains `like Mac OS X`, and matching macOS
// first would report a bare "macOS" because that token carries no version there.
const SYSTEMS: Array<[string, RegExp]> = [
  ['Windows', /Windows NT ([\d.]+)/],
  ['iOS', /(?:iPhone|iPad).*OS ([\d_]+)/],
  ['Android', /Android ([\d.]+)/],
  ['Chrome OS', /CrOS/],
  ['macOS', /Mac OS X ([\d_.]+)/],
  ['Linux', /Linux/]
];

/** `macOS 10_15_7` is friendlier as `macOS 10.15.7`; systems without a version stay bare. */
const detectOs = (userAgent: string): string | undefined => {
  for (const [name, pattern] of SYSTEMS) {
    const found = pattern.exec(userAgent);
    if (!found) continue;
    const version = found[1];
    if (!version) return name;
    // Both macOS and iOS report versions with underscores: 10_15_7, 17_5.
    return `${name} ${version.replace(/_/g, '.')}`;
  }
  return undefined;
};

const detectDevice = (userAgent: string): BrowserInfo['device'] => {
  if (/iPad|Tablet/i.test(userAgent)) return 'tablet';
  if (/Mobile|iPhone|Android.*Mobile/i.test(userAgent)) return 'mobile';
  return 'desktop';
};

export const detectBrowser = (userAgent: string): BrowserInfo | null => {
  for (const [name, pattern] of BROWSERS) {
    const found = pattern.exec(userAgent);
    if (!found) continue;
    return {
      name,
      version: found[1],
      engine: ENGINES.find(([, enginePattern]) => enginePattern.test(userAgent))?.[0],
      os: detectOs(userAgent),
      device: detectDevice(userAgent)
    };
  }
  return null;
};

/** Crawler first: a Googlebot UA also contains `Chrome`, so order matters. */
export const identify = (userAgent: string): UserAgentInfo => {
  const raw = userAgent.trim();
  const crawler = matchCrawler(raw);
  if (crawler) {
    return { raw, isCrawler: true, crawler, browser: null, unknown: false };
  }
  const browser = detectBrowser(raw);
  return { raw, isCrawler: false, crawler: null, browser, unknown: browser === null };
};

/** Sample user agents for the quick-pick buttons. */
export const SAMPLES: Array<{ label: string; value: string }> = [
  { label: 'Chrome', value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36' },
  { label: 'Googlebot', value: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' },
  { label: 'Baiduspider', value: 'Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)' },
  { label: 'GPTBot', value: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.1; +https://openai.com/gptbot' },
  { label: 'curl', value: 'curl/8.4.0' },
  { label: 'okhttp', value: 'okhttp/4.12.0' },
  { label: 'AhrefsBot', value: 'Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)' },
  { label: 'Nmap', value: 'Mozilla/5.0 (compatible; Nmap Scripting Engine; https://nmap.org/book/nse.html)' },
  { label: 'UptimeRobot', value: 'Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)' }
];
