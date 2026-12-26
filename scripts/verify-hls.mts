import assert from 'node:assert/strict';
import { parsePlaylist, videoUrl, duration } from '../src/lib/hls.ts';
import { prepareMp4 } from '../src/lib/hls-mp4.ts';

const base = 'https://example.com/hls/index.m3u8';
const parse = (lines: string) => parsePlaylist('#EXTM3U\n' + lines, base);
const master = parse(`#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Audio",URI="a.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=1280x720,AUDIO="a"
../720.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=600000
480.m3u8`);
assert.equal(master.kind, 'master');
assert.equal(master.variants[0].url, 'https://example.com/720.m3u8');
assert.equal(master.variants[0].separateAudio, true);
assert.equal(master.variants[1].separateAudio, false);
const media = parse(`#EXT-X-MAP:URI="video.mp4",BYTERANGE="500@0"
#EXTINF:1.5,
#EXT-X-BYTERANGE:100@500
video.mp4
#EXTINF:2,
#EXT-X-BYTERANGE:200
video.mp4
#EXT-X-ENDLIST`);
assert.equal(media.kind, 'media');
assert.equal(media.live, false);
assert.deepEqual(media.segments[1].range, { length: 200, offset: 600 });
assert.equal(media.segments[0].init?.range?.length, 500);
assert.equal(media.segments[1].url, 'https://example.com/hls/video.mp4');
const live = parse('#EXTINF:5,\n1.ts');
assert.equal(live.kind, 'media');
assert.equal(live.live, true);
assert.equal(duration(3661.2), '01:01:01');
assert.throws(() => videoUrl('file:///a'), /url/);
assert.throws(() => parse('empty'), /playlist/);
assert.throws(() => parse('#EXT-X-KEY:METHOD=AES-128,URI="k"\n#EXTINF:5,\n1.ts'), /encrypted/);
assert.throws(() => parse('#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI="k"'), /encrypted/);

function box(name: string, ...children: Buffer[]) {
  const data = Buffer.concat([Buffer.alloc(8), ...children]);
  data.writeUInt32BE(data.length);
  data.write(name, 4);
  return data;
}
const track = Buffer.alloc(24);
track.writeUInt32BE(1, 12);
const mediaHeader = Buffer.alloc(20);
mediaHeader.writeUInt32BE(1000, 12);
const edits = Buffer.alloc(32);
edits.writeUInt32BE(2, 4);
edits.writeUInt32BE(80, 8);
edits.writeInt32BE(-1, 12);
const movie = box(
  'moov',
  box('mvhd', Buffer.alloc(20)),
  box('trak', box('tkhd', track), box('edts', box('elst', edits)), box('mdia', box('mdhd', mediaHeader)))
);
const fragment = (time: number) => {
  const params = Buffer.alloc(8);
  params.writeUInt32BE(1, 4);
  const decode = Buffer.alloc(12);
  decode[0] = 1;
  decode.writeBigUInt64BE(BigInt(time), 4);
  return box('moof', box('traf', box('tfhd', params), box('tfdt', decode)));
};
const clip = prepareMp4(Buffer.concat([movie, fragment(0)]), true);
const delay = movie.indexOf('elst') + 12;
assert.equal(clip.prefix.length, movie.length);
assert.equal(movie.readUInt32BE(delay), 80);
assert.equal(Buffer.from(clip.prefix).readUInt32BE(delay), 0);
for (const time of [3000, 4000]) {
  const data = Buffer.concat([box('sidx'), fragment(time)]);
  clip.rebase(data);
  assert.deepEqual(data, Buffer.concat([box('free'), fragment(time - 3000)]));
}
assert.throws(() => prepareMp4(Buffer.alloc(4), true), RangeError);
console.log('HLS playlist and fragment checks passed');
