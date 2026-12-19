import {
  CALC_ERRORS,
  EMPTY_MEMORY,
  HISTORY_LIMIT,
  KEYPAD,
  MAX_INPUT_LENGTH,
  MEMORY_KEYS,
  backspace,
  evaluate,
  evaluateRpn,
  findKeyByKeyboard,
  formatNumber,
  groupThousands,
  insertValue,
  normaliseInput,
  previewResult,
  pushHistory,
  toRpn,
  tokenize,
  applyMemory,
  type HistoryEntry
} from '../src/lib/calc.ts';

/**
 * Guards the calculator's expression engine.
 *
 * No `eval` is involved, so every stage is assertable: tokenising (especially the
 * unary-minus decision), the shunting-yard ordering, and the RPN evaluation with
 * its percent flag. The percent rules are the risky part — `100+10%` is 110 while
 * `100*10%` is 10, and getting that backwards still produces plausible numbers.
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

/** 只关心算出来的值，省得每条都写 `.value`。 */
const value = (input: string) => {
  const result = evaluate(input);
  return result.ok ? result.value : `#${result.error}`;
};

section('normalisation');
check('full-width digits', normaliseInput('１２３'), '123');
check('full-width operators', normaliseInput('１＋２－３'), '1+2-3');
check('full-width multiply and divide', normaliseInput('６×７÷２'), '6*7/2');
check('full-width parentheses', normaliseInput('（１＋２）'), '(1+2)');
check('unicode minus', normaliseInput('5−3'), '5-3');
check('unicode times', normaliseInput('5✕3'), '5*3');
check('unicode divide', normaliseInput('5÷3'), '5/3');
check('full-width full stop', normaliseInput('１．５'), '1.5');
check('ideographic space', normaliseInput('1\u30002'), '1 2');
check('full-width comma is dropped', normaliseInput('1，2'), '12');
check('already ascii is untouched', normaliseInput('1+2*(3-4)'), '1+2*(3-4)');

section('tokenising');
check('a single number', tokenize('42').tokens, [{ type: 'number', value: 42 }]);
check('a decimal', tokenize('3.5').tokens, [{ type: 'number', value: 3.5 }]);
check('a leading dot', tokenize('.5').tokens, [{ type: 'number', value: 0.5 }]);
check('operators', tokenize('1+2').tokens.map((token) => token.type), ['number', 'operator', 'number']);
check('binary minus stays binary', tokenize('5-3').tokens[1], { type: 'operator', value: '-' });
check('leading minus is unary', tokenize('-3').tokens[0], { type: 'operator', value: 'neg' });
check('minus after an operator is unary', tokenize('2*-3').tokens.map((token) => (token.type === 'operator' ? token.value : token.type)), [
  'number',
  '*',
  'neg',
  'number'
]);
check('minus after a paren is unary', tokenize('(-3)').tokens.map((token) => (token.type === 'operator' ? token.value : token.type)), [
  'lparen',
  'neg',
  'number',
  'rparen'
]);
check('minus after a percent is binary', tokenize('50%-3').tokens.map((token) => (token.type === 'operator' ? token.value : token.type)), [
  'number',
  'percent',
  '-',
  'number'
]);
check('a leading plus is dropped', tokenize('+5').tokens, [{ type: 'number', value: 5 }]);
check('the percent sign is its own token', tokenize('50%').tokens[1], { type: 'percent' });
check('whitespace is ignored', tokenize(' 1 + 2 ').tokens.length, 3);
check('a stray multiply is a syntax error', tokenize('*3').error, 'syntax');
check('a missing operand is a syntax error', tokenize('1+*2').error, 'syntax');
check('letters are a syntax error', tokenize('1+a').error, 'syntax');
check('a lone dot is a syntax error', tokenize('.').error, 'syntax');
check('a second dot splits into two numbers', tokenize('1.2.3').tokens.length, 2);
check('empty input tokenises to nothing', tokenize('').tokens, []);

section('shunting yard');
check('addition order', toRpn(tokenize('1+2').tokens).rpn.map((token) => token.value ?? token.type), [1, 2, '+']);
check(
  'multiplication binds tighter',
  toRpn(tokenize('1+2*3').tokens).rpn.map((token) => token.value ?? token.type),
  [1, 2, 3, '*', '+']
);
check(
  'parentheses override precedence',
  toRpn(tokenize('(1+2)*3').tokens).rpn.map((token) => token.value ?? token.type),
  [1, 2, '+', 3, '*']
);
check(
  'left associativity',
  toRpn(tokenize('8-4-2').tokens).rpn.map((token) => token.value ?? token.type),
  [8, 4, '-', 2, '-']
);
check(
  'division is left associative too',
  toRpn(tokenize('100/5/2').tokens).rpn.map((token) => token.value ?? token.type),
  [100, 5, '/', 2, '/']
);
check(
  'unary minus binds tighter than multiply',
  toRpn(tokenize('2*-3').tokens).rpn.map((token) => token.value ?? token.type),
  [2, 3, 'neg', '*']
);
check('an unmatched close paren is caught', toRpn(tokenize('1+2)').tokens).error, 'unbalanced');
check('an unclosed paren is caught', toRpn(tokenize('(1+2').tokens).error, 'unbalanced');
check('nested parens', toRpn(tokenize('((1+2))').tokens).rpn.filter((token) => token.type === 'lparen').length, 0);

section('rpn evaluation');
check('a plain sum', evaluateRpn(toRpn(tokenize('1+2').tokens).rpn).value, 3);
check('division by zero is reported', evaluateRpn(toRpn(tokenize('1/0').tokens).rpn).error, 'divide-by-zero');
check('zero divided by a number is fine', evaluateRpn(toRpn(tokenize('0/5').tokens).rpn).value, 0);
check('a negative zero result normalises', evaluateRpn(toRpn(tokenize('0-0').tokens).rpn).value, 0);
check('an operator with no operands is a syntax error', evaluateRpn([{ type: 'operator', value: '+' }]).error, 'syntax');

section('arithmetic');
check('addition', value('1+2'), 3);
check('subtraction', value('10-4'), 6);
check('multiplication', value('6*7'), 42);
check('division', value('9/3'), 3);
check('precedence', value('1+2*3'), 7);
check('parentheses', value('(1+2)*3'), 9);
check('nested parentheses', value('2*(3+(4-1))'), 12);
check('left to right subtraction', value('8-4-2'), 2);
check('left to right division', value('100/5/2'), 10);
check('decimal arithmetic', value('1.5*2'), 3);
check('negative result', value('3-10'), -7);
check('unary minus at the start', value('-3+2'), -1);
check('unary minus after an operator', value('2*-3'), -6);
check('double minus means plus', value('5--3'), 8);
check('minus a negative in parens', value('5-(-3)'), 8);
check('minus a parenthesised sum', value('10-(2+3)'), 5);
check('a big chain', value('1+2*3-4/2'), 5);
check('spaces are harmless', value(' 1 + 2 * 3 '), 7);
check('full-width input still computes', value('（１＋２）×３'), 9);

section('percent');
// 物理计算器的语义：加减法里百分号是「左操作数的百分之几」
check('a bare percent is a hundredth', value('50%'), 0.5);
check('adding a percent increases by that share', value('100+10%'), 110);
check('subtracting a percent reduces by that share', value('100-10%'), 90);
check('multiplying by a percent is a plain product', value('100*10%'), 10);
check('dividing by a percent is a plain quotient', value('100/10%'), 1000);
check('percent of a computed left side', value('(50+50)+10%'), 110);
check('percent after a multiplication', value('2*50%'), 1);
check('percent inside parentheses', value('(100+10%)*2'), 220);
check('two percents in a chain', value('100+10%+10%'), 121);
check('a percent with a decimal', value('200+2.5%'), 205);
check('percent then multiply', value('50%*8'), 4);

section('errors');
check('empty input', evaluate('').error, 'empty');
check('whitespace only', evaluate('   ').error, 'empty');
check('a trailing operator', evaluate('1+').error, 'trailing-operator');
check('a trailing open paren', evaluate('1+(').error, 'trailing-operator');
check('unbalanced open', evaluate('(1+2').error, 'unbalanced');
check('unbalanced close', evaluate('1+2)').error, 'unbalanced');
check('two numbers with no operator', evaluate('1 2').error, 'syntax');
check('a very long input is rejected', evaluate('1+'.repeat(MAX_INPUT_LENGTH)).error, 'syntax');
check('preview of a valid expression', previewResult('2*3'), 6);
check('preview of an incomplete expression', previewResult('2*'), null);
check('preview of an empty expression', previewResult(''), null);
check('an ok result carries the normalised expression', evaluate('　１＋２　').expression, '1+2');
check('the error list has no duplicates', new Set(CALC_ERRORS).size, CALC_ERRORS.length);

section('formatting');
// 0.1+0.2 的双精度结果是 0.30000000000000004，直接显示像是计算器坏了
check('floating point noise is rounded away', formatNumber(0.1 + 0.2), '0.3');
check('integers lose the decimal point', formatNumber(3), '3');
check('negative zero prints as zero', formatNumber(-0), '0');
check('a third', formatNumber(1 / 3), '0.333333333333');
check('a large integer stays readable', formatNumber(1234567), '1234567');
check('very large numbers go exponential', formatNumber(1e13), '1e+13');
check('very small numbers go exponential', formatNumber(1e-10), '1e-10');
check('the boundary stays decimal', formatNumber(1e11), '100000000000');
check('infinity', formatNumber(Infinity), '∞');
check('negative infinity', formatNumber(-Infinity), '-∞');
check('not a number', formatNumber(NaN), 'NaN');
check('zero', formatNumber(0), '0');
check('a repeating decimal from division', formatNumber(2 / 3), '0.666666666667');
check('a result below one', formatNumber(0.5), '0.5');
check('scientific notation keeps its sign', formatNumber(1.5e20), '1.5e+20');

check('thousands grouping', groupThousands('1234567'), '1,234,567');
check('grouping keeps the sign', groupThousands('-1234'), '-1,234');
check('grouping keeps the fraction', groupThousands('12345.678'), '12,345.678');
check('grouping skips short numbers', groupThousands('999'), '999');
check('grouping skips exponentials', groupThousands('1e+13'), '1e+13');
check('grouping ignores plain text', groupThousands('abc'), 'abc');

section('memory');
check('empty memory is inactive', EMPTY_MEMORY, { value: 0, active: false });
check('M+ stores the current value', applyMemory(EMPTY_MEMORY, 'add', 5).memory, { value: 5, active: true });
check('M+ accumulates', applyMemory({ value: 5, active: true }, 'add', 3).memory.value, 8);
check('M- subtracts', applyMemory({ value: 5, active: true }, 'subtract', 3).memory.value, 2);
check('MC clears and deactivates', applyMemory({ value: 5, active: true }, 'clear', 5).memory, { value: 0, active: false });
check('MR recalls the stored value', applyMemory({ value: 7, active: true }, 'recall', null).insert, 7);
check('MR on an empty memory inserts nothing', applyMemory(EMPTY_MEMORY, 'recall', null).insert, null);
check('M+ does not touch the input', applyMemory(EMPTY_MEMORY, 'add', 5).insert, null);
check('M+ with no current value is a no-op', applyMemory(EMPTY_MEMORY, 'add', null).memory, { value: 0, active: false });
check('M+ ignores a non-finite current value', applyMemory(EMPTY_MEMORY, 'add', Infinity).memory.active, false);
check('memory operations never mutate the input object', (() => {
  const memory = { value: 1, active: true };
  applyMemory(memory, 'add', 1);
  return memory.value;
})(), 1);
check('four memory keys', MEMORY_KEYS.map((key) => key.action), ['clear', 'recall', 'add', 'subtract']);

section('history');
const entry = (expression: string, result: number): HistoryEntry => ({ expression, result, display: String(result) });
check('a new entry goes first', pushHistory([entry('1+1', 2)], entry('2+2', 4))[0].expression, '2+2');
check('the list grows', pushHistory([entry('1+1', 2)], entry('2+2', 4)).length, 2);
check('a repeated entry is not duplicated', pushHistory([entry('1+1', 2)], entry('1+1', 2)).length, 1);
check('a repeated entry moves to the front', pushHistory([entry('1+1', 2), entry('2+2', 4)], entry('2+2', 4))[0].expression, '2+2');
check('the same expression with a new result is kept', pushHistory([entry('1+1', 2)], entry('1+1', 3)).length, 2);
check('the list is capped', pushHistory(Array.from({ length: HISTORY_LIMIT }, (_, i) => entry(`${i}+0`, i)), entry('new', 1)).length, HISTORY_LIMIT);
check('the cap keeps the newest', pushHistory(Array.from({ length: HISTORY_LIMIT }, (_, i) => entry(`${i}+0`, i)), entry('new', 1))[0].expression, 'new');

section('editing');
check('inserting into an empty expression', insertValue('', 5), '5');
check('inserting after an operator', insertValue('1+', 5), '1+5');
check('inserting after an operand adds a multiply', insertValue('1+2', 5), '1+2*5');
check('inserting after a close paren adds a multiply', insertValue('(1+2)', 5), '(1+2)*5');
check('inserting after a percent adds a multiply', insertValue('50%', 2), '50%*2');
check('a negative value is parenthesised', insertValue('1+', -5), '1+(-5)');
check('a negative value at the start needs no parens', insertValue('', -5), '-5');
check('inserting a decimal', insertValue('', 0.5), '0.5');
check('inserting zero', insertValue('', 0), '0');

check('backspace removes one character', backspace('123'), '12');
check('backspace on an empty string is safe', backspace(''), '');
check('backspace removes a parenthesised negative whole', backspace('1+(-5)'), '1+');
check('backspace is a plain delete elsewhere', backspace('1+2'), '1+');
check('backspace leaves a lone operator', backspace('12+'), '12');

section('keypad');
check('the equals key spans the whole row', KEYPAD.find((key) => key.id === 'equals')?.span, 4);
check('every action key has an action', KEYPAD.filter((key) => key.action !== undefined).every((key) => key.insert === undefined), true);
check('every insert key has text', KEYPAD.filter((key) => key.insert !== undefined).every((key) => key.insert !== ''), true);
check('every key has a unique id', new Set(KEYPAD.map((key) => key.id)).size, KEYPAD.length);
check('ten digit keys', KEYPAD.filter((key) => key.tone === 'digit' && /^[0-9]$/.test(key.insert ?? '')).length, 10);
check('four operator keys', KEYPAD.filter((key) => key.tone === 'operator').length, 4);
// 四个运算符一个都不能少 —— 第一版就漏了加号，键盘上找不到它
check(
  'the four operators cover add, subtract, multiply and divide',
  // 字符串默认排序按码位：* (42) < + (43) < - (45) < / (47)
  KEYPAD.filter((key) => key.tone === 'operator').map((key) => key.insert).sort().join(''),
  '*+-/'
);
check('the digit row is complete', KEYPAD.filter((key) => /^[0-9]$/.test(key.insert ?? '')).map((key) => key.insert).join(''), '7894561230');
check('equals is the last key so it can span the final row', KEYPAD[KEYPAD.length - 1].id, 'equals');
check('the division key inserts ascii', KEYPAD.find((key) => key.id === 'divide')?.insert, '/');
check('the multiply key inserts ascii', KEYPAD.find((key) => key.id === 'multiply')?.insert, '*');
check('the minus key inserts ascii', KEYPAD.find((key) => key.id === 'subtract')?.insert, '-');
check('enter runs equals', findKeyByKeyboard('Enter')?.action, 'equals');
check('the equals key also accepts =', findKeyByKeyboard('=')?.action, 'equals');
check('escape clears', findKeyByKeyboard('Escape')?.action, 'clear');
check('backspace deletes', findKeyByKeyboard('Backspace')?.action, 'backspace');
check('digits map to themselves', findKeyByKeyboard('7')?.insert, '7');
check('an unmapped key returns nothing', findKeyByKeyboard('F5'), undefined);
check('every key with a keyboard shortcut maps back to itself', KEYPAD.every((key) => (key.keys ?? []).every((token) => findKeyByKeyboard(token)?.id === key.id)), true);

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
process.exit(failures === 0 ? 0 : 1);
