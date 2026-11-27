// HTTP lacks Web Locks. A same-origin SharedWorker serializes the original
// cookie refresh across tabs; it never exposes token values to page scripts.
export function recoverHttpSession() {
  return runWorker();
}

export function bootstrapHttpSession(input) {
  return runWorker(input);
}

function runWorker(bootstrap) {
  if (globalThis.location?.protocol !== 'http:' || typeof globalThis.SharedWorker !== 'function') return null;
  let worker;
  try {
    worker = new SharedWorker('/__cauth/refresh-worker.js', { name: 'hap.compute.auth.refresh.v1' });
  } catch {
    return null; // Unsupported/CSP-blocked: callers retain the no-replay fallback.
  }
  return new Promise((resolve, reject) => {
    let sent = !bootstrap;
    const finish = (error, ok) => {
      clearTimeout(timer);
      clearTimeout(probe);
      worker.port.close();
      worker.onerror = null;
      if (error) reject(Error('authentication_refresh_unavailable'));
      else resolve(ok);
    };
    // A timeout is unknown, not a reason to retry a potentially consumed token.
    const timer = setTimeout(() => finish(true), 15_000);
    // A legacy worker ignores the probe. Falling back is safe before dispatch.
    const probe = bootstrap && setTimeout(() => finish(false, null), 500);
    worker.onerror = () => sent ? finish(true) : finish(false, null);
    worker.port.onmessage = event => {
      if (bootstrap) {
        if (!sent) {
          if (event.data?.bootstrap !== true) return;
          sent = true;
          clearTimeout(probe);
          worker.port.postMessage({ bootstrap });
        } else if (event.data?.result) finish(false, event.data.result);
        else finish(true);
        return;
      }
      if (event.data?.public === true) finish(false, 'public');
      else if (event.data?.error || typeof event.data?.ok !== 'boolean') finish(true);
      else finish(false, event.data.ok);
    };
    worker.port.start();
    worker.port.postMessage(bootstrap ? 'bootstrapping-supported' : 'recover');
  });
}
