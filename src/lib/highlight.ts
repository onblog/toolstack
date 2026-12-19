/**
 * Lazy syntax highlighting built on highlight.js.
 *
 * The core library and every grammar are loaded with dynamic imports, so a tool
 * that needs no highlighting never downloads any of this. Grammars register once
 * per session and are reused by every editor on the page.
 */

export type HighlightLanguage =
  | 'plaintext'
  | 'json'
  | 'xml'
  | 'yaml'
  | 'sql'
  | 'markdown'
  | 'javascript'
  | 'css'
  | 'properties'
  | 'typescript'
  | 'go'
  | 'python'
  | 'java'
  | 'diff';

const labels: Record<HighlightLanguage, string> = {
  plaintext: 'Plain text',
  json: 'JSON',
  xml: 'XML',
  yaml: 'YAML',
  sql: 'SQL',
  markdown: 'Markdown',
  javascript: 'JavaScript',
  css: 'CSS',
  properties: 'Properties',
  typescript: 'TypeScript',
  go: 'Go',
  python: 'Python',
  java: 'Java',
  diff: 'Diff'
};

export const languageLabel = (language: HighlightLanguage): string => labels[language];

interface Highlighter {
  registerLanguage: (name: string, language: unknown) => void;
  highlight: (code: string, options: { language: string; ignoreIllegals?: boolean }) => { value: string };
}

const unwrap = <T>(module: unknown): T => (module as { default: T }).default;

let corePromise: Promise<Highlighter> | null = null;

const getCore = (): Promise<Highlighter> => {
  corePromise ??= import('highlight.js/lib/core').then((module) => unwrap<Highlighter>(module));
  return corePromise;
};

type Grammar = Exclude<HighlightLanguage, 'plaintext'>;

const grammars: Record<Grammar, () => Promise<unknown>> = {
  json: () => import('highlight.js/lib/languages/json').then((module) => unwrap<unknown>(module)),
  xml: () => import('highlight.js/lib/languages/xml').then((module) => unwrap<unknown>(module)),
  yaml: () => import('highlight.js/lib/languages/yaml').then((module) => unwrap<unknown>(module)),
  sql: () => import('highlight.js/lib/languages/sql').then((module) => unwrap<unknown>(module)),
  markdown: () => import('highlight.js/lib/languages/markdown').then((module) => unwrap<unknown>(module)),
  javascript: () => import('highlight.js/lib/languages/javascript').then((module) => unwrap<unknown>(module)),
  css: () => import('highlight.js/lib/languages/css').then((module) => unwrap<unknown>(module)),
  properties: () => import('highlight.js/lib/languages/properties').then((module) => unwrap<unknown>(module)),
  typescript: () => import('highlight.js/lib/languages/typescript').then((module) => unwrap<unknown>(module)),
  go: () => import('highlight.js/lib/languages/go').then((module) => unwrap<unknown>(module)),
  python: () => import('highlight.js/lib/languages/python').then((module) => unwrap<unknown>(module)),
  java: () => import('highlight.js/lib/languages/java').then((module) => unwrap<unknown>(module)),
  diff: () => import('highlight.js/lib/languages/diff').then((module) => unwrap<unknown>(module))
};

/** Every language this module can highlight, derived from the registered grammars. */
export const highlightLanguages: HighlightLanguage[] = ['plaintext', ...(Object.keys(grammars) as Grammar[])];

const registered = new Set<HighlightLanguage>();
const inFlight = new Map<HighlightLanguage, Promise<void>>();

const ensureGrammar = (language: Grammar): Promise<void> => {
  if (registered.has(language)) return Promise.resolve();
  const running = inFlight.get(language);
  if (running) return running;
  const task = (async () => {
    const [highlighter, grammar] = await Promise.all([getCore(), grammars[language]()]);
    highlighter.registerLanguage(language, grammar);
    registered.add(language);
  })().finally(() => { inFlight.delete(language); });
  inFlight.set(language, task);
  return task;
};

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>]/g, (character) => (character === '&' ? '&amp;' : character === '<' ? '&lt;' : '&gt;'));

/** Returns highlighted markup, falling back to escaped plain text on any failure. */
export const highlightCode = async (code: string, language: HighlightLanguage): Promise<string> => {
  if (language === 'plaintext' || code === '') return escapeHtml(code);
  try {
    await ensureGrammar(language);
    const highlighter = await getCore();
    return highlighter.highlight(code, { language, ignoreIllegals: true }).value;
  } catch {
    return escapeHtml(code);
  }
};
