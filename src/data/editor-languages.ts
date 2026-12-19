import type { HighlightLanguage } from '../lib/highlight';

export interface EditorLanguageConfig {
  input?: HighlightLanguage;
  output?: HighlightLanguage;
  /** Tools whose language follows a dropdown inside the workspace. */
  selector?: { query: string; map: Record<string, HighlightLanguage> };
}

/**
 * Syntax highlighting per page. Anything not listed stays plain text, so plain
 * string tools never load a grammar. Values are the highlight.js language ids.
 */
export const editorLanguages: Record<string, EditorLanguageConfig> = {
  'json-formatter': { input: 'json', output: 'json' },
  jsonpath: { input: 'json', output: 'json' },
  'json-escape': { input: 'json', output: 'json' },
  'json-to-csv': { input: 'json' },
  'json-schema-generator': { input: 'json', output: 'json' },
  'csv-to-json': { output: 'json' },
  'json-to-toml': { input: 'json' },
  'toml-to-json': { output: 'json' },
  'json-to-typescript': { input: 'json', output: 'typescript' },
  'json-to-go': { input: 'json', output: 'go' },
  'json-to-python': { input: 'json', output: 'python' },
  'json-to-java': { input: 'json', output: 'java' },
  'env-parser': { input: 'properties' },
  'markdown-table': { output: 'markdown' },
  'svg-to-datauri': { input: 'xml' },
  'json-to-xml': { input: 'json', output: 'xml' },
  'xml-to-json': { input: 'xml', output: 'json' },
  'json-to-yaml': { input: 'json', output: 'yaml' },
  'yaml-to-json': { input: 'yaml', output: 'json' },
  'yaml-to-properties': { input: 'yaml', output: 'properties' },
  'properties-to-yaml': { input: 'properties', output: 'yaml' },
  'url-parser': { output: 'json' },
  'html-encode': { input: 'xml' },
  'html-decode': { output: 'xml' },
  'sql-formatter': { input: 'sql', output: 'sql' },
  'markdown-to-html': { input: 'markdown', output: 'xml' },
  'text-diff': { output: 'diff' },
  'jwt-decoder': { output: 'json' },
  'code-beautifier': {
    selector: {
      query: '.code-type',
      map: { babel: 'javascript', css: 'css', html: 'xml', json: 'json', markdown: 'markdown' }
    }
  },
  'code-minifier': {
    selector: { query: '.code-type', map: { javascript: 'javascript', css: 'css' } }
  }
};
