import { describeChar, describeText, displayFor, summarise, toTsv } from '../src/lib/char-info.ts';

/**
 * Guards the per-character encoding table.
 *
 * The trap here is UTF-16: an emoji is one code point but two code units, so iterating
 * with `split('')` silently produces two broken rows. `describeText` must split by code
 * point, and `utf16` must still show both units.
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

const pick = (info: ReturnType<typeof describeChar>) => [
  info.codePointLabel,
  info.decimal,
  info.utf8,
  info.utf16,
  info.numericEntity,
  info.namedEntity,
  info.url,
  info.byteLength,
  info.astral
];

console.log('single characters');
check('Chinese "好"', pick(describeChar('好')), ['U+597D', '22909', 'e5 a5 bd', '597d', '&#22909;', null, '%E5%A5%BD', 3, false]);
check('ASCII "A"', pick(describeChar('A')), ['U+0041', '65', '41', '0041', '&#65;', null, 'A', 1, false]);
check('"&" has a named entity', pick(describeChar('&')), ['U+0026', '38', '26', '0026', '&#38;', '&amp;', '%26', 1, false]);
check('"<" has a named entity', pick(describeChar('<')), ['U+003C', '60', '3c', '003c', '&#60;', '&lt;', '%3C', 1, false]);
check('"©" has a named entity', describeChar('©').namedEntity, '&copy;');
check('accented "é" is two bytes', describeChar('é').utf8, 'c3 a9');
check('Cyrillic "д"', describeChar('д').utf8, 'd0 b4');

console.log('\nastral plane (the part that is easy to get wrong)');
const emoji = describeChar('😀');
check('one code point', emoji.codePointLabel, 'U+1F600');
check('decimal is the full code point', emoji.decimal, '128512');
check('UTF-8 is four bytes', emoji.utf8, 'f0 9f 98 80');
check('UTF-16 is a surrogate pair', emoji.utf16, 'd83d de00');
check('flagged as astral', emoji.astral, true);
check('byte length is 4', emoji.byteLength, 4);
check('URL encoding is percent-escaped UTF-8', emoji.url, '%F0%9F%98%80');
// `✅` is U+2705, inside the BMP; `🎉` (U+1F389) is the astral case.
check('✅ is inside the BMP', describeChar('✅').astral, false);
check('🎉 is also astral', describeChar('🎉').astral, true);
check('"中" is not astral', describeChar('中').astral, false);

console.log('\ntext splitting');
check('splits by code point, not by UTF-16 unit', describeText('a😀b').length, 3);
check('keeps the emoji whole', describeText('a😀b')[1].character, '😀');
check('mixed string order', describeText('好A😀').map((info) => info.display), ['好', 'A', '😀']);
check('empty string yields nothing', describeText(''), []);
check('limit truncates', describeText('abcdef', 3).length, 3);
check('limit counts code points', describeText('😀😀😀', 2).length, 2);

console.log('\nwhitespace and controls are visible');
check('space', displayFor(' ', 0x20), '␠');
check('tab', displayFor('\t', 0x09), '⇥');
check('newline', displayFor('\n', 0x0a), '⏎');
check('carriage return', displayFor('\r', 0x0d), '␍');
check('non-breaking space', displayFor('\u00a0', 0xa0), '␣');
check('NUL becomes a labelled control', displayFor('\u0000', 0), '␀');
check('ESC', displayFor('\u001b', 0x1b), '␛');
check('an unlisted control falls back to its code point', displayFor('\u0001', 0x01), 'U+0001');
check('a normal character is itself', displayFor('A', 0x41), 'A');
check('newline row still carries its bytes', describeText('\n')[0].utf8, '0a');

console.log('\nsummary and export');
const mixed = describeText('好A😀');
check('character count', summarise(mixed).characters, 3);
check('UTF-8 byte total', summarise(mixed).utf8Bytes, 3 + 1 + 4);
check('UTF-16 unit total counts the surrogate pair', summarise(mixed).utf16Units, 1 + 1 + 2);
check('astral count', summarise(mixed).astralCount, 1);
check('summary of nothing', summarise([]), { characters: 0, utf8Bytes: 0, utf16Units: 0, astralCount: 0 });
check('TSV has one line per character', toTsv(mixed).split('\n').length, 3);
check('TSV columns are tab separated', toTsv(describeText('A')), 'A\tU+0041\t65\t41\t0041\t&#65;\tA');
check('TSV uses the named entity when there is one', toTsv(describeText('&')).split('\t')[5], '&amp;');
check('TSV shows whitespace visibly', toTsv(describeText(' ')).split('\t')[0], '␠');

console.log(failures === 0 ? '\nAll character info checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
