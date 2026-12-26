import { create } from 'fontkitten';
import { glyphIndex } from '../lib/font-preview';

self.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
  // The library's public signature uses Node Buffer, but its decoder reads Uint8Array.
  const font = create(new Uint8Array(data) as Parameters<typeof create>[0]);
  if (font.isCollection) throw new Error('Choose a single font');
  const map: Record<number, number> = {};
  const names: string[] = [];
  for (const point of font.characterSet) {
    const glyph = font.glyphForCodePoint(point);
    map[point] = glyph.id;
    names[glyph.id] ??= glyph.name || '';
  }
  self.postMessage({
    label: font.fullName || font.familyName,
    numGlyphs: font.numGlyphs,
    index: glyphIndex(map, names)
  });
};
