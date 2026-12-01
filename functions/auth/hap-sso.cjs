'use strict';

function configuration(env = process.env) {
  const { OPS_HAP_OAUTH_CLIENT_ID: clientId, OPS_HAP_OAUTH_SECRET: secret, OPS_HAP_BINDING_FIELD: field } = env;
  const names = ['AUTHORIZE_URL', 'TOKEN_URL', 'REDIRECT_URL', 'USER_URL'];
  if (!clientId || !secret || !/^[a-f0-9]{24}$/i.test(field || '')) return null;
  try {
    const urls = names.map((name) => new URL(env['OPS_HAP_OAUTH_' + name]));
    if (urls.some((url) => url.protocol !== 'https:' || url.username || url.password || url.hash)) return null;
    const [authorize, token, redirect, user] = urls;
    if (redirect.search || !redirect.pathname.endsWith('/api/auth/sso/callback')) return null;
    return { clientId, secret, field, authorize, token, redirect, user, scope: env.OPS_HAP_OAUTH_SCOPE || '' };
  } catch (_) {
    return null;
  }
}

function authorizationUrl(config, state) {
  const url = new URL(config.authorize);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', config.redirect.href);
  url.searchParams.set('state', state);
  if (config.scope) url.searchParams.set('scope', config.scope);
  return url.href;
}

async function identify(config, code) {
  const options = { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(7000) };
  const token = await fetch(config.token, {
    ...options, method: 'POST', body: new URLSearchParams({
      grant_type: 'authorization_code', code, client_id: config.clientId,
      client_secret: config.secret, redirect_uri: config.redirect.href
    })
  });
  if (!token.ok) throw new Error('oauth_token_rejected');
  const { access_token: accessToken } = await token.json();
  if (typeof accessToken !== 'string' || !accessToken) throw new Error('oauth_token_invalid');
  const user = await fetch(config.user, { ...options, headers: { Authorization: 'Bearer ' + accessToken } });
  if (!user.ok) throw new Error('oauth_user_rejected');
  const result = await user.json();
  const id = result?.data?.accountId;
  if (result?.success !== true || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    throw new Error('oauth_user_invalid');
  }
  return config.user.origin + ':' + id;
}

module.exports = { configuration, authorizationUrl, identify };
