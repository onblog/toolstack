import { generateModel, languageLabel, type TargetLanguage } from '../lib/codegen';

const root = document.querySelector<HTMLElement>('[data-codegen]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  // Mutable: the merged page switches target language from its tab strip.
  let language = (root.dataset.language ?? 'typescript') as TargetLanguage;
  const languageField = root.querySelector<HTMLInputElement>('[data-language-field]');
  const rootName = root.querySelector<HTMLInputElement>('[data-root]');
  const json = root.querySelector<HTMLTextAreaElement>('[data-json]');
  const output = root.querySelector<HTMLElement>('[data-output]');
  const toast = document.querySelector<HTMLElement>('.toast');

  const show = (message: string, isError = false) => {
    if (!output) return;
    output.textContent = message;
    output.dataset.tone = isError ? 'error' : 'ok';
  };

  const run = () => {
    const source = json?.value.trim() ?? '';
    if (source === '') return show(zh ? '请粘贴一段 JSON 示例。' : 'Paste a JSON sample first.', true);
    let sample: unknown;
    try {
      sample = JSON.parse(source);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return show(zh ? `JSON 解析失败：${message}` : `Could not parse the JSON: ${message}`, true);
    }
    try {
      show(generateModel(sample, { rootName: rootName?.value.trim() || 'Root', language, locale: zh ? 'zh' : 'en' }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      show(zh ? `生成失败：${message}` : `Generation failed: ${message}`, true);
    }
  };

  root.querySelectorAll<HTMLButtonElement>('.tool-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const next = tab.dataset.tabLanguage as TargetLanguage | undefined;
      if (!next || next === language) return;
      language = next;
      root.dataset.language = next;
      for (const other of root.querySelectorAll<HTMLButtonElement>('.tool-tab')) {
        other.setAttribute('aria-selected', String(other === tab));
      }
      if (languageField) languageField.value = languageLabel(next);
      run();
    });
  });

  root.querySelector('[data-generate]')?.addEventListener('click', run);
  root.querySelector('[data-copy]')?.addEventListener('click', () => {
    const value = output?.textContent ?? '';
    if (value === '') return;
    void navigator.clipboard.writeText(value).then(() => {
      if (!toast) return;
      toast.textContent = zh ? '已复制' : 'Copied';
      toast.dataset.state = 'visible';
      window.setTimeout(() => { toast.dataset.state = ''; }, 2000);
    });
  });

  run();
}

export {};
