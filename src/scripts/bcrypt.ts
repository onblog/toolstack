const root = document.querySelector<HTMLElement>('[data-bcrypt]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = root.querySelector<HTMLTextAreaElement>('[data-text]');
  const rounds = root.querySelector<HTMLSelectElement>('[data-rounds]');
  const output = root.querySelector<HTMLElement>('[data-output]');
  const toast = document.querySelector<HTMLElement>('.toast');

  const show = (message: string, isError = false) => {
    if (!output) return;
    output.textContent = message;
    output.dataset.tone = isError ? 'error' : 'ok';
  };

  const lines = () => (text?.value ?? '').split('\n').map((line) => line.trim());

  const hash = async () => {
    const [password] = lines();
    if (!password) return show(zh ? '请输入要哈希的密码。' : 'Enter the password to hash.', true);
    const bcrypt = (await import('bcryptjs')).default;
    const salt = await bcrypt.genSalt(Number(rounds?.value ?? '10'));
    show(await bcrypt.hash(password, salt));
  };

  const verify = async () => {
    const [password, digest] = lines();
    if (!password || !digest) {
      return show(zh ? '校验需要两行：第一行密码，第二行哈希。' : 'Verification needs two lines: the password, then the hash.', true);
    }
    const bcrypt = (await import('bcryptjs')).default;
    const matches = await bcrypt.compare(password, digest);
    show(matches
      ? (zh ? '✓ 匹配：这个密码与该哈希一致。' : '✓ Match: the password belongs to this hash.')
      : (zh ? '✗ 不匹配：密码与该哈希不一致。' : '✗ No match: the password does not belong to this hash.'), !matches);
  };

  root.querySelector('[data-hash]')?.addEventListener('click', () => { void hash(); });
  root.querySelector('[data-verify]')?.addEventListener('click', () => { void verify(); });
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
}

export {};
