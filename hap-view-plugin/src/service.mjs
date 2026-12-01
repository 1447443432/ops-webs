const callbackPurpose = "ops-toolkit-hap-sso";

function trustedOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.pathname === "/" && !url.search && !url.hash &&
        !url.username && !url.password && /\.[a-z]{2,}$/i.test(url.hostname) &&
        !url.hostname.endsWith(".localhost")) return url.origin;
  } catch (_) {}
  return null;
}

function failure(code, status, data) {
  return Object.assign(new Error(data?.message || code), { code, status, data });
}

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export default function serviceToolkit(baseUrl, browser = window) {
  const origin = trustedOrigin(baseUrl);
  let token = "";

  async function request(path, method, body) {
    if (!origin || !/^\/api\/(auth|site)\/[a-z/-]+$/.test(path)) throw failure("plugin_service_unavailable", 503);
    const headers = { "X-Ops-Toolkit": "plugin-v1" };
    if (token) headers.Authorization = "Bearer " + token;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response;
    let data;
    try {
      response = await browser.fetch(origin + path, {
        method, headers, credentials: "omit", cache: "no-store", redirect: "error",
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000)
      });
      data = await response.json();
    } catch (_) {
      throw failure("plugin_service_unavailable", 503);
    }
    if (!response.ok) throw failure(data?.code || "http_error", response.status, data);
    if (path === "/api/auth/session" && data?.pluginVersion !== 1) throw failure("plugin_service_unavailable", 503);
    if (path === "/api/auth/login" || (path === "/api/auth/sso/complete" && data.token)) {
      if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(data.token || "")) throw failure("plugin_service_unavailable", 503);
      token = data.token;
    }
    if (path === "/api/auth/logout" || path === "/api/auth/password" ||
        (path === "/api/auth/session" && !data.loggedIn)) token = "";
    return data;
  }

  async function authorize(action) {
    const popup = browser.open("about:blank", "_blank", "popup,width=560,height=700");
    if (!popup) throw failure("popup_blocked");
    try {
      const verifier = hex(browser.crypto.getRandomValues(new Uint8Array(32)));
      const challenge = hex(await browser.crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
      const { state, url } = await request("/api/auth/sso/start", "POST", { action, challenge });
      if (new URL(url).protocol !== "https:") throw failure("oauth_invalid_state");
      const code = await new Promise((resolve, reject) => {
        function finish(error, value) {
          clearTimeout(timeout);
          clearInterval(closed);
          browser.removeEventListener("message", receive);
          if (error) reject(error);
          else resolve(value);
        }
        function receive(event) {
          if (event.origin !== origin || event.source !== popup || event.data?.purpose !== callbackPurpose ||
              event.data.state !== state) return;
          const code = event.data.code;
          if (typeof code === "string" && code) finish(null, code);
          else finish(failure("oauth_cancelled"));
        }
        const timeout = setTimeout(() => finish(failure("oauth_cancelled")), 5 * 60 * 1000);
        const closed = setInterval(() => { if (popup.closed) finish(failure("oauth_cancelled")); }, 500);
        browser.addEventListener("message", receive);
        try { popup.location.replace(url); } catch (error) { finish(error); }
      });
      return await request("/api/auth/sso/complete", "POST", { state, code, verifier });
    } finally {
      popup.close();
    }
  }

  return { nativeWorksheet: false, request, authorize };
}
