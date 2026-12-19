/**
 * 转换类工具页的通用接线。
 *
 * P0 里 5 个互转页（XML / YAML / CSV / TOML / Properties）布局各不相同，但
 * 「切方向 → 换示例 → 更新两侧格式名 → 刷新状态栏」这段接线一样，所以抽到这里，
 * 页面只留自己的 DOM 与 CSS。
 *
 * 配置全部走 `data-*`，脚本里没有 if (slug === ...)：
 *   data-converter         根节点标记
 *   data-names="JSON|XML"  方向 0 时**左侧**的格式名，右侧自动取另一个
 *   data-sample-0 / -1     两个方向的示例
 *   data-tabbed="1"        方向由引擎的 `.tool-tab` 负责（CSV / TOML 是两个独立引擎），
 *                          此时页面用「重新转换」代替主按钮
 *
 * ⚠️ 为什么方向开关和「转换」按钮是分开的两个控件：引擎在模块脚本里按注册顺序绑定
 * 点击事件，同一次点击里我方监听器一定晚于引擎执行，于是「先切方向再执行」做不到。
 * 拆成两个控件之后就没有顺序依赖，行为也更好预测：改方向不自动跑，改完按转换。
 */

const initConverters = () => {
  document.querySelectorAll<HTMLElement>('[data-converter]').forEach((root) => {
    const names = (root.dataset.names ?? '').split('|');
    const samples = [root.dataset.sample0 ?? '', root.dataset.sample1 ?? ''];
    const tabbed = root.dataset.tabbed === '1';

    const input = root.querySelector<HTMLTextAreaElement>('.tool-input');
    const output = root.querySelector<HTMLTextAreaElement>('.tool-output');
    const status = root.querySelector<HTMLElement>('[data-status]');
    const chars = root.querySelector<HTMLElement>('[data-stat="chars"]');
    const from = root.querySelector<HTMLElement>('[data-side="from"]');
    const to = root.querySelector<HTMLElement>('[data-side="to"]');
    const action = root.querySelector<HTMLButtonElement>('[data-action][data-run]');
    const dirButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-dir]'));
    const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('.tool-tab'));
    const zh = document.documentElement.lang.startsWith('zh');

    let direction = 0;

    const localised = (english: string, chinese: string) => (zh ? chinese : english);

    const paint = () => {
      if (from) from.textContent = names[direction] ?? '';
      if (to) to.textContent = names[direction === 0 ? 1 : 0] ?? '';
      if (chars) chars.textContent = String((input?.value ?? '').length);
      dirButtons.forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.dir) === direction)));
      tabs.forEach((tab, index) => tab.setAttribute('aria-selected', String(index === direction)));
    };

    const setStatus = (state: string, message: string) => {
      if (!status) return;
      status.dataset.status = state;
      status.textContent = message;
    };

    const refreshStatus = () => {
      const value = output?.value ?? '';
      const failed = !value.trim() || /^(无法处理输入|Could not process input)/.test(value);
      setStatus(failed ? 'error' : 'ok', failed
        ? localised('Conversion failed — check the input', '转换失败，请检查输入格式')
        : localised('Converted', '已转换'));
      paint();
    };

    /** 切换方向时把「另一方向的示例」换成当前方向的示例；用户改过的内容不碰。 */
    const applySample = () => {
      if (!input) return;
      const isUntouched = input.value === '' || samples.includes(input.value);
      if (!isUntouched) return;
      input.value = samples[direction] ?? '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    const selectDirection = (next: number) => {
      direction = next;
      if (action) action.dataset.action = String(next);
      applySample();
      paint();
    };

    dirButtons.forEach((button) => {
      button.addEventListener('click', () => {
        selectDirection(Number(button.dataset.dir));
        // 非 tabbed 页：切完方向直接跑一次，省掉一次多余点击。
        if (!tabbed) action?.click();
      });
    });

    if (tabbed) {
      tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => {
          direction = index;
          paint();
          window.setTimeout(refreshStatus, 40);
        });
      });
      root.querySelector('.conv-reconvert')?.addEventListener('click', () => {
        action?.click();
        window.setTimeout(refreshStatus, 40);
      });
    } else {
      action?.addEventListener('click', () => {
        window.setTimeout(refreshStatus, 40);
      });
    }

    root.querySelector('.conv-reset')?.addEventListener('click', () => {
      if (!input) return;
      input.value = samples[direction] ?? '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      action?.click();
      window.setTimeout(refreshStatus, 40);
    });

    root.querySelector('.clear-tool')?.addEventListener('click', () => {
      window.setTimeout(() => {
        input?.dispatchEvent(new Event('input', { bubbles: true }));
        paint();
        setStatus('idle', localised('Waiting for input', '等待输入'));
      }, 20);
    });

    input?.addEventListener('input', paint);
    if (action && !tabbed) action.dataset.action = '0';
    paint();
    // 引擎在模块里跑首次转换，XML/YAML 这类要动态 import 解析器，落地时间不确定，
    // 所以轮询几次状态直到输出非空 —— 只查一次会把「还没生成」误判成「转换失败」。
    let attempts = 0;
    const poll = () => {
      refreshStatus();
      attempts += 1;
      if (attempts < 8 && !(output?.value ?? '').trim()) window.setTimeout(poll, 150);
    };
    window.setTimeout(poll, 80);
  });
};

initConverters();
