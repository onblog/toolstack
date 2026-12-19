import {
  GROUP_LABELS,
  buildGitignore,
  countLines,
  findTemplate,
  gitignoreTemplates,
  normaliseKey,
  templatesByGroup,
  unknownKeys
} from '../src/lib/gitignore.ts';

/**
 * Guards the .gitignore library and the merge logic.
 *
 * The merge is the part worth testing: several templates legitimately overlap
 * (`coverage/` appears in React and in the coverage template, `.env` in both envfiles and
 * Heroku), and a naive concatenation would emit duplicates. Order must also stay stable
 * so the output does not shuffle between renders of the same selection.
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

console.log('template table');
check('every key is unique', new Set(gitignoreTemplates.map((template) => template.key)).size, gitignoreTemplates.length);
check('every group has at least one template', Object.keys(GROUP_LABELS).every((group) => templatesByGroup(group as never).length > 0), true);
check('every template has lines', gitignoreTemplates.every((template) => template.lines.length > 0), true);
check('every template has both locales', gitignoreTemplates.every((template) => template.label.en !== '' && template.label.zh !== ''), true);
check('no template line is blank', gitignoreTemplates.every((template) => template.lines.every((line) => line.trim() !== '')), true);
check('keys are lowercase and slug-like', gitignoreTemplates.every((template) => /^[a-z0-9-]+$/.test(template.key)), true);
check('library is a useful size', gitignoreTemplates.length >= 50, true);
check('findTemplate resolves a known key', findTemplate('node')?.group, 'language');
check('findTemplate returns undefined otherwise', findTemplate('nope'), undefined);
check('normaliseKey trims and lowercases', normaliseKey('  Node  '), 'node');

console.log('\nbuilding a file');
const one = buildGitignore(['node']);
check('starts with the header', one.startsWith('# Generated locally by Toolstack'), true);
check('names its section', one.includes('# --- node ---'), true);
check('ends with a newline', one.endsWith('\n'), true);
check('contains a known line', one.includes('node_modules/'), true);

check('empty selection yields nothing', buildGitignore([]), '');
check('only unknown keys yields nothing', buildGitignore(['nope', 'also-nope']), '');
check('unknown keys are skipped but known ones survive', buildGitignore(['nope', 'python']).includes('__pycache__/'), true);
check('accepts oddly cased keys', buildGitignore(['  NODE ']).includes('node_modules/'), true);

const two = buildGitignore(['node', 'macos']);
check('two sections appear', [two.includes('# --- node ---'), two.includes('# --- macos ---')], [true, true]);
check('node comes before macos as requested', two.indexOf('# --- node ---') < two.indexOf('# --- macos ---'), true);
check('reversing the order swaps the sections', buildGitignore(['macos', 'node']).indexOf('# --- macos ---') < buildGitignore(['macos', 'node']).indexOf('# --- node ---'), true);

console.log('\nde-duplication');
// `coverage/` is in both the React and the coverage templates.
const overlap = buildGitignore(['react', 'coverage']);
check('a shared line appears once', overlap.split('\n').filter((line) => line.trim() === 'coverage/').length, 1);
check('the shared line keeps its first position', overlap.indexOf('coverage/') < overlap.indexOf('# --- coverage ---'), true);
// `.env` is in both envfiles and heroku.
const envOverlap = buildGitignore(['envfiles', 'heroku']);
check('a shared dotfile appears once', envOverlap.split('\n').filter((line) => line.trim() === '.env').length, 1);
// `npm-debug.log*` is in both node and logs.
const logOverlap = buildGitignore(['node', 'logs']);
check('a shared glob appears once', logOverlap.split('\n').filter((line) => line.trim() === 'npm-debug.log*').length, 1);
check('a whole file has no duplicate lines', (() => {
  const all = buildGitignore(gitignoreTemplates.map((template) => template.key));
  const dataLines = all.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#'));
  return dataLines.length === new Set(dataLines).size;
})(), true);
check('building every template is stable', buildGitignore(gitignoreTemplates.map((t) => t.key)) === buildGitignore(gitignoreTemplates.map((t) => t.key)), true);

console.log('\noptions');
const noSections = buildGitignore(['node'], { sections: false });
check('sections can be omitted', noSections.includes('# --- node ---'), false);
check('lines survive without sections', noSections.includes('node_modules/'), true);
const custom = buildGitignore(['node'], { header: '# mine' });
check('custom header is used', custom.startsWith('# mine'), true);
check('no header leaves the file starting with a section', buildGitignore(['node'], { header: '' }).startsWith('# --- node ---'), true);

console.log('\nhelper outputs');
check('unknownKeys reports the unknown ones', unknownKeys(['node', 'nope', 'python']), ['nope']);
check('unknownKeys ignores blanks', unknownKeys(['', '  ']), []);
check('countLines counts data lines only', countLines(['macos']), 7);
check('countLines counts across templates', countLines(['node', 'macos']) > countLines(['macos']), true);
check('countLines of nothing is zero', countLines([]), 0);
check('countLines ignores duplicates', countLines(['react', 'coverage']) < countLines(['react']) + countLines(['coverage']), true);

console.log(failures === 0 ? '\nAll gitignore checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
