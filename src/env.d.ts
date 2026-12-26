/// <reference types="astro/client" />

interface ImportMetaEnv {
  /**
   * Cloudflare Web Analytics beacon token.
   *
   * Public by design: it ships inside the rendered HTML of every page, exactly like
   * a Google Analytics measurement id. Left unset until analytics is turned on — the
   * beacon is then simply absent from the build instead of shipping a placeholder.
   *
   * Set it as a build-time environment variable on the Cloudflare Pages project.
   */
  readonly PUBLIC_CF_ANALYTICS_TOKEN?: string;

  /**
   * Google AdSense publisher id（`ca-pub-…`）与两个广告位 id。
   *
   * 都只从构建环境注入，仓库里不写死：未设置时 `AdSlot.astro` 不渲染任何节点，
   * `BaseLayout` 也不加载 AdSense 脚本。审核通过后只需在 Cloudflare Workers Builds
   * 的构建变量里补上这三个值，不需要改代码。
   */
  readonly PUBLIC_ADSENSE_CLIENT?: string;
  readonly PUBLIC_ADSENSE_SLOT_TOP?: string;
  readonly PUBLIC_ADSENSE_SLOT_BOTTOM?: string;
}

/** Vite raw imports, used to inline resume-document.css into the HTML export. */
declare module '*.css?raw' {
  const content: string;
  export default content;
}

/**
 * gifenc ships no types. Only the surface this project uses is declared, so a
 * wrong call still fails to compile rather than silently becoming `any`.
 */
declare module 'gifenc' {
  export interface GifEncoderInstance {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options?: {
        palette?: number[][];
        delay?: number;
        repeat?: number;
        first?: boolean;
        transparent?: boolean;
        transparentIndex?: number;
        dispose?: number;
      }
    ): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
    reset(): void;
  }
  export function GIFEncoder(options?: { auto?: boolean; initialCapacity?: number }): GifEncoderInstance;
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    options?: Record<string, unknown>
  ): number[][];
  export function applyPalette(
    rgba: Uint8Array | Uint8ClampedArray,
    palette: number[][],
    format?: string
  ): Uint8Array;
}

/**
 * opentype.js 2.x ships no type declarations. Only the surface this project uses
 * is declared, so a wrong call still fails to compile instead of becoming `any`.
 */
declare module 'opentype.js' {
  export interface OpenTypeFont {
    numGlyphs: number;
    tables: {
      cmap?: {
        glyphIndexMap?: Record<number, number>;
      };
    };
    toArrayBuffer(): ArrayBuffer;
  }

  export interface ParseOptions {
    lowMemory?: boolean;
  }

  export function parse(buffer: ArrayBuffer, options?: ParseOptions): OpenTypeFont;
}

declare module 'mux.js/cjs/mp4/transmuxer.js' {
  export class Transmuxer {
    constructor(options: { remux: boolean });
    on(event: 'data', callback: (segment: {initSegment: Uint8Array; data: Uint8Array}) => void): void;
    push(data: Uint8Array): void;
    flush(): void;
    dispose(): void;
  }
}
