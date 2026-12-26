// ISO BMFF fields are big-endian. Restrict every read to its containing box.
function* boxes(parent: DataView) {
  for (let pos = 0; pos < parent.byteLength;) {
    const remaining = parent.byteLength - pos;
    let size = parent.getUint32(pos) || remaining;
    const type = String.fromCharCode(...new Uint8Array(parent.buffer, parent.byteOffset + pos + 4, 4));
    const header = size === 1 ? 16 : 8;
    if (size === 1) size = Number(parent.getBigUint64(pos + 8));
    if (size < header || size > remaining) throw new RangeError('Invalid MP4 box');
    yield { type, pos, body: new DataView(parent.buffer, parent.byteOffset + pos + header, size - header) };
    pos += size;
  }
}

function child(parent: DataView, name: string) {
  for (const box of boxes(parent)) if (box.type === name) return box.body;
  throw new RangeError('Missing ' + name);
}

function field(box: DataView, pos: number) {
  const wide = box.getUint8(0) === 1;
  return {
    value: wide ? Number(box.getBigUint64(pos)) : box.getUint32(pos),
    set(value: number) {
      if (wide) box.setBigUint64(pos, BigInt(value));
      else box.setUint32(pos, value);
    }
  };
}

// Clear mux.js's unknown duration (0xffffffff) so readers derive it from fragments.
// Keep a common origin across tracks with different timescales when clipping.
export function prepareMp4(bytes: Uint8Array, clipped: boolean, generated = false) {
  const init = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const movie = child(init, 'moov');
  const scales = new Map<number, number>();
  const offset = (box: DataView) => (box.getUint8(0) === 1 ? 20 : 12);
  const header = child(movie, 'mvhd');
  if (generated) field(header, offset(header) + 4).set(0);
  for (const { type, body } of boxes(movie)) {
    if (type !== 'trak') continue;
    const track = child(body, 'tkhd');
    const media = child(child(body, 'mdia'), 'mdhd');
    scales.set(track.getUint32(offset(track)), media.getUint32(offset(media)));
    if (generated) {
      field(track, offset(track) + 8).set(0);
      field(media, offset(media) + 4).set(0);
    }
  }
  // A leading empty edit represents a delay before the original start. Keep
  // multi-track edit lists intact, since those delays can synchronise A/V.
  if (clipped && scales.size === 1) {
    for (const { type, body } of boxes(child(movie, 'trak'))) {
      if (type !== 'edts') continue;
      const edits = child(body, 'elst');
      if (edits.getUint32(4) !== 2) continue;
      const wide = edits.getUint8(0) === 1;
      const empty = wide ? edits.getBigInt64(16) === -1n : edits.getInt32(12) === -1;
      if (empty) field(edits, 8).set(0);
    }
  }
  // Some encoders include the first media fragment in EXT-X-MAP.
  let prefix = bytes;
  if (clipped)
    for (const { type, pos } of boxes(init)) {
      if (['moof', 'sidx', 'styp'].includes(type)) {
        prefix = bytes.subarray(0, pos);
        break;
      }
    }
  let origin: number | undefined;
  function rebase(data: Uint8Array) {
    if (!clipped) return;
    const times = [];
    let earliest = Infinity;
    const view = new DataView(data.buffer, data.byteOffset, data.length);
    for (const { type, body, pos } of boxes(view)) {
      // The original segment index refers to the uncut presentation. Replace it
      // with a same-size 'free' box so fragment-relative offsets stay valid.
      if (type === 'sidx') view.setUint32(pos + 4, 0x66726565);
      if (type !== 'moof') continue;
      for (const part of boxes(body)) {
        if (part.type !== 'traf') continue;
        const scale = scales.get(child(part.body, 'tfhd').getUint32(4));
        if (!scale) throw new RangeError('Invalid track');
        const time = field(child(part.body, 'tfdt'), 4);
        earliest = Math.min(earliest, time.value / scale);
        times.push({ scale, time });
      }
    }
    if (!Number.isFinite(earliest)) return;
    origin ??= earliest;
    for (const { scale, time } of times) time.set(Math.max(0, time.value - Math.round(origin * scale)));
  }
  return { prefix, rebase };
}
