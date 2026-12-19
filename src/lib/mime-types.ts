/**
 * MIME type reference.
 *
 * Official types follow the IANA registry. A handful of widely used but
 * unofficial types (source code, for example) are included because they show up
 * in real tooling; their notes say so explicitly.
 *
 * Each extension appears exactly once so a lookup is never ambiguous — where a
 * type has competing registrations the IANA one wins (`application/vnd.rar`
 * over `application/x-rar-compressed`, `image/vnd.microsoft.icon` over
 * `image/x-icon`).
 */

export type MimeLocale = 'en' | 'zh';
export type MimeCategory = 'text' | 'image' | 'audio' | 'video' | 'font' | 'application' | 'model';

export interface Bi {
  en: string;
  zh: string;
}

export interface MimeEntry {
  type: string;
  extensions: string[];
  category: MimeCategory;
  note?: Bi;
  /** Set when the type is not in the IANA registry. */
  unofficial?: boolean;
}

export interface MimeGroup {
  category: MimeCategory;
  title: Bi;
  description: Bi;
}

export const mimeGroups: MimeGroup[] = [
  { category: 'text', title: { en: 'Text', zh: '文本' }, description: { en: 'Human readable documents and markup.', zh: '可直接阅读的文档与标记语言。' } },
  { category: 'application', title: { en: 'Application & data', zh: '应用与数据' }, description: { en: 'Structured data, documents, archives and executables.', zh: '结构化数据、文档、压缩包与可执行文件。' } },
  { category: 'image', title: { en: 'Image', zh: '图片' }, description: { en: 'Raster and vector image formats.', zh: '位图与矢量图格式。' } },
  { category: 'audio', title: { en: 'Audio', zh: '音频' }, description: { en: 'Sound formats.', zh: '声音格式。' } },
  { category: 'video', title: { en: 'Video', zh: '视频' }, description: { en: 'Moving picture formats.', zh: '影像格式。' } },
  { category: 'font', title: { en: 'Font', zh: '字体' }, description: { en: 'Web and desktop font containers.', zh: '网页与桌面字体文件。' } },
  { category: 'model', title: { en: '3D model', zh: '三维模型' }, description: { en: '3D interchange formats.', zh: '三维模型交换格式。' } }
];

const text: MimeEntry[] = [
  { type: 'text/plain', extensions: ['txt', 'text', 'log', 'ini', 'cfg', 'conf', 'env'], category: 'text', note: { en: 'Unformatted text', zh: '纯文本' } },
  { type: 'text/html', extensions: ['html', 'htm'], category: 'text', note: { en: 'Web page markup', zh: '网页标记' } },
  { type: 'text/css', extensions: ['css'], category: 'text', note: { en: 'Style sheets', zh: '样式表' } },
  { type: 'text/javascript', extensions: ['js', 'mjs', 'cjs'], category: 'text', note: { en: 'ECMAScript modules and scripts', zh: 'ECMAScript 模块与脚本' } },
  { type: 'text/markdown', extensions: ['md', 'markdown'], category: 'text', note: { en: 'Markdown documents', zh: 'Markdown 文档' } },
  { type: 'text/csv', extensions: ['csv'], category: 'text', note: { en: 'Comma separated values', zh: '逗号分隔值' } },
  { type: 'text/tab-separated-values', extensions: ['tsv'], category: 'text' },
  { type: 'text/calendar', extensions: ['ics', 'ifb'], category: 'text', note: { en: 'Calendar events', zh: '日历事件' } },
  { type: 'text/vcard', extensions: ['vcf', 'vcard'], category: 'text', note: { en: 'Contact cards', zh: '联系人名片' } },
  { type: 'text/vtt', extensions: ['vtt'], category: 'text', note: { en: 'Web video subtitles', zh: '网页视频字幕' } },
  { type: 'text/x-python', extensions: ['py', 'pyw'], category: 'text', note: { en: 'Python source, not registered with IANA', zh: 'Python 源码，未在 IANA 注册' }, unofficial: true },
  { type: 'text/x-java-source', extensions: ['java'], category: 'text', note: { en: 'Java source, not registered with IANA', zh: 'Java 源码，未在 IANA 注册' }, unofficial: true },
  { type: 'text/x-c', extensions: ['c', 'h'], category: 'text', note: { en: 'C source, not registered with IANA', zh: 'C 源码，未在 IANA 注册' }, unofficial: true },
  { type: 'text/x-c++', extensions: ['cpp', 'cc', 'cxx', 'hpp'], category: 'text', note: { en: 'C++ source, not registered with IANA', zh: 'C++ 源码，未在 IANA 注册' }, unofficial: true },
  { type: 'text/x-ruby', extensions: ['rb'], category: 'text', unofficial: true },
  { type: 'text/x-go', extensions: ['go'], category: 'text', unofficial: true },
  { type: 'text/x-rust', extensions: ['rs'], category: 'text', unofficial: true },
  { type: 'text/x-shellscript', extensions: ['sh', 'bash', 'zsh'], category: 'text', note: { en: 'Shell scripts', zh: 'Shell 脚本' } },
  { type: 'text/x-diff', extensions: ['diff', 'patch'], category: 'text' },
  { type: 'text/x-sql', extensions: ['sql'], category: 'text', note: { en: 'SQL statements', zh: 'SQL 语句' } },
  { type: 'application/typescript', extensions: ['ts'], category: 'application', note: { en: 'TypeScript source', zh: 'TypeScript 源码' } },
  { type: 'text/x-scss', extensions: ['scss'], category: 'text', unofficial: true },
  { type: 'text/x-less', extensions: ['less'], category: 'text', unofficial: true },
  { type: 'text/x-perl', extensions: ['pl', 'pm'], category: 'text', unofficial: true },
  { type: 'text/x-lua', extensions: ['lua'], category: 'text', unofficial: true },
  { type: 'text/x-r', extensions: ['r'], category: 'text', unofficial: true },
  { type: 'text/x-scala', extensions: ['scala'], category: 'text', unofficial: true },
  { type: 'text/x-kotlin', extensions: ['kt', 'kts'], category: 'text', unofficial: true },
  { type: 'text/x-swift', extensions: ['swift'], category: 'text', unofficial: true },
  { type: 'text/x-dart', extensions: ['dart'], category: 'text', unofficial: true },
  { type: 'text/x-vue', extensions: ['vue'], category: 'text', unofficial: true, note: { en: 'Vue single file component', zh: 'Vue 单文件组件' } },
  { type: 'text/jsx', extensions: ['jsx'], category: 'text', unofficial: true, note: { en: 'React component with JSX', zh: '含 JSX 的 React 组件' } },
  { type: 'text/tsx', extensions: ['tsx'], category: 'text', unofficial: true },
  { type: 'text/x-org', extensions: ['org'], category: 'text', unofficial: true },
];

const application: MimeEntry[] = [
  { type: 'application/json', extensions: ['json'], category: 'application', note: { en: 'JSON data', zh: 'JSON 数据' } },
  { type: 'application/ld+json', extensions: ['jsonld'], category: 'application', note: { en: 'JSON-LD linked data', zh: 'JSON-LD 关联数据' } },
  { type: 'application/x-ndjson', extensions: ['ndjson', 'jsonl'], category: 'application', note: { en: 'Newline delimited JSON', zh: '按行分隔的 JSON' } },
  { type: 'application/xml', extensions: ['xml', 'xsl', 'xslt', 'xsd', 'rss', 'atom'], category: 'application', note: { en: 'XML documents', zh: 'XML 文档' } },
  { type: 'application/xhtml+xml', extensions: ['xhtml'], category: 'application' },
  { type: 'application/yaml', extensions: ['yaml', 'yml'], category: 'application', note: { en: 'YAML data', zh: 'YAML 数据' } },
  { type: 'application/toml', extensions: ['toml'], category: 'application', note: { en: 'TOML configuration', zh: 'TOML 配置' } },
  { type: 'application/graphql', extensions: ['graphql', 'gql'], category: 'application' },
  { type: 'application/pdf', extensions: ['pdf'], category: 'application', note: { en: 'Portable Document Format', zh: '便携式文档格式' } },
  { type: 'application/rtf', extensions: ['rtf'], category: 'application' },
  { type: 'application/postscript', extensions: ['ps', 'eps'], category: 'application' },
  { type: 'application/wasm', extensions: ['wasm'], category: 'application', note: { en: 'WebAssembly binary', zh: 'WebAssembly 二进制' } },
  { type: 'application/sql', extensions: [], category: 'application', note: { en: 'Registered for SQL, though text/x-sql is more common', zh: '官方注册类型，但 text/x-sql 更常见' } },
  { type: 'application/zip', extensions: ['zip'], category: 'application', note: { en: 'ZIP archive', zh: 'ZIP 压缩包' } },
  { type: 'application/gzip', extensions: ['gz', 'tgz'], category: 'application' },
  { type: 'application/x-tar', extensions: ['tar'], category: 'application', unofficial: true },
  { type: 'application/x-7z-compressed', extensions: ['7z'], category: 'application', unofficial: true },
  { type: 'application/vnd.rar', extensions: ['rar'], category: 'application', note: { en: 'Official RAR type', zh: 'RAR 官方类型' } },
  { type: 'application/x-bzip2', extensions: ['bz2'], category: 'application', unofficial: true },
  { type: 'application/x-xz', extensions: ['xz'], category: 'application', unofficial: true },
  { type: 'application/zstd', extensions: ['zst'], category: 'application' },
  { type: 'application/epub+zip', extensions: ['epub'], category: 'application' },
  { type: 'application/msword', extensions: ['doc', 'dot'], category: 'application' },
  { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', extensions: ['docx'], category: 'application', note: { en: 'Word document since Office 2007', zh: 'Office 2007 之后的 Word 文档' } },
  { type: 'application/vnd.ms-excel', extensions: ['xls', 'xlt'], category: 'application' },
  { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extensions: ['xlsx'], category: 'application', note: { en: 'Excel workbook since Office 2007', zh: 'Office 2007 之后的 Excel 工作簿' } },
  { type: 'application/vnd.ms-powerpoint', extensions: ['ppt', 'pot'], category: 'application' },
  { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', extensions: ['pptx'], category: 'application' },
  { type: 'application/vnd.oasis.opendocument.text', extensions: ['odt'], category: 'application' },
  { type: 'application/vnd.oasis.opendocument.spreadsheet', extensions: ['ods'], category: 'application' },
  { type: 'application/vnd.oasis.opendocument.presentation', extensions: ['odp'], category: 'application' },
  { type: 'application/x-httpd-php', extensions: ['php', 'phtml'], category: 'application', unofficial: true, note: { en: 'Widely used for PHP scripts', zh: 'PHP 脚本的通行类型' } },
  { type: 'application/java-archive', extensions: ['jar'], category: 'application' },
  { type: 'application/x-msdownload', extensions: ['exe', 'dll', 'msi'], category: 'application', unofficial: true },
  { type: 'application/x-apple-diskimage', extensions: ['dmg'], category: 'application', unofficial: true },
  { type: 'application/vnd.android.package-archive', extensions: ['apk'], category: 'application' },
  { type: 'application/x-deb', extensions: ['deb'], category: 'application', unofficial: true },
  { type: 'application/x-rpm', extensions: ['rpm'], category: 'application', unofficial: true },
  { type: 'application/x-sqlite3', extensions: ['sqlite', 'sqlite3', 'db'], category: 'application', unofficial: true },
  { type: 'application/vnd.ms-access', extensions: ['mdb', 'accdb'], category: 'application' },
  { type: 'application/vnd.google-earth.kml+xml', extensions: ['kml'], category: 'application' },
  { type: 'application/vnd.google-earth.kmz', extensions: ['kmz'], category: 'application' },
  { type: 'application/gpx+xml', extensions: ['gpx'], category: 'application' },
  { type: 'application/vnd.apple.mpegurl', extensions: ['m3u8'], category: 'application', note: { en: 'HLS streaming playlist', zh: 'HLS 流媒体播放列表' } },
  { type: 'application/vnd.adobe.illustrator', extensions: ['ai'], category: 'application' },
  { type: 'application/vnd.adobe.photoshop', extensions: ['psd'], category: 'application' },
  { type: 'application/x-subrip', extensions: ['srt'], category: 'application', unofficial: true },
  { type: 'application/vnd.ms-fontobject', extensions: ['eot'], category: 'application', note: { en: 'Legacy embedded OpenType for IE', zh: 'IE 时代的嵌入式 OpenType 字体' } },
  { type: 'application/octet-stream', extensions: ['bin'], category: 'application', note: { en: 'Fallback for unknown binary data', zh: '未知二进制数据的兜底类型' } },
  { type: 'application/x-www-form-urlencoded', extensions: [], category: 'application', note: { en: 'HTML form submission body', zh: 'HTML 表单提交体' } },
  { type: 'application/vnd.api+json', extensions: [], category: 'application', note: { en: 'JSON:API payload', zh: 'JSON:API 载荷' } },
  { type: 'application/x-pkcs12', extensions: ['p12', 'pfx'], category: 'application' },
  { type: 'application/x-pem-file', extensions: ['pem', 'crt', 'cer'], category: 'application', unofficial: true, note: { en: 'Certificates and public keys; .key belongs to Keynote', zh: '证书与公钥；.key 扩展名归 Keynote' } },
  { type: 'application/vnd.apple.keynote', extensions: ['key'], category: 'application' },
  { type: 'application/vnd.apple.numbers', extensions: ['numbers'], category: 'application' },
  { type: 'application/vnd.apple.pages', extensions: ['pages'], category: 'application' },
  { type: 'application/vnd.visio', extensions: ['vsd', 'vsdx'], category: 'application' },
  { type: 'application/x-ms-shortcut', extensions: ['lnk'], category: 'application', unofficial: true },
  { type: 'application/x-iso9660-image', extensions: ['iso', 'img'], category: 'application', unofficial: true },
  { type: 'application/x-shockwave-flash', extensions: ['swf'], category: 'application', unofficial: true },
  { type: 'application/x-latex', extensions: ['tex', 'latex'], category: 'application', unofficial: true },
  { type: 'application/x-bibtex', extensions: ['bib'], category: 'application', unofficial: true },
  { type: 'application/x-blender', extensions: ['blend'], category: 'application', unofficial: true },
];

const image: MimeEntry[] = [
  { type: 'image/jpeg', extensions: ['jpg', 'jpeg', 'jpe'], category: 'image', note: { en: 'Lossy photo format', zh: '有损照片格式' } },
  { type: 'image/png', extensions: ['png'], category: 'image', note: { en: 'Lossless with alpha', zh: '支持透明通道的无损格式' } },
  { type: 'image/gif', extensions: ['gif'], category: 'image' },
  { type: 'image/webp', extensions: ['webp'], category: 'image' },
  { type: 'image/avif', extensions: ['avif'], category: 'image', note: { en: 'AV1 based image format', zh: '基于 AV1 的图像格式' } },
  { type: 'image/jxl', extensions: ['jxl'], category: 'image', note: { en: 'JPEG XL', zh: 'JPEG XL' } },
  { type: 'image/svg+xml', extensions: ['svg', 'svgz'], category: 'image', note: { en: 'Vector graphics in XML', zh: 'XML 矢量图形' } },
  { type: 'image/vnd.microsoft.icon', extensions: ['ico'], category: 'image', note: { en: 'Favicon container', zh: '网站图标容器' } },
  { type: 'image/bmp', extensions: ['bmp'], category: 'image' },
  { type: 'image/tiff', extensions: ['tif', 'tiff'], category: 'image' },
  { type: 'image/heic', extensions: ['heic'], category: 'image', note: { en: 'Apple HEIF photo', zh: 'Apple 的 HEIF 照片' } },
  { type: 'image/heif', extensions: ['heif'], category: 'image' },
  { type: 'image/apng', extensions: ['apng'], category: 'image' },
  { type: 'image/vnd.dwg', extensions: ['dwg'], category: 'image' },
  { type: 'image/x-xcf', extensions: ['xcf'], category: 'image', unofficial: true, note: { en: 'GIMP project file', zh: 'GIMP 工程文件' } },
  { type: 'image/x-canon-cr2', extensions: ['cr2'], category: 'image', unofficial: true, note: { en: 'Canon RAW photo', zh: '佳能 RAW 照片' } }
];

const audio: MimeEntry[] = [
  { type: 'audio/mpeg', extensions: ['mp3', 'mpga'], category: 'audio', note: { en: 'MPEG audio, usually MP3', zh: 'MPEG 音频，通常指 MP3' } },
  { type: 'audio/wav', extensions: ['wav'], category: 'audio' },
  { type: 'audio/ogg', extensions: ['ogg', 'oga'], category: 'audio' },
  { type: 'audio/opus', extensions: ['opus'], category: 'audio' },
  { type: 'audio/aac', extensions: ['aac'], category: 'audio' },
  { type: 'audio/flac', extensions: ['flac'], category: 'audio', note: { en: 'Lossless compression', zh: '无损压缩' } },
  { type: 'audio/webm', extensions: ['weba'], category: 'audio' },
  { type: 'audio/mp4', extensions: ['m4a'], category: 'audio' },
  { type: 'audio/midi', extensions: ['mid', 'midi'], category: 'audio' },
  { type: 'audio/aiff', extensions: ['aif', 'aiff'], category: 'audio' },
  { type: 'audio/x-ms-wma', extensions: ['wma'], category: 'audio', unofficial: true },
  { type: 'audio/amr', extensions: ['amr'], category: 'audio' }
];

const video: MimeEntry[] = [
  { type: 'video/mp4', extensions: ['mp4', 'm4v'], category: 'video', note: { en: 'Most widely supported container', zh: '兼容性最好的容器' } },
  { type: 'video/webm', extensions: ['webm'], category: 'video' },
  { type: 'video/ogg', extensions: ['ogv'], category: 'video' },
  { type: 'video/quicktime', extensions: ['mov', 'qt'], category: 'video' },
  { type: 'video/x-msvideo', extensions: ['avi'], category: 'video', unofficial: true },
  { type: 'video/x-matroska', extensions: ['mkv'], category: 'video', unofficial: true },
  { type: 'video/mpeg', extensions: ['mpg', 'mpeg', 'mpe'], category: 'video' },
  { type: 'video/mp2t', extensions: ['m2ts', 'mts'], category: 'video', note: { en: 'MPEG transport stream; .ts is claimed by TypeScript below', zh: 'MPEG 传输流；.ts 扩展名归下方的 TypeScript' } },
  { type: 'video/3gpp', extensions: ['3gp'], category: 'video' },
  { type: 'video/x-flv', extensions: ['flv'], category: 'video', unofficial: true },
  { type: 'video/x-ms-wmv', extensions: ['wmv'], category: 'video', unofficial: true }
];

const font: MimeEntry[] = [
  { type: 'font/woff', extensions: ['woff'], category: 'font' },
  { type: 'font/woff2', extensions: ['woff2'], category: 'font', note: { en: 'Best compression, use on the web', zh: '压缩率最好，网页首选' } },
  { type: 'font/ttf', extensions: ['ttf'], category: 'font' },
  { type: 'font/otf', extensions: ['otf'], category: 'font' },
  { type: 'font/collection', extensions: ['ttc'], category: 'font' }
];

const model: MimeEntry[] = [
  { type: 'model/gltf+json', extensions: ['gltf'], category: 'model', note: { en: 'glTF in JSON form', zh: 'JSON 形式的 glTF' } },
  { type: 'model/gltf-binary', extensions: ['glb'], category: 'model', note: { en: 'glTF as a single binary', zh: '单文件二进制的 glTF' } },
  { type: 'model/obj', extensions: ['obj'], category: 'model' },
  { type: 'model/stl', extensions: ['stl'], category: 'model', note: { en: 'Common for 3D printing', zh: '3D 打印常用' } },
  { type: 'model/vnd.usdz+zip', extensions: ['usdz'], category: 'model' }
];

export const mimeTypes: MimeEntry[] = [...text, ...application, ...image, ...audio, ...video, ...font, ...model];

/** Rows of one category, in the order they were declared. */
export const mimeEntriesOf = (category: MimeCategory): MimeEntry[] =>
  mimeTypes.filter((entry) => entry.category === category);

const extensionIndex = new Map<string, MimeEntry>();
for (const entry of mimeTypes) {
  for (const extension of entry.extensions) extensionIndex.set(extension, entry);
}

/** Looks one extension up, ignoring a leading dot and any case. */
export const findMime = (extension: string): MimeEntry | undefined => {
  const key = extension.trim().toLowerCase().replace(/^\./, '');
  if (key === '') return undefined;
  return extensionIndex.get(key);
};

/** Everything whose type or extensions match the term, for the table filter. */
export const searchMime = (term: string): MimeEntry[] => {
  const needle = term.trim().toLowerCase().replace(/^\./, '');
  if (needle === '') return mimeTypes;
  return mimeTypes.filter(
    (entry) =>
      entry.type.includes(needle) ||
      entry.extensions.some((extension) => extension.includes(needle)) ||
      (entry.note?.en.toLowerCase().includes(needle) ?? false) ||
      (entry.note?.zh.includes(needle) ?? false)
  );
};

export const mimeCount = mimeTypes.length;
