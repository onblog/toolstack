/**
 * HTTP status code reference.
 *
 * Covers the codes defined by RFC 9110 and related RFCs (WebDAV, 103 Early
 * Hints), plus the extensions that show up in real traffic from nginx and
 * Cloudflare. Each 4xx/5xx entry carries a short "common cause" hint, because
 * that is what people actually come to a status code reference for.
 */

export type HttpLocale = 'en' | 'zh';
export type HttpStatusClass = 1 | 2 | 3 | 4 | 5;

export interface Bi {
  en: string;
  zh: string;
}

export interface HttpStatusEntry {
  code: number;
  name: Bi;
  summary: Bi;
  /** Common cause and what to check first. Only for error classes. */
  hint?: Bi;
  /** Set when the code is a vendor extension rather than a standard one. */
  vendor?: string;
}

export interface HttpStatusGroup {
  klass: HttpStatusClass;
  /** Short label used by the navigation, e.g. "Information". */
  title: Bi;
  description: Bi;
}

export const statusGroups: HttpStatusGroup[] = [
  {
    klass: 1,
    title: { en: 'Informational', zh: '信息性响应' },
    description: { en: 'The request was received and processing continues.', zh: '请求已收到，服务器正在继续处理。' }
  },
  {
    klass: 2,
    title: { en: 'Success', zh: '成功' },
    description: { en: 'The request was received, understood and accepted.', zh: '请求已被成功接收、理解并处理。' }
  },
  {
    klass: 3,
    title: { en: 'Redirection', zh: '重定向' },
    description: { en: 'The client must take another action to finish the request.', zh: '客户端需要进一步操作才能完成请求。' }
  },
  {
    klass: 4,
    title: { en: 'Client error', zh: '客户端错误' },
    description: { en: 'The request itself is wrong: bad syntax, missing credentials or no permission.', zh: '问题出在请求本身：语法错误、缺少凭据或没有权限。' }
  },
  {
    klass: 5,
    title: { en: 'Server error', zh: '服务端错误' },
    description: { en: 'The server failed to fulfil a request that looked valid.', zh: '请求本身看起来正常，但服务器处理失败。' }
  }
];

export const httpStatuses: HttpStatusEntry[] = [
  // ---- 1xx ---------------------------------------------------------------
  {
    code: 100,
    name: { en: 'Continue', zh: '继续' },
    summary: { en: 'The server received the request headers and the client should send the body.', zh: '服务器已收到请求头，客户端可以继续发送请求体。' }
  },
  {
    code: 101,
    name: { en: 'Switching Protocols', zh: '切换协议' },
    summary: { en: 'The server accepts the protocol switch requested by the client.', zh: '服务器同意客户端发起的协议切换请求。' },
    hint: { en: 'Normal for a successful WebSocket handshake.', zh: 'WebSocket 握手成功时的正常响应。' }
  },
  {
    code: 102,
    name: { en: 'Processing', zh: '处理中' },
    summary: { en: 'The server received the request and is still working on it.', zh: '服务器已收到请求，仍在处理中。' },
    hint: { en: 'WebDAV extension, used to keep long requests from timing out.', zh: 'WebDAV 扩展，用于避免长时间请求被判定超时。' }
  },
  {
    code: 103,
    name: { en: 'Early Hints', zh: '早期提示' },
    summary: { en: 'A preliminary response sent before the final one.', zh: '在最终响应之前发送的预告响应。' },
    hint: { en: 'Lets the browser preload assets from Link headers during server think time.', zh: '让浏览器在服务器计算期间就按 Link 头预加载资源。' }
  },

  // ---- 2xx ---------------------------------------------------------------
  {
    code: 200,
    name: { en: 'OK', zh: '成功' },
    summary: { en: 'The request succeeded and the response body carries the result.', zh: '请求成功，响应体中包含结果。' }
  },
  {
    code: 201,
    name: { en: 'Created', zh: '已创建' },
    summary: { en: 'A new resource was created, usually with a Location header.', zh: '已创建新资源，通常会带有 Location 头。' }
  },
  {
    code: 202,
    name: { en: 'Accepted', zh: '已接受' },
    summary: { en: 'The request was accepted for processing but is not finished yet.', zh: '请求已被接受，但尚未处理完成。' },
    hint: { en: 'Typical reply for an async job that will be polled later.', zh: '异步任务的典型响应，之后需要轮询结果。' }
  },
  {
    code: 203,
    name: { en: 'Non-Authoritative Information', zh: '非授权信息' },
    summary: { en: 'The payload came from a transforming proxy rather than the origin.', zh: '响应来自做过转换的代理，而不是源服务器原始内容。' }
  },
  {
    code: 204,
    name: { en: 'No Content', zh: '无内容' },
    summary: { en: 'The request succeeded and there is deliberately no response body.', zh: '请求成功，且有意不返回响应体。' },
    hint: { en: 'Common for DELETE and PUT; sending a body here is a protocol error.', zh: 'DELETE 与 PUT 常用；此时返回响应体属于协议错误。' }
  },
  {
    code: 205,
    name: { en: 'Reset Content', zh: '重置内容' },
    summary: { en: 'The client should reset the document view, such as clearing a form.', zh: '客户端应重置文档视图，例如清空表单。' }
  },
  {
    code: 206,
    name: { en: 'Partial Content', zh: '部分内容' },
    summary: { en: 'Only the requested byte range is returned.', zh: '仅返回请求的那一段字节范围。' },
    hint: { en: 'This is what makes resume and range playback work.', zh: '断点续传与视频拖动播放依赖这个状态码。' }
  },
  {
    code: 207,
    name: { en: 'Multi-Status', zh: '多状态' },
    summary: { en: 'The body contains several independent status results.', zh: '响应体包含多个互相独立的状态结果。' },
    hint: { en: 'WebDAV extension used by batch operations like PROPFIND.', zh: 'WebDAV 扩展，PROPFIND 等批量操作会用到。' }
  },
  {
    code: 208,
    name: { en: 'Already Reported', zh: '已报告' },
    summary: { en: 'Members of a binding were already reported and are not repeated.', zh: '绑定成员已在前面的响应中报告，不再重复。' },
    hint: { en: 'WebDAV extension that avoids enumerating the same resource twice.', zh: 'WebDAV 扩展，避免同一资源被重复枚举。' }
  },
  {
    code: 226,
    name: { en: 'IM Used', zh: '已使用实例操纵' },
    summary: { en: 'The server fulfilled a request for delta encoding of the resource.', zh: '服务器完成了对资源的增量编码请求。' },
    hint: { en: 'Rare; tied to the Delta Encoding extension.', zh: '较少见，与 Delta 编码扩展相关。' }
  },

  // ---- 3xx ---------------------------------------------------------------
  {
    code: 300,
    name: { en: 'Multiple Choices', zh: '多种选择' },
    summary: { en: 'Several representations exist and the client should pick one.', zh: '存在多种可选表示，客户端应自行选择。' }
  },
  {
    code: 301,
    name: { en: 'Moved Permanently', zh: '永久移动' },
    summary: { en: 'The resource now lives at a new URL permanently.', zh: '资源已永久迁移到新的 URL。' },
    hint: { en: 'Search engines transfer ranking to the target, so use it for real migrations.', zh: '搜索引擎会把权重转移到新地址，适合真正的迁移。' }
  },
  {
    code: 302,
    name: { en: 'Found', zh: '临时移动' },
    summary: { en: 'The resource is temporarily at another URL.', zh: '资源临时位于另一个 URL。' },
    hint: { en: 'Historically browsers changed POST into GET here; prefer 307 to keep the method.', zh: '历史上浏览器会把 POST 改成 GET，需要保留方法时用 307。' }
  },
  {
    code: 303,
    name: { en: 'See Other', zh: '查看其他位置' },
    summary: { en: 'The result can be fetched from another URL with a GET request.', zh: '可以用 GET 请求从另一个 URL 获取结果。' },
    hint: { en: 'The correct way to redirect after a successful POST.', zh: 'POST 提交成功后的标准重定向方式。' }
  },
  {
    code: 304,
    name: { en: 'Not Modified', zh: '未修改' },
    summary: { en: 'The cached copy is still valid and no body is sent.', zh: '缓存副本仍然有效，因此不返回响应体。' },
    hint: { en: 'Driven by If-None-Match or If-Modified-Since; not an error.', zh: '由 If-None-Match 或 If-Modified-Since 触发，不是错误。' }
  },
  {
    code: 305,
    name: { en: 'Use Proxy', zh: '使用代理' },
    summary: { en: 'The request must go through the indicated proxy.', zh: '必须通过指定的代理访问该资源。' },
    hint: { en: 'Deprecated because of security concerns; you should not see it in new code.', zh: '出于安全考虑已废弃，新代码不应再使用。' }
  },
  {
    code: 307,
    name: { en: 'Temporary Redirect', zh: '临时重定向' },
    summary: { en: 'Temporary redirect that preserves the original HTTP method and body.', zh: '临时重定向，且保持原有的请求方法与请求体。' }
  },
  {
    code: 308,
    name: { en: 'Permanent Redirect', zh: '永久重定向' },
    summary: { en: 'Permanent redirect that also preserves the original method and body.', zh: '永久重定向，同样保持原有请求方法与请求体。' },
    hint: { en: 'Use it instead of 301 when POST requests must stay POST.', zh: '当 POST 必须保持为 POST 时应使用它而不是 301。' }
  },

  // ---- 4xx ---------------------------------------------------------------
  {
    code: 400,
    name: { en: 'Bad Request', zh: '请求错误' },
    summary: { en: 'The server cannot process the request because of client-side syntax or parameters.', zh: '请求语法或参数有误，服务器无法处理。' },
    hint: { en: 'Check the request body, query string and Content-Type first.', zh: '优先检查请求体、查询参数与 Content-Type。' }
  },
  {
    code: 401,
    name: { en: 'Unauthorized', zh: '未认证' },
    summary: { en: 'Authentication is required and missing or invalid.', zh: '需要身份认证，但凭据缺失或无效。' },
    hint: { en: 'The name is misleading: it means unauthenticated, not unauthorised.', zh: '名字有误导性：它表示"未认证"，而不是"无权限"。' }
  },
  {
    code: 402,
    name: { en: 'Payment Required', zh: '需要付费' },
    summary: { en: 'Reserved for paid access; rarely used as originally intended.', zh: '为付费访问保留，如今很少按原意使用。' },
    hint: { en: 'Some APIs return it when a plan quota has been exhausted.', zh: '部分 API 在套餐额度用尽时返回该状态码。' }
  },
  {
    code: 403,
    name: { en: 'Forbidden', zh: '禁止访问' },
    summary: { en: 'The server understood the request but refuses to authorise it.', zh: '服务器理解请求，但拒绝授权。' },
    hint: { en: 'Credentials are valid but lack permission; retrying will not help.', zh: '凭据有效但权限不足，重试没有意义。' }
  },
  {
    code: 404,
    name: { en: 'Not Found', zh: '未找到' },
    summary: { en: 'The server found nothing matching the requested URL.', zh: '服务器找不到与请求 URL 匹配的资源。' },
    hint: { en: 'Check the path, and whether the route is registered on the server.', zh: '检查路径拼写，以及服务器是否注册了该路由。' }
  },
  {
    code: 405,
    name: { en: 'Method Not Allowed', zh: '方法不允许' },
    summary: { en: 'The resource exists but does not support this HTTP method.', zh: '资源存在，但不支持该 HTTP 方法。' },
    hint: { en: 'Read the Allow header to see which methods are accepted.', zh: '查看响应中的 Allow 头可知支持哪些方法。' }
  },
  {
    code: 406,
    name: { en: 'Not Acceptable', zh: '不可接受' },
    summary: { en: 'No representation matches the Accept headers sent by the client.', zh: '没有符合客户端 Accept 头要求的表示形式。' },
    hint: { en: 'Often caused by an over-strict Accept or Accept-Language header.', zh: '常见于 Accept 或 Accept-Language 头要求过严。' }
  },
  {
    code: 407,
    name: { en: 'Proxy Authentication Required', zh: '需要代理认证' },
    summary: { en: 'The client must authenticate with the proxy first.', zh: '客户端需要先向代理服务器进行认证。' },
    hint: { en: 'Seen behind corporate proxies that require credentials.', zh: '出现在需要凭据的企业代理之后。' }
  },
  {
    code: 408,
    name: { en: 'Request Timeout', zh: '请求超时' },
    summary: { en: 'The server timed out waiting for the rest of the request.', zh: '服务器等待请求剩余部分时超时。' },
    hint: { en: 'Usually a slow or dropped client connection, not a server fault.', zh: '通常是客户端网络慢或连接中断，而非服务端问题。' }
  },
  {
    code: 409,
    name: { en: 'Conflict', zh: '冲突' },
    summary: { en: 'The request conflicts with the current state of the resource.', zh: '请求与资源当前状态发生冲突。' },
    hint: { en: 'Classic case: two writers updating the same record concurrently.', zh: '典型场景：两个写入方并发更新同一条记录。' }
  },
  {
    code: 410,
    name: { en: 'Gone', zh: '已删除' },
    summary: { en: 'The resource existed but has been permanently removed.', zh: '资源曾经存在，但已被永久移除。' },
    hint: { en: 'Unlike 404 it tells clients to stop requesting and drop the link.', zh: '与 404 不同，它明确告知客户端不要再请求并移除链接。' }
  },
  {
    code: 411,
    name: { en: 'Length Required', zh: '需要内容长度' },
    summary: { en: 'The request is missing a Content-Length header.', zh: '请求缺少 Content-Length 头。' },
    hint: { en: 'POST and PUT must declare how long the body is; chunked encoding avoids the header.', zh: 'POST 与 PUT 必须声明请求体长度；使用分块编码可避免该头。' }
  },
  {
    code: 412,
    name: { en: 'Precondition Failed', zh: '前置条件失败' },
    summary: { en: 'A conditional header such as If-Match evaluated to false.', zh: 'If-Match 等条件请求头判断为假。' },
    hint: { en: 'Used for optimistic locking; re-read the resource and retry.', zh: '用于乐观锁；应重新读取资源后再重试。' }
  },
  {
    code: 413,
    name: { en: 'Content Too Large', zh: '内容过大' },
    summary: { en: 'The request body exceeds the limit the server accepts.', zh: '请求体超过服务器允许的大小限制。' },
    hint: { en: 'Raise client_max_body_size on nginx or the equivalent limit upstream.', zh: '需要调大 nginx 的 client_max_body_size 或上游的同类限制。' }
  },
  {
    code: 414,
    name: { en: 'URI Too Long', zh: 'URI 过长' },
    summary: { en: 'The requested URL is longer than the server is willing to parse.', zh: '请求的 URL 超过服务器愿意解析的长度。' },
    hint: { en: 'Common when a GET query string carries too much data.', zh: '常见于把过多数据塞进 GET 查询串。' }
  },
  {
    code: 415,
    name: { en: 'Unsupported Media Type', zh: '不支持的媒体类型' },
    summary: { en: 'The payload format is not supported for this method and resource.', zh: '该请求体格式不被此方法与资源支持。' },
    hint: { en: 'Check that Content-Type matches what the endpoint parses, e.g. application/json.', zh: '确认 Content-Type 与接口解析格式一致，例如 application/json。' }
  },
  {
    code: 416,
    name: { en: 'Range Not Satisfiable', zh: '范围无法满足' },
    summary: { en: 'The requested byte range cannot be served.', zh: '请求的字节范围无法满足。' },
    hint: { en: 'Often a stale Range header pointing past the end of the file.', zh: '通常是过期的 Range 头指向了文件末尾之外。' }
  },
  {
    code: 417,
    name: { en: 'Expectation Failed', zh: '期望失败' },
    summary: { en: 'The expectation given in the Expect header cannot be met.', zh: 'Expect 头中给出的期望无法被满足。' },
    hint: { en: 'Seen when a proxy cannot honour Expect: 100-continue.', zh: '代理无法满足 Expect: 100-continue 时会出现。' }
  },
  {
    code: 418,
    name: { en: "I'm a teapot", zh: '我是茶壶' },
    summary: { en: 'Defined as an April Fools joke and kept as an easter egg.', zh: '源自愚人节玩笑，作为彩蛋一直保留至今。' },
    hint: { en: 'Sometimes returned deliberately to block unwanted crawlers.', zh: '有时被用来有意拦截不受欢迎的爬虫。' }
  },
  {
    code: 421,
    name: { en: 'Misdirected Request', zh: '请求被错误定向' },
    summary: { en: 'The connection was reused for a host the server cannot serve.', zh: '连接被复用于服务器无法服务的域名。' },
    hint: { en: 'Appears with HTTP/2 connection coalescing and mismatched SNI.', zh: '常见于 HTTP/2 连接合并与 SNI 不匹配时。' }
  },
  {
    code: 422,
    name: { en: 'Unprocessable Content', zh: '无法处理的实体' },
    summary: { en: 'The syntax is correct but the semantics fail validation.', zh: '语法正确，但内容未通过语义校验。' },
    hint: { en: 'The usual reply for form or schema validation errors.', zh: '表单校验或 Schema 校验失败时的常见响应。' }
  },
  {
    code: 423,
    name: { en: 'Locked', zh: '已锁定' },
    summary: { en: 'The resource is locked and cannot be modified.', zh: '资源已被锁定，无法修改。' },
    hint: { en: 'WebDAV extension used during collaborative editing.', zh: 'WebDAV 扩展，用于协同编辑场景。' }
  },
  {
    code: 424,
    name: { en: 'Failed Dependency', zh: '依赖失败' },
    summary: { en: 'The request failed because a previous request in the batch failed.', zh: '由于同一批次中的前置请求失败，本请求也失败。' },
    hint: { en: 'WebDAV extension normally paired with 207 Multi-Status.', zh: 'WebDAV 扩展，通常与 207 多状态配合出现。' }
  },
  {
    code: 425,
    name: { en: 'Too Early', zh: '过早' },
    summary: { en: 'The server refuses to process a request that might be replayed.', zh: '服务器拒绝处理可能被重放的请求。' },
    hint: { en: 'Applies to TLS early data (0-RTT) that could not be replayed safely.', zh: '针对无法安全重放的 TLS 早期数据（0-RTT）。' }
  },
  {
    code: 426,
    name: { en: 'Upgrade Required', zh: '需要升级' },
    summary: { en: 'The client must switch to a different protocol, usually TLS.', zh: '客户端必须切换到其他协议，通常是 TLS。' },
    hint: { en: 'Sent by servers that refuse plaintext HTTP.', zh: '拒绝明文 HTTP 的服务器会返回该状态码。' }
  },
  {
    code: 428,
    name: { en: 'Precondition Required', zh: '需要前置条件' },
    summary: { en: 'The server requires the request to be conditional.', zh: '服务器要求该请求必须是条件请求。' },
    hint: { en: 'Guards against lost updates from concurrent edits.', zh: '用于防止并发编辑造成的更新丢失。' }
  },
  {
    code: 429,
    name: { en: 'Too Many Requests', zh: '请求过多' },
    summary: { en: 'The client sent too many requests in a given amount of time.', zh: '客户端在给定时间内发送了过多请求。' },
    hint: { en: 'Read Retry-After to know when to try again, and back off.', zh: '查看 Retry-After 头确定重试时间，并做退避。' }
  },
  {
    code: 431,
    name: { en: 'Request Header Fields Too Large', zh: '请求头过大' },
    summary: { en: 'The request headers exceed the size the server accepts.', zh: '请求头超过服务器允许的大小。' },
    hint: { en: 'Often oversized cookies; raise large_client_header_buffers if legitimate.', zh: '常见于过大的 Cookie；确需支持时调大 large_client_header_buffers。' }
  },
  {
    code: 451,
    name: { en: 'Unavailable For Legal Reasons', zh: '因法律原因不可用' },
    summary: { en: 'The resource is blocked for legal or regulatory reasons.', zh: '资源因法律或监管原因被屏蔽。' },
    hint: { en: 'Named after Fahrenheit 451; used for geo or court-ordered blocks.', zh: '命名取自《华氏 451 度》，用于地域或法院要求的屏蔽。' }
  },

  // ---- 5xx ---------------------------------------------------------------
  {
    code: 500,
    name: { en: 'Internal Server Error', zh: '服务器内部错误' },
    summary: { en: 'The server hit an unexpected condition it cannot handle.', zh: '服务器遇到无法处理的意外情况。' },
    hint: { en: 'Look at server logs: this is almost never about the request content.', zh: '请查看服务端日志：通常与请求内容无关。' }
  },
  {
    code: 501,
    name: { en: 'Not Implemented', zh: '未实现' },
    summary: { en: 'The server does not support the functionality required.', zh: '服务器不支持所要求的功能。' },
    hint: { en: 'Frequently an unimplemented HTTP method on that route.', zh: '常见于该路由未实现对应的 HTTP 方法。' }
  },
  {
    code: 502,
    name: { en: 'Bad Gateway', zh: '网关错误' },
    summary: { en: 'A gateway or proxy received an invalid response from upstream.', zh: '网关或代理从上游收到了无效响应。' },
    hint: { en: 'The backend process is often down or crashed mid-response.', zh: '通常是后端进程已停止，或在响应中途崩溃。' }
  },
  {
    code: 503,
    name: { en: 'Service Unavailable', zh: '服务不可用' },
    summary: { en: 'The server is temporarily unable to handle the request.', zh: '服务器暂时无法处理请求。' },
    hint: { en: 'Overload or maintenance; Retry-After may say when it returns.', zh: '过载或维护中；Retry-After 可能给出恢复时间。' }
  },
  {
    code: 504,
    name: { en: 'Gateway Timeout', zh: '网关超时' },
    summary: { en: 'A gateway or proxy did not get a timely upstream response.', zh: '网关或代理未能及时收到上游响应。' },
    hint: { en: 'Raise the proxy read timeout or make the backend faster.', zh: '需要调大代理读取超时，或优化后端处理速度。' }
  },
  {
    code: 505,
    name: { en: 'HTTP Version Not Supported', zh: 'HTTP 版本不支持' },
    summary: { en: 'The server does not support the HTTP version used in the request.', zh: '服务器不支持请求中使用的 HTTP 版本。' },
    hint: { en: 'Rare today; mostly an HTTP/1.1-only server receiving a newer protocol.', zh: '如今较少见，主要是仅支持 HTTP/1.1 的服务器收到更新的协议。' }
  },
  {
    code: 506,
    name: { en: 'Variant Also Negotiates', zh: '变体也会协商' },
    summary: { en: 'Content negotiation is misconfigured and loops.', zh: '内容协商配置错误，导致自我循环。' },
    hint: { en: 'A server configuration bug, not a client problem.', zh: '属于服务器配置缺陷，而非客户端问题。' }
  },
  {
    code: 507,
    name: { en: 'Insufficient Storage', zh: '存储空间不足' },
    summary: { en: 'The server cannot store the representation needed to complete the request.', zh: '服务器无法存储完成请求所需的表示。' },
    hint: { en: 'WebDAV extension; check disk and quota on the server.', zh: 'WebDAV 扩展；请检查服务器磁盘与配额。' }
  },
  {
    code: 508,
    name: { en: 'Loop Detected', zh: '检测到循环' },
    summary: { en: 'The server detected an infinite loop while processing the request.', zh: '服务器在处理请求时检测到无限循环。' },
    hint: { en: 'WebDAV extension, typically a cyclic collection hierarchy.', zh: 'WebDAV 扩展，通常是集合层级出现环。' }
  },
  {
    code: 510,
    name: { en: 'Not Extended', zh: '未扩展' },
    summary: { en: 'Further extensions to the request are required to fulfil it.', zh: '需要对请求做进一步扩展才能完成。' },
    hint: { en: 'Part of the HTTP Extension Framework, which never saw wide adoption.', zh: '属于未被广泛采用的 HTTP 扩展框架，实际很少遇到。' }
  },
  {
    code: 511,
    name: { en: 'Network Authentication Required', zh: '需要网络认证' },
    summary: { en: 'The client needs to authenticate to gain network access.', zh: '客户端需要通过认证才能获得网络访问权限。' },
    hint: { en: 'This is the captive portal page on hotel and airport Wi-Fi.', zh: '酒店与机场 Wi-Fi 的登录门户页面就是它。' }
  },

  // ---- vendor extensions -------------------------------------------------
  {
    code: 444,
    name: { en: 'No Response', zh: '无响应' },
    summary: { en: 'The server closed the connection without sending anything.', zh: '服务器直接关闭连接，不返回任何内容。' },
    hint: { en: 'nginx specific; usually nginx dropping suspicious or abusive clients.', zh: 'nginx 专有；通常是 nginx 主动丢弃可疑或滥用连接。' },
    vendor: 'nginx'
  },
  {
    code: 499,
    name: { en: 'Client Closed Request', zh: '客户端关闭请求' },
    summary: { en: 'The client disconnected before the server finished responding.', zh: '服务器尚未返回结果，客户端就断开了连接。' },
    hint: { en: 'nginx logs this when a client gives up; look for slow backend responses.', zh: 'nginx 在客户端放弃时记录该码；应排查后端响应过慢。' },
    vendor: 'nginx'
  },
  {
    code: 520,
    name: { en: 'Web Server Returned an Unknown Error', zh: '源站返回未知错误' },
    summary: { en: 'Cloudflare received an empty or unknown response from the origin.', zh: 'Cloudflare 从源站收到空响应或未知响应。' },
    hint: { en: 'Check origin logs and whether the process crashed mid-request.', zh: '检查源站日志，确认进程是否在请求中途崩溃。' },
    vendor: 'Cloudflare'
  },
  {
    code: 521,
    name: { en: 'Web Server Is Down', zh: '源站已下线' },
    summary: { en: 'Cloudflare could not connect because the origin refused it.', zh: '源站拒绝连接，Cloudflare 无法建立连接。' },
    hint: { en: 'The web server is stopped, or a firewall blocks Cloudflare IPs.', zh: 'Web 服务未运行，或防火墙拦截了 Cloudflare 的 IP。' },
    vendor: 'Cloudflare'
  },
  {
    code: 522,
    name: { en: 'Connection Timed Out', zh: '连接超时' },
    summary: { en: 'The TCP handshake with the origin timed out.', zh: '与源站的 TCP 握手超时。' },
    hint: { en: 'Origin firewall is silently dropping packets from Cloudflare.', zh: '源站防火墙静默丢弃了来自 Cloudflare 的数据包。' },
    vendor: 'Cloudflare'
  },
  {
    code: 523,
    name: { en: 'Origin Is Unreachable', zh: '源站不可达' },
    summary: { en: 'Cloudflare could not reach the origin at all.', zh: 'Cloudflare 完全无法到达源站。' },
    hint: { en: 'Usually a wrong origin IP or a broken DNS record.', zh: '通常是源站 IP 填写错误或 DNS 记录异常。' },
    vendor: 'Cloudflare'
  },
  {
    code: 524,
    name: { en: 'A Timeout Occurred', zh: '响应超时' },
    summary: { en: 'The origin accepted the connection but took too long to respond.', zh: '源站已接受连接，但响应时间过长。' },
    hint: { en: 'Origin exceeded Cloudflare 100 second limit; fix the slow endpoint.', zh: '源站超过 Cloudflare 的 100 秒上限；应优化慢接口。' },
    vendor: 'Cloudflare'
  },
  {
    code: 525,
    name: { en: 'SSL Handshake Failed', zh: 'SSL 握手失败' },
    summary: { en: 'The TLS handshake between Cloudflare and the origin failed.', zh: 'Cloudflare 与源站之间的 TLS 握手失败。' },
    hint: { en: 'Check the origin certificate, cipher suites and TLS version.', zh: '检查源站证书、加密套件与 TLS 版本。' },
    vendor: 'Cloudflare'
  },
  {
    code: 526,
    name: { en: 'Invalid SSL Certificate', zh: 'SSL 证书无效' },
    summary: { en: 'The origin certificate could not be validated.', zh: '无法验证源站的证书。' },
    hint: { en: 'Expired, self-signed or hostname-mismatched certificate.', zh: '证书已过期、自签名，或与域名不匹配。' },
    vendor: 'Cloudflare'
  },
  {
    code: 527,
    name: { en: 'Railgun Listener to Origin Error', zh: 'Railgun 到源站出错' },
    summary: { en: 'The connection between Railgun and the origin failed.', zh: 'Railgun 与源站之间的连接失败。' },
    hint: { en: 'Legacy Cloudflare Railgun feature; retry or disable Railgun.', zh: '属于已停用的 Railgun 特性；可重试或关闭 Railgun。' },
    vendor: 'Cloudflare'
  }
];

/** Codes of one class, in ascending order. */
export const statusesOfClass = (klass: HttpStatusClass): HttpStatusEntry[] =>
  httpStatuses.filter((entry) => Math.floor(entry.code / 100) === klass);

export const statusCount = (klass: HttpStatusClass): number => statusesOfClass(klass).length;
