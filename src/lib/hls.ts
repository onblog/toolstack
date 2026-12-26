import { Parser, type ByteRange } from 'm3u8-parser';

export interface Resource {
  url: string;
  range?: ByteRange;
}
export interface Segment extends Resource {
  seconds: number;
  init?: Resource;
  discontinuity: boolean;
}
export interface Variant {
  url: string;
  label: string;
  separateAudio: boolean;
}
export type Playlist = { kind: 'master'; variants: Variant[] } | { kind: 'media'; segments: Segment[]; live: boolean };

export class HlsError extends Error {
  readonly reason:
    'url' | 'playlist' | 'encrypted' | 'range' | 'media' | 'memory' | 'source' | 'codec' | 'save' | 'split';
  constructor(reason: HlsError['reason']) {
    super(reason);
    this.reason = reason;
  }
}

export function videoUrl(value: string, base?: string) {
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    throw new HlsError('url');
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new HlsError('url');
  return url.href;
}

function resource(uri: string, base: string, range?: ByteRange): Resource {
  if (!uri) throw new HlsError('playlist');
  if (
    range &&
    (!Number.isSafeInteger(range.offset) ||
      range.offset < 0 ||
      !Number.isSafeInteger(range.length) ||
      range.length <= 0 ||
      !Number.isSafeInteger(range.offset + range.length))
  )
    throw new HlsError('range');
  return { url: videoUrl(uri, base), range };
}

export function parsePlaylist(text: string, base: string): Playlist {
  const source = text.trim();
  if (!/^#EXTM3U(?:\s|$)/.test(source)) throw new HlsError('playlist');
  if (/^#EXT-X-(?:SESSION-)?KEY:(?!\s*METHOD=NONE\s*$)/im.test(source)) throw new HlsError('encrypted');
  if (/^#EXT-X-GAP/m.test(source)) throw new HlsError('media');
  const parser = new Parser({ uri: base });
  parser.push(source);
  parser.end();
  const manifest = parser.manifest;
  if (manifest.contentProtection) throw new HlsError('encrypted');
  if (manifest.playlists?.length) {
    return {
      kind: 'master',
      variants: manifest.playlists.map(({ uri, attributes: a }, i) => {
        const resolution = a.RESOLUTION;
        const audio = a.AUDIO && manifest.mediaGroups?.AUDIO?.[a.AUDIO];
        return {
          url: videoUrl(uri, base),
          label: [
            resolution ? resolution.width + ' × ' + resolution.height : '#' + (i + 1),
            a.BANDWIDTH && Math.round(a.BANDWIDTH / 1000) + ' kbps'
          ]
            .filter(Boolean)
            .join(' · '),
          separateAudio: !!audio && Object.values(audio).some((track) => track.uri)
        };
      })
    };
  }
  if (!manifest.segments.length || !/^#EXTINF:/m.test(source)) throw new HlsError('playlist');
  const segments = manifest.segments.map((segment) => {
    if (segment.key) throw new HlsError('encrypted');
    if (!Number.isFinite(segment.duration) || segment.duration < 0) throw new HlsError('playlist');
    return {
      ...resource(segment.uri, base, segment.byterange),
      seconds: segment.duration,
      init: segment.map && resource(segment.map.uri, base, segment.map.byterange),
      discontinuity: !!segment.discontinuity
    };
  });
  return { kind: 'media', segments, live: !manifest.endList };
}

export function duration(seconds: number) {
  const total = Math.round(seconds);
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}

export function isTransportStream(data: Uint8Array) {
  return data.length >= 188 && data[0] === 0x47 && (data.length === 188 || data[188] === 0x47);
}

export function isMp4(data: Uint8Array) {
  return (
    data.length >= 8 &&
    ['ftyp', 'styp', 'moof', 'sidx', 'emsg', 'prft', 'free', 'mdat'].includes(
      String.fromCharCode(...data.subarray(4, 8))
    )
  );
}
