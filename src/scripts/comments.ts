import {
  CONTENT_MAX,
  DELETE_WINDOW_HOURS,
  avatarColour,
  commentErrorText,
  formatCommentTime,
  isSubmitShortcut,
  parentQuoteBody,
  parentQuoteLabel,
  type CommentParent,
  type ViewerIdentity
} from '../lib/comments-rules';

/**
 * 评论区客户端。
 *
 * 三条主线：
 *
 * 1. **读取**：分页拉 `/api/client/comments`，展示最新评论与回复（落库即公开）。
 * 2. **登录**：整页跳到 `/api/client/auth/github` 走 GitHub OAuth，回来后这个页面重新加载、
 *    `/api/client/auth/me` 就带上身份了。没有自建用户名密码，也没有注册/登录表单。
 * 3. **发表**：登录后才显示输入框；未登录只显示 GitHub 登录按钮。
 *
 * 接口不可用时整块隐藏：静态部署在非 example.com 的域名下（例如 pages.dev 预览）
 * 没有 /api，宁可什么都不显示，也不要留一个点了没反应的框。
 *
 * ⚠️ 前缀是 `/api/client`（2026-10-10 起）。服务端会话 cookie 的 `Path` 也正好是它 ——
 * 静态资源与后台接口都不会带上这个 cookie。后台是另一套 cookie、另一个前缀
 * （`/api/admin` + `toolstack_admin`），两条线在此处就不会撞上。
 */

interface ApiAvatar {
  initial: string;
  hue: number;
  /** GitHub 头像地址（登录用户才有）；为 null 时用 initial + hue 画的首字母圆。 */
  url: string | null;
}

interface ApiComment {
  id: number;
  parentId: number | null;
  /** 直接父内容（顶层为 null）。列表是扁平的，所以回复不被嵌在父节点里。 */
  parent: CommentParent | null;
  /** 服务端算好的「本人 + 在 24 小时窗内」，前端只据此显示按钮。 */
  canDelete: boolean;
  author: string;
  avatar: ApiAvatar;
  content: string;
  location: string;
  createdAt: string;
}

interface ListPayload {
  page: { page: number; pageSize: number; total: number; pages: number; hasPrev: boolean; hasNext: boolean };
  items: ApiComment[];
}

const root = document.querySelector<HTMLElement>('[data-comments]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const tool = root.dataset.tool ?? '';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const list = root.querySelector<HTMLOListElement>('[data-list]');
  const countHost = root.querySelector<HTMLElement>('[data-count]');
  const emptyHost = root.querySelector<HTMLElement>('[data-empty]');
  const loadingHost = root.querySelector<HTMLElement>('[data-loading]');
  const failedHost = root.querySelector<HTMLElement>('[data-failed]');
  const hintHost = root.querySelector<HTMLElement>('[data-hint]');
  const identityHost = root.querySelector<HTMLElement>('[data-identity]');
  const input = root.querySelector<HTMLTextAreaElement>('[data-input]');
  const counter = root.querySelector<HTMLElement>('[data-counter]');
  const notice = root.querySelector<HTMLElement>('[data-notice]');
  const submit = root.querySelector<HTMLButtonElement>('[data-submit]');
  const pager = root.querySelector<HTMLElement>('[data-pager]');
  const pageInfo = root.querySelector<HTMLElement>('[data-page-info]');
  const prev = root.querySelector<HTMLButtonElement>('[data-prev]');
  const next = root.querySelector<HTMLButtonElement>('[data-next]');
  const replyChip = root.querySelector<HTMLElement>('[data-reply-chip]');
  const replyTarget = root.querySelector<HTMLElement>('[data-reply-target]');
  const replyCancel = root.querySelector<HTMLButtonElement>('[data-reply-cancel]');
  const signin = root.querySelector<HTMLElement>('[data-signin]');
  const composer = root.querySelector<HTMLElement>('[data-composer]');
  const githubLogin = root.querySelector<HTMLAnchorElement>('[data-github-login]');

  let viewer: ViewerIdentity | null = null;
  let page = 1;
  let totalPages = 1;
  let replyTo: { id: number; author: string } | null = null;
  let busy = false;

  const setHint = (value: string) => {
    if (!hintHost) return;
    hintHost.textContent = value;
    hintHost.hidden = value === '';
  };

  const setNotice = (value: string) => {
    if (!notice) return;
    notice.textContent = value;
    notice.hidden = value === '';
  };

  const setLoading = (on: boolean) => {
    if (loadingHost) loadingHost.hidden = !on;
  };

  const setFailed = (value: string) => {
    if (!failedHost) return;
    failedHost.textContent = value;
    failedHost.hidden = value === '';
  };


  /* --------------------------------------------------------------------- auth */

  /**
   * 登录成功/被取消/OAuth 报错都会带着 `?auth=` 回到本页（整页重载）。把原因显示成一句
   * 人话，并把参数从地址栏清掉 —— 留着的话用户一刷新又会看到。
   */
  const consumeAuthNotice = () => {
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return;
    }
    const reason = params.get('auth');
    if (!reason) return;
    setNotice(commentErrorText(`auth-${reason}`, zh ? 'zh' : 'en'));
    params.delete('auth');
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
  };

  /* --------------------------------------------------------------------- api */

  interface ApiResponse<T> {
    ok: boolean;
    data?: T;
    error?: { code: string; message?: string };
  }

  /**
   * 带上页面语言：地理位置（国家/城市）由后端本地化，用英文浏览器的用户点进中文页面时，
   * 只看 Accept-Language 会得到英文，所以这里显式传页面 locale。
   */
  const withLocale = (path: string): string => `${path}${path.includes('?') ? '&' : '?'}locale=${zh ? 'zh' : 'en'}`;

  const call = async <T>(path: string, init: RequestInit = {}): Promise<ApiResponse<T>> => {
    try {
      // 前缀在唯一一处拼：调用方传的都是 `/comments`、`/auth/me` 这种相对路径
      const response = await fetch(`/api/client${withLocale(path)}`, {
        credentials: 'same-origin',
        ...init,
        headers: { accept: 'application/json', ...(init.headers ?? {}) }
      });
      const payload = (await response.json()) as ApiResponse<T>;
      return payload;
    } catch {
      return { ok: false, error: { code: 'network' } };
    }
  };

  const post = async <T>(path: string, body: unknown): Promise<ApiResponse<T>> =>
    call<T>(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });

  /* ------------------------------------------------------------------ render */

  /**
   * 头像节点。对缺字段要宽容：接口少给一个 avatar 不该让整段流程崩掉
   * （真出过一次 —— 注册响应没带 avatar，异常把后面的关弹窗与自动发表一起中断了）。
   */
  const avatarNode = (avatar: ApiAvatar | undefined): HTMLElement => {
    const node = document.createElement('span');
    node.className = 'cmt-avatar';
    node.style.backgroundColor = avatarColour(avatar?.hue ?? Number.NaN);
    node.textContent = avatar?.initial?.trim() || '?';
    node.setAttribute('aria-hidden', 'true');

    // GitHub 头像叠在首字母圆上面：两者同尺寸，加载失败就把 img 摘掉露出首字母，
    // 所以这里不需要 onload 占位，也不会因为图片慢而跳动。
    const url = avatar?.url?.trim();
    if (url) {
      const image = document.createElement('img');
      image.className = 'cmt-avatar-img';
      image.src = url;
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      // 不把来源页发给 GitHub（头像请求本身就是外部请求，少送一点上下文）
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => image.remove());
      node.append(image);
    }
    return node;
  };

  const metaLine = (item: ApiComment): HTMLElement => {
    const meta = document.createElement('div');
    meta.className = 'cmt-meta';

    const author = document.createElement('strong');
    author.textContent = item.author;

    const time = document.createElement('time');
    time.dateTime = item.createdAt;
    time.textContent = formatCommentTime(item.createdAt, zh ? 'zh' : 'en');

    meta.append(author, time);

    // IP 不返回；国家与城市有就显示
    if (item.location) {
      const location = document.createElement('span');
      location.className = 'cmt-location';
      location.textContent = item.location;
      meta.append(location);
    }
    return meta;
  };

  /**
   * 父引用块：回复才有。用来把「这条在回复谁」讲清楚 —— 列表是扁平的，回复不再嵌在
   * 父节点下面，所以必须自带上下文。父评论已删除时这里固定显示「已删除」。
   */
  const parentQuote = (parent: CommentParent): HTMLElement => {
    const quote = document.createElement('p');
    quote.className = 'cmt-quote';
    if ('deleted' in parent) quote.dataset.deleted = 'true';

    const label = document.createElement('span');
    label.className = 'cmt-quote-label';
    label.textContent = parentQuoteLabel(parent, zh ? 'zh' : 'en');
    quote.append(label);

    const body = parentQuoteBody(parent);
    if (body !== '') {
      const content = document.createElement('span');
      content.className = 'cmt-quote-body';
      content.textContent = `：${body}`;
      quote.append(content);
    }
    return quote;
  };

  /**
   * 一条评论。扁平渲染：不管回复套了多少层，这里永远只画「自己 + 直接父内容」，
   * 不做递归、不做缩进 —— 展示模型就是产品要求的那样。
   */
  const commentNode = (item: ApiComment): HTMLLIElement => {
    const node = document.createElement('li');
    node.className = 'cmt-item';
    node.dataset.id = String(item.id);
    if (item.parentId !== null) node.dataset.isReply = 'true';

    const head = document.createElement('div');
    head.className = 'cmt-item-head';
    head.append(avatarNode(item.avatar), metaLine(item));

    const body = document.createElement('p');
    body.className = 'cmt-body';
    body.textContent = item.content;

    const actions = document.createElement('div');
    actions.className = 'cmt-actions';
    const reply = document.createElement('button');
    reply.type = 'button';
    reply.className = 'text-button';
    reply.dataset.replyTo = String(item.id);
    reply.dataset.author = item.author;
    reply.textContent = text('Reply', '回复');
    actions.append(reply);

    // 删除按钮紧跟回复按钮右侧，且只在服务端说「可以删」时出现
    if (item.canDelete) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'text-button cmt-delete';
      remove.dataset.delete = String(item.id);
      remove.textContent = text('Delete', '删除');
      actions.append(remove);
    }

    if (item.parent) node.append(parentQuote(item.parent));
    node.append(head, body, actions);
    return node;
  };

  const renderList = (payload: ListPayload) => {
    if (list) {
      list.textContent = '';
      for (const item of payload.items) list.append(commentNode(item));
    }
    if (countHost) countHost.textContent = payload.page.total > 0 ? `(${payload.page.total})` : '';
    if (emptyHost) emptyHost.hidden = payload.page.total > 0;
    page = payload.page.page;
    totalPages = payload.page.pages;
    if (pager) pager.hidden = payload.page.pages <= 1;
    if (pageInfo) pageInfo.textContent = `${payload.page.page} / ${payload.page.pages}`;
    if (prev) prev.disabled = !payload.page.hasPrev;
    if (next) next.disabled = !payload.page.hasNext;
  };

  const renderIdentity = () => {
    applyViewer();
    if (!identityHost) return;
    identityHost.textContent = '';
    identityHost.hidden = viewer === null;
    if (!viewer) return;
    identityHost.append(avatarNode(viewer.avatar));
    const name = document.createElement('span');
    name.className = 'cmt-identity-name';
    name.textContent = viewer.username;
    identityHost.append(name);

    const out = document.createElement('button');
    out.type = 'button';
    out.className = 'text-button';
    out.dataset.logout = 'true';
    out.textContent = text('Sign out', '退出');
    identityHost.append(out);
  };

  /**
   * 删除自己的评论。**两步确认**：第一下把按钮变成「确认删除」，第二下才真的发请求。
   * 不用 `window.confirm` —— 它会阻塞渲染线程、样式也无法控制；5 秒内不再点就自动还原，
   * 避免留下一个「已经进入确认态」的按钮被误触。
   */
  const remove = async (button: HTMLButtonElement) => {
    const id = Number(button.dataset.delete);
    if (!Number.isInteger(id) || id <= 0) return;

    if (button.dataset.confirm !== 'true') {
      button.dataset.confirm = 'true';
      button.textContent = text('Confirm', '确认删除');
      window.setTimeout(() => {
        if (button.dataset.confirm !== 'true') return;
        delete button.dataset.confirm;
        button.textContent = text('Delete', '删除');
      }, 5000);
      return;
    }

    delete button.dataset.confirm;
    button.disabled = true;
    setNotice('');
    const result = await call<{ id: number; deleted: boolean }>(`/comments/${id}`, { method: 'DELETE' });
    if (!result.ok) {
      button.disabled = false;
      button.textContent = text('Delete', '删除');
      setNotice(commentErrorText(result.error?.code ?? 'network', zh ? 'zh' : 'en'));
      return;
    }
    // 列表里的「总数」也要跟着变，所以重新拉一页而不是就地删掉这个节点
    await load();
  };

  const setReply = (target: { id: number; author: string } | null) => {
    replyTo = target;
    if (replyChip) replyChip.hidden = target === null;
    if (replyTarget && target) replyTarget.textContent = text(`Replying to ${target.author}`, `回复 ${target.author}`);
    if (input) input.focus();
  };

  const updateCounter = () => {
    if (counter) counter.textContent = `${input?.value.length ?? 0} / ${CONTENT_MAX}`;
  };

  /* ------------------------------------------------------------------- flows */

  /**
   * 拉评论列表。
   *
   * 整块界面是**静态渲染**的（HTML 里就有标题、输入框、loading），这里只负责把数据填进去 ——
   * 早先是等接口返回才把 `hidden` 去掉，观感就是「评论区延迟加载」。只有一种情况仍然隐藏整块：
   * `/api` 根本不存在（例如 pages.dev 预览域名没有 Worker），那种情况下留一个点了没反应的
   * 输入框比不显示更糟。
   */
  const load = async () => {
    setLoading(true);
    const result = await call<ListPayload>(`/comments?tool=${encodeURIComponent(tool)}&page=${page}`);
    setLoading(false);

    if (!result.ok || !result.data) {
      if (result.error?.code === 'network') {
        root.hidden = true;
        return;
      }
      setFailed(
        zh ? '评论暂时加载不出来，稍后再试。' : 'Comments could not be loaded — please try again later.'
      );
      return;
    }
    setFailed('');
    renderList(result.data);
  };

  const loadViewer = async () => {
    const result = await call<{ user: ViewerIdentity | null }>('/auth/me');
    viewer = result.ok && result.data ? result.data.user : null;
    renderIdentity();
    return viewer;
  };

  /** 真正发表。返回后由调用方决定是否清空输入框。 */
  const send = async (): Promise<'posted' | 'failed'> => {
    const content = input?.value.trim() ?? '';
    if (content === '') {
      setNotice(text('Write something first.', '先写点什么吧。'));
      return 'failed';
    }
    if (busy) return 'failed';
    busy = true;
    if (submit) submit.disabled = true;

    const result = await post<{ status: string; comment: ApiComment | null }>('/comments', {
      tool,
      content,
      parentId: replyTo?.id ?? null
    });

    busy = false;
    if (submit) submit.disabled = false;

    if (!result.ok) {
      if (result.error?.code === 'login-required') {
        // 会话过期（例如换了浏览器）：把输入框收起来，让用户重新登录
        viewer = null;
        renderIdentity();
        return 'failed';
      }
      setNotice(commentErrorText(result.error?.code ?? 'network', zh ? 'zh' : 'en'));
      return 'failed';
    }

    // 2026-10-25 起评论落库即公开（恒为 approved），这个分支正常都会走到；
    // 拿不到成品（极端情况）时仍要告诉用户「已提交」，不能静默吞掉。
    if (result.data?.comment) {
      setNotice('');
      setReply(null);
      if (input) {
        input.value = '';
        updateCounter();
      }
      page = 1;
      await load();
      setHint(text('Posted.', '已发表。'));
      return 'posted';
    }

    setNotice('');
    setReply(null);
    if (input) {
      input.value = '';
      updateCounter();
    }
    setHint(text('Submitted.', '已提交。'));
    return 'posted';
  };

  /**
   * 退出登录：清掉会话 cookie 并把界面切回「未登录」。不需要整页刷新 —— 输入框里的
   * 草稿留着，用户重新登录后还能接着发。
   */
  const logout = async () => {
    await call<{ user: null }>('/auth/logout', { method: 'POST' });
    viewer = null;
    setReply(null);
    setNotice('');
    setHint('');
    renderIdentity();
  };

  /**
   * 按登录状态切界面：未登录只显示 GitHub 登录按钮，登录后才显示输入框。
   * 顺手把 GitHub 登录链接带上 `?next=`，登录完回到当前这一页。
   */
  const applyViewer = () => {
    if (signin) signin.hidden = viewer !== null;
    if (composer) composer.hidden = viewer === null;
    if (githubLogin) {
      const here = `${window.location.pathname}${window.location.search}`;
      githubLogin.href = `/api/client/auth/github?next=${encodeURIComponent(here === '' ? '/' : here)}`;
    }
  };

  /* ------------------------------------------------------------------ wiring */

  input?.addEventListener('input', () => {
    updateCounter();
    setNotice('');
  });

  input?.addEventListener('keydown', (event) => {
    if (!isSubmitShortcut(event)) return;
    event.preventDefault();
    void send();
  });

  submit?.addEventListener('click', () => void send());

  replyCancel?.addEventListener('click', () => setReply(null));

  list?.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;

    const replyButton = target.closest<HTMLElement>('[data-reply-to]');
    if (replyButton) {
      setReply({ id: Number(replyButton.dataset.replyTo), author: replyButton.dataset.author ?? '' });
      return;
    }

    const deleteButton = target.closest<HTMLButtonElement>('[data-delete]');
    if (deleteButton) void remove(deleteButton);
  });

  const goToPage = (next: number) => {
    if (busy || next < 1 || next > totalPages || next === page) return;
    page = next;
    if (list) list.dataset.loading = 'true';
    void load().finally(() => {
      if (list) delete list.dataset.loading;
    });
  };

  prev?.addEventListener('click', () => goToPage(page - 1));
  next?.addEventListener('click', () => goToPage(page + 1));

  identityHost?.addEventListener('click', (event) => {
    if (!(event.target as HTMLElement).closest('[data-logout]')) return;
    void logout();
  });

  updateCounter();
  consumeAuthNotice();
  // 身份与列表互不依赖，必须并行：串行等于把两跳延迟相加，是「感觉慢」的主因
  void Promise.all([loadViewer(), load()]);
}
