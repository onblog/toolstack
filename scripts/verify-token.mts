import { ACCURACY_NOTE, analyse, estimateTokens, tokenModels } from '../src/lib/token-estimate.ts';
import { tokenFixtures } from './token-fixtures.ts';

/**
 * Guards the token estimator.
 *
 * The fixtures were written after the weights were fitted and never took part in
 * training, so the errors asserted here are generalisation error, not a fit to the
 * training corpus. Thresholds carry headroom over the measured values (7.9% / 8.6%
 * mean, 20% worst) so ordinary noise does not break the build, while a regression
 * that reintroduced the old intercept bug would fail loudly.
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

console.log('feature extraction');
const sample = analyse('中文abc123  ');
check('cjk count', sample.cjk, 2);
check('latin word count', sample.words, 1);
check('latin char count', sample.latinChars, 3);
check('digit run count', sample.digitRuns, 1);
check('digit char count', sample.digits, 3);
check('space count', sample.spaces, 2);
check('symbol count', sample.symbols, 0);
check('total chars', sample.chars, 10);
// "1" / "999" / "10123456784" — three runs, not sixteen digits.
check('digits are counted as runs, not chars', analyse('1Z999AA10123456784').digitRuns, 3);
check('digit chars still counted', analyse('1Z999AA10123456784').digits, 15);
check('punctuation lands in symbols', analyse('a, b!').symbols, 2);

console.log('\nedge cases');
check('empty text costs zero', estimateTokens('', tokenModels['gpt-4o']), 0);
check('whitespace only is not zero', estimateTokens('   ', tokenModels['gpt-4o']) > 0, true);
check('never below one for real text', estimateTokens('a', tokenModels['gpt-4o']) >= 1, true);
check('cjk costs more under cl100k', estimateTokens('测试文本', tokenModels['gpt-4']) > estimateTokens('测试文本', tokenModels['gpt-4o']), true);
check('longer text costs more', estimateTokens('hello world again', tokenModels['gpt-4o']) > estimateTokens('hello', tokenModels['gpt-4o']), true);

console.log('\ngeneralisation on held-out fixtures');
for (const [modelId, truthKey] of [['gpt-4o', 'o200k'], ['gpt-4', 'cl100k']] as const) {
  const errors = tokenFixtures.map((fixture) => {
    const estimate = estimateTokens(fixture.text, tokenModels[modelId]);
    return Math.abs(estimate - fixture[truthKey]) / fixture[truthKey];
  });
  const sorted = [...errors].sort((a, b) => a - b);
  const mean = errors.reduce((a, b) => a + b, 0) / errors.length;
  const median = sorted[Math.floor(sorted.length / 2)];
  const worst = sorted[sorted.length - 1];
  console.log(`  ${modelId}: mean ${(mean * 100).toFixed(1)}%  median ${(median * 100).toFixed(1)}%  worst ${(worst * 100).toFixed(1)}%`);
  check(`${modelId} mean error under 12%`, mean < 0.12, true);
  check(`${modelId} median error under 10%`, median < 0.1, true);
  check(`${modelId} worst error under 30%`, worst < 0.3, true);
}

console.log('\nadvertised accuracy is honest');
check('measured note matches the fixture model', ACCURACY_NOTE.measured, '±8%');
check('approximate models are flagged', tokenModels['claude-sonnet'].confidence, 'approximate');
check('measured models are flagged', tokenModels['gpt-4o'].confidence, 'measured');
check('no model has an intercept', Object.values(tokenModels).every((m) => !('bias' in m.weights)), true);
check('every model scores positive', Object.values(tokenModels).every((m) => estimateTokens('hello world', m) > 0), true);

console.log(failures === 0 ? '\nAll token checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
