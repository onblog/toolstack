/**
 * .gitignore template library.
 *
 * Free of the DOM so the templates and the merge logic can be verified with plain Node
 * (see `scripts/verify-gitignore.mts`).
 *
 * The `key` values follow the naming used by GitHub's `github/gitignore` collection
 * (CC0), which is the de-facto convention people type into "add gitignore" prompts. The
 * patterns themselves are the commonly circulated sets for each tool.
 */

import type { Locale } from '../data/tools';

export type GitignoreGroup = 'language' | 'framework' | 'editor' | 'os' | 'build' | 'cloud';

export interface GitignoreTemplate {
  key: string;
  label: Record<Locale, string>;
  group: GitignoreGroup;
  /** Hint shown next to the option. */
  note?: Record<Locale, string>;
  lines: string[];
}

export const GROUP_LABELS: Record<GitignoreGroup, Record<Locale, string>> = {
  language: { en: 'Language', zh: '语言' },
  framework: { en: 'Framework', zh: '框架' },
  editor: { en: 'Editor / IDE', zh: '编辑器与 IDE' },
  build: { en: 'Build & package', zh: '构建与包管理' },
  cloud: { en: 'Cloud & deploy', zh: '云与部署' },
  os: { en: 'Operating system', zh: '操作系统' }
};

const t = (key: string, zh: string, en: string, group: GitignoreGroup, lines: string[], note?: [string, string]): GitignoreTemplate => ({
  key,
  label: { zh, en },
  group,
  lines,
  note: note ? { zh: note[0], en: note[1] } : undefined
});

export const gitignoreTemplates: GitignoreTemplate[] = [
  // ---------------- Languages ----------------
  t('node', 'Node.js', 'Node.js', 'language', ['node_modules/', 'npm-debug.log*', 'yarn-debug.log*', 'yarn-error.log*', 'pnpm-debug.log*', '.npm/', '.node_repl_history']),
  t('python', 'Python', 'Python', 'language', ['__pycache__/', '*.py[cod]', '*.egg-info/', '.venv/', 'venv/', '.pytest_cache/', '.mypy_cache/', '.ruff_cache/'], ['虚拟环境与缓存目录', 'virtualenvs and caches']),
  t('java', 'Java', 'Java', 'language', ['*.class', 'target/', '*.jar', '*.war', '*.ear', 'hs_err_pid*']),
  t('go', 'Go', 'Go', 'language', ['*.exe', '*.test', '*.out', 'vendor/', 'go.work', 'go.work.sum']),
  t('rust', 'Rust', 'Rust', 'language', ['target/', '**/*.rs.bk', 'Cargo.lock'], ['库项目通常提交 Cargo.lock', 'libraries usually commit Cargo.lock']),
  t('php', 'PHP', 'PHP', 'language', ['vendor/', 'composer.lock', '*.cache', '.phpunit.result.cache']),
  t('ruby', 'Ruby', 'Ruby', 'language', ['*.gem', '.bundle/', 'vendor/bundle', '.rspec_status', 'tmp/', 'log/*.log']),
  t('dotnet', 'C# / .NET', 'C# / .NET', 'language', ['bin/', 'obj/', '*.user', '*.suo', '*.userprefs', 'packages/']),
  t('c', 'C', 'C', 'language', ['*.o', '*.a', '*.so', '*.dylib', '*.exe', 'a.out']),
  t('cpp', 'C++', 'C++', 'language', ['*.o', '*.obj', '*.pdb', '*.ilk', '*.gch', 'build/']),
  t('swift', 'Swift', 'Swift', 'language', ['.build/', '*.xcodeproj/xcuserdata/', 'DerivedData/', '*.xcuserstate']),
  t('kotlin', 'Kotlin', 'Kotlin', 'language', ['*.class', 'build/', '.gradle/', '*.hprof']),
  t('dart', 'Dart', 'Dart', 'language', ['.dart_tool/', '.packages', 'build/', 'pubspec.lock'], ['应用提交 pubspec.lock，包不提交', 'apps commit pubspec.lock, packages do not']),
  t('scala', 'Scala', 'Scala', 'language', ['target/', '.bsp/', '*.class', 'project/target/']),
  t('elixir', 'Elixir', 'Elixir', 'language', ['_build/', 'cover/', 'deps/', 'doc/', '.elixir_ls/']),
  t('haskell', 'Haskell', 'Haskell', 'language', ['dist-newstyle/', '.stack-work/', '*.hi', '*.o']),
  t('r', 'R', 'R', 'language', ['.Rproj.user', '.Rhistory', '.RData', '.Ruserdata', '*.Rproj']),
  t('perl', 'Perl', 'Perl', 'language', ['blib/', 'Build', '_build/', '*.pm.bak']),
  t('lua', 'Lua', 'Lua', 'language', ['*.luac', 'lua_modules/', '.luarocks/']),
  t('objc', 'Objective-C', 'Objective-C', 'language', ['*.o', '*.a', 'build/', 'DerivedData/', '*.xcuserstate']),

  // ---------------- Frameworks ----------------
  t('nextjs', 'Next.js', 'Next.js', 'framework', ['.next/', 'out/', 'next-env.d.ts', '.vercel']),
  t('nuxt', 'Nuxt', 'Nuxt', 'framework', ['.nuxt/', '.output/', '.data/', 'dist/']),
  t('vue', 'Vue', 'Vue', 'framework', ['dist/', 'dist-ssr/', '*.local', '.vite/']),
  t('react', 'React (CRA)', 'React (CRA)', 'framework', ['build/', '.cache/', 'coverage/']),
  t('angular', 'Angular', 'Angular', 'framework', ['dist/', '.angular/', 'node_modules/', '*.tsbuildinfo']),
  t('svelte', 'Svelte / SvelteKit', 'Svelte / SvelteKit', 'framework', ['.svelte-kit/', 'build/', 'dist/', '.vercel']),
  t('astro', 'Astro', 'Astro', 'framework', ['dist/', '.astro/', '.vercel/', '.netlify/']),
  t('vite', 'Vite', 'Vite', 'framework', ['dist/', 'dist-ssr/', '.vite/', '*.local']),
  t('django', 'Django', 'Django', 'framework', ['*.log', 'db.sqlite3', 'db.sqlite3-journal', 'media/', 'staticfiles/']),
  t('flask', 'Flask', 'Flask', 'framework', ['instance/', '.webassets-cache', '*.sqlite3']),
  t('rails', 'Ruby on Rails', 'Ruby on Rails', 'framework', ['log/', 'tmp/', 'storage/', '.byebug_history', 'config/master.key']),
  t('laravel', 'Laravel', 'Laravel', 'framework', ['/vendor', '/node_modules', '/public/storage', '/storage/*.key', '.env.backup']),
  t('spring', 'Spring Boot', 'Spring Boot', 'framework', ['target/', '!.mvn/wrapper/maven-wrapper.jar', '*.log']),
  t('flutter', 'Flutter', 'Flutter', 'framework', ['.dart_tool/', 'build/', '.flutter-plugins', '.flutter-plugins-dependencies', '*.iml']),
  t('unity', 'Unity', 'Unity', 'framework', ['[Ll]ibrary/', '[Tt]emp/', '[Oo]bj/', '[Bb]uild/', '[Bb]uilds/', '*.csproj', '*.sln']),
  t('godot', 'Godot', 'Godot', 'framework', ['.godot/', '.import/', 'export.cfg', 'export_presets.cfg']),

  // ---------------- Editors ----------------
  t('visualstudiocode', 'VS Code', 'VS Code', 'editor', ['.vscode/*', '!.vscode/settings.json', '!.vscode/extensions.json', '!.vscode/launch.json']),
  t('jetbrains', 'JetBrains', 'JetBrains', 'editor', ['.idea/', '*.iml', '*.ipr', '*.iws', 'out/']),
  t('vim', 'Vim', 'Vim', 'editor', ['*.swp', '*.swo', '*~', '.vim/', 'tags']),
  t('emacs', 'Emacs', 'Emacs', 'editor', ['*~', '\\#*\\#', '.\\#*', '/.emacs.d/', 'auto-save-list']),
  t('sublime', 'Sublime Text', 'Sublime Text', 'editor', ['*.sublime-workspace', '*.sublime-project']),
  t('eclipse', 'Eclipse', 'Eclipse', 'editor', ['.classpath', '.project', '.settings/', 'bin/']),
  t('netbeans', 'NetBeans', 'NetBeans', 'editor', ['nbproject/private/', 'nbbuild/', 'dist/', 'build/']),
  t('xcode', 'Xcode', 'Xcode', 'editor', ['build/', 'DerivedData/', '*.xcuserstate', '*.moved-aside', '*.hmap', '*.ipa']),

  // ---------------- Build and package ----------------
  t('gradle', 'Gradle', 'Gradle', 'build', ['.gradle/', 'build/', '!gradle/wrapper/gradle-wrapper.jar']),
  t('maven', 'Maven', 'Maven', 'build', ['target/', 'pom.xml.tag', 'pom.xml.releaseBackup', 'release.properties']),
  t('cmake', 'CMake', 'CMake', 'build', ['CMakeCache.txt', 'CMakeFiles/', 'cmake_install.cmake', 'Makefile', 'build/']),
  t('docker', 'Docker', 'Docker', 'build', ['.dockerignore', 'docker-compose.override.yml', '*.pid']),
  t('terraform', 'Terraform', 'Terraform', 'build', ['.terraform/', '*.tfstate', '*.tfstate.*', 'crash.log', '.terraformrc', '*.tfvars']),
  t('ansible', 'Ansible', 'Ansible', 'build', ['*.retry', '.ansible/', 'inventory.ini']),
  t('webpack', 'Webpack', 'Webpack', 'build', ['.webpack/', 'stats.json']),
  t('coverage', 'Coverage reports', 'Coverage reports', 'build', ['coverage/', '*.lcov', '.nyc_output/', '*.coverage']),
  t('logs', 'Logs', 'Logs', 'build', ['*.log', 'logs/', 'npm-debug.log*', 'yarn-error.log*']),
  t('envfiles', 'Environment files', 'Environment files', 'build', ['.env', '.env.local', '.env.*.local', '*.pem', '*.key'], ['务必不要提交密钥', 'never commit secrets']),
  t('archives', 'Archives', 'Archives', 'build', ['*.zip', '*.tar', '*.tar.gz', '*.tgz', '*.rar', '*.7z']),

  // ---------------- Cloud and deploy ----------------
  t('vercel', 'Vercel', 'Vercel', 'cloud', ['.vercel', '.now']),
  t('netlify', 'Netlify', 'Netlify', 'cloud', ['.netlify/', 'dist/']),
  t('firebase', 'Firebase', 'Firebase', 'cloud', ['firebase-debug.log', '.firebase/', 'firebase-debug.*.log', '*-debug.log']),
  t('awssam', 'AWS SAM', 'AWS SAM', 'cloud', ['.aws-sam/', 'samconfig.toml']),
  t('serverless', 'Serverless', 'Serverless', 'cloud', ['.serverless/', '.dynamodb/', 'webpack.config.js']),
  t('cloudflareworkers', 'Cloudflare Workers', 'Cloudflare Workers', 'cloud', ['.wrangler/', 'dist/', 'node_modules/', '.dev.vars']),
  t('heroku', 'Heroku', 'Heroku', 'cloud', ['.env', '*.pid', '*.seed', 'logs/', '!package-lock.json']),
  t('jupyter', 'Jupyter', 'Jupyter', 'cloud', ['.ipynb_checkpoints/', '*.ipynb_checkpoints/']),

  // ---------------- Operating systems ----------------
  t('macos', 'macOS', 'macOS', 'os', ['.DS_Store', '.AppleDouble', '.LSOverride', 'Icon\r', '._*', '.Spotlight-V100', '.Trashes']),
  t('windows', 'Windows', 'Windows', 'os', ['Thumbs.db', 'ehthumbs.db', 'Desktop.ini', '$RECYCLE.BIN/', '*.lnk']),
  t('linux', 'Linux', 'Linux', 'os', ['*~', '.fuse_hidden*', '.nfs*', '.directory', '.Trash-*'])
];

export const templatesByGroup = (group: GitignoreGroup): GitignoreTemplate[] =>
  gitignoreTemplates.filter((template) => template.group === group);

export const findTemplate = (key: string): GitignoreTemplate | undefined =>
  gitignoreTemplates.find((template) => template.key === key);

/** Accepts `node`, `Node`, `node ` and normalises to the canonical key. */
export const normaliseKey = (value: string): string => value.trim().toLowerCase();

export interface BuildOptions {
  /** Header line written at the top. */
  header?: string;
  /** Keep the section comments that name each template. */
  sections?: boolean;
}

/**
 * Merges the chosen templates into one file.
 *
 * Duplicate lines are dropped (several templates repeat `node_modules/`), and the first
 * occurrence keeps its position so the output stays close to the order the user picked.
 * A trailing newline is added because that is what every tool expects.
 */
export const buildGitignore = (keys: string[], options: BuildOptions = {}): string => {
  const { header = '# Generated locally by Toolstack — https://example.com', sections = true } = options;
  const seen = new Set<string>();
  const blocks: string[] = [];

  for (const rawKey of keys) {
    const template = findTemplate(normaliseKey(rawKey));
    if (!template) continue;
    const unique = template.lines.filter((line) => {
      const trimmed = line.trim();
      if (trimmed === '') return false;
      if (seen.has(trimmed)) return false;
      seen.add(trimmed);
      return true;
    });
    if (unique.length === 0) continue;
    blocks.push(sections ? [`# --- ${template.key} ---`, ...unique].join('\n') : unique.join('\n'));
  }

  if (blocks.length === 0) return '';
  const body = blocks.join('\n\n');
  // An empty header is a valid choice, and must not leave two blank lines behind.
  return header.trim() === '' ? `${body}\n` : `${header}\n\n${body}\n`;
};

export const unknownKeys = (keys: string[]): string[] =>
  keys.map(normaliseKey).filter((key) => key !== '' && !findTemplate(key));

/** How many distinct lines a selection produces, for the summary row. */
export const countLines = (keys: string[]): number => {
  const text = buildGitignore(keys, { sections: false, header: '' });
  return text === '' ? 0 : text.trim().split('\n').filter((line) => line.trim() !== '').length;
};
