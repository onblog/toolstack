import {
  findMime,
  mimeCount,
  mimeEntriesOf,
  mimeGroups,
  mimeTypes,
  searchMime,
  type MimeCategory
} from '../src/lib/mime-types.ts';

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

console.log('coverage');
check('at least 120 types', mimeCount >= 120, true);
check('declared count matches length', mimeCount, mimeTypes.length);
check('every category represented', mimeGroups.map((group) => group.category).filter((category) => mimeEntriesOf(category).length === 0), []);
check('categories in declaration order', mimeGroups.map((group) => group.category), ['text', 'application', 'image', 'audio', 'video', 'font', 'model']);

console.log('structure');
const badTypes = mimeTypes.filter((entry) => !/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(entry.type));
check('type strings are well formed', badTypes.map((entry) => entry.type), []);
check('types are unique', new Set(mimeTypes.map((entry) => entry.type)).size, mimeTypes.length);

const prefixMismatch = mimeTypes
  .filter((entry) => entry.type.split('/')[0] !== entry.category)
  .map((entry) => `${entry.type} declared as ${entry.category}`);
check('category matches the type prefix', prefixMismatch, []);

const badExtensions = mimeTypes.flatMap((entry) =>
  entry.extensions.filter((ext) => !/^[a-z0-9][a-z0-9.+#-]*$/.test(ext)).map((ext) => `${entry.type}: ${ext}`)
);
check('extensions are lowercase and dotless', badExtensions, []);

const duplicates: string[] = [];
const seen = new Map<string, string>();
for (const entry of mimeTypes) {
  for (const extension of entry.extensions) {
    if (seen.has(extension)) duplicates.push(`${extension}: ${seen.get(extension)} vs ${entry.type}`);
    else seen.set(extension, entry.type);
  }
}
check('no extension is claimed twice', duplicates, []);
check('extensions indexed', seen.size > 120, true);

console.log('known lookups');
const known: Array<[string, string]> = [
  ['json', 'application/json'],
  ['html', 'text/html'],
  ['htm', 'text/html'],
  ['css', 'text/css'],
  ['js', 'text/javascript'],
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['svg', 'image/svg+xml'],
  ['webp', 'image/webp'],
  ['mp3', 'audio/mpeg'],
  ['mp4', 'video/mp4'],
  ['woff2', 'font/woff2'],
  ['pdf', 'application/pdf'],
  ['zip', 'application/zip'],
  ['gz', 'application/gzip'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['yaml', 'application/yaml'],
  ['yml', 'application/yaml'],
  ['glb', 'model/gltf-binary'],
  ['ico', 'image/vnd.microsoft.icon'],
  ['rar', 'application/vnd.rar']
];
check('known extensions resolve', known.filter(([ext, type]) => findMime(ext)?.type !== type), []);
check('leading dot is ignored', findMime('.json')?.type, 'application/json');
check('case is ignored', findMime('JSON')?.type, 'application/json');
check('unknown extension returns nothing', findMime('nope'), undefined);
check('empty input returns nothing', findMime('   '), undefined);

console.log('filtering');
check('empty term returns everything', searchMime('').length, mimeCount);
check('filters by extension', searchMime('png').some((entry) => entry.type === 'image/png'), true);
check('filters by type prefix', searchMime('image/').every((entry) => entry.type.startsWith('image/')), true);
check('filters by note text', searchMime('lossless').some((entry) => entry.type === 'image/png'), true);
check('leading dot tolerated', searchMime('.svg').some((entry) => entry.type === 'image/svg+xml'), true);
check('unknown term yields nothing', searchMime('zzzznotathing').length, 0);

console.log('notes');
const noteLocales: string[] = [];
for (const entry of mimeTypes) {
  if (!entry.note) continue;
  if (!entry.note.en.trim() || !entry.note.zh.trim()) noteLocales.push(entry.type);
}
check('notes carry both locales', noteLocales, []);
const groupLocales = mimeGroups.filter((group) => !group.title.en || !group.title.zh || !group.description.en || !group.description.zh);
check('groups carry both locales', groupLocales.map((group) => group.category), []);

console.log('unofficial types are flagged');
check('unofficial flag present', mimeTypes.filter((entry) => entry.unofficial).length > 0, true);
check('iana types are not flagged', mimeTypes.filter((entry) => entry.type === 'application/json' && entry.unofficial).length, 0);
check('text/x-python flagged', findMime('py')?.unofficial, true);

console.log('per category counts');
for (const group of mimeGroups) {
  const count = mimeEntriesOf(group.category).length;
  console.log(`  ${group.category.padEnd(12)} ${count}`);
}
const thinCategories: MimeCategory[] = mimeGroups.filter((group) => mimeEntriesOf(group.category).length < 3).map((group) => group.category);
check('no category is nearly empty', thinCategories, []);

console.log(failures === 0 ? '\nAll MIME checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
