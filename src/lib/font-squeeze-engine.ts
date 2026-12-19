import { charsForSubset, detectFormat, type FontFormat, type OutputFormat } from './font-squeeze';

/**
 * 浏览器端的字体裁剪引擎：harfbuzz `hb-subset` 与 Google woff2 的 WASM 封装。
 *
 * 移植自原 font-squeeze 项目（`src/engine/harfbuzz.js`、`src/engine/woff2.js`），
 * 只把资源地址从相对打包产物改成站点静态路径。两个 WASM 产物与 woff2 的
 * emscripten 绑定都放在 `public/font-squeeze/`，首次裁剪时才下载。
 *
 * ⚠️ 这里的一切都只能在浏览器里跑：woff2 的绑定用 `new Function` 隔离作用域，
 * 因为它的 emscripten 产物只在 Node 分支执行 `module.exports = Module`，直接
 * ES import 拿不到内部的 `Module` 对象。
 */

const ASSET_BASE = '/font-squeeze/';
const HARFBUZZ_URL = `${ASSET_BASE}harfbuzz-subset.wasm`;
const WOFF2_BINDINGS = {
  compress: `${ASSET_BASE}woff2-compress.js`,
  decompress: `${ASSET_BASE}woff2-decompress.js`
} as const;

const HB_MEMORY_MODE_WRITABLE = 2;
const HB_SUBSET_SETS_LAYOUT_FEATURE_TAG = 6;
const HB_SUBSET_FLAGS_NO_HINTING = 0x00000001;
const HB_SUBSET_FLAGS_GLYPH_NAMES = 0x00000080;
const HB_SUBSET_FLAGS_NO_LAYOUT_CLOSURE = 0x00000200;

/** harfbuzz wasm 只导出这组函数；写成接口是为了在调用处保留类型检查。 */
interface HarfbuzzExports {
  memory: WebAssembly.Memory;
  malloc(size: number): number;
  free(pointer: number): void;
  _initialize(): void;
  hb_subset_input_create_or_fail(): number;
  hb_subset_input_destroy(input: number): void;
  hb_subset_input_set(input: number, set: number): number;
  hb_subset_input_get_flags(input: number): number;
  hb_subset_input_set_flags(input: number, flags: number): void;
  hb_subset_input_unicode_set(input: number): number;
  hb_set_clear(set: number): void;
  hb_set_invert(set: number): void;
  hb_set_add(set: number, codepoint: number): void;
  hb_blob_create(data: number, length: number, mode: number, userData: number, destroy: number): number;
  hb_blob_destroy(blob: number): void;
  hb_blob_get_length(blob: number): number;
  hb_blob_get_data(blob: number, lengthPointer: number): number;
  hb_face_create(blob: number, index: number): number;
  hb_face_destroy(face: number): void;
  hb_face_reference_blob(face: number): number;
  hb_subset_or_fail(face: number, input: number): number;
}

let harfbuzzPromise: Promise<HarfbuzzExports> | null = null;

export const loadHarfbuzz = (): Promise<HarfbuzzExports> => {
  harfbuzzPromise ??= (async () => {
    const response = await fetch(HARFBUZZ_URL);
    if (!response.ok) {
      throw new Error(`Could not load the harfbuzz wasm (HTTP ${response.status})`);
    }
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
    const hb = instance.exports as unknown as HarfbuzzExports;
    if (typeof hb._initialize !== 'function') {
      throw new Error('The harfbuzz wasm is missing its _initialize export');
    }
    hb._initialize();
    return hb;
  })().catch((error: unknown) => {
    // 失败不能缓存：用户可能只是断网了一瞬，重试必须重新拉一次。
    harfbuzzPromise = null;
    throw error;
  });
  return harfbuzzPromise;
};

interface SubsetSfntOptions {
  noHinting?: boolean;
  glyphNames?: boolean;
  noLayoutClosure?: boolean;
}

/**
 * 按字符集裁剪一个 sfnt（ttf/otf）字体。
 *
 * 返回的字节已经在 `finally` 之前拷贝出来 —— wasm 内存增长会让旧视图失效。
 */
export const subsetSfnt = async (
  sfnt: Uint8Array,
  text: string,
  options: SubsetSfntOptions = {}
): Promise<Uint8Array> => {
  const hb = await loadHarfbuzz();

  // wasm 内存增长会使旧视图失效，每次使用前都重新取。
  const heap = () => new Uint8Array(hb.memory.buffer);

  const input = hb.hb_subset_input_create_or_fail();
  if (input === 0) {
    throw new Error('harfbuzz could not create a subset input');
  }

  const fontPointer = hb.malloc(sfnt.byteLength);
  if (fontPointer === 0) {
    hb.hb_subset_input_destroy(input);
    throw new Error('Out of memory: the font is too large for this browser');
  }

  let face = 0;
  let subset = 0;
  let result = 0;

  try {
    heap().set(sfnt, fontPointer);

    const blob = hb.hb_blob_create(fontPointer, sfnt.byteLength, HB_MEMORY_MODE_WRITABLE, 0, 0);
    face = hb.hb_face_create(blob, 0);
    hb.hb_blob_destroy(blob);

    if (face === 0) {
      throw new Error('harfbuzz could not parse this font; check that it is a valid ttf / otf');
    }

    // 默认保留全部 OpenType layout features（等价 CLI 的 --layout-features=*）
    const layoutFeatures = hb.hb_subset_input_set(input, HB_SUBSET_SETS_LAYOUT_FEATURE_TAG);
    hb.hb_set_clear(layoutFeatures);
    hb.hb_set_invert(layoutFeatures);

    let flags = hb.hb_subset_input_get_flags(input);
    if (options.noHinting) flags |= HB_SUBSET_FLAGS_NO_HINTING;
    if (options.glyphNames) flags |= HB_SUBSET_FLAGS_GLYPH_NAMES;
    if (options.noLayoutClosure) flags |= HB_SUBSET_FLAGS_NO_LAYOUT_CLOSURE;
    if (flags !== hb.hb_subset_input_get_flags(input)) {
      hb.hb_subset_input_set_flags(input, flags);
    }

    const unicodes = hb.hb_subset_input_unicode_set(input);
    for (const ch of text) {
      hb.hb_set_add(unicodes, ch.codePointAt(0) ?? 0);
    }

    subset = hb.hb_subset_or_fail(face, input);
    if (subset === 0) {
      throw new Error('Subsetting failed: the font may be corrupt or contain no usable glyphs');
    }

    result = hb.hb_face_reference_blob(subset);
    const length = hb.hb_blob_get_length(result);
    if (length === 0) {
      throw new Error('The subset result is empty');
    }
    const offset = hb.hb_blob_get_data(result, 0);
    // 必须在任何可能增长内存的操作前拷贝出来。
    return new Uint8Array(heap().subarray(offset, offset + length));
  } finally {
    if (result !== 0) hb.hb_blob_destroy(result);
    if (subset !== 0) hb.hb_face_destroy(subset);
    if (face !== 0) hb.hb_face_destroy(face);
    hb.free(fontPointer);
    hb.hb_subset_input_destroy(input);
  }
};

/* ------------------------------------------------------------------ */
/* woff2                                                              */
/* ------------------------------------------------------------------ */

type Woff2Bytes = Uint8Array | ArrayBuffer | ArrayBufferView;
type Woff2Return = Woff2Bytes | false | null | undefined;

interface Woff2Module {
  calledRun?: boolean;
  onRuntimeInitialized?: (() => void) | null;
  onAbort?: ((what: unknown) => void) | null;
  compress?: (input: Uint8Array) => Woff2Return;
  decompress?: (input: Uint8Array) => Woff2Return;
}

const woff2Cache = new Map<'compress' | 'decompress', Promise<Woff2Module>>();

const isObjectLike = (value: unknown): value is object =>
  value !== null && typeof value === 'object';

const instantiateWoff2 = async (kind: 'compress' | 'decompress'): Promise<Woff2Module> => {
  const url = WOFF2_BINDINGS[kind];
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load ${url} (HTTP ${response.status})`);
  }
  const source = await response.text();

  // 把源码放进独立作用域执行，并显式取回内部的 `Module` —— emscripten 产物
  // 在浏览器分支不会把 compress/decompress 挂到模块导出上。
  const factory = new Function(
    'module',
    'exports',
    'require',
    'define',
    `${source}\n;return Module;`
  ) as (...args: unknown[]) => unknown;

  const shim = { exports: {} as Record<string, unknown> };
  const noRequire = () => {
    throw new Error('require() is not available in the browser');
  };

  const moduleValue = factory(shim, shim.exports, noRequire, undefined);
  if (!isObjectLike(moduleValue)) {
    throw new Error(`The emscripten module failed to initialise: ${url}`);
  }
  const module = moduleValue as Woff2Module;

  await new Promise<void>((resolve, reject) => {
    if (module.calledRun) {
      resolve();
      return;
    }
    const timer = window.setTimeout(() => {
      reject(new Error(`The wasm runtime timed out while initialising: ${url}`));
    }, 60_000);
    module.onRuntimeInitialized = () => {
      window.clearTimeout(timer);
      resolve();
    };
    module.onAbort = (what) => {
      window.clearTimeout(timer);
      reject(new Error(`The wasm runtime aborted: ${what}`));
    };
  });

  return module;
};

const loadWoff2 = (kind: 'compress' | 'decompress'): Promise<Woff2Module> => {
  let pending = woff2Cache.get(kind);
  if (!pending) {
    pending = instantiateWoff2(kind).catch((error: unknown) => {
      woff2Cache.delete(kind);
      throw error;
    });
    woff2Cache.set(kind, pending);
  }
  return pending;
};

const toBytes = (value: Woff2Return): Uint8Array => {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (value && ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new Error('The woff2 codec returned an unrecognised result');
};

export const compressWoff2 = async (sfnt: Uint8Array): Promise<Uint8Array> => {
  const module = await loadWoff2('compress');
  if (!module.compress) {
    throw new Error('The woff2 encoder is missing its compress export');
  }
  // embind 接受 Uint8Array；拷贝一份避免 emscripten 内部持有我们的 buffer。
  const raw = module.compress(new Uint8Array(sfnt));
  if (raw === false || raw === null || raw === undefined) {
    throw new Error('woff2 compression failed');
  }
  return toBytes(raw);
};

export const decompressWoff2 = async (woff2: Uint8Array): Promise<Uint8Array> => {
  const module = await loadWoff2('decompress');
  if (!module.decompress) {
    throw new Error('The woff2 decoder is missing its decompress export');
  }
  const raw = module.decompress(new Uint8Array(woff2));
  if (raw === false || raw === null || raw === undefined) {
    throw new Error('woff2 decompression failed');
  }
  return toBytes(raw);
};

/* ------------------------------------------------------------------ */
/* 统一出口                                                            */
/* ------------------------------------------------------------------ */

/** 统一转成 sfnt（harfbuzz 只接受 sfnt 字节）。 */
const toSfnt = async (bytes: Uint8Array, format: FontFormat): Promise<Uint8Array> => {
  if (format === 'sfnt') return bytes;
  if (format === 'woff2') return decompressWoff2(bytes);
  throw new Error('woff input is not supported; decompress it to ttf / otf or woff2 first (woff2 is the modern choice)');
};

export interface SubsetOptions {
  formats?: OutputFormat[];
  noHinting?: boolean;
}

export interface SubsetResult {
  inputFormat: FontFormat;
  /** 用户实际保留的字符数（不含自动补上的空格）。 */
  chars: number;
  outputs: Partial<Record<OutputFormat, Uint8Array>>;
  elapsed: number;
}

/**
 * 裁剪字体并生成目标格式。
 *
 * 这是页面唯一需要调用的入口：输入原字体字节与归一化后的字符集，输出
 * `{ ttf?, woff2? }` 与耗时。
 */
export const subsetFont = async (
  bytes: Uint8Array,
  text: string,
  options: SubsetOptions = {}
): Promise<SubsetResult> => {
  const { formats = ['woff2', 'ttf'], noHinting = false } = options;

  // 空白不算用字，所以空白不能算「用户还有字符」；但子集里仍要带上空格字形。
  const userChars = [...new Set([...text])].filter((ch) => !/\s/.test(ch));
  if (userChars.length === 0) {
    throw new Error('The character set is empty; enter or extract the text to keep first');
  }

  const inputFormat = detectFormat(bytes);
  if (!inputFormat) {
    throw new Error('Unrecognised font format; expected ttf / otf / woff2');
  }

  const started = performance.now();
  const sfnt = await toSfnt(bytes, inputFormat);
  const subsetted = await subsetSfnt(sfnt, charsForSubset(text), { noHinting });

  const outputs: Partial<Record<OutputFormat, Uint8Array>> = {};
  if (formats.includes('ttf')) outputs.ttf = subsetted;
  if (formats.includes('woff2')) outputs.woff2 = await compressWoff2(subsetted);

  return {
    inputFormat,
    chars: userChars.length,
    outputs,
    elapsed: performance.now() - started
  };
};
