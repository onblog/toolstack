import {
  CHANGE_PREFIX,
  DEFAULT_DIFF_OPTIONS,
  SAMPLE_LEFT,
  SAMPLE_RIGHT,
  alignArrays,
  canonicalJson,
  canonicalise,
  diffJson,
  diffLines,
  diffText,
  formatChangeReport,
  formatPath,
  parseJson,
  summariseChanges,
  type JsonValue
} from '../src/lib/json-diff.ts';

/**
 * Guards the structural JSON diff.
 *
 * The whole point of this tool over the text diff is that it understands JSON, so the
 * assertions that matter are the structural ones: key order must not matter, inserting
 * an array item must not cascade into "everything changed", and array alignment must
 * fall back cleanly when the inputs are pathological.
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

const section = (title: string) => console.log(`\n${title}`);

const parse = (text: string): JsonValue => {
  const result = parseJson(text);
  if (!result.ok) throw new Error(`fixture does not parse: ${text}`);
  return result.value;
};

/** 只取「种类 + 路径」的短形式，断言更易读。 */
const shape = (changes: ReturnType<typeof diffJson>) => changes.map((change) => `${change.kind} ${change.path}`);

section('parsing');
check('an object', parseJson('{"a":1}'), { ok: true, value: { a: 1 } });
check('an array', parseJson('[1,2]'), { ok: true, value: [1, 2] });
check('a bare number', parseJson('42'), { ok: true, value: 42 });
check('a bare string', parseJson('"x"'), { ok: true, value: 'x' });
check('null', parseJson('null'), { ok: true, value: null });
check('empty input is a failure', parseJson('').ok, false);
check('whitespace only is a failure', parseJson('   ').ok, false);
check('a trailing comma fails', parseJson('{"a":1,}').ok, false);
check('a missing quote fails', parseJson('{a:1}').ok, false);
check('the error carries a line', parseJson('{\n  "a": 1,\n}').line, 3);
check('the error carries a column', parseJson('{\n  "a": 1,\n}').column >= 1, true);
check('the error keeps the offending line as a snippet', parseJson('{\n  "a": 1,\n}').snippet, '}');
check('a failure has no value field', 'value' in parseJson('{'), false);

section('canonical form');
check('key order is normalised', canonicalJson({ b: 1, a: 2 }), '{"a":2,"b":1}');
check('nested key order is normalised', canonicalJson({ b: { d: 1, c: 2 } }), '{"b":{"c":2,"d":1}}');
check('array order is preserved', canonicalJson([2, 1]), '[2,1]');
check('object element order inside arrays is normalised', canonicalJson([{ b: 1, a: 2 }]), '[{"a":2,"b":1}]');
check('canonicalise is a copy', (() => {
  const input = { b: 1, a: 2 };
  const output = canonicalise(input) as Record<string, number>;
  output.a = 99;
  return input.a;
})(), 2);

section('paths');
check('the root', formatPath([]), '$');
check('a simple key', formatPath(['a']), '$.a');
check('a nested key', formatPath(['a', 'b']), '$.a.b');
check('an array index', formatPath(['items', 0]), '$.items[0]');
check('a key needing quotes', formatPath(['a b']), '$["a b"]');
check('a key with a dash is quoted', formatPath(['a-b']), '$["a-b"]');
check('a dollar-prefixed key is bare', formatPath(['$ref']), '$.$ref');
check('deep mixing', formatPath(['a', 2, 'b-c', 0]), '$.a[2]["b-c"][0]');

section('equal documents');
check('identical objects', diffJson(parse('{"a":1}'), parse('{"a":1}')), []);
check('key order does not matter', diffJson(parse('{"a":1,"b":2}'), parse('{"b":2,"a":1}')), []);
check('nested key order does not matter', diffJson(parse('{"o":{"x":1,"y":2}}'), parse('{"o":{"y":2,"x":1}}')), []);
check('identical arrays', diffJson(parse('[1,2,3]'), parse('[1,2,3]')), []);
check('identical scalars', diffJson(parse('"a"'), parse('"a"')), []);
check('null equals null', diffJson(parse('null'), parse('null')), []);
check('identical nested documents summarise as identical', summariseChanges(diffJson(parse('{"a":[1,{"b":2}]}'), parse('{"a":[1,{"b":2}]}'))).identical, true);

section('scalars');
check('a changed number', shape(diffJson(parse('{"a":1}'), parse('{"a":2}'))), ['changed $.a']);
check('a changed string', shape(diffJson(parse('{"a":"x"}'), parse('{"a":"y"}'))), ['changed $.a']);
check('a changed boolean', shape(diffJson(parse('{"a":true}'), parse('{"a":false}'))), ['changed $.a']);
check('a type change', shape(diffJson(parse('{"a":"1"}'), parse('{"a":1}'))), ['changed $.a']);
check('null to a value', shape(diffJson(parse('{"a":null}'), parse('{"a":1}'))), ['changed $.a']);
check('object to array', shape(diffJson(parse('{"a":{}}'), parse('{"a":[]}'))), ['changed $.a']);
check('the change keeps both sides', (() => {
  const [change] = diffJson(parse('{"a":1}'), parse('{"a":2}'));
  return [change.left, change.right];
})(), [1, 2]);

section('added and removed');
check('an added key', shape(diffJson(parse('{}'), parse('{"a":1}'))), ['added $.a']);
check('a removed key', shape(diffJson(parse('{"a":1}'), parse('{}'))), ['removed $.a']);
check('an added nested key', shape(diffJson(parse('{"o":{}}'), parse('{"o":{"a":1}}'))), ['added $.o.a']);
check('several keys come out in sorted order', shape(diffJson(parse('{}'), parse('{"b":1,"a":2,"c":3}'))), [
  'added $.a',
  'added $.b',
  'added $.c'
]);
check('an added key keeps its value', diffJson(parse('{}'), parse('{"a":[1,2]}'))[0].right, [1, 2]);
check('a removed key keeps its value', diffJson(parse('{"a":{"x":1}}'), parse('{}'))[0].left, { x: 1 });
check('added has no left side', 'left' in diffJson(parse('{}'), parse('{"a":1}'))[0], false);
check('removed has no right side', 'right' in diffJson(parse('{"a":1}'), parse('{}'))[0], false);

section('arrays: content alignment');
// 关键能力：中间插入一项，后面的元素不应被误报
check('inserting in the middle reports one addition', shape(diffJson(parse('[1,2,3]'), parse('[1,9,2,3]'))), ['added $[1]']);
check('appending reports one addition', shape(diffJson(parse('[1,2]'), parse('[1,2,3]'))), ['added $[2]']);
check('removing from the middle reports one removal', shape(diffJson(parse('[1,9,2,3]'), parse('[1,2,3]'))), ['removed $[1]']);
// [1,2,3] 对 [3,2,1] 的最长公共子序列长度是 1（无论挑哪一个），所以剩下四个元素
// 按顺序两两配对 → 两条 changed；这里断言的是「不会退化成整份文档都变了」
check('reordering array items reports positional changes, not a whole-document change', shape(diffJson(parse('[1,2,3]'), parse('[3,2,1]'))), [
  'changed $[1]',
  'changed $[2]'
]);
check('array of objects keeps matches', shape(diffJson(parse('[{"id":1},{"id":2}]'), parse('[{"id":1},{"id":3},{"id":2}]'))), [
  'added $[1]'
]);
check('an edited array item is reported as a change', shape(diffJson(parse('[{"id":1,"v":1}]'), parse('[{"id":1,"v":2}]'))), [
  'changed $[0].v'
]);
check('an added object item keeps its value', diffJson(parse('[]'), parse('[{"a":1}]'))[0].right, { a: 1 });

// 配对只在类型相同时发生，否则对象和数字会被凑成一对「changed」，看着莫名
check('a type mismatch blocks pairing', shape(diffJson(parse('[{"a":1}]'), parse('[5]'))), ['removed $[0]', 'added $[0]']);
check('scalar type mismatch blocks pairing too', shape(diffJson(parse('[1]'), parse('["1"]'))), ['removed $[0]', 'added $[0]']);
check('more removals than additions leaves the extras as removals', shape(diffJson(parse('[1,2,3]'), parse('[9]'))), [
  'changed $[0]',
  'removed $[1]',
  'removed $[2]'
]);
check('a paired element reports the nested path', shape(diffJson(parse('[{"id":1,"v":1}]'), parse('[{"id":1,"v":2}]'))), ['changed $[0].v']);

// 值也要断言：只比「种类 + 路径」的话，把真实值覆盖成下标这种 bug 完全看不出来
check('an index-mode change keeps its values', (() => {
  const [change] = diffJson(parse('[1,2,3]'), parse('[1,9,2,3]'), { arrayMode: 'index' });
  return [change.path, change.left, change.right];
})(), ['$[1]', 2, 9]);
check('an index-mode change records both indexes', (() => {
  const [change] = diffJson(parse('[1,2,3]'), parse('[1,9,2,3]'), { arrayMode: 'index' });
  return [change.leftIndex, change.rightIndex];
})(), [1, 1]);
check('a nested change inside a paired array item keeps its values', (() => {
  const [change] = diffJson(parse('[{"id":1,"v":1}]'), parse('[{"id":1,"v":2}]'));
  return [change.left, change.right];
})(), [1, 2]);
check('a paired item reports its positions', (() => {
  const [change] = diffJson(parse('[{"id":1,"v":1}]'), parse('[{"id":1,"v":2}]'));
  return [change.leftIndex, change.rightIndex];
})(), [0, 0]);
check('a removed array item keeps its value', (() => {
  const [change] = diffJson(parse('[1,9,2]'), parse('[1,2]'));
  return [change.kind, change.left, change.leftIndex];
})(), ['removed', 9, 1]);
check('an added array item keeps its value', (() => {
  const [change] = diffJson(parse('[1,2]'), parse('[1,9,2]'));
  return [change.kind, change.right, change.rightIndex];
})(), ['added', 9, 1]);

section('arrays: index alignment');
const byIndex = { arrayMode: 'index' as const };
check('inserting in the middle shifts everything', shape(diffJson(parse('[1,2,3]'), parse('[1,9,2,3]'), byIndex)), [
  'changed $[1]',
  'changed $[2]',
  'added $[3]'
]);
check('index mode on equal arrays still reports nothing', diffJson(parse('[1,2]'), parse('[1,2]'), byIndex), []);
check('index mode removing the tail', shape(diffJson(parse('[1,2,3]'), parse('[1,2]'), byIndex)), ['removed $[2]']);

section('alignment internals');
check('an exact match aligns one to one', alignArrays([1, 2], [1, 2], DEFAULT_DIFF_OPTIONS).pairs, [[0, 0], [1, 1]]);
check('a prepend leaves the rest paired', alignArrays([1, 2], [0, 1, 2], DEFAULT_DIFF_OPTIONS).pairs, [[0, 1], [1, 2]]);
check('a prepend marks the new index', alignArrays([1, 2], [0, 1, 2], DEFAULT_DIFF_OPTIONS).added, [0]);
check('a removal marks the old index', alignArrays([0, 1, 2], [1, 2], DEFAULT_DIFF_OPTIONS).removed, [0]);
check('nothing in common', alignArrays([1, 2], [3, 4], DEFAULT_DIFF_OPTIONS).pairs, []);
check('an empty side is all adds', alignArrays([], [1, 2], DEFAULT_DIFF_OPTIONS).added, [0, 1]);
check('an empty side is all removes', alignArrays([1, 2], [], DEFAULT_DIFF_OPTIONS).removed, [0, 1]);
check('both empty', alignArrays([], [], DEFAULT_DIFF_OPTIONS), { pairs: [], removed: [], added: [] });
// 超过 100 万格的退化路径：不追求最优对齐，但必须终止且不丢元素
const bigLeft = Array.from({ length: 1100 }, (_, index) => index);
const bigRight = Array.from({ length: 1100 }, (_, index) => index + 1000);
const bigAlignment = alignArrays(bigLeft, bigRight, DEFAULT_DIFF_OPTIONS);
check('an oversized alignment still pairs by index', bigAlignment.pairs.length, 1100);
check('an oversized alignment adds nothing', bigAlignment.added.length, 0);

section('options');
check('case sensitivity is on by default', DEFAULT_DIFF_OPTIONS.caseSensitive, true);
check('case differences are reported by default', shape(diffJson(parse('{"a":"A"}'), parse('{"a":"a"}'))), ['changed $.a']);
check('case can be ignored', diffJson(parse('{"a":"A"}'), parse('{"a":"a"}'), { caseSensitive: false }), []);
check('ignoring case in arrays matches elements', diffJson(parse('["A"]'), parse('["a"]'), { caseSensitive: false }), []);
check('numbers are strict by default', shape(diffJson(parse('{"a":1}'), parse('{"a":1.5}'))), ['changed $.a']);
check('a tolerance absorbs small differences', diffJson(parse('{"a":1}'), parse('{"a":1.02}'), { numberTolerance: 0.1 }), []);
check('a tolerance still reports big differences', shape(diffJson(parse('{"a":1}'), parse('{"a":2}'), { numberTolerance: 0.1 })), ['changed $.a']);
check('a negative tolerance is treated as its magnitude', diffJson(parse('{"a":1}'), parse('{"a":1.02}'), { numberTolerance: -0.1 }), []);
check('the default array mode is lcs', DEFAULT_DIFF_OPTIONS.arrayMode, 'lcs');
check('key order is not reported by default', diffJson(parse('{"a":1,"b":2}'), parse('{"b":2,"a":1}')), []);
const reordered = diffJson(parse('{"a":1,"b":2}'), parse('{"b":2,"a":1}'), { reportKeyOrder: true });
check('key order can be reported', shape(reordered), ['reordered $']);
check('the reordered change carries both orders', [reordered[0].leftKeys, reordered[0].rightKeys], [['a', 'b'], ['b', 'a']]);
check('the reordered report shows both orders', formatChangeReport(diffJson(parse('{"a":1,"b":2}'), parse('{"b":2,"a":1}'), { reportKeyOrder: true })), '↕ $: a, b → b, a');
check('a reorder with different keys reports only the shared ones', (() => {
  const [change] = diffJson(parse('{"a":1,"b":2}'), parse('{"b":2,"a":1,"c":3}'), { reportKeyOrder: true });
  return [change.leftKeys, change.rightKeys];
})(), [['a', 'b'], ['b', 'a']]);

section('summary');
check('an identical pair is identical', summariseChanges([]), { added: 0, removed: 0, changed: 0, reordered: 0, total: 0, identical: true });
check('counts add up', summariseChanges(diffJson(parse('{"a":1,"b":2}'), parse('{"a":9,"c":3}'))), {
  added: 1,
  removed: 1,
  changed: 1,
  reordered: 0,
  total: 3,
  identical: false
});
// 这条只断言不变量本身（总数等于数组长度、且各项计数之和相等），不写死具体条数
check('the total always equals the change count', (() => {
  const changes = diffJson(parse('[1,2,3]'), parse('[3,2,1,4]'));
  const summary = summariseChanges(changes);
  return [summary.total === changes.length, summary.added + summary.removed + summary.changed + summary.reordered === summary.total];
})(), [true, true]);

section('report output');
check('an identical report says so', formatChangeReport([], 'en'), 'Both JSON documents are identical.');
check('an identical report in chinese', formatChangeReport([], 'zh'), '两份 JSON 结构完全相同。');
check('a changed line', formatChangeReport(diffJson(parse('{"a":1}'), parse('{"a":2}'))), '~ $.a: 1 → 2');
check('an added line', formatChangeReport(diffJson(parse('{}'), parse('{"a":"x"}'))), '+ $.a = "x"');
check('a removed line', formatChangeReport(diffJson(parse('{"a":"x"}'), parse('{}'))), '- $.a = "x"');
check('a long value is truncated', formatChangeReport(diffJson(parse('{}'), parse(`{"a":"${'x'.repeat(300)}"}`))).endsWith('…'), true);
check('one line per change', formatChangeReport(diffJson(parse('{}'), parse('{"a":1,"b":2}'))).split('\n').length, 2);
check('prefixes are distinct per kind', new Set(Object.values(CHANGE_PREFIX)).size, 4);
check('the added prefix is plus', CHANGE_PREFIX.added, '+');
check('the removed prefix is minus', CHANGE_PREFIX.removed, '-');

section('diff lines');
check('one line per change', diffLines(diffJson(parse('{"a":1}'), parse('{"a":2}'))).length, 1);
check('a line carries its kind', diffLines(diffJson(parse('{"a":1}'), parse('{"a":2}')))[0].kind, 'changed');
check('a line carries its path', diffLines(diffJson(parse('{"a":1}'), parse('{"a":2}')))[0].path, '$.a');
check('a line includes both values', diffLines(diffJson(parse('{"a":1}'), parse('{"a":2}')))[0].text, '$.a: 1 → 2');
check('no changes yields no lines', diffLines([]), []);

section('text entry point');
const both = diffText('{"a":1}', '{"a":2}');
check('a successful comparison', both.ok, true);
check('it returns the summary', both.ok ? both.summary.changed : -1, 1);
const broken = diffText('{"a":1}', '{oops}');
check('a broken right side is not ok', broken.ok, false);
check('it reports which side failed', broken.ok ? 'n/a' : [broken.left.ok, broken.right.ok], [true, false]);
check('a broken left side is not ok', diffText('{', '{}').ok, false);

section('sample documents');
// 两个输入框默认就填这一对，它必须能解析、又必须真的演示出各类差异
check('the left sample parses', parseJson(SAMPLE_LEFT).ok, true);
check('the right sample parses', parseJson(SAMPLE_RIGHT).ok, true);
const sampleChanges = diffJson(parse(SAMPLE_LEFT), parse(SAMPLE_RIGHT));
const sampleKinds = new Set(sampleChanges.map((change) => change.kind));
check('the sample shows an addition', sampleKinds.has('added'), true);
check('the sample shows a removal', sampleKinds.has('removed'), true);
check('the sample shows a change', sampleKinds.has('changed'), true);
check(
  'the sample shows a change nested inside an array item',
  sampleChanges.some((change) => change.kind === 'changed' && change.path.startsWith('$.tools[')),
  true
);
check(
  'the sample does not report the reordered keys as differences',
  sampleChanges.some((change) => change.kind === 'reordered'),
  false
);
check('the samples are not identical', sampleChanges.length > 0, true);
check('both samples default to non-empty text', [SAMPLE_LEFT.trim().length > 0, SAMPLE_RIGHT.trim().length > 0], [true, true]);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
