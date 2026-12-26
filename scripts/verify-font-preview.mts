import assert from 'node:assert/strict';
import { copyValue, filterGlyphs, glyphIndex, specimen } from '../src/lib/font-preview.ts';

const entries = glyphIndex({ 0: 4, 32: 1, 65: 2, 0x4e2d: 3, 0xd800: 9, 0xf001: 2, 0x1f551: 6 }, ['', 'space', 'Alpha']);
assert.equal(entries.length, 5);
assert.equal(filterGlyphs(entries, '', false).length, 4);
assert.equal(filterGlyphs(entries, '', true).length, 5);
assert.equal(filterGlyphs(entries, 'alpha', false)[0].point, 65);
assert.equal(filterGlyphs(entries, '中', false)[0].point, 0x4e2d);
assert.equal(filterGlyphs(entries, 'U+F001', false)[0].alias, true);
assert.equal(copyValue(0x1f551, 'character'), '🕑');
assert.equal(copyValue(65, 'unicode'), 'U+0041');
assert.equal(copyValue(0xf001, 'entity'), '&#xF001;');
assert.equal(copyValue(0xf001, 'css'), '\\F001');
const icons = glyphIndex({ 32: 1, 0xe001: 1, 0xe002: 2 });
assert.equal(icons[0].alias, false);
assert.equal(icons[0].point, 0xe001);
assert.ok(specimen(icons, new Set(), true).includes('\ue002'));

console.log('Font preview checks passed');
