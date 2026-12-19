import {
  MAX_INPUT_BYTES,
  OTF_MAX_BYTES,
  OTF_MAX_GLYPHS,
  detectFontFormat,
  planConversion,
  readGlyphCount,
  sfntFlavorOf,
  type ConversionKind,
  type FontFormat,
  type SfntFlavor
} from './font-converter';

/**
 * 浏览器端的转换执行层。
 *
 * 依赖全部按需动态导入：只有真正点「开始转换」时才会下载对应的库。
 * - WOFF / 解包 / EOT / OTF→TTF：fonteditor-core（MIT）
 * - TTF→OTF（glyf→CFF）：opentype.js（MIT）
 * - WOFF deflate：fflate（MIT）
 * - WOFF2：fonteditor-core 自带的 Google woff2 WASM（public/font-converter/woff2.wasm）
 */

export type ConversionStage = 'load' | 'unpack' | 'outline' | 'encode';

export type ConversionWarning = 'same-format' | 'outline-conversion' | 'eot-legacy' | 'woff2-reencoded';

export interface ConvertOptions {
  target: FontFormat;
  onStage?: (stage: ConversionStage) => void;
}

export interface ConvertResult {
  bytes: Uint8Array;
  format: FontFormat;
  kind: ConversionKind;
  warnings: ConversionWarning[];
}

export type ConversionErrorCode =
  | 'empty-file'
  | 'unsupported-format'
  | 'file-too-large'
  | 'eot-compressed'
  | 'not-sfnt'
  | 'otf-too-large'
  | 'otf-cmap-empty'
  | 'otf-write-failed'
  | 'woff2-unavailable'
  | 'font-parse-failed'
  | 'output-empty';

export class FontConversionError extends Error {
  readonly code: ConversionErrorCode;
  readonly meta: Record<string, string | number>;

  constructor(code: ConversionErrorCode, message: string, meta: Record<string, string | number> = {}) {
    super(message);
    this.name = 'FontConversionError';
    this.code = code;
    this.meta = meta;
  }
}

const WOFF2_WASM_URL = '/font-converter/woff2.wasm';

type FontEditorNamespace = typeof import('fonteditor-core');
type FontEditorModule = FontEditorNamespace['default'];
type OpenTypeModule = typeof import('opentype.js');
type FflateModule = typeof import('fflate');

let fontEditorPromise: Promise<FontEditorModule> | null = null;
let openTypePromise: Promise<OpenTypeModule> | null = null;
let fflatePromise: Promise<FflateModule> | null = null;
let woff2Promise: Promise<void> | null = null;

const loadFontEditor = (): Promise<FontEditorModule> => {
  fontEditorPromise ??= import('fonteditor-core')
    .then((module) => module.default ?? (module as unknown as FontEditorModule))
    .catch((error: unknown) => {
      fontEditorPromise = null;
      throw error;
    });
  return fontEditorPromise;
};

const loadOpenType = (): Promise<OpenTypeModule> => {
  openTypePromise ??= import('opentype.js').catch((error: unknown) => {
    openTypePromise = null;
    throw error;
  });
  return openTypePromise;
};

const loadFflate = (): Promise<FflateModule> => {
  fflatePromise ??= import('fflate').catch((error: unknown) => {
    fflatePromise = null;
    throw error;
  });
  return fflatePromise;
};

const ensureWoff2 = async (fontEditor: FontEditorModule): Promise<void> => {
  woff2Promise ??= fontEditor.woff2
    .init(WOFF2_WASM_URL)
    .then(() => undefined)
    .catch((error: unknown) => {
      woff2Promise = null;
      throw new FontConversionError(
        'woff2-unavailable',
        'The WOFF2 codec could not be loaded. Check that /font-converter/woff2.wasm is reachable.',
        { detail: error instanceof Error ? error.message : String(error) }
      );
    });
  return woff2Promise;
};

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

const toBytes = (value: ArrayBuffer | Uint8Array | null | undefined): Uint8Array => {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  throw new FontConversionError('font-parse-failed', 'The converter returned an empty result.');
};

const nextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => window.setTimeout(resolve, 0));
  });

const stage = async (options: ConvertOptions, value: ConversionStage): Promise<void> => {
  options.onStage?.(value);
  await nextFrame();
};

/** WOFF / WOFF2 / EOT 解包成 sfnt；TTF/OTF 原样返回。 */
const unwrapToSfnt = async (bytes: Uint8Array, format: FontFormat): Promise<Uint8Array> => {
  if (format === 'ttf' || format === 'otf') return bytes;

  const fontEditor = await loadFontEditor();

  if (format === 'woff') {
    const fflate = await loadFflate();
    const output = fontEditor.woff2ttf(toArrayBuffer(bytes), {
      inflate: (data: number[]) => fflate.unzlibSync(new Uint8Array(data)) as unknown as number[]
    });
    return toBytes(output);
  }

  if (format === 'woff2') {
    await ensureWoff2(fontEditor);
    const output = fontEditor.woff2tottf(toArrayBuffer(bytes));
    return toBytes(output);
  }

  // EOT：提取内嵌字体后再确认它真的是 sfnt。压缩/加密的 EOT 会在这里失败。
  const output = toBytes(fontEditor.eot2ttf(toArrayBuffer(bytes)));
  const embedded = detectFontFormat(output);
  if (embedded !== 'ttf' && embedded !== 'otf') {
    throw new FontConversionError(
      'eot-compressed',
      'This EOT file uses compressed or encrypted font data; only uncompressed EOT is supported.',
      { detected: embedded ?? 'unknown' }
    );
  }
  return output;
};

/** sfnt 重新包装成目标容器；TTF/OTF 原样返回。 */
const wrapSfnt = async (sfnt: Uint8Array, target: FontFormat): Promise<Uint8Array> => {
  if (target === 'ttf' || target === 'otf') return sfnt;

  const fontEditor = await loadFontEditor();

  if (target === 'woff') {
    const fflate = await loadFflate();
    return toBytes(
      fontEditor.ttf2woff(toArrayBuffer(sfnt), {
        metadata: undefined,
        deflate: (data: number[]) => fflate.zlibSync(new Uint8Array(data)) as unknown as number[]
      })
    );
  }

  if (target === 'woff2') {
    await ensureWoff2(fontEditor);
    return toBytes(fontEditor.ttftowoff2(toArrayBuffer(sfnt)));
  }

  return toBytes(fontEditor.ttf2eot(toArrayBuffer(sfnt)));
};

/** CFF (OTF) → glyf (TTF)，fonteditor-core 的 otf2ttfobject。 */
const cffToTtf = async (sfnt: Uint8Array): Promise<Uint8Array> => {
  const fontEditor = await loadFontEditor();
  try {
    const font = fontEditor.createFont(toArrayBuffer(sfnt), {
      type: 'otf',
      hinting: false,
      kerning: false
    });
    const output = toBytes(font.write({ type: 'ttf', hinting: false }) as ArrayBuffer);
    if (detectFontFormat(output) !== 'ttf') {
      throw new FontConversionError('font-parse-failed', 'The TTF output is not a valid TrueType file.');
    }
    return output;
  } catch (error) {
    if (error instanceof FontConversionError) throw error;
    throw new FontConversionError(
      'font-parse-failed',
      'The OpenType (CFF) outlines could not be converted to TrueType.',
      { detail: error instanceof Error ? error.message : String(error) }
    );
  }
};

/** glyf (TTF) → CFF (OTF)，opentype.js 的 CFF writer。 */
const ttfToCff = async (sfnt: Uint8Array): Promise<Uint8Array> => {
  const glyphCount = readGlyphCount(sfnt, 'ttf');
  if (sfnt.byteLength > OTF_MAX_BYTES || (glyphCount !== null && glyphCount > OTF_MAX_GLYPHS)) {
    throw new FontConversionError(
      'otf-too-large',
      `OTF output is limited to ${OTF_MAX_BYTES / 1024 / 1024} MB and ${OTF_MAX_GLYPHS} glyphs to avoid exhausting browser memory.`,
      { bytes: sfnt.byteLength, glyphs: glyphCount ?? 'unknown' }
    );
  }

  const opentype = await loadOpenType();
  try {
    const font = opentype.parse(toArrayBuffer(sfnt));

    // opentype.js 对少数旧字体的 cmap 子表结构会解析成空映射，写出去就是
    // 一个没有字符映射的 OTF。这里在写之前先拦住，避免产出坏文件。
    const cmap = (font as unknown as {
      tables?: { cmap?: { glyphIndexMap?: Record<number, number> } };
    }).tables?.cmap;
    const mapped = cmap?.glyphIndexMap ? Object.keys(cmap.glyphIndexMap).length : 0;
    if (mapped === 0) {
      throw new FontConversionError(
        'otf-cmap-empty',
        'This font’s cmap layout cannot be converted to CFF safely; the resulting OTF would have no character mapping. Use TTF/WOFF2 instead, or re-save the font with a standard Unicode cmap.',
        { glyphs: font.numGlyphs }
      );
    }

    const output = new Uint8Array(font.toArrayBuffer());
    if (detectFontFormat(output) !== 'otf') {
      throw new FontConversionError('otf-write-failed', 'opentype.js did not produce a CFF-based OTF file.');
    }
    return output;
  } catch (error) {
    if (error instanceof FontConversionError) throw error;
    throw new FontConversionError(
      'otf-write-failed',
      'The TrueType outlines could not be rebuilt as CFF. The font may be too complex for the browser.',
      { detail: error instanceof Error ? error.message : String(error) }
    );
  }
};

/**
 * 统一入口：识别格式 → 解包 → 必要时重建轮廓 → 重新包装。
 *
 * 调用方只关心 `target`；源格式以实际字节为准，避免用户改扩展名后误判。
 */
export const convertFont = async (
  bytes: Uint8Array,
  target: FontFormat,
  options: Omit<ConvertOptions, 'target'> = {}
): Promise<ConvertResult> => {
  if (bytes.length === 0) {
    throw new FontConversionError('empty-file', 'The selected file is empty.');
  }
  if (bytes.length > MAX_INPUT_BYTES) {
    throw new FontConversionError(
      'file-too-large',
      `Files larger than ${MAX_INPUT_BYTES / 1024 / 1024} MB are not supported.`,
      { bytes: bytes.length }
    );
  }

  const source = detectFontFormat(bytes);
  if (!source) {
    throw new FontConversionError(
      'unsupported-format',
      'Unrecognised font format. Supported: TTF, OTF, WOFF, WOFF2, EOT.'
    );
  }

  const sourceFlavor = sfntFlavorOf(bytes, source);
  if (!sourceFlavor) {
    throw new FontConversionError(
      'unsupported-format',
      'The font container is recognised but its inner sfnt flavour is not supported.'
    );
  }

  const plan = planConversion(source, target, sourceFlavor);
  const fullOptions: ConvertOptions = { ...options, target };

  if (plan.kind === 'copy') {
    return { bytes, format: target, kind: 'copy', warnings: ['same-format'] };
  }

  await stage(fullOptions, 'load');
  await stage(fullOptions, 'unpack');
  const sfnt = await unwrapToSfnt(bytes, source);

  const sfntFormat = detectFontFormat(sfnt);
  if (sfntFormat !== 'ttf' && sfntFormat !== 'otf') {
    throw new FontConversionError('not-sfnt', 'Unpacking did not produce a valid sfnt font.');
  }
  const flavor = sfntFlavorOf(sfnt, sfntFormat);
  if (!flavor) {
    throw new FontConversionError('not-sfnt', 'The unpacked font has an unsupported sfnt flavour.');
  }

  let outputSfnt = sfnt;
  if (target === 'ttf' && flavor === 'cff') {
    await stage(fullOptions, 'outline');
    outputSfnt = await cffToTtf(sfnt);
  } else if (target === 'otf' && flavor === 'truetype') {
    await stage(fullOptions, 'outline');
    outputSfnt = await ttfToCff(sfnt);
  }

  await stage(fullOptions, 'encode');
  const output = await wrapSfnt(outputSfnt, target);
  if (output.length === 0) {
    throw new FontConversionError('output-empty', 'The converter produced an empty file.');
  }

  const warnings: ConversionWarning[] = [];
  if (plan.outlineConversion) warnings.push('outline-conversion');
  if (target === 'eot') warnings.push('eot-legacy');
  if (target === 'woff2') warnings.push('woff2-reencoded');

  return { bytes: output, format: target, kind: plan.kind, warnings };
};

export type { FontFormat, SfntFlavor };
