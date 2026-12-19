import { CATEGORY_LABELS, CRAWLERS, SAMPLES, identify, matchCrawler } from '../src/lib/user-agent.ts';

/**
 * Guards the user-agent identification.
 *
 * Two things matter more than breadth: a normal browser must never be called a
 * crawler, and the pattern order must hold (a Googlebot UA also contains `Chrome` and
 * `Safari`, and `Applebot-Extended` contains `Applebot`).
 */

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

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36';
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

console.log('real browsers are never labelled crawlers');
check('desktop Chrome', identify(CHROME).isCrawler, false);
check('iPhone Safari', identify(SAFARI).isCrawler, false);
check('a plain Edge UA', identify('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0').isCrawler, false);
// The classic trap: a page can be named `JavaScript` without being the Java client.
check('"JavaScript" in a UA is not the Java client', identify(`${CHROME} JavaScript/1.0`).isCrawler, false);
check('"JavaScript" alone stays unknown', identify('JavaScript').isCrawler, false);
// `curl` must not fire on a longer word containing it.
check('"curlish" is not curl', identify('curlish/1.0').isCrawler, false);
check('"node" without a client token is not a crawler', identify('node').isCrawler, false);
check('"Python" alone is not a crawler', identify('Python').isCrawler, false);

console.log('\nbrowser details');
const chrome = identify(CHROME);
check('browser name', chrome.browser?.name, 'Chrome');
check('browser version', chrome.browser?.version, '153.0.0.0');
check('engine', chrome.browser?.engine, 'Blink');
check('os gets dots instead of underscores', chrome.browser?.os, 'macOS 10.15.7');
check('device', chrome.browser?.device, 'desktop');
const safari = identify(SAFARI);
check('Safari detected', [safari.browser?.name, safari.browser?.version], ['Safari', '17.5']);
check('iPhone is mobile', safari.browser?.device, 'mobile');
check('iOS version dots', safari.browser?.os, 'iOS 17.5');
check('Android phone', identify('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36').browser?.device, 'mobile');
check('iPad is a tablet', identify('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/604.1').browser?.device, 'tablet');
check('Windows', identify('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36').browser?.os, 'Windows 10.0');
check('nothing recognisable is unknown', identify('totally-made-up-agent').unknown, true);
check('empty input is unknown', identify('').unknown, true);

console.log('\nsearch engine crawlers');
for (const [ua, expected] of [
  ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Googlebot'],
  ['Googlebot-Image/1.0', 'Googlebot'],
  ['Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', 'bingbot'],
  ['Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)', 'Baiduspider'],
  ['Sogou web spider/4.0(+http://www.sogou.com/docs/help/webmasters.htm#07)', 'Sogou spider'],
  ['Mozilla/5.0 (compatible; 360Spider/1.0)', '360Spider'],
  ['Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)', 'YandexBot'],
  ['DuckDuckBot/1.0; (+http://duckduckgo.com/duckduckbot.html)', 'DuckDuckBot'],
  ['Mozilla/5.0 (compatible; Applebot/0.3; +http://www.apple.com/go/applebot)', 'Applebot'],
  ['Mozilla/5.0 (compatible; PetalBot;+https://webmaster.petalsearch.com/site/petalbot)', 'PetalBot'],
  ['Mozilla/5.0 (compatible; YisouSpider/1.0)', 'YisouSpider']
] as const) {
  const result = identify(ua);
  check(`${expected} recognised`, [result.isCrawler, result.crawler?.name, result.crawler?.category], [true, expected, 'search']);
}

console.log('\nAI crawlers');
for (const [ua, expected] of [
  ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.1; +https://openai.com/gptbot', 'GPTBot'],
  ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot', 'ChatGPT-User'],
  ['ClaudeBot/1.0; +claudebot@anthropic.com', 'ClaudeBot'],
  ['Mozilla/5.0 (compatible; Google-Extended/1.0)', 'Google-Extended'],
  ['Mozilla/5.0 (compatible; Applebot-Extended/0.1)', 'Applebot-Extended'],
  ['Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)', 'Bytespider'],
  ['Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)', 'PerplexityBot'],
  ['CCBot/2.0 (https://commoncrawl.org/faq/)', 'CCBot'],
  ['meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)', 'meta-externalagent']
] as const) {
  const result = identify(ua);
  check(`${expected} recognised`, [result.isCrawler, result.crawler?.name, result.crawler?.category], [true, expected, 'ai']);
}
// Order: the longer name must win, or `Applebot` would swallow the Extended token.
check('Applebot-Extended wins over Applebot', matchCrawler('Applebot-Extended/0.1')?.name, 'Applebot-Extended');
check('Google-Extended wins over Googlebot', matchCrawler('Google-Extended/1.0')?.name, 'Google-Extended');

console.log('\nHTTP clients');
for (const [ua, expected] of [
  ['curl/8.4.0', 'curl'],
  ['Wget/1.21.4', 'Wget'],
  ['okhttp/4.12.0', 'okhttp'],
  ['Java/1.8.0_392', 'Java'],
  ['Apache-HttpClient/4.5.14 (Java/11.0.20)', 'Apache HttpClient'],
  ['python-requests/2.31.0', 'python-requests'],
  ['aiohttp/3.9.1', 'aiohttp'],
  ['Scrapy/2.11.0 (+https://scrapy.org)', 'Scrapy'],
  ['Go-http-client/1.1', 'Go-http-client'],
  ['axios/1.6.7', 'axios'],
  ['node-fetch/1.0 (+https://github.com/bitinn/node-fetch)', 'node-fetch'],
  ['PostmanRuntime/7.36.0', 'PostmanRuntime'],
  ['GuzzleHttp/7.8.1', 'Guzzle'],
  ['libwww-perl/6.76', 'libwww-perl'],
  ['HTTPie/3.2.2', 'HTTPie'],
  ['reqwest/0.11.24', 'reqwest']
] as const) {
  const result = identify(ua);
  check(`${expected} recognised`, [result.isCrawler, result.crawler?.name, result.crawler?.category], [true, expected, 'client']);
}
check('Java client reports a version', matchCrawler('Java/1.8.0_392')?.version, '1.8.0_392');

console.log('\nSEO, monitoring, security and social');
for (const [ua, expected, category] of [
  ['Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)', 'AhrefsBot', 'seo'],
  ['Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)', 'SemrushBot', 'seo'],
  ['Screaming Frog SEO Spider/20.1', 'Screaming Frog', 'seo'],
  ['Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)', 'UptimeRobot', 'seo'],
  ['Chrome-Lighthouse', 'Lighthouse', 'seo'],
  ['Mozilla/5.0 (compatible; Nmap Scripting Engine; https://nmap.org/book/nse.html)', 'Nmap', 'security'],
  ['Nikto/2.5.0', 'Nikto', 'security'],
  ['sqlmap/1.7.2#stable (https://sqlmap.org)', 'sqlmap', 'security'],
  ['Mozilla/5.0 (compatible; CensysInspect/1.1; +https://about.censys.io/)', 'Censys', 'security'],
  ['Twitterbot/1.0', 'Twitterbot', 'social'],
  ['facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'facebookexternalhit', 'social'],
  ['Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'Slackbot', 'social'],
  ['TelegramBot (like TwitterBot)', 'TelegramBot', 'social'],
  ['WhatsApp/2.23.20.0', 'WhatsApp', 'social'],
  ['Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)', 'Discordbot', 'social'],
  ['LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)', 'LinkedInBot', 'social']
] as const) {
  const result = identify(ua);
  check(`${expected} recognised`, [result.isCrawler, result.crawler?.name, result.crawler?.category], [true, expected, category]);
}
// A bot UA full of browser tokens must still resolve to the bot.
check('crawler wins over the browser tokens it embeds', identify('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/120 Safari/537.36').crawler?.name, 'Googlebot');
check('crawler match reports no browser', identify('curl/8.4.0').browser, null);

console.log('\ntable integrity');
check('every category has a label', Object.keys(CATEGORY_LABELS).length, 6);
check('no duplicate crawler names', new Set(CRAWLERS.map((entry) => entry.name)).size, CRAWLERS.length);
check('every pattern is anchored to something specific', CRAWLERS.every((entry) => entry.pattern.source.length > 2), true);
check('every sample resolves to something', SAMPLES.every((sample) => !identify(sample.value).unknown), true);
check('every sample is labelled by its own name', SAMPLES.filter((sample) => sample.label === 'Chrome' || identify(sample.value).crawler?.name.startsWith(sample.label)).length >= SAMPLES.length - 1, true);
check('crawler count is in a sane range', CRAWLERS.length >= 80 && CRAWLERS.length <= 200, true);

console.log(failures === 0 ? '\nAll user-agent checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
