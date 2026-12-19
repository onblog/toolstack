import { CodeEditor } from '../lib/code-editor';
import type { HighlightLanguage } from '../lib/highlight';
import { editorLanguages } from '../data/editor-languages';

// 这三个库只有 json-to-xml / json-to-yaml / jsonpath / yaml-properties 四个工具用到，
// 静态导入会把约 147 KB 的解析器塞进公共 chunk，让 104 个通用工具页全部下载。
// 改成按需动态导入：模块 Promise 缓存起来，同一页内第二次用到直接复用。
let xmlModule: Promise<typeof import('fast-xml-parser')> | null = null;
let yamlModule: Promise<typeof import('js-yaml')> | null = null;
let jsonPathModule: Promise<typeof import('jsonpath-plus')> | null = null;

const loadXml = () => (xmlModule ??= import('fast-xml-parser'));
const loadYaml = () => (yamlModule ??= import('js-yaml'));
const loadJsonPath = () => (jsonPathModule ??= import('jsonpath-plus'));

/** `js-yaml` 的默认导出（load/dump），Properties 解析也要用它转标量。 */
type YamlApi = Awaited<ReturnType<typeof loadYaml>>['default'];

const workspace = document.querySelector<HTMLElement>('[data-tool-workspace]');

if (workspace) {
  // `slug` is the generator that drives tool logic, `pageSlug` the single-direction
  // page being viewed (they differ for split converters such as base64-encode).
  // Mutable: a merged converter swaps the engine when another tab is picked.
  let slug = workspace.dataset.tool ?? '';
  const pageSlug = workspace.dataset.slug || slug;
  const fixedAction = workspace.dataset.fixedAction ?? '';
  const locale = workspace.dataset.locale ?? 'en';
  const input = workspace.querySelector<HTMLTextAreaElement>('.tool-input');
  const secondary = workspace.querySelector<HTMLTextAreaElement>('.tool-input-secondary');
  const output = workspace.querySelector<HTMLTextAreaElement>('.tool-output')!;
  const query = workspace.querySelector<HTMLInputElement>('.jsonpath-query');
  const fileInput = workspace.querySelector<HTMLInputElement>('.tool-file');
  const preview = workspace.querySelector<HTMLElement>('.media-preview');
  const previewImage = workspace.querySelector<HTMLImageElement>('.media-preview-image');
  const previewCaption = workspace.querySelector<HTMLElement>('.media-preview-caption');
  const storageKey = `toolstack:tool:${pageSlug}:input`;
  const secondaryStorageKey = `toolstack:tool:${pageSlug}:secondary`;
  const toast = document.querySelector<HTMLElement>('.toast');

  const text = (english: string, chinese: string) => locale === 'zh' ? chinese : english;
  const notify = (message: string, isError = false) => {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = isError ? 'error' : 'visible';
    window.setTimeout(() => { toast.dataset.state = ''; }, 2400);
  };
  const setOutput = (value: unknown) => { output.value = typeof value === 'string' ? value : JSON.stringify(value, null, 2); };
  const setPreview = (source: string, caption: string) => {
    if (!preview || !previewImage || !previewCaption) return;
    previewImage.src = source;
    previewCaption.textContent = caption;
    preview.hidden = false;
  };
  const persist = () => { if (input) localStorage.setItem(storageKey, input.value); };
  const savedInput = input ? localStorage.getItem(storageKey) : null;
  const savedSecondary = secondary ? localStorage.getItem(secondaryStorageKey) : null;
  if (input && savedInput !== null) input.value = savedInput;
  if (secondary && savedSecondary !== null) secondary.value = savedSecondary;
  input?.addEventListener('input', persist);
  secondary?.addEventListener('input', () => localStorage.setItem(secondaryStorageKey, secondary.value));

  // Editor languages are keyed by direction, not by engine: the two directions of a
  // converter read different formats (`base64-encode` vs `base64-decode`). A tab's id
  // keeps the original per-direction slug, so the existing table still applies.
  const firstTab = workspace.querySelector<HTMLButtonElement>('.tool-tab');
  let editorKey = firstTab?.dataset.tabId ?? slug;
  let editorConfig = editorLanguages[editorKey];

  const editorRoles = ['input', 'secondary', 'output'] as const;
  type EditorRole = (typeof editorRoles)[number];
  const textareaFor = (role: EditorRole) => role === 'input' ? input : role === 'secondary' ? secondary : output;

  const mountEditor = (role: EditorRole) => {
    const textarea = textareaFor(role);
    if (!textarea) return null;
    const container = textarea.closest<HTMLElement>('.code-editor');
    const pre = container?.querySelector<HTMLElement>('.code-editor-highlight');
    const code = pre?.querySelector<HTMLElement>('code');
    if (!container || !pre || !code) return null;
    const label = workspace.querySelector<HTMLElement>(`[data-editor-language="${role}"]`);
    // 传了 `.code-editor-gutter` 才画行号 —— 老页面没有这个节点，行为不变。
    const gutter = container.querySelector<HTMLElement>('.code-editor-gutter');
    return new CodeEditor({ container, pre, code, textarea, label, gutter });
  };

  /** Language for the input and output editors, honouring actions and dropdowns. */
  const resolveLanguages = (): { input: HighlightLanguage; output: HighlightLanguage } => {
    if (!editorConfig) return { input: 'plaintext', output: 'plaintext' };
    if (editorConfig.selector) {
      const selected = workspace.querySelector<HTMLSelectElement>(editorConfig.selector.query)?.value ?? '';
      const language = editorConfig.selector.map[selected];
      if (language) return { input: language, output: language };
    }
    return { input: editorConfig.input ?? 'plaintext', output: editorConfig.output ?? 'plaintext' };
  };

  // 高亮层按需挂载：构造 CodeEditor 就会让 highlight.js 的 core 与语法包动态加载。
  // 空文本没有任何可画的内容，所以首屏不为空编辑器买单 —— 只有「有内容」或用户
  // 聚焦时才挂载，挂载后的行为与之前完全一致。
  const mountedEditors: Partial<Record<EditorRole, CodeEditor>> = {};

  const languageFor = (role: EditorRole): HighlightLanguage => {
    const languages = resolveLanguages();
    return role === 'output' ? languages.output : languages.input;
  };

  const editorFor = (role: EditorRole): CodeEditor | null => {
    const existing = mountedEditors[role];
    if (existing) return existing;
    const editor = mountEditor(role);
    if (!editor) return null;
    mountedEditors[role] = editor;
    editor.setLanguage(languageFor(role));
    return editor;
  };

  const renderEditor = (role: EditorRole) => {
    const textarea = textareaFor(role);
    if (!textarea) return;
    // 未挂载且没有内容：保持原生 textarea，不拉高亮库。
    if (!mountedEditors[role] && !textarea.value) return;
    void editorFor(role)?.render();
  };

  const applyLanguages = () => {
    editorRoles.forEach((role) => {
      const editor = mountedEditors[role];
      if (editor) editor.setLanguage(languageFor(role));
      else renderEditor(role);
    });
  };

  const refreshEditors = () => {
    editorRoles.forEach(renderEditor);
  };

  editorRoles.forEach((role) => {
    textareaFor(role)?.addEventListener('focus', () => { void editorFor(role)?.render(); });
  });

  const utf8ToBase64 = (value: string) => {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary);
  };
  const base64ToUtf8 = (value: string) => {
    const binary = atob(value.replace(/\s/g, ''));
    return new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
  };
  const encodeHtml = (value: string) => {
    const node = document.createElement('span');
    node.textContent = value;
    return node.innerHTML;
  };
  const decodeHtml = (value: string) => {
    const node = document.createElement('textarea');
    node.innerHTML = value;
    return node.value;
  };
  /*
   * 只转义**非 ASCII**（以及反斜杠），可打印 ASCII 原样保留。
   * 2026-10 修：早先连 ASCII 也转义（`Toolstack` → `\u0054\u006f…`），输出既读不了
   * 又长十倍，而页面自带的示例本来就是 `\u4f60\u597d\uff0cToolstack` —— 实现和示例
   * 自相矛盾。反斜杠必须转，否则 `\u` 开头的内容还原时会被二次解码。
   */
  const unicodeEncode = (value: string) => Array.from(value).map((character) => {
    const point = character.codePointAt(0)!;
    if (point === 0x5c) return '\\\\';
    if (point >= 0x20 && point <= 0x7e) return character;
    return point <= 0xffff ? `\\u${point.toString(16).padStart(4, '0')}` : `\\u{${point.toString(16)}}`;
  }).join('');
  const unicodeDecode = (value: string) => value
    .replace(/\\u\{([\da-fA-F]+)\}/g, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/\\u([\da-fA-F]{4})/g, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&#x([\da-fA-F]+);?/g, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);?/g, (_, code) => String.fromCodePoint(parseInt(code, 10)));
  const splitWords = (value: string) => value.trim().replace(/([a-z\d])([A-Z])/g, '$1 $2').split(/[\s_\-.\/]+/).filter(Boolean);
  const capitalize = (word: string) => word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : word;
  const decodeBase64Url = (value: string) => base64ToUtf8(value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '='));
  const formatSql = (value: string) => value.trim().replace(/\s+/g, ' ').replace(/\b(select|from|where|group by|order by|having|limit|insert into|values|update|set|delete from|join|left join|right join|inner join|on|union)\b/gi, (_, keyword) => `\n${keyword.toUpperCase()}`).replace(/^\n/, '').replace(/,\s*/g, ',\n  ');
  const romanValues: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  const romanPairs: Array<[number, string]> = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  const toRoman = (number: number) => {
    if (!Number.isInteger(number) || number < 1 || number > 3999) throw new Error(text('Enter an integer from 1 to 3999.', '请输入 1 到 3999 之间的整数。'));
    return romanPairs.reduce((result, [amount, symbol]) => {
      while (number >= amount) { result += symbol; number -= amount; }
      return result;
    }, '');
  };
  const fromRoman = (value: string) => {
    const roman = value.trim().toUpperCase();
    if (!/^[MDCLXVI]+$/.test(roman)) throw new Error(text('Enter a Roman numeral.', '请输入罗马数字。'));
    const number = Array.from(roman).reduce((total, symbol, index) => total + (romanValues[symbol] < (romanValues[roman[index + 1]] ?? 0) ? -romanValues[symbol] : romanValues[symbol]), 0);
    if (toRoman(number) !== roman) throw new Error(text('Enter a valid Roman numeral.', '请输入有效的罗马数字。'));
    return number;
  };
  const readFileAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
  const loadImage = (source: string) => new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(text('Could not load the image.', '无法加载图片。')));
    image.src = source;
  });
  const natoAlphabet: Record<string, string> = { A: 'Alfa', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel', I: 'India', J: 'Juliett', K: 'Kilo', L: 'Lima', M: 'Mike', N: 'November', O: 'Oscar', P: 'Papa', Q: 'Quebec', R: 'Romeo', S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey', X: 'X-ray', Y: 'Yankee', Z: 'Zulu', 0: 'Zero', 1: 'One', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine' };
  const markdownToHtml = (value: string) => encodeHtml(value).split('\n').map((line) => {
    if (/^###\s+/.test(line)) return `<h3>${line.replace(/^###\s+/, '')}</h3>`;
    if (/^##\s+/.test(line)) return `<h2>${line.replace(/^##\s+/, '')}</h2>`;
    if (/^#\s+/.test(line)) return `<h1>${line.replace(/^#\s+/, '')}</h1>`;
    if (/^-\s+/.test(line)) return `<li>${line.replace(/^-\s+/, '')}</li>`;
    if (/^&gt;\s+/.test(line)) return `<blockquote>${line.replace(/^&gt;\s+/, '')}</blockquote>`;
    return line ? `<p>${line}</p>` : '';
  }).join('\n').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>').replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
  const generateUlid = () => {
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    let timestamp = BigInt(Date.now());
    let result = '';
    for (let index = 0; index < 10; index++) { result = alphabet[Number(timestamp & 31n)] + result; timestamp >>= 5n; }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    for (let index = 0; index < 16; index++) result += alphabet[bytes[index] & 31];
    return result;
  };
  const weekdays = locale === 'zh'
    ? ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
    : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const escapeProperty = (value: string) => value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([:=])/g, '\\$1');
  const flattenProperties = (value: unknown, prefix = '', lines: string[] = []) => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => flattenProperties(item, `${prefix}[${index}]`, lines));
    } else if (value && typeof value === 'object') {
      Object.entries(value).forEach(([key, item]) => flattenProperties(item, prefix ? `${prefix}.${key}` : key, lines));
    } else {
      lines.push(`${escapeProperty(prefix)}=${escapeProperty(value === null ? '' : String(value))}`);
    }
    return lines;
  };
  const unescapeProperty = (value: string) => value.replace(/\\n/g, '\n').replace(/\\([\\:=])/g, '$1');
  const parseProperties = (value: string, yaml: YamlApi) => value.split(/\r?\n/).reduce<Record<string, unknown>>((result, rawLine) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) return result;
    const separator = line.search(/(?<!\\)[=:]/);
    const key = unescapeProperty(separator < 0 ? line : line.slice(0, separator)).trim();
    const rawValue = unescapeProperty(separator < 0 ? '' : line.slice(separator + 1)).trim();
    if (!key) throw new Error(text('Each property needs a key.', '每个 Properties 条目都需要键名。'));
    const parts = key.split('.');
    let target = result;
    parts.forEach((part, index) => {
      if (index === parts.length - 1) target[part] = rawValue === '' ? '' : yaml.load(rawValue);
      else target = target[part] && typeof target[part] === 'object' && !Array.isArray(target[part]) ? target[part] as Record<string, unknown> : target[part] = {};
    });
    return result;
  }, {});
  const leftRotate = (value: number, amount: number) => (value << amount) | (value >>> (32 - amount));
  const md5 = (value: string) => {
    const message = new TextEncoder().encode(value);
    const length = (((message.length + 9 + 63) >> 6) << 6);
    const data = new Uint8Array(length);
    data.set(message);
    data[message.length] = 0x80;
    const bits = BigInt(message.length) * 8n;
    const view = new DataView(data.buffer);
    view.setUint32(length - 8, Number(bits & 0xffffffffn), true);
    view.setUint32(length - 4, Number(bits >> 32n), true);
    const shifts = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
    const constants = Array.from({ length: 64 }, (_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 0x100000000) >>> 0);
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    for (let offset = 0; offset < length; offset += 64) {
      let a = a0, b = b0, c = c0, d = d0;
      const chunk = Array.from({ length: 16 }, (_, index) => view.getUint32(offset + index * 4, true));
      for (let index = 0; index < 64; index++) {
        let f: number, g: number;
        if (index < 16) { f = (b & c) | (~b & d); g = index; }
        else if (index < 32) { f = (d & b) | (~d & c); g = (5 * index + 1) % 16; }
        else if (index < 48) { f = b ^ c ^ d; g = (3 * index + 5) % 16; }
        else { f = c ^ (b | ~d); g = (7 * index) % 16; }
        const previousD = d;
        d = c;
        c = b;
        b = (b + leftRotate((a + f + constants[index] + chunk[g]) >>> 0, shifts[index])) >>> 0;
        a = previousD;
      }
      a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
    }
    const hex = (number: number) => [number & 0xff, (number >>> 8) & 0xff, (number >>> 16) & 0xff, number >>> 24].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return hex(a0) + hex(b0) + hex(c0) + hex(d0);
  };
  const digest = async (algorithm: 'SHA-1' | 'SHA-256' | 'SHA-512', value: string) => {
    const buffer = await crypto.subtle.digest(algorithm, new TextEncoder().encode(value));
    return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
  };
  const lcsDiff = (left: string, right: string) => {
    const a = left.replace(/\r\n/g, '\n').split('\n');
    const b = right.replace(/\r\n/g, '\n').split('\n');
    if (a.length * b.length > 160000) throw new Error(text('Inputs are too large for a line diff.', '输入内容过大，无法按行比较。'));
    const matrix = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
    for (let row = a.length - 1; row >= 0; row--) for (let column = b.length - 1; column >= 0; column--) matrix[row][column] = a[row] === b[column] ? matrix[row + 1][column + 1] + 1 : Math.max(matrix[row + 1][column], matrix[row][column + 1]);
    const lines: string[] = [];
    let row = 0, column = 0;
    while (row < a.length && column < b.length) {
      if (a[row] === b[column]) { lines.push(`  ${a[row++]}`); column++; }
      else if (matrix[row + 1][column] >= matrix[row][column + 1]) lines.push(`- ${a[row++]}`);
      else lines.push(`+ ${b[column++]}`);
    }
    while (row < a.length) lines.push(`- ${a[row++]}`);
    while (column < b.length) lines.push(`+ ${b[column++]}`);
    return lines.join('\n');
  };

  const run = async (action = 0) => {
    applyLanguages();
    try {
      const value = input?.value ?? '';
      if (slug === 'json-formatter') {
        const parsed = JSON.parse(value);
        if (action === 2) setOutput(text('Valid JSON', 'JSON 格式正确'));
        else {
          // 缩进由页面上的下拉框决定（2 空格 / 4 空格 / Tab）；没有那个控件时仍是 2 空格。
          const choice = workspace.querySelector<HTMLSelectElement>('.json-indent')?.value ?? '2';
          const indent = choice === 'tab' ? '\t' : Number(choice);
          setOutput(JSON.stringify(parsed, null, action === 0 ? indent : 0));
        }
      } else if (slug === 'json-to-xml') {
        const { XMLBuilder, XMLParser } = await loadXml();
        if (action === 0) setOutput(new XMLBuilder({ format: true, ignoreAttributes: false }).build({ root: JSON.parse(value) }));
        else setOutput(JSON.stringify(new XMLParser({ ignoreAttributes: false }).parse(value), null, 2));
      } else if (slug === 'json-to-yaml') {
        const yaml = (await loadYaml()).default;
        setOutput(action === 0 ? yaml.dump(JSON.parse(value), { noRefs: true, lineWidth: -1 }) : JSON.stringify(yaml.load(value), null, 2));
      } else if (slug === 'jsonpath') {
        const { JSONPath } = await loadJsonPath();
        setOutput(JSONPath({ path: query?.value || '$', json: JSON.parse(value), wrap: true }));
      } else if (slug === 'base64') setOutput(action === 0 ? utf8ToBase64(value) : base64ToUtf8(value));
      else if (slug === 'url-encoder') setOutput(action === 0 ? encodeURIComponent(value) : decodeURIComponent(value));
      else if (slug === 'html-entities') setOutput(action === 0 ? encodeHtml(value) : decodeHtml(value));
      else if (slug === 'unicode') setOutput(action === 0 ? unicodeEncode(value) : unicodeDecode(value));
      else if (slug === 'case-converter') {
        const words = splitWords(value);
        setOutput([
          `camelCase: ${words.map((word, index) => index ? capitalize(word) : word.toLowerCase()).join('')}`,
          `PascalCase: ${words.map(capitalize).join('')}`,
          `snake_case: ${words.map((word) => word.toLowerCase()).join('_')}`,
          `kebab-case: ${words.map((word) => word.toLowerCase()).join('-')}`,
          `CONSTANT_CASE: ${words.map((word) => word.toUpperCase()).join('_')}`,
          `Title Case: ${words.map(capitalize).join(' ')}`
        ].join('\n'));
      } else if (slug === 'whitespace-cleaner') {
        const mode = workspace.querySelector<HTMLSelectElement>('.cleaner-mode')?.value;
        const normalized = value.replace(/\r\n?/g, '\n').split('\n').map((line) => mode === 'trim' ? line.trim() : line.trim().replace(/[\t ]{2,}/g, ' ')).join('\n');
        setOutput(mode === 'trim' ? normalized : normalized.replace(/\n{3,}/g, '\n\n').trim());
      } else if (slug === 'text-counter') {
        const chars = Array.from(value).length;
        const words = value.trim() ? value.trim().split(/\s+/).length : 0;
        const lines = value ? value.split(/\r\n|\r|\n/).length : 0;
        const bytes = new TextEncoder().encode(value).length;
        setOutput(`${text('Characters', '字符数')}: ${chars}\n${text('Characters without spaces', '不含空格字符数')}: ${Array.from(value.replace(/\s/g, '')).length}\n${text('Words', '单词数')}: ${words}\n${text('Lines', '行数')}: ${lines}\nUTF-8 ${text('bytes', '字节数')}: ${bytes}`);
      } else if (slug === 'random-string') {
        const length = Math.min(512, Math.max(4, Number(workspace.querySelector<HTMLInputElement>('.tool-length')?.value || 32)));
        const symbols = workspace.querySelector<HTMLInputElement>('.include-symbols')?.checked ? '!@#$%^&*_-+=' : '';
        const characters = `ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789${symbols}`;
        const bytes = crypto.getRandomValues(new Uint32Array(length));
        setOutput(Array.from(bytes, (number) => characters[number % characters.length]).join(''));
      } else if (slug === 'hash-generator') {
        const selected = workspace.querySelector<HTMLSelectElement>('.hash-algorithms')?.value || 'all';
        const lines = selected === 'all'
          ? [`MD5: ${md5(value)}`, `SHA-1: ${await digest('SHA-1', value)}`, `SHA-256: ${await digest('SHA-256', value)}`, `SHA-512: ${await digest('SHA-512', value)}`]
          : [`${selected}: ${await digest(selected as 'SHA-256' | 'SHA-512', value)}`];
        setOutput(lines.join('\n'));
      } else if (slug === 'json-escape') {
        if (action === 0) setOutput(JSON.stringify(value).slice(1, -1));
        else setOutput(JSON.parse(value.trim().startsWith('"') ? value : `"${value}"`));
      } else if (slug === 'url-parser') {
        const parsed = new URL(value);
        setOutput({ protocol: parsed.protocol, host: parsed.host, hostname: parsed.hostname, port: parsed.port, pathname: parsed.pathname, search: parsed.search, hash: parsed.hash, queryParameters: Object.fromEntries(parsed.searchParams) });
      } else if (slug === 'uuid-generator') {
        setOutput(crypto.randomUUID());
      } else if (slug === 'jwt-decoder') {
        const [header, payload] = value.trim().split('.');
        if (!header || !payload) throw new Error(text('Enter a JWT with header and payload.', '请输入包含头部和载荷的 JWT。'));
        setOutput(`${text('Header', '头部')}:\n${JSON.stringify(JSON.parse(decodeBase64Url(header)), null, 2)}\n\n${text('Payload', '载荷')}:\n${JSON.stringify(JSON.parse(decodeBase64Url(payload)), null, 2)}\n\n${text('Signature', '签名')}: ${text('Not verified', '未验证')}`);
      } else if (slug === 'regex-tester') {
        const raw = query?.value.trim() || '';
        const wrapped = raw.match(/^\/(.*)\/([a-z]*)$/i);
        const expression = wrapped ? wrapped[1] : raw;
        const flags = wrapped ? wrapped[2] : 'g';
        const regex = new RegExp(expression, flags.includes('g') ? flags : `${flags}g`);
        const matches = Array.from(value.matchAll(regex));
        setOutput(matches.length ? matches.map((match, index) => `${index + 1}. ${JSON.stringify(match[0])} @ ${match.index}`).join('\n') : text('No matches', '没有匹配结果'));
      } else if (slug === 'json-to-csv') {
        const rows = JSON.parse(value);
        if (!Array.isArray(rows) || !rows.every((row) => row && typeof row === 'object' && !Array.isArray(row))) throw new Error(text('Enter a JSON array of objects.', '请输入 JSON 对象数组。'));
        const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
        const escapeCsv = (cell: unknown) => `"${(typeof cell === 'object' && cell !== null ? JSON.stringify(cell) : String(cell ?? '')).replace(/"/g, '""')}"`;
        setOutput([columns.map(escapeCsv).join(','), ...rows.map((row) => columns.map((column) => escapeCsv(row[column])).join(','))].join('\n'));
      } else if (slug === 'yaml-properties') {
        const yaml = (await loadYaml()).default;
        if (action === 0) setOutput(flattenProperties(yaml.load(value)).join('\n'));
        else setOutput(yaml.dump(parseProperties(value, yaml), { noRefs: true, lineWidth: -1 }));
      } else if (slug === 'text-to-binary') {
        if (action === 0) setOutput(Array.from(new TextEncoder().encode(value), (byte) => byte.toString(2).padStart(8, '0')).join(' '));
        else {
          const bytes = value.trim().split(/[\s,]+/).filter(Boolean).map((item) => {
            if (!/^[01]{8}$/.test(item)) throw new Error(text('Enter space-separated 8-bit binary bytes.', '请输入以空格分隔的 8 位二进制字节。'));
            return parseInt(item, 2);
          });
          setOutput(new TextDecoder().decode(new Uint8Array(bytes)));
        }
      } else if (slug === 'basic-auth') {
        if (!value.includes(':')) throw new Error(text('Use the format username:password.', '请使用 用户名:密码 格式。'));
        setOutput(`Authorization: Basic ${utf8ToBase64(value)}`);
      } else if (slug === 'slug-generator') {
        const slugValue = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
        setOutput(slugValue);
      } else if (slug === 'password-strength') {
        const checks = [value.length >= 12, /[a-z]/.test(value), /[A-Z]/.test(value), /\d/.test(value), /[^A-Za-z\d]/.test(value)];
        const score = checks.filter(Boolean).length;
        const labels = locale === 'zh' ? ['很弱', '较弱', '一般', '较强', '强'] : ['Very weak', 'Weak', 'Fair', 'Good', 'Strong'];
        setOutput(`${text('Strength', '强度')}: ${labels[Math.max(0, score - 1)]}\n${text('Length', '长度')}: ${value.length}\n${text('Suggestions', '建议')}: ${checks[0] ? text('Use a unique password.', '请确保密码唯一。') : text('Use at least 12 characters.', '建议至少使用 12 个字符。')}`);
      } else if (slug === 'mac-address-generator') {
        const bytes = crypto.getRandomValues(new Uint8Array(6));
        bytes[0] = (bytes[0] | 2) & 254;
        setOutput(Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join(':'));
      } else if (slug === 'sql-formatter') {
        setOutput(formatSql(value));
      } else if (slug === 'chmod-calculator') {
        if (!/^[0-7]{3,4}$/.test(value.trim())) throw new Error(text('Enter a three- or four-digit octal mode, such as 755.', '请输入三位或四位八进制权限，例如 755。'));
        const digits = value.trim().slice(-3).split('').map(Number);
        const permissions = digits.map((digit) => `${digit & 4 ? 'r' : '-'}${digit & 2 ? 'w' : '-'}${digit & 1 ? 'x' : '-'}`);
        setOutput(`${text('Symbolic', '符号权限')}: ${permissions.join('')}\n${text('Owner', '所有者')}: ${permissions[0]}\n${text('Group', '用户组')}: ${permissions[1]}\n${text('Others', '其他用户')}: ${permissions[2]}`);
      } else if (slug === 'ipv4-converter') {
        const octets = value.trim().split('.').map(Number);
        if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) throw new Error(text('Enter a valid IPv4 address.', '请输入有效的 IPv4 地址。'));
        const decimal = octets.reduce((total, octet) => total * 256 + octet, 0);
        setOutput(`${text('Decimal', '十进制')}: ${decimal}\n${text('Hexadecimal', '十六进制')}: 0x${decimal.toString(16).padStart(8, '0').toUpperCase()}\n${text('Binary', '二进制')}: ${octets.map((octet) => octet.toString(2).padStart(8, '0')).join('.')}`);
      } else if (slug === 'roman-numeral') {
        const trimmed = value.trim();
        setOutput(/^\d+$/.test(trimmed) ? toRoman(Number(trimmed)) : String(fromRoman(trimmed)));
      } else if (slug === 'percentage-calculator') {
        const match = value.trim().match(/^(-?\d+(?:\.\d+)?)\s*(?:of|\/|占)\s*(-?\d+(?:\.\d+)?)$/i);
        if (!match || Number(match[2]) === 0) throw new Error(text('Use the format 25 of 200.', '请使用 25 of 200 的格式。'));
        setOutput(`${match[1]} ${text('is', '占')} ${match[2]} ${text('of', '的')} ${((Number(match[1]) / Number(match[2])) * 100).toFixed(2)}%`);
      } else if (slug === 'markdown-to-html') {
        setOutput(markdownToHtml(value));
      } else if (slug === 'nato-alphabet') {
        setOutput(Array.from(value.toUpperCase()).map((character) => natoAlphabet[character] ?? character).join(' '));
      } else if (slug === 'email-normalizer') {
        const normalized = value.trim();
        const match = normalized.match(/^([^\s@]+)@([^\s@]+)$/);
        if (!match) throw new Error(text('Enter a basic valid email address.', '请输入基础格式有效的邮箱地址。'));
        setOutput(`${match[1]}@${match[2].toLowerCase()}`);
      } else if (slug === 'hmac-generator') {
        const separator = value.indexOf('\n');
        if (separator < 1 || separator === value.length - 1) throw new Error(text('Put the secret on the first line and the message below it.', '请在第一行输入密钥，并在下一行输入消息。'));
        const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(value.slice(0, separator)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value.slice(separator + 1)));
        setOutput(Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join(''));
      } else if (slug === 'ulid-generator') {
        setOutput(generateUlid());
      } else if (slug === 'code-beautifier') {
        const parser = workspace.querySelector<HTMLSelectElement>('.code-type')?.value || 'babel';
        const prettier = (await import('prettier/standalone')).default;
        const plugins = parser === 'css' ? [await import('prettier/plugins/postcss')] : parser === 'html' ? [await import('prettier/plugins/html')] : parser === 'markdown' ? [await import('prettier/plugins/markdown')] : [await import('prettier/plugins/babel'), await import('prettier/plugins/estree')];
        setOutput(await prettier.format(value, { parser, plugins }));
      } else if (slug === 'code-minifier') {
        const codeType = workspace.querySelector<HTMLSelectElement>('.code-type')?.value || 'javascript';
        if (codeType === 'css') {
          const { minify } = await import('csso');
          setOutput(minify(value).css);
        }
        else {
          const { minify } = await import('terser');
          const result = await minify(value, { compress: true, mangle: true, format: { comments: false } });
          if (!result.code) throw new Error(text('Could not minify this JavaScript.', '无法压缩这段 JavaScript。'));
          setOutput(result.code);
        }
      } else if (slug === 'qr-generator') {
        if (!value.trim()) throw new Error(text('Enter text or a URL to generate a QR code.', '请输入文本或 URL 以生成二维码。'));
        const QRCode = (await import('qrcode')).default;
        const dataUrl = await QRCode.toDataURL(value, { width: 512, margin: 1, errorCorrectionLevel: 'M' });
        setPreview(dataUrl, text('QR code generated locally.', '二维码已在本地生成。'));
        setOutput(text('QR code generated. Right-click the preview to save it.', '二维码已生成，可右键点击预览图保存。'));
      } else if (slug === 'qr-decoder') {
        const file = fileInput?.files?.[0];
        if (!file) throw new Error(text('Choose an image file first.', '请先选择图片文件。'));
        const dataUrl = await readFileAsDataUrl(file);
        const image = await loadImage(dataUrl);
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error(text('Could not read the image.', '无法读取图片。'));
        context.drawImage(image, 0, 0);
        const jsQR = (await import('jsqr')).default;
        const code = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (!code) throw new Error(text('No QR code was found in this image.', '未在图片中识别到二维码。'));
        setPreview(dataUrl, `${file.name} · ${image.naturalWidth} × ${image.naturalHeight}`);
        setOutput(code.data);
      } else if (slug === 'image-to-base64') {
        const file = fileInput?.files?.[0];
        if (!file) throw new Error(text('Choose an image file first.', '请先选择图片文件。'));
        const dataUrl = await readFileAsDataUrl(file);
        setPreview(dataUrl, `${file.name} · ${(file.size / 1024).toFixed(1)} KB`);
        setOutput(dataUrl);
      } else if (slug === 'text-diff') {
        setOutput(lcsDiff(value, secondary?.value ?? ''));
      } else if (slug === 'rot13') {
        const shift = 13;
        setOutput(value.replace(/[a-z]/gi, (character) => {
          const base = character <= 'Z' ? 65 : 97;
          return String.fromCharCode(((character.charCodeAt(0) - base + shift) % 26) + base);
        }));
      } else if (slug === 'morse-code') {
        const morse: Record<string, string> = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.' };
        const trimmed = value.trim();
        if (/^[.\-\s/]+$/.test(trimmed)) {
          const reverse = Object.fromEntries(Object.entries(morse).map(([character, code]) => [code, character]));
          setOutput(trimmed.split(/\s+/).map((code) => code === '/' ? ' ' : reverse[code] ?? '?').join(''));
        } else {
          setOutput(Array.from(trimmed.toUpperCase()).map((character) => morse[character] ?? (character === ' ' ? '/' : '')).filter(Boolean).join(' '));
        }
      } else if (slug === 'text-to-hex') {
        setOutput(Array.from(new TextEncoder().encode(value), (byte) => byte.toString(16).padStart(2, '0')).join(' '));
      } else if (slug === 'hex-to-text') {
        const digits = value.replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '');
        if (digits.length === 0) throw new Error(text('Enter hexadecimal bytes such as 43 6f 64 65.', '请输入形如 43 6f 64 65 的十六进制字节。'));
        if (digits.length % 2 !== 0) throw new Error(text('Hexadecimal input needs an even number of digits.', '十六进制输入的位数需要是偶数。'));
        setOutput(new TextDecoder().decode(Uint8Array.from(digits.match(/../g) ?? [], (pair) => parseInt(pair, 16))));
      } else if (slug === 'xor-cipher') {
        const newline = value.indexOf('\n');
        if (newline < 1) throw new Error(text('Put the key on the first line and the text below it.', '请在第一行输入密钥，并在一行输入内容。'));
        const key = value.slice(0, newline);
        const body = value.slice(newline + 1);
        const keyBytes = new TextEncoder().encode(key);
        if (action === 0) {
          const bytes = new TextEncoder().encode(body);
          setOutput(Array.from(bytes, (byte, index) => (byte ^ keyBytes[index % keyBytes.length]).toString(16).padStart(2, '0')).join(' '));
        } else {
          const digits = body.replace(/[^0-9a-f]/gi, '');
          if (digits.length === 0 || digits.length % 2 !== 0) throw new Error(text('Enter hexadecimal bytes to decrypt.', '请输入要解密的十六进制字节。'));
          const bytes = Uint8Array.from(digits.match(/../g) ?? [], (pair) => parseInt(pair, 16));
          setOutput(new TextDecoder().decode(Uint8Array.from(bytes, (byte, index) => byte ^ keyBytes[index % keyBytes.length])));
        }
      } else if (slug === 'csv-to-json') {
        const parseCsvLine = (line: string) => {
          const cells: string[] = [];
          let current = '';
          let quoted = false;
          for (let index = 0; index < line.length; index++) {
            const character = line[index];
            if (quoted) {
              if (character === '"' && line[index + 1] === '"') { current += '"'; index++; }
              else if (character === '"') quoted = false;
              else current += character;
            } else if (character === '"') quoted = true;
            else if (character === ',') { cells.push(current); current = ''; }
            else current += character;
          }
          cells.push(current);
          return cells.map((cell) => cell.trim());
        };
        const lines = value.trim().split(/\r?\n/).filter((line) => line.trim() !== '');
        if (lines.length < 2) throw new Error(text('Enter a header row plus at least one data row.', '请提供表头行与至少一行数据。'));
        const headers = parseCsvLine(lines[0]);
        setOutput(lines.slice(1).map((line) => {
          const cells = parseCsvLine(line);
          return Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? '']));
        }));
      } else if (slug === 'toml-to-json') {
        const { parse: parseToml } = await import('smol-toml');
        setOutput(parseToml(value));
      } else if (slug === 'json-to-toml') {
        const { stringify: stringifyToml } = await import('smol-toml');
        setOutput(stringifyToml(JSON.parse(value)));
      } else if (slug === 'json-schema-generator') {
        const infer = (sample: unknown): Record<string, unknown> => {
          if (sample === null) return { type: 'null' };
          if (Array.isArray(sample)) return { type: 'array', items: sample.length > 0 ? infer(sample[0]) : {} };
          if (typeof sample === 'object') {
            const properties: Record<string, unknown> = {};
            for (const [key, entry] of Object.entries(sample as Record<string, unknown>)) properties[key] = infer(entry);
            return { type: 'object', properties, required: Object.keys(properties) };
          }
          if (typeof sample === 'number') return { type: Number.isInteger(sample) ? 'integer' : 'number' };
          return { type: typeof sample };
        };
        setOutput({ $schema: 'https://json-schema.org/draft/2020-12/schema', ...infer(JSON.parse(value)) });
      } else if (slug === 'text-sorter') {
        const mode = workspace.querySelector<HTMLSelectElement>('.sort-mode')?.value || 'alpha';
        const dedupe = workspace.querySelector<HTMLInputElement>('.sort-dedupe')?.checked ?? true;
        let lines = value.split(/\r?\n/);
        if (dedupe) lines = Array.from(new Set(lines));
        const collator = new Intl.Collator(undefined, { numeric: mode === 'numeric', sensitivity: 'base' });
        lines.sort((left, right) => mode === 'length' ? left.length - right.length || collator.compare(left, right) : mode === 'reverse' ? collator.compare(right, left) : collator.compare(left, right));
        setOutput(lines.join('\n'));
      } else if (slug === 'line-numberer') {
        const lines = value.split(/\r?\n/);
        setOutput(action === 0
          ? lines.map((line, index) => `${index + 1}. ${line}`).join('\n')
          : lines.map((line) => line.replace(/^\s*\d+[.)]\s?/, '')).join('\n'));
      } else if (slug === 'markdown-table') {
        const rows = value.trim().split(/\r?\n/).filter((line) => line.trim() !== '').map((line) => line.split(',').map((cell) => cell.trim()));
        if (rows.length === 0) throw new Error(text('Enter rows separated by commas.', '请输入以逗号分隔的行。'));
        const columns = Math.max(...rows.map((row) => row.length));
        const widths = Array.from({ length: columns }, (_, index) => Math.max(3, ...rows.map((row) => (row[index] ?? '').length)));
        const formatRow = (row: string[]) => `| ${Array.from({ length: columns }, (_, index) => (row[index] ?? '').padEnd(widths[index])).join(' | ')} |`;
        setOutput([formatRow(rows[0]), `| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`, ...rows.slice(1).map(formatRow)].join('\n'));
      } else if (slug === 'word-frequency') {
        const words = value.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
        const counts = new Map<string, number>();
        for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
        const ranked = Array.from(counts.entries()).sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).slice(0, 100);
        setOutput([
          `${text('Total words', '总词数')}: ${words.length}`,
          `${text('Unique words', '不重复词数')}: ${counts.size}`,
          '',
          ...ranked.map(([word, count]) => `${word}\t${count}`)
        ].join('\n'));
      } else if (slug === 'text-repeater') {
        const requested = Number(workspace.querySelector<HTMLInputElement>('.repeat-count')?.value ?? '3');
        const times = Math.max(1, Math.min(Number.isFinite(requested) ? Math.floor(requested) : 3, 1000));
        const choice = workspace.querySelector<HTMLSelectElement>('.repeat-separator')?.value ?? 'newline';
        const separator = choice === 'newline' ? '\n' : choice === 'space' ? ' ' : choice === 'comma' ? ', ' : '';
        setOutput(Array.from({ length: times }, () => value).join(separator));
      } else if (slug === 'iso-week') {
        const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value.trim());
        if (!match) throw new Error(text('Enter a date such as 2026-09-28.', '请输入形如 2026-09-28 的日期。'));
        const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
        if (Number.isNaN(date.getTime())) throw new Error(text('That date does not exist.', '该日期不存在。'));
        const weekday = date.getUTCDay();
        const thursday = new Date(date);
        thursday.setUTCDate(date.getUTCDate() + 4 - (weekday || 7));
        const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
        const week = Math.ceil(((thursday.getTime() - yearStart) / 86400000 + 1) / 7);
        const dayOfYear = Math.floor((date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86400000) + 1;
        setOutput([
          `${text('Date', '日期')}: ${value.trim()} (${weekdays[weekday]})`,
          `${text('ISO week', 'ISO 周')}: ${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`,
          `${text('Day of year', '当年第几天')}: ${dayOfYear}`,
          `${text('Days remaining', '当年剩余天数')}: ${(((date.getUTCFullYear() % 4 === 0 && date.getUTCFullYear() % 100 !== 0) || date.getUTCFullYear() % 400 === 0) ? 366 : 365) - dayOfYear}`
        ].join('\n'));
      } else if (slug === 'env-parser') {
        const entries = value.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#')).map((line) => {
          const separator = line.indexOf('=');
          if (separator < 1) throw new Error(text('Every line needs a KEY=value pair.', '每一行都需要 KEY=value 的形式。'));
          const key = line.slice(0, separator).trim();
          let entry = line.slice(separator + 1).trim();
          if ((entry.startsWith('"') && entry.endsWith('"')) || (entry.startsWith("'") && entry.endsWith("'"))) entry = entry.slice(1, -1);
          return { key, value: entry };
        });
        if (entries.length === 0) throw new Error(text('Enter at least one KEY=value line.', '请至少输入一行 KEY=value。'));
        if (action === 0) setOutput(Object.fromEntries(entries.map((entry) => [entry.key, entry.value])));
        else if (action === 1) setOutput(entries.map((entry) => `export ${entry.key}="${entry.value.replace(/"/g, '\\"')}"`).join('\n'));
        else setOutput(entries.slice().sort((left, right) => left.key.localeCompare(right.key)).map((entry) => `${entry.key}=${entry.value}`).join('\n'));
      } else if (slug === 'svg-to-datauri') {
        const svg = value.trim();
        if (!svg.startsWith('<svg')) throw new Error(text('Paste an SVG element that starts with <svg.', '请粘贴以 <svg 开头的 SVG 内容。'));
        const encoded = `data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27').replace(/"/g, '%22')}`;
        const base64 = `data:image/svg+xml;base64,${utf8ToBase64(svg)}`;
        setOutput([
          `${text('URL encoded', 'URL 编码')}:`,
          encoded,
          '',
          `Base64:`,
          base64,
          '',
          'CSS:',
          `background-image: url("${encoded}");`
        ].join('\n'));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setOutput(`${text('Could not process input: ', '无法处理输入：')}${message}`);
      notify(text('Check the input and try again.', '请检查输入后重试。'), true);
    } finally {
      refreshEditors();
    }
  };

  workspace.querySelectorAll<HTMLButtonElement>('.tool-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const nextEngine = tab.dataset.tabEngine ?? '';
      // Compare directions, not engines: both tabs of a converter share one engine and
      // differ only by action, so an engine comparison would block the second tab.
      const nextId = tab.dataset.tabId ?? nextEngine;
      if (!nextId || nextId === editorKey) return;
      const nextAction = Number(tab.dataset.tabAction ?? '0');
      slug = nextEngine;
      workspace.dataset.tool = nextEngine;
      workspace.dataset.fixedAction = String(nextAction);
      editorKey = nextId;
      editorConfig = editorLanguages[nextId];
      for (const other of workspace.querySelectorAll<HTMLButtonElement>('.tool-tab')) {
        other.setAttribute('aria-selected', String(other === tab));
      }
      // The other direction reads a different format, so load that direction's sample
      // instead of leaving a payload the new parser cannot read.
      if (input) {
        input.value = tab.dataset.tabDefault ?? '';
        localStorage.setItem(storageKey, input.value);
      }
      if (output) output.value = '';
      applyLanguages();
      void run(nextAction);
    });
  });

  workspace.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((button) => button.addEventListener('click', () => { void run(Number(button.dataset.action)); }));
  workspace.querySelector('.copy-output')?.addEventListener('click', async () => {
    if (!output.value) return;
    await navigator.clipboard.writeText(output.value);
    notify(text('Result copied', '结果已复制'));
  });
  workspace.querySelector('.clear-tool')?.addEventListener('click', () => {
    if (input) input.value = '';
    if (secondary) secondary.value = '';
    output.value = '';
    localStorage.removeItem(storageKey);
    localStorage.removeItem(secondaryStorageKey);
    refreshEditors();
    input?.focus();
  });
  workspace.querySelectorAll<HTMLSelectElement>('.code-type').forEach((select) => {
    select.addEventListener('change', () => applyLanguages());
  });

  // 排序、重复次数这类设置改变后立即重新执行一次。
  let settingsTimer = 0;
  const scheduleRun = () => {
    window.clearTimeout(settingsTimer);
    settingsTimer = window.setTimeout(() => { void run(0); }, 250);
  };
  workspace.querySelectorAll('.sort-mode, .sort-dedupe, .repeat-count, .repeat-separator').forEach((control) => {
    control.addEventListener('change', scheduleRun);
    control.addEventListener('input', scheduleRun);
  });

  applyLanguages();
  refreshEditors();

  // 查询类工具：输入或表达式变化后防抖重查，并支持点击示例直接套用。
  let queryTimer = 0;
  const scheduleQuery = () => {
    window.clearTimeout(queryTimer);
    queryTimer = window.setTimeout(() => { void run(0); }, 300);
  };
  if (query) {
    input?.addEventListener('input', scheduleQuery);
    query.addEventListener('input', scheduleQuery);
    workspace.querySelectorAll<HTMLButtonElement>('[data-query-preset]').forEach((button) => {
      button.addEventListener('click', () => {
        if (!query) return;
        query.value = button.dataset.queryPreset ?? '';
        query.focus();
        void run(0);
      });
    });
  }
  // 打开页面即执行一次，让每个工具都直接显示结果。需要用户先选择文件的工具
  // （二维码解码、图片转 Base64）无法自动执行，保持手动触发。
  const needsFileInput = ['qr-decoder', 'image-to-base64'].includes(slug);
  if (!needsFileInput) void run(fixedAction === '' ? 0 : Number(fixedAction));
}
