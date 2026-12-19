/**
 * 结构化日志。
 *
 * 三条约定：
 *
 * 1. **一次调用只打一个对象**（`console.log({...})`）。Workers Logs 会把对象的字段
 *    建索引，`console.log("a=" + b)` 这种拼串只能全文匹配，等于白记。
 * 2. **中文优先**：`event` 是给人看的中文短语，`code` 是稳定的机器标识（英文点分），
 *    看板上按中文一眼认得出，写告警/筛选时按 `code` 精确匹配。
 * 3. **不该进日志的就不进**：IP 打码（完整 IP 在 D1 里，排查滥用够用），评论内容默认
 *    只记长度，只有「被拦截」时才带 40 字以内的片段 —— 那时正需要它来定位误判。
 * 4. **敏感字段强制 `***`**：字段名含 password / secret / token / cookie / hash 等词就地
 *    打码（见 `redactFields`）。密码现在是存原文的，日志一旦漏出去等于直接泄漏口令，
 *    所以这层兜底不能只靠调用方自觉。
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogFields = Record<string, unknown>;

export interface LogRecord {
  level: LogLevel;
  /** 中文短语，给人看。 */
  event: string;
  /** 稳定的事件码，给筛选与告警用。 */
  code: string;
  /** 请求级关联 id，把同一请求的多条日志串起来。 */
  requestId?: string;
  [key: string]: unknown;
}

const MAX_STRING = 200;
const SNIPPET_MAX = 40;

/** 打码后的统一占位符。 */
export const REDACTED = '***';

/**
 * 字段名里出现这些词就地打码。
 *
 * 这是**兜底**而不是唯一防线：我们现在也不会把密码写进日志，但只要将来有人手滑
 * `log.info('登录', 'auth.login', { password })`，日志里就会出现原文密码 ——
 * 而日志的保留期、可见范围、导出路径都比数据库更宽。所以在这一层强制拦掉，
 * 并按字段名匹配（大小写与下划线归一化），不依赖调用方自觉。
 */
const SENSITIVE_PATTERNS = ['password', 'passwd', 'secret', 'token', 'cookie', 'authorization', 'credential', 'hash'];

export const isSensitiveKey = (key: string): boolean => {
  const normalised = key.toLowerCase().replace(/[_-]/g, '');
  return SENSITIVE_PATTERNS.some((pattern) => normalised.includes(pattern));
};

/** 敏感字段一律换成 `***`；其余字段照原样。 */
export const redactFields = (fields: LogFields): LogFields => {
  const out: LogFields = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] = isSensitiveKey(key) ? REDACTED : value;
  }
  return out;
};

/** 深拷贝并裁剪超长字符串，避免一条日志顶到 256 KB 上限。 */
export const trimFields = (fields: LogFields): LogFields => {
  const out: LogFields = {};
  for (const [key, value] of Object.entries(redactFields(fields))) {
    if (value === undefined) continue;
    if (typeof value === 'string') out[key] = value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
    else out[key] = value;
  }
  return out;
};

/**
 * IP 打码。IPv4 保留前三段，IPv6 保留前三组 —— 够用来判断「是不是同一个网段在刷」，
 * 又不足以定位到人。完整 IP 仍然写在 D1 里，需要时查库。
 */
export const maskIp = (ip: string | null | undefined): string => {
  if (!ip) return 'unknown';
  if (ip.includes(':')) {
    const groups = ip.split(':').filter((part) => part !== '');
    return `${groups.slice(0, 3).join(':')}::x`;
  }
  const parts = ip.split('.');
  if (parts.length !== 4) return 'unknown';
  return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
};

/** 评论内容默认只记长度；需要片段时再截断，避免整段用户内容进日志。 */
export const snippet = (content: string, max = SNIPPET_MAX): string =>
  content.length <= max ? content : `${content.slice(0, max)}…`;

export const buildLogRecord = (level: LogLevel, event: string, code: string, fields: LogFields = {}): LogRecord => ({
  level,
  event,
  code,
  ...trimFields(fields)
});

export interface Logger {
  debug(event: string, code: string, fields?: LogFields): void;
  info(event: string, code: string, fields?: LogFields): void;
  warn(event: string, code: string, fields?: LogFields): void;
  error(event: string, code: string, fields?: LogFields): void;
  /** 派生一个带额外上下文的日志器（例如加上 tool / userId）。 */
  child(fields: LogFields): Logger;
}

const emit = (record: LogRecord): void => {
  if (record.level === 'error') console.error(record);
  else if (record.level === 'warn') console.warn(record);
  else console.log(record);
};

/**
 * `base` 会并进每条日志：请求级日志器带上 requestId / method / path，
 * 业务日志器再带上 userId / tool。
 */
export const createLogger = (base: LogFields = {}): Logger => {
  const write = (level: LogLevel, event: string, code: string, fields: LogFields = {}): void =>
    emit(buildLogRecord(level, event, code, { ...base, ...fields }));

  return {
    debug: (event, code, fields) => write('debug', event, code, fields),
    info: (event, code, fields) => write('info', event, code, fields),
    warn: (event, code, fields) => write('warn', event, code, fields),
    error: (event, code, fields) => write('error', event, code, fields),
    child: (fields) => createLogger({ ...base, ...fields })
  };
};

/** 错误对象转成可记的字段：名字、消息、栈（截断）。 */
export const describeError = (error: unknown): LogFields => {
  if (error instanceof Error) {
    return { errorName: error.name, errorMessage: error.message, stack: error.stack?.slice(0, 600) };
  }
  return { errorName: 'UnknownError', errorMessage: String(error) };
};
