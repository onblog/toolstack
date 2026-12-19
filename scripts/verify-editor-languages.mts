import { tools } from '../src/data/tools.ts';
import { editorLanguages } from '../src/data/editor-languages.ts';
import { highlightLanguages } from '../src/lib/highlight.ts';
import { countLines, gutterLabels } from '../src/lib/code-editor.ts';

/**
 * Guards the syntax highlighting wiring: every configured page must exist, every
 * language id must be real, and the printed inventory makes it easy to spot a
 * conversion tool that lost its highlighting during a refactor.
 */

const LANGUAGES = new Set<string>(highlightLanguages);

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

// A merged converter's editor languages are keyed by tab id (the original direction
// slug), and single-page tools by their engine, so both are valid keys.
const engines = new Set<string>();
for (const tool of tools) {
  for (const tab of tool.tabs ?? []) {
    engines.add(tab.engine);
    engines.add(tab.id);
  }
  engines.add(tool.generator ?? tool.slug);
}
const configured = Object.keys(editorLanguages);

console.log('configuration integrity');
check('every configured page exists', configured.filter((slug) => !engines.has(slug)), []);

const badLanguages: string[] = [];
for (const [slug, config] of Object.entries(editorLanguages)) {
  if (config.input && !LANGUAGES.has(config.input)) badLanguages.push(`${slug}.input=${config.input}`);
  if (config.output && !LANGUAGES.has(config.output)) badLanguages.push(`${slug}.output=${config.output}`);
  if (config.selector) {
    for (const language of Object.values(config.selector.map)) {
      if (!LANGUAGES.has(language)) badLanguages.push(`${slug}.selector=${language}`);
    }
  }
}
check('language ids are valid', badLanguages, []);
check('configuration is never empty', configured.filter((slug) => {
  const config = editorLanguages[slug];
  return !config.input && !config.output && !config.selector;
}), []);

console.log('\nhighlighted pages (input / output):');
for (const slug of configured.sort()) {
  const config = editorLanguages[slug];
  const detail = config.selector
    ? `selector ${config.selector.query} -> ${Object.values(config.selector.map).join(', ')}`
    : `${config.input ?? '—'} / ${config.output ?? '—'}`;
  console.log(`  ${slug.padEnd(24)} ${detail}`);
}

console.log('\nconversion tools without highlighting (expected: plain text or number tools):');
const conversionLike = tools
  .filter((tool) => !configured.includes(tool.slug))
  .map((tool) => tool.slug);
console.log(`  ${conversionLike.join(', ')}`);

/* -------------------------------------------------------------------------- */
/* 行号 gutter（code-editor.ts 的纯函数部分）                                  */
/* -------------------------------------------------------------------------- */

console.log('\nline gutter:');
// 行号错了整列都会错位，而它只依赖这一个函数，所以值得单独断言
check('an empty document is one line', countLines(''), 1);
check('a single line', countLines('a'), 1);
check('a trailing newline opens a new line', countLines('a\n'), 2);
check('two lines', countLines('a\nb'), 2);
check('blank lines count too', countLines('a\n\nb'), 3);
check('carriage returns are not line breaks on their own', countLines('a\rb'), 1);
check('lone newlines', countLines('\n\n\n'), 4);
check('a long document', countLines('x\n'.repeat(999) + 'x'), 1000);
check('labels start at one', gutterLabels(3), ['1', '2', '3']);
check('an empty document still gets one label', gutterLabels(0), ['1']);
check('labels are strings', gutterLabels(2).every((label) => typeof label === 'string'), true);
check('labels keep their order', gutterLabels(12).at(-1), '12');
check('a fraction is floored', gutterLabels(2.9).length, 2);

console.log(failures === 0 ? '\nAll editor language checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
