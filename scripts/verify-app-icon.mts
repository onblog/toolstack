import { buildHtmlSnippet, buildManifest, groupById, iconGroups, uniqueSizes } from '../src/lib/app-icon.ts';

/**
 * Guards the app icon size tables and the manifest / markup they generate, so a
 * wrong size or a stray entry cannot silently ship.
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

console.log('size tables');
check('three groups', iconGroups.map((g) => g.id), ['ios', 'android', 'web']);
check('ios entry count', groupById('ios').entries.length, 11);
check('android entry count', groupById('android').entries.length, 5);
check('web entry count', groupById('web').entries.length, 3);
check('every size is a positive integer', iconGroups.every((g) => g.entries.every((e) => Number.isInteger(e.size) && e.size > 0)), true);
check('every entry has a unique name within its group', iconGroups.every((g) => new Set(g.entries.map((e) => e.name)).size === g.entries.length), true);
check('apple touch icon is 180', groupById('web').entries.find((e) => e.name === 'apple-touch-icon')?.size, 180);
check('app store icon is 1024', groupById('ios').entries.find((e) => e.name === 'icon-1024')?.size, 1024);
check('android xxxhdpi is 192', groupById('android').entries.find((e) => e.name === 'mipmap-xxxhdpi')?.size, 192);

console.log('\nsize de-duplication');
check('unique size count', uniqueSizes().length, 16);
check('120 is rendered once even though two entries use it', uniqueSizes().filter((s) => s === 120).length, 1);
check('sizes are sorted ascending', uniqueSizes(), [...uniqueSizes()].sort((a, b) => a - b));
check('dedupe covers every entry', uniqueSizes().length === new Set(iconGroups.flatMap((g) => g.entries.map((e) => e.size))).size, true);

console.log('\nmanifest');
const manifest = JSON.parse(buildManifest({ name: 'My App', shortName: 'My App', themeColor: '#101723', background: '#101723' }));
check('valid json with the given name', manifest.name, 'My App');
check('two PWA icons only', manifest.icons.length, 2);
check('PWA icons are 192 and 512', manifest.icons.map((i) => i.sizes), ['192x192', '512x512']);
check('apple-touch-icon stays out of the manifest', manifest.icons.some((i: { src: string }) => i.src.includes('apple-touch')), false);
check('icon entries are typed', manifest.icons.every((i: { type: string }) => i.type === 'image/png'), true);
check('trailing newline for editors', buildManifest({ name: 'a', shortName: 'a', themeColor: '#000', background: '#000' }).endsWith('\n'), true);

console.log('\nhtml snippet');
const snippet = buildHtmlSnippet();
check('links the manifest', snippet.includes('<link rel="manifest" href="/manifest.webmanifest" />'), true);
check('includes the apple touch icon', snippet.includes('rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"'), true);
check('does not leak the android mipmaps', snippet.includes('mipmap'), false);
check('one line per tag', snippet.split('\n').length, 2);

console.log(failures === 0 ? '\nAll app icon checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
