/**
 * 后台管理页（`/admin`）的客户端逻辑。
 *
 * 三件事，按发生顺序：**确认会话 → 拉概览 → 拉评论列表**。
 *
 * 几条刻意的做法：
 * 1. **所有用户内容都用 `textContent` 写进 DOM**，绝不拼 `innerHTML`。后台展示的是
 *    任意访客提交的评论原文 —— 这是全站唯一一处把"别人写的字"放进特权页面的地方，
 *    一旦用 innerHTML 就是自己给自己开了一个存储型 XSS（而且是在管理员会话里执行）。
 * 2. **任何接口回 401 都立刻退回登录界面**：后台会话 12 小时固定过期，服务端在
 *    `/api/admin/*` 上统一判，前端不该自己算过期时间。
 * 3. **成功动作后重新拉一遍概览与列表**，而不是就地改 DOM：删除会改变分页总数，
 *    就地改等于把这个副作用再写一遍（写漏了就是界面与库不一致）。
 *
 * ⚠️ 这里传的路径都相对 `/api/admin`：前缀在 `call()` 里拼一次，与 `comments.ts` 同构。
 */

interface AdminAvatar {
  initial: string;
  hue: number;
  url: string | null;
}

interface AdminComment {
  id: number;
  tool: string;
  parentId: number | null;
  parent: { deleted: true } | { author: string; content: string } | null;
  userId: number;
  author: string;
  avatar: AdminAvatar;
  content: string;
  status: string;
  ip: string | null;
  country: string | null;
  city: string | null;
  location: string;
  createdAt: string;
}

interface AdminPageInfo {
  page: number;
  pageSize: number;
  total: number;
  pages: number;
  hasPrev: boolean;
  hasNext: boolean;
}

interface QueuePayload {
  tool: string | null;
  search: string;
  page: AdminPageInfo;
  items: AdminComment[];
}

interface OverviewPayload {
  comments: {
    total: number;
    byStatus: Record<string, number>;
    today: number;
    recentDays: number;
    recent: number;
  };
  users: number;
  topTools: { tool: string; total: number }[];
  generatedAt: string;
}

interface ApiFailure {
  code: string;
  message?: string;
  attemptsLeft?: number;
  /** 通知接口的上游失败原因：timeout / network / http */
  reason?: string;
  /** 上游 HTTP 状态码（reason === 'http' 时有值） */
  status?: number | null;
}

type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiFailure };

/**
 * 历史状态文案。新评论恒为 approved；pending / rejected 只可能出现在审核下线前的旧行里，
 * 后台仍如实显示，方便管理员识别并清理它们。
 */
const STATUS_TEXT: Record<string, string> = {
  pending: '历史待审',
  approved: '已公开',
  rejected: '历史驳回'
};

/** 未登录/已过期时统一退回登录。文案共用一处，避免每个调用点各写一句。 */
const SESSION_EXPIRED = '后台会话已失效，请重新登录。';

const formatTime = (iso: string): string => {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return iso;
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const formatNumber = (value: number): string => value.toLocaleString('zh-CN');

const init = (root: HTMLElement): void => {
  const state = root.querySelector<HTMLElement>('[data-admin-state]');
  const logoutButton = root.querySelector<HTMLButtonElement>('[data-admin-logout]');
  const credForm = root.querySelector<HTMLFormElement>('[data-admin-cred-form]');
  const credState = root.querySelector<HTMLElement>('[data-admin-cred-state]');
  const credNote = root.querySelector<HTMLElement>('[data-admin-cred-note]');
  const credSubmit = root.querySelector<HTMLButtonElement>('[data-admin-cred-submit]');
  const loginPanel = root.querySelector<HTMLElement>('[data-admin-login]');
  const loginForm = root.querySelector<HTMLFormElement>('[data-admin-form]');
  const loginSubmit = root.querySelector<HTMLButtonElement>('[data-admin-submit]');
  const note = root.querySelector<HTMLElement>('[data-admin-note]');
  const consoleSection = root.querySelector<HTMLElement>('[data-admin-console]');
  const statsList = root.querySelector<HTMLElement>('[data-admin-stats]');
  const filters = root.querySelector<HTMLFormElement>('[data-admin-filters]');
  const toolInput = root.querySelector<HTMLInputElement>('#adm-tool');
  const searchInput = root.querySelector<HTMLInputElement>('#adm-q');
  const resetButton = root.querySelector<HTMLButtonElement>('[data-admin-reset]');
  const statusLine = root.querySelector<HTMLElement>('[data-admin-status]');
  const list = root.querySelector<HTMLElement>('[data-admin-list]');
  const empty = root.querySelector<HTMLElement>('[data-admin-empty]');
  const pager = root.querySelector<HTMLElement>('[data-admin-pager]');
  const pageInfo = root.querySelector<HTMLElement>('[data-admin-pageinfo]');
  const prevButton = root.querySelector<HTMLButtonElement>('[data-admin-prev]');
  const nextButton = root.querySelector<HTMLButtonElement>('[data-admin-next]');
  const sensitiveSummary = root.querySelector<HTMLElement>('[data-sensitive-summary]');
  const sensitiveFile = root.querySelector<HTMLInputElement>('[data-sensitive-file]');
  const sensitiveUpload = root.querySelector<HTMLButtonElement>('[data-sensitive-upload]');
  const sensitiveNote = root.querySelector<HTMLElement>('[data-sensitive-note]');
  const sensitiveClear = root.querySelector<HTMLButtonElement>('[data-sensitive-clear]');
  /** 设置弹窗（敏感词 / 账号口令），原生 <dialog>。 */
  const adminDialogs = [...root.querySelectorAll<HTMLDialogElement>('[data-admin-dialog]')];

  if (!state || !logoutButton || !loginPanel || !loginForm || !loginSubmit || !note) return;
  if (!consoleSection || !statsList || !filters || !toolInput || !searchInput || !statusLine || !list || !empty) return;
  if (!pager || !pageInfo || !prevButton || !nextButton) return;
  const resetBtn = resetButton;

  /** 当前视图状态：页签、过滤、页码、最近一次概览（页签上的数字来自它）。 */
  const view = {
    tool: '',
    search: '',
    page: 1,
    pageSize: 20,
    overview: null as OverviewPayload | null,
    busy: false
  };

  const setNote = (message: string, tone: 'info' | 'error' | 'warn' = 'info'): void => {
    note.textContent = message;
    note.hidden = message === '';
    if (message === '') note.removeAttribute('data-tone');
    else note.setAttribute('data-tone', tone);
  };

  const setStatus = (message: string): void => {
    statusLine.textContent = message;
  };

  const call = async <T>(path: string, init_: RequestInit = {}): Promise<ApiResult<T>> => {
    try {
      const response = await fetch(`/api/admin${path}`, {
        credentials: 'same-origin',
        ...init_,
        headers: { accept: 'application/json', ...(init_.headers ?? {}) }
      });
      const payload = (await response.json()) as ApiResult<T>;
      return payload;
    } catch {
      return { ok: false, error: { code: 'network', message: '网络异常，请重试。' } };
    }
  };

  /* ---------------------------------------------------------------- 视图切换 */

  /**
   * 两种形态由根节点的 `data-view` 表达，样式按它切换布局（登录态整屏居中那张卡片）。
   * 用显式属性而不是让 CSS 去猜「哪个兄弟没 hidden」—— 后者要写 `:has()` 才判断得了，
   * 而且登录态还涉及容器级的 grid 排布，交给一个明确的开关变量更稳。
   */
  const showLogin = (message = ''): void => {
    // 会话过期时弹窗不能留在登录页上方：先关掉，再切视图
    for (const dialog of adminDialogs) if (dialog.open) dialog.close();
    document.body.style.overflow = '';
    root.dataset.view = 'login';
    loginPanel.hidden = false;
    consoleSection.hidden = true;
    logoutButton.hidden = true;
    state.textContent = '未登录';
    state.dataset.state = 'out';
    setNote(message);
  };

  const showConsole = (): void => {
    root.dataset.view = 'console';
    loginPanel.hidden = true;
    consoleSection.hidden = false;
    logoutButton.hidden = false;
    state.textContent = '已登录';
    state.dataset.state = 'in';
    setNote('');
  };

  /** 接口回 401 的统一处理：退回登录界面并说明原因。 */
  const handleUnauthorized = (failure: ApiFailure): void => {
    if (failure.code === 'admin-unauthorized') showLogin(SESSION_EXPIRED);
    else setStatus(failure.message ?? '操作失败，请重试。');
  };

  /* ------------------------------------------------------------------- 概览 */

  const statCard = (label: string, value: string, extra = '', tone = ''): HTMLElement => {
    const wrapper = document.createElement('div');
    wrapper.className = 'adm-stat';
    if (tone !== '') wrapper.setAttribute('data-tone', tone);
    const term = document.createElement('dt');
    term.textContent = label;
    const detail = document.createElement('dd');
    detail.textContent = value;
    if (extra !== '') {
      const small = document.createElement('small');
      small.textContent = extra;
      detail.append(small);
    }
    wrapper.append(term, detail);
    return wrapper;
  };

  const renderOverview = (overview: OverviewPayload): void => {
    view.overview = overview;
    const { comments, users } = overview;
    statsList.replaceChildren(
      statCard('评论总数', formatNumber(comments.total), `今日 +${formatNumber(comments.today)}`),
      statCard('近 7 天', formatNumber(comments.recent), `平均 ${(comments.recent / comments.recentDays).toFixed(1)} / 天`),
      statCard('注册用户', formatNumber(users), 'GitHub 登录过的真人')
    );
  };

  /* ------------------------------------------------------------------- 队列 */

  const avatarNode = (item: AdminComment): HTMLElement => {
    const span = document.createElement('span');
    span.textContent = item.avatar.initial;
    span.style.color = `hsl(${item.avatar.hue} 58% 52%)`;
    span.style.fontWeight = '700';
    return span;
  };

  const actionButton = (label: string, handler: () => Promise<void>, extraClass = ''): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `adm-btn${extraClass}`;
    button.textContent = label;
    button.addEventListener('click', () => {
      if (view.busy) return;
      void handler();
    });
    return button;
  };

  const renderItem = (item: AdminComment): HTMLLIElement => {
    const li = document.createElement('li');
    li.className = 'adm-item';
    li.dataset.id = String(item.id);

    const head = document.createElement('div');
    head.className = 'adm-item-head';

    const badge = document.createElement('span');
    badge.className = 'adm-badge';
    badge.dataset.status = item.status;
    badge.textContent = STATUS_TEXT[item.status] ?? item.status;

    const author = document.createElement('span');
    author.className = 'adm-item-author';
    author.append(avatarNode(item), document.createTextNode(` ${item.author}`));

    const meta = document.createElement('span');
    meta.textContent = `#${item.id} · ${item.tool} · ${formatTime(item.createdAt)}`;

    const place = document.createElement('span');
    place.textContent = item.location === '' ? '位置未知' : item.location;

    const ip = document.createElement('span');
    ip.textContent = item.ip ? `IP ${item.ip}` : 'IP 未知';

    head.append(badge, author, meta, place, ip);
    li.append(head);

    const body = document.createElement('p');
    body.className = 'adm-item-body';
    body.textContent = item.content;
    li.append(body);

    if (item.parent) {
      const quote = document.createElement('p');
      quote.className = 'adm-quote';
      quote.textContent =
        'deleted' in item.parent ? '回复的评论已删除' : `回复 ${item.parent.author}：${item.parent.content}`;
      li.append(quote);
    }

    /*
     * 唯一的动作是删除，且用**两次点击**确认，不用 window.confirm。
     *
     * 原生 confirm 无法定制样式，与后台的视觉语言割裂；两次点击确认在无框架页面里
     * 同样安全（第一次点击只改文案、不碰数据），还省掉一个模态层的焦点管理。
     * 物理删除没有回收站，文案必须把「连回复一起删」说清楚。
     */
    const actions = document.createElement('div');
    actions.className = 'adm-actions adm-item-actions';
    let armed = false;
    let disarmTimer: number | null = null;
    const deleteButton = actionButton(
      '删除',
      async () => {
        if (!armed) {
          armed = true;
          deleteButton.textContent = '再点一次确认删除';
          deleteButton.dataset.armed = 'true';
          disarmTimer = window.setTimeout(() => {
            armed = false;
            deleteButton.textContent = '删除';
            deleteButton.removeAttribute('data-armed');
            disarmTimer = null;
          }, 4000);
          setStatus(`永久删除 #${item.id}：它和它下面的全部回复会一起消失，无法恢复。再点一次确认。`);
          return;
        }
        if (disarmTimer !== null) window.clearTimeout(disarmTimer);
        await act(item);
      },
      ' adm-btn--danger'
    );
    actions.append(deleteButton);
    li.append(actions);
    return li;
  };

  const renderPager = (info: AdminPageInfo): void => {
    pager.hidden = info.pages <= 1;
    // 只报「第几页」：总条数由左边那行状态负责，两处都写等于同一句话说两遍
    pageInfo.textContent = `第 ${info.page} / ${info.pages} 页`;
    prevButton.disabled = !info.hasPrev;
    nextButton.disabled = !info.hasNext;
  };

  const refreshQueue = async (): Promise<void> => {
    setStatus('正在读取…');
    const query = new URLSearchParams({
      status: 'all',
      page: String(view.page),
      pageSize: String(view.pageSize)
    });
    if (view.tool !== '') query.set('tool', view.tool);
    if (view.search !== '') query.set('q', view.search);

    const result = await call<QueuePayload>(`/comments?${query.toString()}`);
    if (!result.ok) {
      handleUnauthorized(result.error);
      setStatus(result.error.message ?? '读取失败。');
      return;
    }

    list.replaceChildren(...result.data.items.map(renderItem));
    empty.hidden = result.data.items.length > 0;
    renderPager(result.data.page);
    setStatus(
      result.data.items.length === 0
        ? ''
        : `共 ${formatNumber(result.data.page.total)} 条，本页 ${result.data.items.length} 条。`
    );
  };

  const refreshOverview = async (): Promise<void> => {
    const result = await call<OverviewPayload>('/overview');
    if (!result.ok) {
      handleUnauthorized(result.error);
      return;
    }
    renderOverview(result.data);
  };

  /** 删除一条评论（物理删除整楼）。成功后概览与列表一起刷新（总数与分页都会变）。 */
  const act = async (item: AdminComment): Promise<void> => {
    view.busy = true;
    setStatus(`正在删除 #${item.id}…`);

    const result = await call<{ changed: boolean }>(`/comments/${item.id}`, { method: 'DELETE' });

    view.busy = false;
    if (!result.ok) {
      handleUnauthorized(result.error);
      setStatus(result.error.message ?? '操作失败。');
      return;
    }

    await refreshOverview();
    await refreshQueue();
    setStatus(`#${item.id} 已永久删除。`);
  };

  /* ----------------------------------------------------------------- 敏感词 */

  interface SensitiveStatsPayload {
    total: number;
    categories: Array<{ category: string; count: number }>;
    /** 服务端渲染好的摘要（含分类分布），前端只负责写进 DOM，不自己拼文案 */
    summary?: string;
  }

  const setSensitiveNote = (message: string, tone: 'info' | 'error' | 'warn' = 'info'): void => {
    if (!sensitiveNote) return;
    sensitiveNote.textContent = message;
    sensitiveNote.hidden = message === '';
    if (message === '') sensitiveNote.removeAttribute('data-tone');
    else sensitiveNote.setAttribute('data-tone', tone);
  };

  const renderSensitiveSummary = (data: SensitiveStatsPayload): void => {
    if (!sensitiveSummary) return;
    sensitiveSummary.textContent = data.summary ?? `当前 ${data.total} 个词。`;
  };

  const refreshSensitiveWords = async (): Promise<void> => {
    if (!sensitiveSummary) return;
    const result = await call<SensitiveStatsPayload>('/sensitive-words');
    if (!result.ok) {
      handleUnauthorized(result.error);
      return;
    }
    renderSensitiveSummary(result.data);
  };

  /** 选中文件即上传覆盖：没有「预览 → 确认」这一步，词表内容本来也不给人看。 */
  const uploadSensitiveWords = async (file: File): Promise<void> => {
    if (!/\.txt$/i.test(file.name)) {
      setSensitiveNote('只支持 .txt 文件。', 'error');
      return;
    }
    if (sensitiveUpload) sensitiveUpload.disabled = true;
    setSensitiveNote('上传中……');
    const text = await file.text().catch(() => null);
    if (text === null) {
      if (sensitiveUpload) sensitiveUpload.disabled = false;
      setSensitiveNote('读取文件失败，请确认是 UTF-8 文本。', 'error');
      return;
    }
    const result = await call<{ total: number; skipped: number; truncated: number; summary?: string }>(
      '/sensitive-words',
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text })
      }
    );
    if (sensitiveUpload) sensitiveUpload.disabled = false;
    if (sensitiveFile) sensitiveFile.value = '';
    if (!result.ok) {
      handleUnauthorized(result.error);
      setSensitiveNote(result.error.message ?? '上传失败，请重试。', 'error');
      return;
    }
    const extra = result.data.truncated > 0 ? `；超出上限 ${result.data.truncated} 个词未保存` : '';
    setSensitiveNote(`已覆盖词表：${result.data.total} 个词${extra}`);
    renderSensitiveSummary({ total: result.data.total, categories: [], summary: result.data.summary });
  };

  const clearSensitiveWords = async (): Promise<void> => {
    if (!sensitiveClear) return;
    sensitiveClear.disabled = true;
    setSensitiveNote('正在清空……');
    const result = await call<SensitiveStatsPayload>('/sensitive-words', { method: 'DELETE' });
    sensitiveClear.disabled = false;
    if (!result.ok) {
      handleUnauthorized(result.error);
      setSensitiveNote(result.error.message ?? '清空失败，请重试。', 'error');
      return;
    }
    renderSensitiveSummary(result.data);
    setSensitiveNote('词表已清空');
  };

  sensitiveUpload?.addEventListener('click', () => sensitiveFile?.click());
  sensitiveFile?.addEventListener('change', () => {
    const file = sensitiveFile.files?.[0];
    if (file) void uploadSensitiveWords(file);
  });

  // 清空是不可逆操作，同样用两次点击确认（不用 window.confirm，保持视觉一致）。
  let sensitiveClearArmed = false;
  let sensitiveClearTimer: number | null = null;
  const disarmSensitiveClear = (): void => {
    sensitiveClearArmed = false;
    if (sensitiveClear) sensitiveClear.textContent = '清空词表';
    sensitiveClearTimer = null;
  };
  sensitiveClear?.addEventListener('click', () => {
    if (!sensitiveClearArmed) {
      sensitiveClearArmed = true;
      sensitiveClear.textContent = '再点一次确认清空';
      sensitiveClearTimer = window.setTimeout(disarmSensitiveClear, 4000);
      setSensitiveNote('清空后评论将不再被敏感词拦截。再点一次确认。', 'warn');
      return;
    }
    if (sensitiveClearTimer !== null) window.clearTimeout(sensitiveClearTimer);
    disarmSensitiveClear();
    void clearSensitiveWords();
  });

  /* --------------------------------------------------------------- 设置弹窗 */

  const openAdminDialog = (name: string): void => {
    const dialog = adminDialogs.find((item) => item.dataset.adminDialog === name);
    if (!dialog) return;
    for (const other of adminDialogs) if (other !== dialog && other.open) other.close();
    if (!dialog.open) dialog.showModal();
    document.body.style.overflow = 'hidden';
    // 词表可能被别人改过，打开时拉一次最新摘要
    if (name === 'sensitive') void refreshSensitiveWords();
  };

  for (const trigger of root.querySelectorAll<HTMLButtonElement>('[data-admin-open]')) {
    trigger.addEventListener('click', () => openAdminDialog(trigger.dataset.adminOpen ?? ''));
  }

  for (const dialog of adminDialogs) {
    dialog.addEventListener('click', (event) => {
      // 点在 ::backdrop 上时 event.target 就是 dialog 本身
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
      if (!adminDialogs.some((item) => item.open)) document.body.style.overflow = '';
    });
    for (const closeButton of dialog.querySelectorAll<HTMLButtonElement>('[data-admin-dialog-close]')) {
      closeButton.addEventListener('click', () => dialog.close());
    }
  }

  /* ------------------------------------------------------------------- 登录 */

  const boot = async (): Promise<void> => {
    const session = await call<{ authenticated: boolean; username?: string; mustChange?: boolean }>('/session');
    if (!session.ok) {
      showLogin(session.error.message ?? '无法连接后台接口。');
      return;
    }
    if (!session.data.authenticated) {
      showLogin();
      return;
    }
    showConsole();
    state.textContent = '已登录';
    if (credState) {
      const name = session.data.username ?? '';
      credState.textContent = session.data.mustChange
        ? `当前账号：${name}。还在用初始口令，请尽快在下面修改。`
        : `当前账号：${name}。`;
      credState.dataset.tone = session.data.mustChange ? 'warn' : '';
    }
    await refreshOverview();
    await refreshQueue();
    await refreshSensitiveWords();
  };

  loginForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const data = new FormData(loginForm);
      const username = String(data.get('username') ?? '');
      const password = String(data.get('password') ?? '');
      loginSubmit.disabled = true;
      setNote('正在登录…');

      const result = await call<{ authenticated: boolean }>('/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      loginSubmit.disabled = false;

      if (!result.ok) {
        const { code, message, attemptsLeft } = result.error;
        if (code === 'admin-locked') {
          setNote(message ?? '尝试次数过多，请稍后再试。', 'error');
        } else if (code === 'origin-not-allowed') {
          /*
           * 后台搬到主站 `/admin` 之后，这一条最容易踩：站点来源没配进 ALLOWED_ORIGIN 时，
           * 登录请求会被同源校验挡下。以前这里统一显示「用户名或口令不正确」，等于把
           * 配置错误伪装成输错口令 —— 排查时会在口令上白耗很久。
           */
          setNote('当前站点来源不在允许列表里，请求被拒绝。请检查服务端的 ALLOWED_ORIGIN 配置。', 'warn');
        } else if (code === 'admin-bad-credentials') {
          const left = typeof attemptsLeft === 'number' ? `（本窗口还剩 ${attemptsLeft} 次机会）` : '';
          setNote(`${message ?? '用户名或口令不正确。'}${left}`, 'error');
        } else {
          setNote(message ?? `登录失败（${code}）。`, 'error');
        }
        // 口令字段清空：失败后重试几乎总是手抄错了，留着反而容易连点
        const passwordField = loginForm.querySelector<HTMLInputElement>('#adm-pass');
        if (passwordField) passwordField.value = '';
        return;
      }

      const passwordField = loginForm.querySelector<HTMLInputElement>('#adm-pass');
      if (passwordField) passwordField.value = '';
      await boot();
    })();
  });

  /*
   * 账号与口令。两个字段都可留空（只改一个），但**当前口令必填** ——
   * 这样即使会话 cookie 被劫持，攻击者也改不掉凭据、无法把管理员锁在门外。
   */
  credForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      if (!credForm || !credNote || !credSubmit) return;
      const data = new FormData(credForm);
      const username = String(data.get('username') ?? '').trim();
      const newPassword = String(data.get('newPassword') ?? '');
      const confirmPassword = String(data.get('confirmPassword') ?? '');
      const currentPassword = String(data.get('currentPassword') ?? '');

      const showCredNote = (message: string, tone: 'error' | 'warn' | '' = '') => {
        credNote.hidden = false;
        credNote.textContent = message;
        credNote.dataset.tone = tone;
      };

      if (username === '' && newPassword === '') return showCredNote('用户名与新口令都为空，没有可保存的改动。', 'warn');
      if (newPassword !== '' && newPassword !== confirmPassword) return showCredNote('两次输入的新口令不一致。', 'error');
      if (newPassword !== '' && newPassword.length < 8) return showCredNote('新口令至少 8 位。', 'error');
      if (currentPassword === '') return showCredNote('请填写当前口令。', 'error');

      credSubmit.disabled = true;
      showCredNote('正在保存…');
      const result = await call<{ username: string; mustChange: boolean; passwordChanged: boolean }>('/credentials', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, newPassword, currentPassword })
      });
      credSubmit.disabled = false;

      if (!result.ok) {
        showCredNote(result.error.message ?? '保存失败。', 'error');
        return;
      }
      credForm.reset();
      if (credState) {
        credState.textContent = `当前账号：${result.data.username}。`;
        credState.dataset.tone = '';
      }
      showCredNote(result.data.passwordChanged ? '已保存，口令已更新，其他设备上的旧会话已失效。' : '已保存，其他设备上的旧会话已失效。', '');
    })();
  });

  logoutButton.addEventListener('click', () => {
    void (async () => {
      await call<{ authenticated: boolean }>('/logout', { method: 'POST' });
      showLogin('已退出登录。');
    })();
  });

  filters.addEventListener('submit', (event) => {
    event.preventDefault();
    view.tool = toolInput.value.trim().toLowerCase();
    view.search = searchInput.value.trim();
    view.page = 1;
    void refreshQueue();
  });

  resetBtn?.addEventListener('click', () => {
    toolInput.value = '';
    searchInput.value = '';
    view.tool = '';
    view.search = '';
    view.page = 1;
    void refreshQueue();
  });

  prevButton.addEventListener('click', () => {
    if (view.page <= 1) return;
    view.page -= 1;
    void refreshQueue();
  });

  nextButton.addEventListener('click', () => {
    view.page += 1;
    void refreshQueue();
  });

  void boot();
};

const root = document.querySelector<HTMLElement>('[data-admin]');
if (root) init(root);
