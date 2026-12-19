import { pinyin } from 'pinyin-pro';
import {
  DEFAULT_MODE,
  DEFAULT_SEPARATOR,
  SAMPLE_TEXT,
  detailRows,
  findMode,
  joinReadings,
  optionsFor,
  pinyinModes,
  polyphonicItems,
  separators,
  tidySpacing,
  type PinyinItem,
  type PinyinMode
} from '../src/lib/pinyin.ts';

/**
 * Guards the pinyin wrapper.
 *
 * The mapping from a UI mode to library options is asserted against the real library
 * rather than a mock, because the thing that can silently break is the shape of what
 * `pinyin-pro` returns — a renamed field or a changed default would still type-check with
 * a loose `Record<string, unknown>`.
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

const convert = (text: string, mode: PinyinMode, separator = ' ') =>
  (pinyin(text, optionsFor(mode, separator) as never) as string[]).join(separator);

const SENTENCE = '重庆的火锅口味很重';

console.log('mode table');
check('every mode id is unique', new Set(pinyinModes.map((mode) => mode.id)).size, pinyinModes.length);
check('six modes offered', pinyinModes.length, 6);
check('every mode has both locales', pinyinModes.every((mode) => mode.label.en !== '' && mode.label.zh !== ''), true);
check('every mode has a sample', pinyinModes.every((mode) => mode.sample !== ''), true);
check('default mode exists', findMode(DEFAULT_MODE).id, DEFAULT_MODE);
check('unknown mode falls back', findMode('nope').id, DEFAULT_MODE);
check('separator presets include no-separator', separators.some((entry) => entry.value === ''), true);
check('default separator is a space', DEFAULT_SEPARATOR, ' ');

console.log('\noptions mapping');
check('symbol mode keeps tone marks', optionsFor('symbol', ' ').toneType, 'symbol');
check('plain mode drops tones', optionsFor('plain', ' ').toneType, 'none');
check('num mode uses digits', optionsFor('num', ' ').toneType, 'num');
check('first mode uses the first-letter pattern', optionsFor('first', ' ').pattern, 'first');
check('initial mode uses the initial pattern', optionsFor('initial', ' ').pattern, 'initial');
check('final mode uses the final pattern', optionsFor('final', ' ').pattern, 'final');
check('all modes ask for an array', pinyinModes.every((mode) => optionsFor(mode.id, ' ').type === 'array'), true);
check('the separator is passed through', optionsFor('symbol', '-').separator, '-');

console.log('\nreal conversion');
check('tone marks', convert(SENTENCE, 'symbol'), 'chóng qìng de huǒ guō kǒu wèi hěn zhòng');
check('no tones', convert(SENTENCE, 'plain'), 'chong qing de huo guo kou wei hen zhong');
check('tone numbers', convert(SENTENCE, 'num'), 'chong2 qing4 de0 huo3 guo1 kou3 wei4 hen3 zhong4');
check('initials', convert(SENTENCE, 'first'), 'c q d h g k w h z');
check('syllable initials', convert(SENTENCE, 'initial'), 'ch q d h g k w h zh');
check('syllable finals', convert(SENTENCE, 'final'), 'ong ing e uo uo ou ei en ong');
check('hyphen separator', convert('你好', 'symbol', '-'), 'nǐ-hǎo');
check('no separator', convert('你好', 'symbol', ''), 'nǐhǎo');

console.log('\npolyphonic handling');
// 重庆 (chóng) vs 很重 (zhòng) in one sentence: the library resolves both from context.
const items = pinyin(SENTENCE, { type: 'all' }) as unknown as PinyinItem[];
check('重庆 reads chóng', items[0].result, 'chóng');
check('很重 reads zhòng', items[items.length - 1].result, 'zhòng');
check('重庆 is flagged as polyphonic', items[0].polyphonic?.includes('chóng'), true);
// 的 is also polyphonic (de / dí / dì), so it shows up alongside both 重 characters.
check('polyphonicItems lists every ambiguous character', polyphonicItems(items).map((item) => item.origin), ['重', '的', '重']);
// 山水 has a single reading each; 你好世界 would not work here because 好 is polyphonic.
const plainItems = pinyin('山水', { type: 'all' }) as unknown as PinyinItem[];
check('unambiguous text has no polyphonic flags', polyphonicItems(plainItems).length, 0);
check('好 is itself recognised as polyphonic', polyphonicItems(pinyin('你好世界', { type: 'all' }) as unknown as PinyinItem[]).map((i) => i.origin), ['好']);
check('non-Chinese is never polyphonic', polyphonicItems(pinyin('abc', { type: 'all' }) as unknown as PinyinItem[]).length, 0);

console.log('\ndetail rows');
const rows = detailRows(items);
check('one row per character', rows.length, items.length);
check('a Chinese row carries its parts', [rows[1].origin, rows[1].initial, rows[1].tone, rows[1].first], ['庆', 'q', '4', 'q']);
check('a polyphonic row is marked', rows[0].polyphonic, true);
check('a plain row is not marked', rows[1].polyphonic, false);
const mixed = detailRows(pinyin('好, world', { type: 'all' }) as unknown as PinyinItem[]);
check('non-Chinese rows are kept for alignment', mixed.some((row) => row.origin === ','), true);
check('non-Chinese rows have empty readings', mixed.find((row) => row.origin === ',')?.pinyin, '');
check('non-Chinese rows report no tone', mixed.find((row) => row.origin === 'w')?.tone, '');

console.log('\nhelpers');
check('joinReadings uses the separator', joinReadings(items.slice(0, 2), '-'), 'chóng-qìng');
check('joinReadings handles empty input', joinReadings([], ' '), '');
check('sample text exercises polyphones', SAMPLE_TEXT.includes('重'), true);
check('the sample converts without throwing', convert(SAMPLE_TEXT, 'symbol').length > 0, true);
check('punctuation survives conversion', convert('你好，世界', 'plain').includes('，'), true);
// nonZh: 'consecutive' keeps a run together instead of splitting it per character.
check('latin runs stay whole', convert('abc123', 'plain'), 'abc123');
check('latin words are not split into letters', convert('hello world', 'plain'), 'hello world');
check('mixed text keeps the latin intact', tidySpacing(convert('你好 world', 'plain')), 'ni hao world');
check('a double space is collapsed', tidySpacing('ni hao  world'), 'ni hao world');
check('newlines survive tidying', tidySpacing('ni hao\nshi jie'), 'ni hao\nshi jie');
check('trailing whitespace is removed', tidySpacing(' ni hao '), 'ni hao');

console.log(failures === 0 ? '\nAll pinyin checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
