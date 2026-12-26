import { prepareMp4 } from './hls-mp4';
import { HlsError, isMp4, isTransportStream, type Resource, type Segment } from './hls';

const MB = 1024 * 1024;
export async function readResource(resource: Resource, signal: AbortSignal, playlist = false) {
  const { range, url } = resource;
  const end = range ? range.offset + range.length - 1 : 0;
  const limit = (playlist ? 8 : 64) * MB;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.throwIfAborted();
  signal.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 45000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: range ? { Range: 'bytes=' + range.offset + '-' + end } : {}
    });
    if (!response.ok || !response.body) throw new HlsError('source');
    if (range && response.status !== 206) throw new HlsError('range');
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) {
        controller.abort();
        throw new HlsError('memory');
      }
      chunks.push(value);
    }
    if (!length || (range && range.length !== length)) throw new HlsError('source');
    return { url: response.url, data: new Uint8Array(await new Blob(chunks).arrayBuffer()) };
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}

export interface DownloadOptions {
  segments: Segment[];
  clipped: boolean;
  mp4: boolean;
  signal: AbortSignal;
  wait: () => Promise<void>;
  retry: (index: number) => Promise<void>;
  state: (index: number, state: 'active' | 'done' | 'failed') => void;
  write: (data: Uint8Array) => Promise<void>;
}

export async function downloadStream(options: DownloadOptions) {
  const { segments, signal, wait, state, write } = options;
  const first = segments[0];
  const init = JSON.stringify(first.init);
  if (segments.some((s, i) => (i > 0 && s.discontinuity) || JSON.stringify(s.init) !== init))
    throw new HlsError('split');
  const get = async (resource: Resource, index: number) => {
    for (;;) {
      for (let attempt = 0; attempt < 3; attempt++) {
        await wait();
        signal.throwIfAborted();
        state(index, 'active');
        try {
          const { data } = await readResource(resource, signal);
          if (first.init ? !isMp4(data) : !isTransportStream(data)) throw new HlsError('media');
          return data;
        } catch (error) {
          signal.throwIfAborted();
          if (error instanceof HlsError && error.reason !== 'source') throw error;
          if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        }
      }
      state(index, 'failed');
      await options.retry(index);
    }
  };
  let mux: import('mux.js/cjs/mp4/transmuxer.js').Transmuxer | undefined;
  const output: Uint8Array[] = [];
  let started = false;
  let fragments: ReturnType<typeof prepareMp4> | undefined;
  if (first.init) {
    const initBytes = await get(first.init, 0);
    try {
      fragments = prepareMp4(initBytes, options.clipped);
    } catch {
      throw new HlsError('media');
    }
    await write(fragments.prefix);
  } else if (options.mp4) {
    const { Transmuxer } = await import('mux.js/cjs/mp4/transmuxer.js');
    mux = new Transmuxer({ remux: true });
    mux.on('data', (segment) => {
      if (!started) output.push(prepareMp4(segment.initSegment, false, true).prefix);
      started = true;
      output.push(segment.data);
    });
  }
  try {
    // Bound the reorder buffer and always write in playlist order.
    for (let start = 0; start < segments.length; start += 4) {
      const batch = await Promise.all(segments.slice(start, start + 4).map((s, i) => get(s, start + i)));
      for (const [offset, data] of batch.entries()) {
        await wait();
        signal.throwIfAborted();
        if (mux) {
          try {
            mux.push(data);
            mux.flush();
            if (!output.length) throw new Error();
          } catch {
            throw new HlsError('codec');
          }
          for (const bytes of output.splice(0)) await write(bytes);
        } else {
          try {
            fragments?.rebase(data);
          } catch {
            throw new HlsError('media');
          }
          await write(data);
        }
        state(start + offset, 'done');
      }
    }
  } finally {
    mux?.dispose();
  }
}
