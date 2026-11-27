// Authentication tokens live only in host-scoped HttpOnly cookies. This module
// neither reads token values nor stores credentials in browser-accessible state.
async function computeAuthenticationRequired(response) {
  if (response.status !== 401 || !response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return false;
  // 只识别平台守卫的保留错误码；业务固定口令/Token校验的401不能触发登录或重发写请求。
  // 有界读取副本，原响应仍交业务消费，错误页再大也不整段缓存。
  const limit = 1024;
  if (Number(response.headers.get('content-length') || 0) > limit) return false;
  const reader = response.clone().body?.getReader();
  if (!reader) return false;
  const buffer = new Uint8Array(limit);
  let length = 0;
  // 分类不是业务请求的总超时：慢/未结束的401只在短预算内辨认，未知就原样交回，绝不重放。
  let timer;
  const deadline = new Promise(resolve => { timer = setTimeout(() => resolve(null), 2000); });
  try {
    for (;;) {
      const chunk = await Promise.race([reader.read(), deadline]);
      if (!chunk) return false;
      const { value, done } = chunk;
      if (done) break;
      if (length + value.length > limit) return false;
      buffer.set(value, length); length += value.length;
    }
    return JSON.parse(new TextDecoder().decode(buffer.subarray(0, length)))?.code === 'authentication_required';
  } catch { return false; }
  finally {
    clearTimeout(timer);
    // clone属于tee流；等待副本cancel会等尚未被业务消费的原流，不能在这里阻塞返回。
    reader.cancel().catch(() => {});
  }
}

export function createAuthClient({ fetch: fetcher, location, locks = globalThis.navigator?.locks, embedded = typeof window !== 'undefined' && window.self !== window.top }) {
  const modeHeaders = embedded ? { 'x-compute-auth-mode': 'embedded' } : {};
  let redirecting = false;
  let refreshPromise;
  let epoch = 0;
  const recoverySignals = new Set();
  const requireLiveRecovery = () => {
    // 单个调用取消不能中断别人共享的恢复，但已无人等待时不能再派发下一步认证请求。
    for (const signal of recoverySignals) if (!signal.aborted) return;
    throw new DOMException('The request was aborted.', 'AbortError');
  };
  const redirect = (rejectedAfterRecovery = false) => {
    if (!redirecting && location.pathname !== '/__cauth/login.html' && location.pathname !== '/__cauth/callback.html') {
      redirecting = true;
      location.assign('/__cauth/login.html?returnTo=' + encodeURIComponent(location.pathname + location.search + location.hash) + (rejectedAfterRecovery ? '&reauth=1' : ''));
    }
    throw Error('authentication_required');
  };
  const sessionValid = async signal => {
    requireLiveRecovery();
    const response = await fetcher(location.origin + '/auth/session', {
      method: 'GET',
      credentials: 'same-origin',
      redirect: 'error',
      signal,
      headers: new Headers({ accept: 'application/json', ...modeHeaders }),
    });
    if (response.status === 204) return 'public';
    if (response.status === 401) return false;
    if (!response.ok) throw Error();
    const result = await response.json();
    if (
      !result?.user ||
      typeof result.user.id !== 'string' ||
      !result.user.id ||
      'accessToken' in result ||
      'refreshToken' in result
    )
      throw Error();
    epoch++;
    return true;
  };
  const rotate = async signal => {
    requireLiveRecovery();
    const response = await fetcher(location.origin + '/auth/refresh', {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      signal,
      headers: new Headers({ 'content-type': 'application/json', ...modeHeaders }),
      body: '{}',
    });
    if (response.status === 204) return 'public';
    if (response.status === 401) return false;
    if (!response.ok) throw Error();
    const result = await response.json();
    if (!result || result.expiresIn !== 300 || 'accessToken' in result || 'refreshToken' in result) throw Error();
    epoch++;
    return true;
  };
  const refresh = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      // Web Locks serialize all tabs sharing these host cookies. A session read
      // inside the lock avoids rotating a cookie already refreshed by another tab.
      if (typeof locks?.request === 'function')
        return await locks.request(
          'hap.compute.auth.refresh.v1',
          { mode: 'exclusive', signal: controller.signal },
          async () => (await sessionValid(controller.signal)) || rotate(controller.signal),
        );
      if (location.origin.startsWith('http:') && typeof globalThis.SharedWorker === 'function') {
        const { recoverHttpSession } = await import('/__cauth/refresh-coordinator.js');
        requireLiveRecovery();
        const recovery = recoverHttpSession();
        if (recovery) {
          const ok = await recovery;
          if (ok === true) epoch++;
          return ok;
        }
      }
      // Without an atomic cross-tab lock, do not risk replaying a shared refresh
      // token. Reuse an already valid access cookie; otherwise sign in again.
      return await sessionValid(controller.signal);
    } catch {
      throw Error('authentication_refresh_unavailable');
    } finally {
      clearTimeout(timer);
    }
  };
  return async function computeFetch(input, init = {}) {
    const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    if (target.origin !== location.origin) throw new TypeError('HAP Compute requests must be same-origin.');
    const source = new Request(input instanceof Request ? input.clone() : target.href, init);
    const requireLiveRequest = () => {
      if (source.signal.aborted) throw source.signal.reason ?? new DOMException('The request was aborted.', 'AbortError');
    };
    const execute = async () => {
      // 调用方已经停止时，不再启动业务请求；共享会话刷新即使完成也不能把这个写请求复活。
      requireLiveRequest();
      const headers = new Headers(source.headers);
      if (embedded) headers.set('x-compute-auth-mode', 'embedded');
      else headers.delete('x-compute-auth-mode');
      const result = await fetcher(source.clone(), { credentials: 'same-origin', redirect: 'error', headers });
      requireLiveRequest();
      return result;
    };
    const isPlatformDenied = async result => {
      const denied = await computeAuthenticationRequired(result);
      requireLiveRequest();
      return denied;
    };
    const initialEpoch = epoch;
    let response = await execute();
    if (!(await isPlatformDenied(response))) return response;
    if (epoch !== initialEpoch) {
      response = await execute();
      return (await isPlatformDenied(response)) ? redirect(true) : response;
    }
    recoverySignals.add(source.signal);
    let recovered;
    try {
      refreshPromise ||= refresh().finally(() => {
        refreshPromise = undefined;
      });
      recovered = await refreshPromise;
      requireLiveRequest();
    } catch (error) {
      // 恢复失败/异常同样先尊重本调用取消，不把AbortError改成登录错误或引发跳转。
      requireLiveRequest();
      throw error;
    } finally {
      recoverySignals.delete(source.signal);
    }
    if (recovered === 'public') return response;
    if (!recovered) return redirect();
    response = await execute();
    return (await isPlatformDenied(response)) ? redirect(true) : response;
  };
}

let client;
export function computeFetch(input, init) {
  client ||= createAuthClient({ fetch: globalThis.fetch.bind(globalThis), location: globalThis.location });
  return client(input, init);
}

// Preserve existing deployed applications while new code uses computeFetch.
export { computeFetch as hapFetch };

export async function bootstrapSiteAccess() {
  const response = await fetch('/__assets/compute-access.json', {
    cache: 'no-store', credentials: 'omit', redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  const policy = response.ok ? await response.json().catch(() => null) : null;
  if (policy?.accessMode === 'public') return;
  if (policy?.accessMode === 'required') return bootstrapAuth();
  throw new Error('Unable to confirm the access mode. Reload the page and try again.');
}

// Initialize a protected application before rendering its contents.
export async function bootstrapAuth() {
  const binding = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (!crypto.subtle) await import('/__cauth/sha256.min.js');
  const bindingHash = crypto.subtle
    ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(binding))), byte => byte.toString(16).padStart(2, '0')).join('')
    : globalThis.sha256(binding);
  const returnTo = location.pathname + location.search + location.hash;
  const input = { returnTo, browserBindingHash: bindingHash };
  const init = async allowRefresh => {
    const response = await fetch('/auth/bootstrap', {
      method: 'POST', credentials: 'same-origin', redirect: 'error',
      headers: { 'content-type': 'application/json', ...(window.self !== window.top ? { 'x-compute-auth-mode': 'embedded' } : {}) },
      body: JSON.stringify({ ...input, allowRefresh }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error('authentication_unavailable');
    return response.json();
  };
  let result;
  if (!navigator.locks?.request && window.self === window.top && location.protocol === 'http:' && typeof SharedWorker === 'function') {
    const coordinator = await import('/__cauth/refresh-coordinator.js');
    result = await coordinator.bootstrapHttpSession?.(input);
    if (!result) {
      const response = await fetch('/auth/providers', {
        credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw Error('authentication_unavailable');
      if ((await response.json()).accessMode === 'public') return null;
      const recovery = coordinator.recoverHttpSession();
      if (recovery && await recovery === 'public') return null;
    }
  }
  result ??= navigator.locks?.request
    ? await navigator.locks.request('hap.compute.auth.refresh.v1', { mode: 'exclusive', signal: AbortSignal.timeout(15000) }, () => init(true))
    : await init(false);
  if (result.status === 'public') return null;
  if (result.status === 'authenticated' && typeof result.user?.id === 'string' && result.user.id) return result.user;
  if (result.status === 'login') {
    location.assign('/__cauth/login.html?returnTo=' + encodeURIComponent(returnTo) + '&reauth=1');
    throw Error('authentication_required');
  }
  if (result.status !== 'authorize' || typeof result.authorizationUrl !== 'string' || result.authorizationUrl.length > 8192 || /[\\\u0000-\u0020\u007f]/.test(result.authorizationUrl)) throw Error('authentication_unavailable');
  const target = new URL(result.authorizationUrl);
  const state = target.searchParams.get('state');
  const metadata = result.callback;
  if ((target.protocol !== 'https:' && !(target.protocol === 'http:' && metadata?.provider === 'mingdao')) || target.username || target.password || !/^[A-Za-z0-9_-]{1,128}$/.test(state || '') || metadata?.flow !== 'authorization_code' || metadata.clientProtocol !== 1 || !/^[A-Za-z0-9_-]{1,128}$/.test(metadata.provider || '') || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(metadata.codeParameter || '')) throw Error('authentication_unavailable');
  sessionStorage.setItem('hap.compute.oauth.' + state, binding);
  sessionStorage.setItem('hap.compute.oauth.' + state + '.metadata', JSON.stringify(metadata));
  location.assign(target.href);
  throw Error('authentication_required');
}
