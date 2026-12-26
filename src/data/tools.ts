export type Locale = 'en' | 'zh';

export type ToolCategory = 'markdown' | 'font' | 'json' | 'encoding' | 'text' | 'calculator' | 'developer' | 'image' | 'pdf';

export interface ToolTab {
  /** Stable id, also used as the target-language key for the code generator. */
  id: string;
  label: Record<Locale, string>;
  /** Value written to `data-tool`: the key the client-side branch matches on. */
  engine: string;
  action: number;
}

export interface Tool {
  slug: string;
  category: ToolCategory;
  icon: string;
  title: Record<Locale, string>;
  description: Record<Locale, string>;
  keywords: string[];
  /** Single-direction page: the action index it always runs. */
  action?: number;
  /** Single-direction page: the bidirectional tool its logic comes from. */
  generator?: string;
  /** The opposite direction, linked from the tool page. */
  counterpart?: string;
  /**
   * Directions of a two-way converter. Each tab drives the engine through
   * `engine` + `action`, so one page covers both directions.
   */
  tabs?: ToolTab[];
}

export const categories: Record<ToolCategory, Record<Locale, string>> = {
  markdown: { en: 'Markdown tools', zh: 'Markdown 工具' },
  font: { en: 'Font tools', zh: '字体工具' },
  json: { en: 'JSON tools', zh: 'JSON 工具' },
  encoding: { en: 'Encoding tools', zh: '编码工具' },
  text: { en: 'Text tools', zh: '文本工具' },
  calculator: { en: 'Calculator tools', zh: '计算工具' },
  developer: { en: 'Developer tools', zh: '开发工具' },
  image: { en: 'Image tools', zh: '图像工具' },
  pdf: { en: 'PDF tools', zh: 'PDF 工具' },
};

export const tools: Tool[] = [
  {
    slug: 'markdown-resume', category: 'markdown', icon: 'file-text',
    title: { en: 'Markdown Resume Builder', zh: 'Markdown 简历生成器' },
    description: {
      en: 'Write a Markdown resume with 60 templates, icons and an AI writing prompt. Download an A4 PDF.',
      zh: '用 Markdown 写简历，提供 60 套简历模板、常用图标和 AI 写作提示词，可直接下载 A4 PDF。'
    },
    keywords: ['markdown resume', 'resume builder', 'markdown 简历', '简历生成器', 'markdown 转 pdf', '简历模板']
  },
  {
    slug: 'markdown-typesetter', category: 'markdown', icon: 'palette',
    title: { en: 'Markdown Article Styler', zh: 'Markdown 排版器' },
    description: {
      en: 'Style Markdown articles with 20 themes, preview changes live and copy formatted text to WeChat or export HTML.',
      zh: '为 Markdown 文章挑选 20 套排版主题，实时预览，一键复制到公众号或导出 HTML。'
    },
    keywords: ['公众号排版', '微信编辑器', '富文本', '文章排版', 'markdown editor', 'wechat', 'markdown formatter']
  },
  {
    slug: 'markdown-to-html', category: 'markdown', icon: 'square-code',
    title: { en: 'Markdown to HTML Converter', zh: 'Markdown 转 HTML 工具' },
    description: { en: 'Convert common Markdown syntax to escaped HTML locally.', zh: '在本地将常见 Markdown 语法转换为转义安全的 HTML。' },
    keywords: ['markdown to html', 'markdown converter', 'md html']
  },
  {
    slug: 'markdown-table', category: 'markdown', icon: 'table',
    title: { en: 'Markdown Table Generator', zh: 'Markdown 表格生成器' },
    description: { en: 'Turn CSV or tab separated data into a Markdown table.', zh: '把 CSV 或制表符分隔的数据转成 Markdown 表格。' },
    keywords: ['markdown table', 'table generator', 'md table']
  },
  {
    slug: 'json-formatter', category: 'json', icon: 'braces',
    title: { en: 'JSON Formatter & Validator', zh: 'JSON 格式化与校验' },
    description: { en: 'Format, minify, and validate JSON in your browser.', zh: '在浏览器中格式化、压缩和校验 JSON。' },
    keywords: ['json format', 'json validator', 'json beautifier']
  },
  {
    slug: 'jsonpath', category: 'json', icon: 'search-code',
    title: { en: 'JSONPath Tester', zh: 'JSONPath 测试器' },
    description: { en: 'Run JSONPath queries and inspect matching values.', zh: '运行 JSONPath 查询并查看匹配的值。' },
    keywords: ['jsonpath', 'json query', 'json extract']
  },
  {
    slug: 'xml-json', category: 'json', icon: 'code-xml',
    title: { en: 'XML and JSON Converter', zh: 'XML 与 JSON 互转' },
    description: { en: 'Convert between XML and JSON in both directions, formatted for reading.', zh: '在 XML 与 JSON 之间双向互转，输出自动格式化。' },
    keywords: ['json to xml', 'xml to json', 'json xml converter', 'convert json to xml', 'convert xml to json'],
    tabs: [
      { id: 'json-to-xml', label: { en: 'JSON → XML', zh: 'JSON 转 XML' }, engine: 'json-to-xml', action: 0 },
      { id: 'xml-to-json', label: { en: 'XML → JSON', zh: 'XML 转 JSON' }, engine: 'json-to-xml', action: 1 }
    ]
  },
  {
    slug: 'yaml-json', category: 'json', icon: 'file-json',
    title: { en: 'YAML and JSON Converter', zh: 'YAML 与 JSON 互转' },
    description: { en: 'Convert between YAML and JSON in both directions.', zh: '在 YAML 与 JSON 之间双向互转。' },
    keywords: ['json to yaml', 'yaml to json', 'yaml json converter', 'convert json to yaml', 'convert yaml to json'],
    tabs: [
      { id: 'json-to-yaml', label: { en: 'JSON → YAML', zh: 'JSON 转 YAML' }, engine: 'json-to-yaml', action: 0 },
      { id: 'yaml-to-json', label: { en: 'YAML → JSON', zh: 'YAML 转 JSON' }, engine: 'json-to-yaml', action: 1 }
    ]
  },
  {
    slug: 'csv-json', category: 'json', icon: 'table',
    title: { en: 'CSV and JSON Converter', zh: 'CSV 与 JSON 互转' },
    description: { en: 'Turn a JSON array of objects into CSV, or parse CSV back into JSON.', zh: '把 JSON 对象数组转成 CSV，或把 CSV 解析回 JSON。' },
    keywords: ['json to csv', 'csv to json', 'csv json converter', 'convert csv to json', 'json csv'],
    tabs: [
      { id: 'json-to-csv', label: { en: 'JSON → CSV', zh: 'JSON 转 CSV' }, engine: 'json-to-csv', action: 0 },
      { id: 'csv-to-json', label: { en: 'CSV → JSON', zh: 'CSV 转 JSON' }, engine: 'csv-to-json', action: 0 }
    ]
  },
  {
    slug: 'toml-json', category: 'json', icon: 'file-cog',
    title: { en: 'TOML and JSON Converter', zh: 'TOML 与 JSON 互转' },
    description: { en: 'Convert between TOML and JSON, useful for Cargo and pyproject files.', zh: '在 TOML 与 JSON 之间互转，适合处理 Cargo、pyproject 之类的配置。' },
    keywords: ['json to toml', 'toml to json', 'toml converter', 'toml json'],
    tabs: [
      { id: 'json-to-toml', label: { en: 'JSON → TOML', zh: 'JSON 转 TOML' }, engine: 'json-to-toml', action: 0 },
      { id: 'toml-to-json', label: { en: 'TOML → JSON', zh: 'TOML 转 JSON' }, engine: 'toml-to-json', action: 0 }
    ]
  },
  {
    slug: 'properties-yaml', category: 'json', icon: 'file-text',
    title: { en: 'Properties and YAML Converter', zh: 'Properties 与 YAML 互转' },
    description: { en: 'Convert between Java .properties files and YAML.', zh: '在 Java .properties 文件与 YAML 之间互转。' },
    keywords: ['yaml to properties', 'properties to yaml', 'java properties converter', 'spring config'],
    tabs: [
      { id: 'yaml-to-properties', label: { en: 'YAML → Properties', zh: 'YAML 转 Properties' }, engine: 'yaml-properties', action: 0 },
      { id: 'properties-to-yaml', label: { en: 'Properties → YAML', zh: 'Properties 转 YAML' }, engine: 'yaml-properties', action: 1 }
    ]
  },
  {
    slug: 'json-escape', category: 'json', icon: 'quote',
    title: { en: 'JSON String Escape and Unescape', zh: 'JSON 字符串转义与还原' },
    description: { en: 'Escape a string so it can be embedded in JSON, or unescape it.', zh: '把字符串转义成可嵌入 JSON 的形式，或还原回来。' },
    keywords: ['json escape', 'json unescape', 'escape json string', 'json string decode'],
    tabs: [
      { id: 'json-escape', label: { en: 'Escape', zh: '转义' }, engine: 'json-escape', action: 0 },
      { id: 'json-unescape', label: { en: 'Unescape', zh: '还原' }, engine: 'json-escape', action: 1 }
    ]
  },
  {
    slug: 'json-to-code', category: 'json', icon: 'braces',
    title: { en: 'JSON to Code', zh: 'JSON 转代码' },
    description: { en: 'Generate TypeScript, Go, Python or Java types from a JSON sample.', zh: '从 JSON 示例生成 TypeScript、Go、Python 或 Java 类型定义。' },
    keywords: ['json to typescript', 'json to go', 'json to python', 'json to java', 'json to code', 'generate types from json'],
    tabs: [
      { id: 'typescript', label: { en: 'TypeScript', zh: 'TypeScript' }, engine: 'json-to-typescript', action: 0 },
      { id: 'go', label: { en: 'Go', zh: 'Go' }, engine: 'json-to-go', action: 0 },
      { id: 'python', label: { en: 'Python', zh: 'Python' }, engine: 'json-to-python', action: 0 },
      { id: 'java', label: { en: 'Java', zh: 'Java' }, engine: 'json-to-java', action: 0 }
    ]
  },
  {
    slug: 'json-schema-generator', category: 'json', icon: 'braces',
    title: { en: 'JSON Schema Generator', zh: 'JSON Schema 生成器' },
    description: { en: 'Infer a JSON Schema draft from sample JSON.', zh: '根据示例 JSON 推断 JSON Schema。' },
    keywords: ['json schema', 'schema generator', 'json schema draft']
  },
  {
    slug: 'json-diff', category: 'json', icon: 'file-diff',
    title: { en: 'JSON Diff', zh: 'JSON 对比' },
    description: {
      en: 'Paste two JSON documents side by side and see the differences highlighted in the boxes themselves — removed lines in red, added lines in blue, updated as you type. Indentation is ignored.',
      zh: '并排粘贴两份 JSON，差异直接标在输入框里：删掉的行红色、新增的行蓝色，边改边看，不用点按钮。比较时忽略缩进。'
    },
    keywords: ['json diff', 'compare json', 'json compare', 'json difference', 'JSON 对比', 'JSON 比较', 'JSON 差异', '结构化对比']
  },
  {
    slug: 'base64', category: 'encoding', icon: 'binary',
    title: { en: 'Base64 Encoder and Decoder', zh: 'Base64 编码解码' },
    description: { en: 'Encode text to Base64 or decode it back, handling UTF-8 correctly.', zh: '把文本编码成 Base64，或解码回文本，正确处理 UTF-8。' },
    keywords: ['base64 encode', 'base64 decode', 'base64 encoder', 'text to base64', 'base64 to text'],
    tabs: [
      { id: 'base64-encode', label: { en: 'Encode', zh: '编码' }, engine: 'base64', action: 0 },
      { id: 'base64-decode', label: { en: 'Decode', zh: '解码' }, engine: 'base64', action: 1 }
    ]
  },
  {
    slug: 'url-encoder', category: 'encoding', icon: 'link',
    title: { en: 'URL Encoder and Decoder', zh: 'URL 编码解码' },
    description: { en: 'Percent-encode a string for use in a URL, or decode one back.', zh: '把文本做百分号编码以便放进 URL，或解码回原文。' },
    keywords: ['url encode', 'url decode', 'percent encoding', 'url encoder', 'url decoder'],
    tabs: [
      { id: 'url-encode', label: { en: 'Encode', zh: '编码' }, engine: 'url-encoder', action: 0 },
      { id: 'url-decode', label: { en: 'Decode', zh: '解码' }, engine: 'url-encoder', action: 1 }
    ]
  },
  {
    slug: 'html-entities', category: 'encoding', icon: 'code',
    title: { en: 'HTML Entity Encoder and Decoder', zh: 'HTML 实体编解码' },
    description: { en: 'Escape HTML special characters, or turn entities back into text.', zh: '转义 HTML 特殊字符，或把实体还原成文本。' },
    keywords: ['html encode', 'html decode', 'html entities', 'escape html', 'unescape html'],
    tabs: [
      { id: 'html-encode', label: { en: 'Escape', zh: '转义' }, engine: 'html-entities', action: 0 },
      { id: 'html-decode', label: { en: 'Unescape', zh: '反转义' }, engine: 'html-entities', action: 1 }
    ]
  },
  {
    slug: 'unicode', category: 'encoding', icon: 'languages',
    title: { en: 'Unicode Escape and Unescape', zh: 'Unicode 转义与还原' },
    description: { en: 'Escape text into \\uXXXX sequences, or decode them back.', zh: '把文本转成 \\uXXXX 转义序列，或还原回文本。' },
    keywords: ['unicode escape', 'unicode unescape', 'text to unicode', 'unicode encoder', 'unicode decoder'],
    tabs: [
      { id: 'unicode-encode', label: { en: 'Escape', zh: '转义' }, engine: 'unicode', action: 0 },
      { id: 'unicode-decode', label: { en: 'Unescape', zh: '还原' }, engine: 'unicode', action: 1 }
    ]
  },
  {
    slug: 'binary-text', category: 'encoding', icon: 'file-digit',
    title: { en: 'Text and Binary Converter', zh: '文本与二进制互转' },
    description: { en: 'Convert UTF-8 text to binary digits and back.', zh: '把 UTF-8 文本转成二进制数字，或还原回文本。' },
    keywords: ['text to binary', 'binary to text', 'binary converter', 'utf8 to binary'],
    tabs: [
      { id: 'text-to-binary', label: { en: 'Text → Binary', zh: '文本转二进制' }, engine: 'text-to-binary', action: 0 },
      { id: 'binary-to-text', label: { en: 'Binary → Text', zh: '二进制转文本' }, engine: 'text-to-binary', action: 1 }
    ]
  },
  {
    slug: 'hex-text', category: 'encoding', icon: 'binary',
    title: { en: 'Text and Hex Converter', zh: '文本与十六进制互转' },
    description: { en: 'Convert text to hexadecimal bytes and back.', zh: '把文本转成十六进制字节，或还原回文本。' },
    keywords: ['text to hex', 'hex to text', 'hex encoder', 'hex decoder', 'hexadecimal'],
    tabs: [
      { id: 'text-to-hex', label: { en: 'Text → Hex', zh: '文本转十六进制' }, engine: 'text-to-hex', action: 0 },
      { id: 'hex-to-text', label: { en: 'Hex → Text', zh: '十六进制转文本' }, engine: 'hex-to-text', action: 0 }
    ]
  },
  {
    slug: 'url-parser', category: 'encoding', icon: 'route',
    title: { en: 'URL Parser', zh: 'URL 解析器' },
    description: { en: 'Inspect the protocol, host, path, query, and hash of a URL.', zh: '查看 URL 的协议、主机、路径、查询参数和哈希。' },
    keywords: ['url parser', 'url components', 'query string parser']
  },
  {
    slug: 'basic-auth', category: 'encoding', icon: 'key-round',
    title: { en: 'Basic Auth Generator', zh: 'Basic Auth 生成器' },
    description: { en: 'Create a Basic Authorization header locally.', zh: '在本地生成 Basic Authorization 请求头。' },
    keywords: ['basic auth', 'authorization header', 'base64 auth']
  },
  {
    slug: 'rot13', category: 'encoding', icon: 'shuffle',
    title: { en: 'ROT13 & Caesar Cipher', zh: 'ROT13 与凯撒密码' },
    description: { en: 'Shift letters by a fixed offset, ROT13 by default.', zh: '按固定位移变换字母，默认 ROT13。' },
    keywords: ['rot13', 'caesar cipher', 'letter shift']
  },
  {
    slug: 'morse-code', category: 'encoding', icon: 'radio',
    title: { en: 'Morse Code Translator', zh: '摩尔斯电码转换' },
    description: { en: 'Translate text to Morse code and back.', zh: '在文本与摩尔斯电码之间互转。' },
    keywords: ['morse code', 'morse translator', 'dot dash']
  },
  {
    slug: 'xor-cipher', category: 'encoding', icon: 'lock',
    title: { en: 'XOR Cipher', zh: 'XOR 异或加密' },
    description: { en: 'Encrypt or decrypt text with a repeating XOR key.', zh: '用循环异或密钥加密或解密文本。' },
    keywords: ['xor cipher', 'xor encrypt', 'cipher']
  },
  {
    slug: 'font-preview', category: 'font', icon: 'type',
    title: { en: 'Font File Preview', zh: '字体文件在线预览' },
    description: {
      en: 'Preview TTF, OTF, WOFF and WOFF2 fonts, test your own text and copy icons or Unicode values from the glyph map.',
      zh: '在线预览 TTF、OTF、WOFF、WOFF2 字体，输入文字试排，浏览图标字形并复制字符或 Unicode 编码。'
    },
    keywords: ['font viewer', 'iconfont preview', 'glyph map', '字体预览', '字体查看器', '图标字体', '字形表', '字体试用', '字符集']
  },
  {
    // 定位说明是硬要求：这是「按页面实际用字把字体做小」（子集化），
    // 不是把字体从一种格式转成另一种。woff2 / ttf 只是裁剪结果的输出容器。
    slug: 'font-subset', category: 'font', icon: 'scissors',
    title: { en: 'Font Subsetter', zh: '字体按需压缩' },
    description: {
      en: 'Shrink a font to only the glyphs your page actually uses, then download the subset as woff2 or ttf. This is on-demand subsetting, not format conversion — the font is never uploaded.',
      zh: '按页面实际用字裁剪字体、只保留真正用到的字形，输出 woff2 或 ttf。这是按需压缩（子集化），不是字体格式转换；字体不会上传。'
    },
    keywords: [
      'font subset', 'font subsetting', 'font subsetter', 'webfont subset', 'font compress',
      'compress webfont', 'font size', '中文字体压缩', '字体压缩', '字体裁剪', '字体子集化',
      '字体按需压缩', 'webfont 压缩', '中文字体优化'
    ]
  },
  {
    slug: 'font-converter', category: 'font', icon: 'file-type',
    title: { en: 'Font Format Converter', zh: '字体格式转换' },
    description: {
      en: 'Convert fonts between TTF, OTF, WOFF, WOFF2 and EOT in your browser. Container changes keep glyphs and metrics; TTF ↔ OTF rebuilds outlines and may drop hinting.',
      zh: '在 TTF、OTF、WOFF、WOFF2、EOT 之间互转；容器转换保留字形与度量，TTF ↔ OTF 会重建轮廓并可能丢失 hinting。'
    },
    keywords: [
      'font converter', 'ttf to woff2', 'woff2 to ttf', 'otf to ttf', 'ttf to otf',
      'woff to woff2', 'eot converter', 'font format', '字体格式转换', '字体转换',
      'ttf 转 woff2', 'woff2 转 ttf', 'otf 转 ttf', 'ttf 转 otf', 'eot 转换'
    ]
  },
  {
    slug: 'case-converter', category: 'text', icon: 'case-sensitive',
    title: { en: 'Text Case Converter', zh: '文本大小写转换' },
    description: { en: 'Create camelCase, snake_case, kebab-case, and more.', zh: '生成 camelCase、snake_case、kebab-case 等格式。' },
    keywords: ['case converter', 'camel case', 'snake case']
  },
  {
    slug: 'whitespace-cleaner', category: 'text', icon: 'eraser',
    title: { en: 'Whitespace & Line Cleaner', zh: '空格与换行清理' },
    description: { en: 'Clean excess spaces and normalize line endings.', zh: '清理多余空格并规范换行符。' },
    keywords: ['remove spaces', 'whitespace cleaner', 'line breaks']
  },
  {
    slug: 'text-counter', category: 'text', icon: 'pilcrow',
    title: { en: 'Word & Character Counter', zh: '字符数与单词数统计' },
    description: { en: 'Count characters, words, lines, and bytes.', zh: '统计字符、单词、行数与字节数。' },
    keywords: ['word counter', 'character counter', 'text count']
  },
  {
    slug: 'text-repeater', category: 'text', icon: 'copy',
    title: { en: 'Text Repeater', zh: '文本重复生成' },
    description: { en: 'Repeat a string a given number of times with an optional separator.', zh: '按指定次数重复文本，可设置分隔符。' },
    keywords: ['text repeater', 'repeat string', 'duplicate text']
  },
  {
    slug: 'text-sorter', category: 'text', icon: 'list-ordered',
    title: { en: 'Text Sorter & Deduplicator', zh: '文本排序与去重' },
    description: { en: 'Sort lines alphabetically, numerically or by length, and drop duplicates.', zh: '按字母、数值或长度排序并去除重复行。' },
    keywords: ['sort lines', 'remove duplicates', 'text sorter']
  },
  {
    slug: 'line-numberer', category: 'text', icon: 'list',
    title: { en: 'Add or Remove Line Numbers', zh: '添加或移除行号' },
    description: { en: 'Prefix every line with its number, or strip existing numbering.', zh: '为每行添加序号，或去掉已有的行号。' },
    keywords: ['add line numbers', 'remove line numbers']
  },
  {
    slug: 'text-diff', category: 'text', icon: 'file-diff',
    title: { en: 'Text Diff', zh: '文本对比' },
    description: {
      en: 'Paste two pieces of text side by side and see removed lines in red and added lines in blue, highlighted in the boxes as you type. Characters are compared exactly.',
      zh: '并排粘贴两段文本，删除的行在左边标红、新增的行在右边标蓝，边改边看，不用点按钮。按字符严格比较，不做任何归一化。'
    },
    keywords: ['diff checker', 'text compare', 'compare two texts', '文本对比', '文本比较', '差异对比', 'diff 工具']
  },
  {
    slug: 'random-string', category: 'text', icon: 'dices',
    title: { en: 'Random String Generator', zh: '随机字符串生成器' },
    description: { en: 'Generate secure random strings for tokens or passwords.', zh: '为 Token 或密码生成安全的随机字符串。' },
    keywords: ['random string', 'password generator', 'token generator']
  },
  {
    slug: 'slug-generator', category: 'text', icon: 'link-2',
    title: { en: 'URL Slug Generator', zh: 'URL Slug 生成器' },
    description: { en: 'Create clean URL slugs from text.', zh: '从文本生成简洁的 URL Slug。' },
    keywords: ['slug generator', 'url slug', 'slugify']
  },
  {
    slug: 'nato-alphabet', category: 'text', icon: 'radio',
    title: { en: 'NATO Phonetic Alphabet', zh: '北约音标转换器' },
    description: { en: 'Spell letters and digits with the NATO phonetic alphabet.', zh: '使用北约音标拼读字母和数字。' },
    keywords: ['nato alphabet', 'phonetic alphabet', 'nato phonetic']
  },
  {
    slug: 'pinyin-converter', category: 'text', icon: 'languages',
    title: { en: 'Chinese to Pinyin', zh: '汉字转拼音' },
    description: { en: 'Turn Chinese text into pinyin with tone marks, tone numbers, initials or syllable parts.', zh: '把中文转换成带声调拼音、数字声调、首字母缩写或声母韵母。' },
    keywords: ['chinese to pinyin', 'pinyin converter', 'hanzi pinyin', 'pinyin with tone marks', '汉字转拼音', '拼音转换']
  },
  {
    slug: 'char-encoding', category: 'text', icon: 'type',
    title: { en: 'Character Encoding Lookup', zh: '字符编码查询' },
    description: { en: 'Inspect any character: code point, UTF-8 bytes and HTML entity.', zh: '查看字符的码位、UTF-8 字节与 HTML 实体。' },
    keywords: ['unicode lookup', 'code point', 'utf-8 bytes']
  },
  {
    slug: 'word-frequency', category: 'text', icon: 'bar-chart',
    title: { en: 'Word Frequency Counter', zh: '词频统计' },
    description: { en: 'Count how often each word appears and rank them.', zh: '统计每个词出现的次数并排序。' },
    keywords: ['word frequency', 'word count', 'text analysis']
  },
  {
    slug: 'email-normalizer', category: 'text', icon: 'at-sign',
    title: { en: 'Email Normalizer', zh: '邮箱地址规范化工具' },
    description: { en: 'Trim and normalize a basic email address locally.', zh: '在本地清理并规范基础邮箱地址格式。' },
    keywords: ['email normalizer', 'email formatter', 'normalize email']
  },
  {
    slug: 'web-calculator', category: 'calculator', icon: 'calculator',
    title: { en: 'Web Calculator', zh: '网页计算器' },
    description: {
      en: 'A four-function calculator with parentheses, percentages, memory keys, a running history and full keyboard support.',
      zh: '四则运算计算器，支持括号、百分号、记忆键、计算历史与键盘输入，边输入边出结果。'
    },
    keywords: ['calculator', 'web calculator', 'online calculator', 'arithmetic', '网页计算器', '在线计算器', '计算器', '四则运算']
  },
  {
    slug: 'date-calculator', category: 'calculator', icon: 'calendar-days',
    title: { en: 'Date Difference Calculator', zh: '日期差计算器' },
    description: { en: 'Count the days, weeks and months between two dates.', zh: '计算两个日期之间相差的天数、周数与月数。' },
    keywords: ['date difference', 'days between dates', 'date calculator']
  },
  {
    slug: 'age-calculator', category: 'calculator', icon: 'cake',
    title: { en: 'Age Calculator', zh: '年龄计算器' },
    description: { en: 'Work out an exact age, plus total days, star sign and a birthday countdown.', zh: '精确计算周岁，并给出总天数、星座与生日倒计时。' },
    keywords: ['age calculator', 'how old am i', 'birthday countdown', 'age in days', '年龄计算器', '周岁计算']
  },
  {
    slug: 'holiday-schedule', category: 'calculator', icon: 'party-popper',
    title: { en: 'Public Holiday Schedule', zh: '放假安排' },
    description: {
      en: 'China’s statutory holidays by year, with make-up work days, a full-year calendar and a countdown to the next break.',
      zh: '按年查看中国法定节假日与调休上班日，附全年日历与下一个假期的倒计时。'
    },
    keywords: ['holiday schedule', 'china public holidays', 'make-up work day', '放假安排', '法定节假日', '调休', '节假日日历', '下一个假期']
  },
  {
    slug: 'postcode-lookup', category: 'calculator', icon: 'mail',
    title: { en: 'Postcode Lookup', zh: '邮政编码查询' },
    description: {
      en: 'Find a Chinese postcode from a province, city and district, or work out which districts a postcode covers.',
      zh: '按省市区查询邮政编码，或输入邮编反查所属地区，覆盖全国区县级邮编。'
    },
    keywords: ['postcode lookup', 'zip code china', 'postal code search', '邮政编码查询', '邮编查询', '邮编反查', '区县邮编']
  },
  {
    slug: 'mobile-lookup', category: 'calculator', icon: 'phone',
    title: { en: 'Mobile Number Lookup', zh: '手机号归属地查询' },
    description: {
      en: 'Carrier and likely location of a mainland Chinese mobile number, matched against a prefix table bundled with the site.',
      zh: '查询中国大陆手机号的运营商与归属地，基于站内自带的号段库匹配，号码不上传。'
    },
    keywords: ['mobile number lookup', 'phone number location', 'phone prefix lookup', '手机号归属地', '手机号查询', '号码归属地', '运营商查询']
  },
  {
    slug: 'percentage-calculator', category: 'calculator', icon: 'percent',
    title: { en: 'Percentage Calculator', zh: '百分比计算器' },
    description: { en: 'Work out a ratio as a percentage, a percentage of a value, and percentage change.', zh: '计算占比、百分比数值与变化率，三种常用运算并列。' },
    keywords: ['percentage calculator', 'percent of', 'percentage']
  },
  {
    slug: 'roman-numeral', category: 'calculator', icon: 'landmark',
    title: { en: 'Roman Numeral Converter', zh: '罗马数字转换器' },
    description: { en: 'Convert integers to Roman numerals and back.', zh: '在整数和罗马数字之间转换。' },
    keywords: ['roman numeral converter', 'roman numbers', 'integer roman']
  },
  {
    slug: 'unit-converter', category: 'calculator', icon: 'ruler',
    title: { en: 'Unit Converter', zh: '单位转换器' },
    description: {
      en: 'Length, weight, area, volume, temperature, speed, data storage and time — eight unit families in one page.',
      zh: '长度、重量、面积、体积、温度、速度、数据存储与时间，共 8 类单位在同一页面换算。'
    },
    keywords: [
      'unit converter', 'length converter', 'weight converter', 'area converter', 'volume converter',
      'temperature converter', 'speed converter', 'data storage converter', 'time converter',
      'meters to feet', 'cm to inches', 'kg to lbs', 'celsius to fahrenheit', 'mb to gb', 'hours to minutes',
      '单位换算', '长度换算', '重量换算', '面积换算', '体积换算', '温度转换', '速度换算', '存储单位换算', '时间换算'
    ]
  },
  {
    slug: 'tax-calculator', category: 'calculator', icon: 'receipt',
    title: { en: 'Income Tax Calculator', zh: '个人所得税计算器' },
    description: {
      en: 'Chinese salary tax by the cumulative withholding method, with special deductions and a bonus comparison.',
      zh: '按累计预扣法计算工资个税，支持专项附加扣除，并对比年终奖的两种计税方式。'
    },
    keywords: ['income tax calculator', 'salary tax calculator', 'china tax', '个税计算器', '个人所得税', '工资个税', '专项附加扣除', '年终奖计税']
  },
  {
    slug: 'loan-calculator', category: 'calculator', icon: 'home',
    title: { en: 'Loan Calculator', zh: '贷款计算器' },
    description: {
      en: 'Monthly payment, total interest and a yearly schedule for equal-instalment and equal-principal loans, side by side.',
      zh: '等额本息与等额本金的月供、总利息与按年还款明细，并排对比两种方式。'
    },
    keywords: ['loan calculator', 'mortgage calculator', 'equal instalment', 'equal principal', '贷款计算器', '房贷计算器', '等额本息', '等额本金', '月供计算']
  },
  {
    slug: 'hash-generator', category: 'calculator', icon: 'hash',
    title: { en: 'Hash Generator', zh: '哈希生成器' },
    description: { en: 'Create MD5, SHA-1, SHA-256, and SHA-512 hashes locally.', zh: '本地生成 MD5、SHA-1、SHA-256 和 SHA-512 哈希。' },
    keywords: ['md5', 'sha256', 'sha512', 'hash generator']
  },
  {
    slug: 'password-strength', category: 'calculator', icon: 'shield-check',
    title: { en: 'Password Strength Checker', zh: '密码强度检测器' },
    description: { en: 'Check password strength locally without sending it away.', zh: '在本地检查密码强度，不会上传密码。' },
    keywords: ['password strength', 'password checker', 'password security']
  },
  {
    slug: 'coordinate-converter', category: 'calculator', icon: 'map-pin',
    title: { en: 'Map Coordinate Converter', zh: '地图坐标系转换' },
    description: {
      en: 'Convert between WGS84, GCJ-02 (Mars coordinates) and BD-09, with the offset distance shown for each.',
      zh: '在 WGS84、GCJ-02（火星坐标）与 BD-09 之间互转，并显示各自相对输入的偏移距离。'
    },
    keywords: ['coordinate converter', 'wgs84 to gcj02', 'gcj02 to wgs84', 'bd09 converter', '火星坐标', '坐标系转换', '经纬度转换', '百度坐标']
  },
  {
    slug: 'number-base', category: 'calculator', icon: 'arrow-right-left',
    title: { en: 'Number Base Converter', zh: '进制转换器' },
    description: { en: 'Convert numbers between binary, octal, decimal, hex, Base32/36/58/62.', zh: '在二进制、八进制、十进制、十六进制以及 32/36/58/62 进制之间转换。' },
    keywords: ['base converter', 'binary decimal hex', 'number base', 'base58', 'base62', '进制转换']
  },
  {
    slug: 'color-converter', category: 'calculator', icon: 'palette',
    title: { en: 'Color Converter', zh: '颜色转换器' },
    description: { en: 'Convert any colour between HEX, RGB, HSL, HSV, CMYK and platform constants.', zh: '在 HEX、RGB、HSL、HSV、CMYK 与各平台常量之间转换任意颜色。' },
    keywords: ['color converter', 'hex to rgb', 'rgb to hex', 'hsl converter', 'color name', '颜色转换']
  },
  {
    slug: 'm3u8-downloader', category: 'developer', icon: 'film',
    title: { en: 'M3U8 Video Downloader', zh: 'M3U8 视频在线提取' },
    description: {
      en: 'Read an HLS playlist, select a quality and segment range, then merge unencrypted video into a TS or MP4 file in your browser.',
      zh: '解析 M3U8 播放列表，选择清晰度和分片范围，在浏览器中合并未加密的视频，保存为 TS 或 MP4。'
    },
    keywords: ['HLS', 'm3u8 downloader', 'm3u8 下载器', 'm3u8转mp4', '视频提取', '分片合并', 'ts 下载']
  },
  {
    slug: 'code-beautifier', category: 'developer', icon: 'sparkles',
    title: { en: 'Code Beautifier', zh: '代码美化工具' },
    description: { en: 'Format JavaScript, CSS, HTML, JSON, and Markdown locally.', zh: '在本地格式化 JavaScript、CSS、HTML、JSON 和 Markdown。' },
    keywords: ['code beautifier', 'code formatter', 'javascript formatter', 'css formatter']
  },
  {
    slug: 'code-minifier', category: 'developer', icon: 'shrink',
    title: { en: 'Code Minifier', zh: '代码压缩工具' },
    description: { en: 'Minify JavaScript or CSS locally in your browser.', zh: '在浏览器中本地压缩 JavaScript 或 CSS。' },
    keywords: ['code minifier', 'javascript minifier', 'css minifier']
  },
  {
    slug: 'sql-formatter', category: 'developer', icon: 'database',
    title: { en: 'SQL Formatter', zh: 'SQL 格式化工具' },
    description: { en: 'Format common SQL clauses for easier reading.', zh: '格式化常见 SQL 子句，方便阅读。' },
    keywords: ['sql formatter', 'sql beautifier', 'format sql']
  },
  {
    slug: 'http-status', category: 'developer', icon: 'globe',
    title: { en: 'HTTP Status Codes', zh: 'HTTP 状态码大全' },
    description: { en: 'Browse every HTTP status code with meanings and common causes.', zh: '按分类浏览全部 HTTP 状态码，含含义与常见原因。' },
    keywords: ['http status codes', 'http status code list', '404 500 502', 'http response codes', '状态码大全']
  },
  {
    slug: 'mime-type', category: 'developer', icon: 'file-type',
    title: { en: 'MIME Type Lookup', zh: 'MIME 类型查询' },
    description: { en: 'Look up a MIME type by extension, and browse the full grouped reference.', zh: '按扩展名查询 MIME 类型，并浏览完整分类对照表。' },
    keywords: ['mime type', 'content type', 'file extension mime', 'mime types list', 'MIME 类型对照表']
  },
  {
    slug: 'ipv4-converter', category: 'developer', icon: 'ethernet-port',
    title: { en: 'IPv4 Address Converter', zh: 'IPv4 地址转换器' },
    description: { en: 'Convert an IPv4 address to decimal, binary, and hexadecimal.', zh: '将 IPv4 地址转换为十进制、二进制和十六进制。' },
    keywords: ['ipv4 converter', 'ip address converter', 'ipv4 binary']
  },
  {
    slug: 'whois-lookup', category: 'developer', icon: 'search',
    title: { en: 'WHOIS Domain Lookup', zh: 'WHOIS 域名查询' },
    description: {
      en: 'Registration and expiry dates, registrar, name servers and status codes for a domain, read over RDAP.',
      zh: '查询域名的注册与到期时间、注册商、名称服务器与状态码，数据来自 RDAP。'
    },
    keywords: ['whois lookup', 'domain lookup', 'whois查询', '域名查询', '域名注册信息', '域名到期时间', 'rdap lookup']
  },
  {
    slug: 'user-agent-parser', category: 'developer', icon: 'bot',
    title: { en: 'User-Agent and Bot Identifier', zh: 'User-Agent 与爬虫识别' },
    description: { en: 'Identify crawlers, search engine spiders and HTTP clients from a User-Agent — or the browser behind it.', zh: '从 User-Agent 识别爬虫、搜索引擎蜘蛛与 HTTP 客户端；不是爬虫时解析浏览器信息。' },
    keywords: ['user agent parser', 'bot detection', 'crawler user agent', 'googlebot', 'http client user agent', '爬虫识别', 'user agent 解析']
  },
  {
    slug: 'url-params', category: 'developer', icon: 'link',
    title: { en: 'URL Query Editor', zh: 'URL 参数编辑器' },
    description: { en: 'Edit query parameters as a table and rebuild the URL.', zh: '以表格方式编辑查询参数并重新拼装 URL。' },
    keywords: ['url params', 'query string', 'url builder']
  },
  {
    slug: 'chmod-calculator', category: 'developer', icon: 'lock',
    title: { en: 'Chmod Permission Converter', zh: 'Chmod 权限转换器' },
    description: { en: 'Explain octal Unix file permissions such as 755.', zh: '解析 755 等八进制 Unix 文件权限。' },
    keywords: ['chmod calculator', 'chmod 755', 'unix permissions']
  },
  {
    slug: 'crontab', category: 'developer', icon: 'calendar-clock',
    title: { en: 'Crontab Expression Tool', zh: 'Crontab 表达式工具' },
    description: { en: 'Explain Linux, Spring and Quartz cron expressions and show the next run times.', zh: '解析 Linux、Spring、Quartz 的 Crontab 表达式，并计算接下来的执行时间。' },
    keywords: ['crontab', 'cron expression', 'cron parser', 'cron 表达式', '执行时间计算']
  },
  {
    slug: 'gitignore-generator', category: 'developer', icon: 'git-branch',
    title: { en: '.gitignore Generator', zh: '.gitignore 生成器' },
    description: { en: 'Pick your stack from grouped dropdowns and get a merged .gitignore, then download it as a file.', zh: '从分组下拉框挑选技术栈，自动合并生成 .gitignore 并可下载文件。' },
    keywords: ['gitignore generator', 'git ignore file', 'gitignore template', 'node gitignore', 'python gitignore', 'gitignore 生成器']
  },
  {
    slug: 'env-parser', category: 'developer', icon: 'settings-2',
    title: { en: '.env Parser & Formatter', zh: '.env 解析与格式化' },
    description: { en: 'Parse, sort and convert .env files to JSON or shell exports.', zh: '解析、排序 .env 文件，并导出为 JSON 或 shell export。' },
    keywords: ['env parser', 'dotenv', 'env to json']
  },
  {
    slug: 'regex-tester', category: 'developer', icon: 'regex',
    title: { en: 'Regular Expression Tester', zh: '正则表达式测试器' },
    description: { en: 'Test a regular expression and view all matches locally.', zh: '在本地测试正则表达式并查看全部匹配结果。' },
    keywords: ['regex tester', 'regular expression', 'regexp tester']
  },
  {
    slug: 'mermaid-editor', category: 'developer', icon: 'git-branch',
    title: { en: 'Mermaid Editor', zh: 'Mermaid 编辑器' },
    description: { en: 'Write Mermaid diagrams with a live preview, then export SVG or PNG.', zh: '边写边预览 Mermaid 图表，可导出 SVG 或 PNG。' },
    keywords: ['mermaid editor', 'mermaid live editor', 'flowchart generator', 'sequence diagram online', 'mermaid 在线编辑']
  },
  {
    slug: 'token-counter', category: 'developer', icon: 'calculator',
    title: { en: 'Token Counter', zh: 'Token 在线计算' },
    description: { en: 'Estimate how many tokens a prompt costs across GPT, Claude, Gemini and Llama models.', zh: '估算一段文本在各主流模型下的 token 数量与 API 成本。' },
    keywords: ['token counter', 'count tokens', 'gpt token calculator', 'llm token estimate']
  },
  {
    slug: 'uuid-generator', category: 'developer', icon: 'fingerprint',
    title: { en: 'UUID Generator', zh: 'UUID 生成器' },
    description: { en: 'Generate locally random UUID v4 identifiers.', zh: '在本地生成随机 UUID v4 标识符。' },
    keywords: ['uuid generator', 'guid generator', 'uuid v4']
  },
  {
    slug: 'ulid-generator', category: 'developer', icon: 'ticket',
    title: { en: 'ULID Generator', zh: 'ULID 生成器' },
    description: { en: 'Generate sortable, random ULID identifiers locally.', zh: '在本地生成可排序的随机 ULID 标识符。' },
    keywords: ['ulid generator', 'sortable id', 'ulid']
  },
  {
    slug: 'mac-address-generator', category: 'developer', icon: 'network',
    title: { en: 'MAC Address Generator', zh: 'MAC 地址生成器' },
    description: { en: 'Generate a random locally administered MAC address.', zh: '生成随机的本地管理 MAC 地址。' },
    keywords: ['mac address generator', 'random mac', 'mac generator']
  },
  {
    slug: 'aes-encrypt', category: 'developer', icon: 'lock',
    title: { en: 'AES Encrypt & Decrypt', zh: 'AES 加解密' },
    description: { en: 'Encrypt and decrypt text with AES-GCM using a passphrase.', zh: '使用口令通过 AES-GCM 加解密文本。' },
    keywords: ['aes encrypt', 'aes decrypt', 'aes gcm']
  },
  {
    slug: 'bcrypt', category: 'developer', icon: 'shield-check',
    title: { en: 'bcrypt Hash & Verify', zh: 'bcrypt 哈希与校验' },
    description: { en: 'Hash a password with bcrypt and verify it afterwards.', zh: '使用 bcrypt 生成口令哈希并校验。' },
    keywords: ['bcrypt', 'password hash', 'bcrypt verify']
  },
  {
    slug: 'hmac-generator', category: 'developer', icon: 'shield',
    title: { en: 'HMAC-SHA256 Generator', zh: 'HMAC-SHA256 生成器' },
    description: { en: 'Generate an HMAC-SHA256 signature locally from a secret and message.', zh: '使用密钥和消息在本地生成 HMAC-SHA256 签名。' },
    keywords: ['hmac generator', 'hmac sha256', 'signature generator']
  },
  {
    slug: 'iso-week', category: 'developer', icon: 'calendar-days',
    title: { en: 'ISO Week Number', zh: 'ISO 周数查询' },
    description: { en: 'Find the ISO 8601 week number and weekday of any date.', zh: '查询任意日期对应的 ISO 8601 周数与星期。' },
    keywords: ['iso week', 'week number', 'week of year']
  },
  {
    slug: 'jwt-decoder', category: 'developer', icon: 'key-square',
    title: { en: 'JWT Decoder', zh: 'JWT 解析器' },
    description: { en: 'Decode JWT headers and payloads locally without verification.', zh: '仅在本地解析 JWT 的头部与载荷，不验证签名。' },
    keywords: ['jwt decode', 'jwt parser', 'json web token']
  },
  {
    slug: 'timestamp', category: 'developer', icon: 'clock',
    title: { en: 'Unix Timestamp Converter', zh: 'Unix 时间戳转换' },
    description: { en: 'Convert between Unix timestamps and dates with time zone support and batch conversion.', zh: '在 Unix 时间戳与日期时间之间双向转换，支持时区选择与批量转换。' },
    keywords: ['timestamp converter', 'unix time', 'epoch converter', 'timestamp to date', '时间戳转换']
  },
  {
    slug: 'qr-generator', category: 'image', icon: 'qr-code',
    title: { en: 'QR Code Generator', zh: '二维码生成器' },
    description: { en: 'Generate a QR code with custom size, error correction level and colours.', zh: '在本地生成二维码，可自定义尺寸、容错级别与前后景色。' },
    keywords: ['qr code generator', 'qrcode generator', 'text to qr']
  },
  {
    slug: 'qr-decoder', category: 'image', icon: 'scan-line',
    title: { en: 'QR Code Decoder', zh: '二维码解码器' },
    description: { en: 'Decode a QR code image locally by dropping it in.', zh: '拖入二维码图片即可在本地解码。' },
    keywords: ['qr code decoder', 'qrcode decoder', 'decode qr image']
  },
  {
    slug: 'barcode-generator', category: 'image', icon: 'barcode',
    title: { en: 'Barcode Generator', zh: '条码生成器' },
    description: { en: 'Generate Code128, EAN and UPC barcodes as SVG.', zh: '生成 Code128、EAN、UPC 条码并导出 SVG。' },
    keywords: ['barcode generator', 'code128', 'ean barcode']
  },
  {
    slug: 'image-converter', category: 'image', icon: 'refresh-cw',
    title: { en: 'Image Format Converter', zh: '图片格式转换' },
    description: { en: 'Convert images between PNG, JPEG and WebP locally.', zh: '在本地把图片在 PNG、JPEG、WebP 之间互转。' },
    keywords: ['image converter', 'png to jpg', 'webp converter']
  },
  {
    slug: 'image-to-base64', category: 'image', icon: 'image',
    title: { en: 'Image to Base64 Converter', zh: '图片转 Base64 工具' },
    description: { en: 'Convert an image into a Base64 data URI or a raw Base64 string.', zh: '把图片转换为 Base64 Data URI 或纯 Base64 字符串。' },
    keywords: ['image to base64', 'base64 image', 'image converter']
  },
  {
    slug: 'svg-to-datauri', category: 'image', icon: 'image',
    title: { en: 'SVG to Data URI', zh: 'SVG 转 Data URI' },
    description: { en: 'Turn inline SVG into a CSS-ready data URI.', zh: '把 SVG 转换为可直接嵌入 CSS 的 Data URI。' },
    keywords: ['svg to data uri', 'svg background', 'inline svg']
  },
  {
    slug: 'svg-converter', category: 'image', icon: 'image-down',
    title: { en: 'SVG to PNG, JPG and ICO Converter', zh: 'SVG 转 PNG / JPG / ICO' },
    description: {
      en: 'Rasterise an SVG into PNG, JPG, or one ICO that packs several sizes — all in the browser.',
      zh: '把 SVG 转成 PNG、JPG，或打包多尺寸的 ICO 图标，全程在浏览器本地完成。'
    },
    keywords: ['svg to png', 'svg to jpg', 'svg to ico', 'svg converter', 'svg 转 png', 'svg 转 jpg', 'svg 转 ico', 'svg 转图片']
  },
  {
    slug: 'image-compressor', category: 'image', icon: 'minimize-2',
    title: { en: 'Image Compressor', zh: '图片压缩工具' },
    description: { en: 'Shrink JPG, PNG and WebP images by quality and size, all in the browser.', zh: '在浏览器中按质量与尺寸压缩 JPG、PNG、WebP 图片。' },
    keywords: ['image compressor', 'compress jpg', 'reduce image size']
  },
  {
    slug: 'image-cropper', category: 'image', icon: 'crop',
    title: { en: 'Image Cropper', zh: '图片裁剪工具' },
    description: { en: 'Crop any image by dragging a selection, with ratio presets and pixel-exact fields.', zh: '拖动选区裁剪图片，支持比例预设与精确像素输入。' },
    keywords: ['image cropper', 'crop image', 'crop photo online']
  },
  {
    slug: 'image-slicer', category: 'image', icon: 'layout-grid',
    title: { en: 'Image Slicer', zh: '九宫格切图' },
    description: { en: 'Split an image into an even grid of tiles for grid posts and banners.', zh: '把一张图片等分成九宫格或任意行列，用于拼图发帖与长条切图。' },
    keywords: ['image slicer', 'grid post', 'instagram grid', '九宫格切图']
  },
  {
    slug: 'image-inspector', category: 'image', icon: 'info',
    title: { en: 'Image Metadata Viewer', zh: '图片信息查看' },
    description: { en: 'Read EXIF, PNG text chunks and AI generation parameters without uploading.', zh: '读取图片的 EXIF、PNG 文本块与 AI 生成参数，全部在本地解析。' },
    keywords: ['exif viewer', 'image metadata', 'sd prompt extractor', 'png text chunks']
  },
  {
    slug: 'image-watermark', category: 'image', icon: 'droplet',
    title: { en: 'Image Watermark', zh: '图片加水印' },
    description: { en: 'Add a text or image watermark with position, opacity and rotation.', zh: '为图片添加文字或图片水印，可设置位置、透明度与旋转。' },
    keywords: ['watermark image', 'add watermark', 'text watermark']
  },
  {
    slug: 'watermark-remover', category: 'image', icon: 'eraser',
    title: { en: 'Watermark Remover', zh: '图片去水印' },
    description: { en: 'Brush over a watermark and fill it in from the surrounding pixels, entirely in the browser.', zh: '涂抹水印区域，用周围像素自动填补修复，全程在浏览器本地完成。' },
    keywords: ['remove watermark', 'watermark remover', 'inpaint online', '去水印', '图片去水印']
  },
  {
    slug: 'app-icon', category: 'image', icon: 'smartphone',
    title: { en: 'App Icon Generator', zh: 'App Icon 制作' },
    description: { en: 'Generate the full iOS, Android and PWA icon set plus a manifest from one image.', zh: '从一张图片生成 iOS、Android、PWA 全套图标与 manifest 文件。' },
    keywords: ['app icon generator', 'ios icon', 'android mipmap', 'pwa icons']
  },
  {
    slug: 'favicon-generator', category: 'image', icon: 'star',
    title: { en: 'Favicon Generator', zh: 'Favicon 在线制作' },
    description: { en: 'Generate favicon.ico, a PNG size set and the HTML tags from one image.', zh: '从一张图片生成 favicon.ico、多尺寸 PNG 与 HTML 标签。' },
    keywords: ['favicon generator', 'ico generator', 'site icon']
  },
  {
    slug: 'id-photo', category: 'image', icon: 'id-card',
    title: { en: 'ID Photo Maker', zh: '证件照制作' },
    description: { en: 'Crop a photo to official ID sizes, swap the backdrop and cap the file size for exam portals.', zh: '按一寸、二寸等官方规格裁剪证件照，可换底色并把文件压到报名系统要求的大小。' },
    keywords: ['id photo maker', 'passport photo', '证件照制作', '一寸照片', 'exam photo upload']
  },
  {
    slug: 'signature', category: 'image', icon: 'signature',
    title: { en: 'Signature Maker', zh: '电子签名' },
    description: { en: 'Draw a signature and export it as a trimmed PNG with a transparent background.', zh: '手写签名并导出为裁去空白、背景透明的 PNG 图片。' },
    keywords: ['signature maker', 'electronic signature', 'sign online', 'transparent signature png']
  },
  {
    slug: 'text-to-image', category: 'image', icon: 'type',
    title: { en: 'Text to Image', zh: '字图生成器' },
    description: {
      en: 'Render text into a PNG, JPEG or WebP image with seven CJK webfonts, gradients, outlines and preset canvas sizes.',
      zh: '把文字渲染成 PNG / JPEG / WebP 图片，可选 7 种在线中文字体、渐变背景、空心描边与画布尺寸预设。'
    },
    keywords: ['text to image', 'font to image', 'font2image', '字图', '文字转图片', '文字生成图片', '字体图片']
  },
  {
    slug: 'gif-maker', category: 'image', icon: 'film',
    title: { en: 'GIF Maker', zh: 'GIF 制作' },
    description: {
      en: 'Turn several images into an animated GIF with per-frame timing, canvas size, fit mode and palette control.',
      zh: '把多张图片合成动图 GIF，可控制每帧时长、画布尺寸、适应方式与调色板。'
    },
    keywords: ['gif maker', 'images to gif', 'animated gif', 'gif 制作', '图片转 gif', '动图制作', 'gif 合成']
  },
  {
    slug: 'cutout', category: 'image', icon: 'scissors',
    title: { en: 'Portrait Cutout', zh: '一键抠图' },
    description: {
      en: 'Remove the background from a portrait photo in the browser, with adjustable edge threshold, feather and background colour.',
      zh: '在浏览器里一键抠出人像并去掉背景，可调边缘阈值、羽化与背景色。'
    },
    keywords: ['background remover', 'portrait cutout', 'remove background', '一键抠图', '人像抠图', '去背景', '透明背景']
  },
  {
    slug: 'pdf-merge', category: 'pdf', icon: 'combine',
    title: { en: 'Merge PDF', zh: '合并 PDF' },
    description: {
      en: 'Combine several PDF files into one, in the order you arrange them, entirely in the browser.',
      zh: '把多个 PDF 按你排定的顺序合并成一个文件，全程在浏览器内完成。'
    },
    keywords: ['merge pdf', 'combine pdf', 'join pdf', 'pdf 合并', '合并 pdf', 'pdf 拼接']
  },
  {
    slug: 'pdf-split', category: 'pdf', icon: 'scissors',
    title: { en: 'Split PDF', zh: '拆分 PDF' },
    description: {
      en: 'Split a PDF by page ranges, every N pages, or one file per page — and extract just the pages you need.',
      zh: '按页码范围、每 N 页或每页一个文件拆分 PDF，也可以只提取需要的页面。'
    },
    keywords: ['split pdf', 'extract pdf pages', 'pdf splitter', 'pdf 拆分', '拆分 pdf', '提取页面', 'pdf 分页']
  },
  {
    slug: 'pdf-organize', category: 'pdf', icon: 'layout-grid',
    title: { en: 'Organize PDF Pages', zh: '整理 PDF 页面' },
    description: {
      en: 'Reorder, rotate, duplicate or delete pages with a visual page grid, then save the result.',
      zh: '用可视化缩略图网格重新排序、旋转、复制或删除页面，再保存为新文件。'
    },
    keywords: ['organize pdf', 'reorder pdf pages', 'delete pdf pages', 'rotate pdf', 'pdf 整理', 'pdf 页面排序', '删除页面', '旋转页面']
  },
  {
    slug: 'pdf-page-number', category: 'pdf', icon: 'file-digit',
    title: { en: 'Add Page Numbers to PDF', zh: 'PDF 添加页码' },
    description: {
      en: 'Stamp page numbers in nine positions with a choice of formats, starting number, size and margin.',
      zh: '在九个位置之一插入页码，可选编号格式、起始页码、字号与边距。'
    },
    keywords: ['add page numbers to pdf', 'pdf page number', 'number pdf pages', 'pdf 页码', '添加页码', 'pdf 编号']
  },
  {
    slug: 'pdf-watermark', category: 'pdf', icon: 'stamp',
    title: { en: 'Add Watermark to PDF', zh: 'PDF 添加水印' },
    description: {
      en: 'Stamp a text or image watermark with adjustable opacity, rotation, size, colour and tiling.',
      zh: '给 PDF 加文字或图片水印，可调透明度、旋转角度、字号、颜色与平铺方式。'
    },
    keywords: ['pdf watermark', 'add watermark to pdf', 'stamp pdf', 'pdf 水印', '添加水印', 'pdf 盖章']
  },
  {
    slug: 'pdf-from-images', category: 'pdf', icon: 'image-plus',
    title: { en: 'Images to PDF', zh: '图片转 PDF' },
    description: {
      en: 'Turn JPG and PNG images into one PDF, with page size, orientation, margin and fit controls.',
      zh: '把 JPG、PNG 图片合成一个 PDF，可设置纸张尺寸、方向、边距与适应方式。'
    },
    keywords: ['jpg to pdf', 'images to pdf', 'png to pdf', '图片转 pdf', '图片合并 pdf', 'jpg 转 pdf']
  },
  {
    slug: 'pdf-to-images', category: 'pdf', icon: 'image-down',
    title: { en: 'PDF to Images', zh: 'PDF 转图片' },
    description: {
      en: 'Render every PDF page to PNG or JPEG at a chosen resolution and download them one by one.',
      zh: '把 PDF 每一页渲染成 PNG 或 JPEG，可指定分辨率并逐张下载。'
    },
    keywords: ['pdf to jpg', 'pdf to png', 'pdf to image', 'pdf 转图片', 'pdf 转 jpg', 'pdf 转 png', 'pdf 截图']
  },
  {
    slug: 'pdf-extract-text', category: 'pdf', icon: 'text-cursor-input',
    title: { en: 'Extract PDF Text', zh: '提取 PDF 文字' },
    description: {
      en: 'Pull the text layer out of a PDF as plain text or Markdown, page by page, in the browser.',
      zh: '按页抽取 PDF 的文字层，输出纯文本或 Markdown。文字层缺失的扫描件抽不出内容。'
    },
    keywords: ['extract pdf text', 'pdf to text', 'pdf to markdown', 'pdf 提取文字', 'pdf 转文本', 'pdf 转 markdown', '复制 pdf 文字']
  },
  {
    slug: 'pdf-info', category: 'pdf', icon: 'file-search',
    title: { en: 'PDF Inspector', zh: 'PDF 信息查看' },
    description: {
      en: 'Inspect a PDF: page count, per-page sizes and orientation, metadata, and whether it is encrypted.',
      zh: '查看 PDF 的页数、每页尺寸与方向、元数据，以及文件是否加密。'
    },
    keywords: ['pdf info', 'pdf metadata', 'pdf page size', 'pdf 信息', 'pdf 元数据', 'pdf 页数', 'pdf 尺寸']
  },
];

export const getTool = (slug: string) => tools.find((tool) => tool.slug === slug);
