// 认证协议由Compute托管，浏览器不保存或读取访问/刷新令牌。
// 动态导入留在浏览器当前Origin，避免把预览或正式Host编进冻结包。
let client;
const sharedSiteAccess = true; // 由可信构建为共享登记包固定，不读取页面全局变量。
function loadClient() {
  return client ||= (sharedSiteAccess
    ? import('/__cauth/auth-client.js') : import('/auth/client.js'));
}
// 纯静态网站没有业务API可触发401，页面启动也须显式进入同一平台登录引导。
// 仅mingdao构建供应本模块；公开/业务自有固定条件不加载它，也不被强制跳明道。
export async function bootstrapAuth() {
  const platform = await loadClient();
  if (sharedSiteAccess) {
    if (typeof platform.bootstrapSiteAccess === 'function') return platform.bootstrapSiteAccess();
    // 旧共享SDK缺少薄入口时，仍须先读同源策略；网络故障不等于公开。
    const response = await fetch('/__assets/compute-access.json', { cache: 'no-store', credentials: 'omit',
      redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error('authentication_unavailable');
    const policy = await response.json();
    if (policy?.accessMode === 'public') return null;
    if (policy?.accessMode !== 'required') throw Error('authentication_unavailable');
  }
  if (typeof platform.bootstrapAuth === 'function') return platform.bootstrapAuth();
  // 已初始化的旧认证函数冻结了旧SDK，只提供computeFetch；复用其同源会话/刷新/登录流程。
  // 不为新增薄接口强迫重建认证资源，也不把缺接口当作允许匿名通过。
  // 旧SDK兼容路径不新增AbortSignal.timeout依赖，预算覆盖首次会话读取和JSON正文。
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await platform.computeFetch('/auth/session', { signal: controller.signal });
    if (controller.signal.aborted) throw Error('authentication_unavailable');
    // 旧SDK用204表示平台已明确开放；空正文不能解析成JSON，更不能把匿名模式重新锁回登录。
    if (response.status === 204) return null;
    if (!response.ok) throw Error('authentication_unavailable');
    const result = await response.json();
    if (controller.signal.aborted || typeof result?.user?.id !== 'string' || !result.user.id)
      throw Error('authentication_unavailable');
    return result.user;
  } finally { clearTimeout(timer); }
}
// 与新版公共模板同名；公开页核站点策略，不直接启动登录会话。
export { bootstrapAuth as bootstrapSiteAccess };
export async function computeFetch(input, init) {
  return (await loadClient()).computeFetch(input, init);
}

// 仅用户明确点击后进入重新授权；不能被仍有效的本站Cookie立即跳回业务页。
export async function reauthorizeProvider({ signal } = {}) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('The request was aborted.', 'AbortError');
  const location = globalThis.location;
  if (!location || !['http:', 'https:'].includes(location.protocol)) throw Error('authentication_unavailable');
  let returnTo = location.pathname + location.search + location.hash;
  if (returnTo.length > 2048 || !returnTo.startsWith('/') || returnTo.startsWith('//') || /[\\\\\u0000-\u001f\u007f]/.test(returnTo)) returnTo = '/';
  // 先明确结束当前Host会话，兼容尚不识别reauth参数的旧冻结登录页；不注销明道全局账号。
  await logoutAuth({ signal });
  if (signal?.aborted) throw signal.reason ?? new DOMException('The request was aborted.', 'AbortError');
  location.assign('/__cauth/login.html?reauth=1&returnTo=' + encodeURIComponent(returnTo));
}

// 本站退出不经computeFetch：不能把401当作恢复会话或重放退出的理由，也不要求旧SDK新增导出。
export async function logoutAuth({ signal } = {}) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('The request was aborted.', 'AbortError');
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => controller.abort(new Error('authentication_logout_failed')), 15000);
  const requireLive = () => {
    if (controller.signal.aborted) throw controller.signal.reason;
  };
  const execute = async () => {
    requireLive();
    const response = await fetch('/auth/logout', {
      method: 'POST', credentials: 'same-origin', redirect: 'error', signal: controller.signal,
      headers: { accept: 'application/json', 'content-type': 'application/json',
        ...(globalThis.window?.self !== globalThis.window?.top ? { 'x-compute-auth-mode': 'embedded' } : {}) },
      body: '{}',
    });
    requireLive();
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
      throw new Error('authentication_logout_failed');
    const result = await response.json();
    requireLive();
    if (result?.signedOut !== true) throw new Error('authentication_logout_failed');
    return { signedOut: true };
  };
  try {
    // 与原SDK的刷新/引导共享同一浏览器锁，避免迟到刷新在退出后重新设置Cookie。
    const locks = globalThis.navigator?.locks;
    const result = await (typeof locks?.request === 'function'
      ? locks.request('hap.compute.auth.refresh.v1', { mode: 'exclusive', signal: controller.signal }, execute)
      : execute());
    requireLive();
    return result;
  } catch {
    if (signal?.aborted) throw signal.reason ?? new DOMException('The request was aborted.', 'AbortError');
    throw new Error('authentication_logout_failed');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
