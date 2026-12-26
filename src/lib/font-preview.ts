export interface GlyphEntry {
  point: number;
  id: number;
  name: string;
  alias: boolean;
}

export function glyphIndex(map: Record<number, number>, names: string[] = []): GlyphEntry[] {
  const seen = new Set<number>();
  const entries: GlyphEntry[] = [];
  for (const [key, id] of Object.entries(map)) {
    const point = Number(key);
    if (
      !id ||
      point < 32 ||
      (point >= 127 && point <= 159) ||
      (point >= 0xd800 && point <= 0xdfff) ||
      point > 0x10ffff ||
      point === 0xffff
    )
      continue;
    entries.push({ point, id, name: names[id] ?? '', alias: false });
  }
  // Icon fonts often include blank compatibility characters before the icons.
  const privateUse = (e: GlyphEntry) => e.point >= 0xe000 && e.point <= 0xf8ff;
  const icons = entries.filter(privateUse);
  if (icons.length > entries.length / 2) {
    entries.sort((a, b) => Number(privateUse(b)) - Number(privateUse(a)));
  }
  for (const entry of entries) {
    entry.alias = seen.has(entry.id);
    seen.add(entry.id);
  }
  return entries;
}

export const hexPoint = (point: number) => point.toString(16).toUpperCase().padStart(4, '0');

export function copyValue(point: number, mode: string) {
  const hex = hexPoint(point);
  if (mode === 'character') return String.fromCodePoint(point);
  if (mode === 'css') return '\\' + hex;
  if (mode === 'entity') return '&#x' + hex + ';';
  return 'U+' + hex;
}

export function filterGlyphs(entries: GlyphEntry[], query: string, aliases: boolean) {
  const term = query.trim().toLowerCase();
  const code = term.replace(/^(u\+|0x|&#x|\\u?)/, '').replace(/;$/, '');
  const char = [...query].length === 1 ? query.codePointAt(0) : undefined;
  return entries.filter(({ point, alias, name }) => {
    if (!term && char === undefined) return aliases || !alias;
    if (char !== undefined) return point === char;
    if (code && hexPoint(point).toLowerCase().includes(code)) return true;
    return (aliases || !alias) && name.toLowerCase().includes(term);
  });
}

export function specimen(entries: GlyphEntry[], supported: Set<number>, zh: boolean) {
  const samples = [
    '山川湖海，日月星辰。天地玄黄，宇宙洪荒。春夏秋冬，风花雪月。',
    'The quick brown fox jumps over the lazy dog. 0123456789'
  ];
  for (const line of zh ? samples : samples.reverse()) {
    const letters = [...line].filter((c) => supported.has(c.codePointAt(0)!));
    if (letters.length >= 10) return letters.join('');
  }
  return entries
    .filter((e) => !e.alias && e.point > 32)
    .slice(0, 20)
    .map((e) => String.fromCodePoint(e.point))
    .join(' ');
}
