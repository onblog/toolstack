import {
  detectFormat,
  extractJpegExif,
  findGenerationData,
  parseExif,
  parsePngChunks,
  readJpegSize,
  readMetadata,
  readWebpChunks
} from '../src/lib/image-metadata.ts';

/**
 * Guards the metadata parsers against hand-built byte sequences with known answers.
 * A parser that "looks plausible" on a real photo is untrustworthy; these fixtures
 * pin the exact offsets, byte order and inline-vs-offset value rules.
 */

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}\n       expected ${e}\n       actual   ${a}`);
  }
};

const asciiBytes = (text: string) => Uint8Array.from([...text].map((char) => char.charCodeAt(0)));
const u32be = (value: number) => Uint8Array.from([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
const u16be = (value: number) => Uint8Array.from([(value >>> 8) & 255, value & 255]);
const concat = (...parts: Uint8Array[]) => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};
const chunk = (type: string, data: Uint8Array) => concat(u32be(data.length), asciiBytes(type), data, Uint8Array.from([0, 0, 0, 0]));

console.log('format detection');
check('jpeg', detectFormat(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), 'jpeg');
check('png', detectFormat(concat(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]), Uint8Array.from([13, 10, 26, 10]))), 'png');
check('gif', detectFormat(asciiBytes('GIF89a')), 'gif');
check('webp', detectFormat(concat(asciiBytes('RIFF'), Uint8Array.from([0, 0, 0, 0]), asciiBytes('WEBP'))), 'webp');
check('unknown', detectFormat(asciiBytes('hello world')), 'unknown');
check('empty', detectFormat(new Uint8Array(0)), 'unknown');

console.log('\npng chunks');
const ihdr = concat(u32be(800), u32be(600), Uint8Array.from([8, 6, 0, 0, 0]));
const png = concat(
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('tEXt', asciiBytes('parameters\0a cat, masterpiece')),
  chunk('IEND', new Uint8Array(0))
);
const pngParsed = parsePngChunks(png);
check('chunk types in order', pngParsed.chunks.map((c) => c.type), ['IHDR', 'tEXt', 'IEND']);
check('width from IHDR', pngParsed.width, 800);
check('height from IHDR', pngParsed.height, 600);
const pngMeta = readMetadata(png);
check('png format', pngMeta.format, 'png');
check('png dimensions', [pngMeta.width, pngMeta.height], [800, 600]);
check('tEXt keyword/value split', pngMeta.textChunks.parameters, 'a cat, masterpiece');
check('parsed flag set', pngMeta.parsed, true);
check('generation data found', Object.keys(findGenerationData(pngMeta.textChunks)), ['parameters']);
check('generation lookup ignores unknown keys', findGenerationData({ unrelated: 'x' }), {});

// iTXt: keyword \0 flag(0) method(0) language \0 translated \0 text
const itxt = concat(asciiBytes('prompt\0'), Uint8Array.from([0, 0]), asciiBytes('\0\0a dog'), asciiBytes(''));
const pngItxt = readMetadata(concat(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('iTXt', itxt)));
check('iTXt text extracted', pngItxt.textChunks.prompt, 'a dog');
check('compressed iTXt is skipped, not crashed', readMetadata(concat(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('iTXt', concat(asciiBytes('prompt\0'), Uint8Array.from([1, 0]), asciiBytes('\0\0'), asciiBytes('binary'))))).textChunks.prompt, '');

console.log('\nexif (little endian, hand-computed offsets)');
// TIFF: header 8 bytes, IFD0 at 8 with 2 entries (12 bytes each), next-IFD at 34,
// string data at 38.
const exifLittle = concat(
  asciiBytes('II'),
  Uint8Array.from([0x2a, 0x00]),
  Uint8Array.from([0x08, 0x00, 0x00, 0x00]),
  Uint8Array.from([0x02, 0x00]),
  // Make (0x010F), ASCII, 6 bytes, stored at offset 38
  Uint8Array.from([0x0f, 0x01, 0x02, 0x00, 0x06, 0x00, 0x00, 0x00, 0x26, 0x00, 0x00, 0x00]),
  // Orientation (0x0112), SHORT, 1 value, inline
  Uint8Array.from([0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00]),
  Uint8Array.from([0x00, 0x00, 0x00, 0x00]),
  asciiBytes('Canon\0')
);
const exifEntries = parseExif(exifLittle);
check('two tags read', exifEntries.length, 2);
check('ASCII tag via offset', exifEntries[0], { group: 'Camera', label: 'Make', value: 'Canon' });
check('SHORT tag inline, value labelled', exifEntries[1], { group: 'Image', label: 'Orientation', value: 'Normal' });
check('bad byte order rejected', parseExif(concat(asciiBytes('XX'), new Uint8Array(20))), []);
check('bad magic rejected', parseExif(concat(asciiBytes('II'), Uint8Array.from([0x2b, 0x00]), new Uint8Array(10))), []);
check('truncated header rejected', parseExif(Uint8Array.from([0x49, 0x49])), []);

// Big endian: MM, magic 42, IFD0 at 8, one entry stating width 320 inline.
const exifBig = concat(
  asciiBytes('MM'),
  Uint8Array.from([0x00, 0x2a]),
  Uint8Array.from([0x00, 0x00, 0x00, 0x08]),
  Uint8Array.from([0x00, 0x01]),
  // Big endian: type is 0x0004 (written 00 04), not 04 00.
  Uint8Array.from([0x01, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x01, 0x40]),
  Uint8Array.from([0x00, 0x00, 0x00, 0x00])
);
check('big endian LONG tag', parseExif(exifBig), [{ group: 'Image', label: 'ImageWidth', value: '320' }]);

console.log('\njpeg');
const sof0 = concat(Uint8Array.from([0xff, 0xc0]), u16be(17), Uint8Array.from([8]), u16be(480), u16be(640), Uint8Array.from([3]), new Uint8Array(9));
const jpeg = concat(Uint8Array.from([0xff, 0xd8]), sof0, Uint8Array.from([0xff, 0xd9]));
// Compare as an array: JSON.stringify is sensitive to key insertion order.
const jpegSize = readJpegSize(jpeg);
check('jpeg dimensions from SOF0', [jpegSize.width, jpegSize.height], [640, 480]);
const app1 = concat(Uint8Array.from([0xff, 0xe1]), u16be(2 + 6 + exifLittle.length), asciiBytes('Exif\0\0'), exifLittle);
const jpegWithExif = concat(Uint8Array.from([0xff, 0xd8]), app1, sof0, Uint8Array.from([0xff, 0xd9]));
const extracted = extractJpegExif(jpegWithExif);
check('APP1 payload extracted', extracted !== null, true);
check('extracted payload parses', parseExif(extracted!).map((e) => e.value), ['Canon', 'Normal']);
const jpegMeta = readMetadata(jpegWithExif);
check('jpeg metadata dimensions', [jpegMeta.width, jpegMeta.height], [640, 480]);
check('jpeg metadata entries', jpegMeta.entries.map((e) => e.value), ['Canon', 'Normal']);
check('jpeg without exif is fine', readMetadata(jpeg).parsed, false);
check('jpeg parser survives a truncated segment', readMetadata(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x40, 0x45])), { format: 'jpeg', entries: [], textChunks: {}, parsed: false });

console.log('\nwebp');
const webp = concat(
  asciiBytes('RIFF'),
  Uint8Array.from([0, 0, 0, 0]),
  asciiBytes('WEBP'),
  asciiBytes('VP8X'),
  Uint8Array.from([10, 0, 0, 0]),
  // flags, 3 reserved bytes, then (width-1) and (height-1) as little endian 24-bit.
  Uint8Array.from([0, 0, 0, 0, 0xff, 0x00, 0x00, 0xff, 0x00, 0x00]),
  asciiBytes('EXIF'),
  Uint8Array.from([4, 0, 0, 0]),
  Uint8Array.from([1, 2, 3, 4])
);
const webpEntries = readWebpChunks(webp);
check('webp canvas from VP8X', webpEntries.find((e) => e.label === 'Canvas')?.value, '256 × 256');
check('webp EXIF chunk reported', webpEntries.find((e) => e.label === 'EXIF chunk')?.value, '4 bytes');
check('webp metadata parsed flag', readMetadata(webp).parsed, true);
check('non-riff returns empty', readWebpChunks(asciiBytes('RIFFxxxxxxxx')), []);

console.log('\nrobustness');
for (const [name, input] of [
  ['empty', new Uint8Array(0)],
  ['one byte', Uint8Array.from([0xff])],
  ['png signature only', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])],
  ['png chunk claims more than the file holds', concat(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), u32be(9999), asciiBytes('tEXt'))],
  ['jpeg header only', Uint8Array.from([0xff, 0xd8])],
  ['exif pointing past the end', concat(asciiBytes('II'), Uint8Array.from([0x2a, 0x00]), Uint8Array.from([0xff, 0xff, 0xff, 0xff]))]
] as const) {
  let threw = false;
  try {
    readMetadata(input);
  } catch {
    threw = true;
  }
  check(`${name} does not throw`, threw, false);
}

console.log(failures === 0 ? '\nAll image metadata checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
