'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createHash } = require('node:crypto');

const origin = 'https://view.example.test';
const binding = 'a123456789abcdef12345678';
const { appId, worksheetId, viewId } = require('../functions/auth/plugin_worksheet_scope.json')['module-config'];
const apiBase = 'https://worksheet.example.test';
Object.assign(process.env, {
  OPS_TOOLKIT_WORKSHEET_MODE: 'current',
  OPS_TOOLKIT_PLUGIN_ORIGIN: origin,
  SESSION_SIGNING_KEY: 'test-signing-key-not-used-in-production',
  HAP_API_BASE_URL: apiBase,
  HAP_CONNECTIONS: 'json:' + JSON.stringify({ 'module-config': { appId, appKey: 'test-app-key', sign: 'test-app-sign' } }),
  OPS_HAP_BINDING_FIELD: binding,
  OPS_HAP_OAUTH_CLIENT_ID: 'test-client',
  OPS_HAP_OAUTH_SECRET: 'test-secret',
  OPS_HAP_OAUTH_AUTHORIZE_URL: 'https://id.example.test/authorize',
  OPS_HAP_OAUTH_TOKEN_URL: 'https://id.example.test/token',
  OPS_HAP_OAUTH_REDIRECT_URL: 'https://auth.example.test/api/auth/sso/callback',
  OPS_HAP_OAUTH_USER_URL: 'https://id.example.test/v3/users/me'
});
const auth = require('../functions/auth/app.js');
const { start } = require('../scripts/serve-plugin-auth.cjs');

test('plugin accounts reset and revoke sessions, enforce permissions, and sign in only with linked HAP identities', async (t) => {
  const rows = new Map();
  const { fieldIds } = require('../functions/auth/worksheet-scope.cjs')['module-config'];
  const choices = {
    '6b0957bdc6718e4e9eb1d77d': ['site_account', 'system_config', 'module_config'],
    '6b0957bdc6718e4e9eb1d77f': ['show', 'hide'],
    '6b0957bdc6718e4e9eb1d780': ['embed']
  };
  const checkboxes = new Set(['6b0956e69d68901ba4a192e1', '6b0956e69d68901ba4a192e2', '6b0957bdc6718e4e9eb1d783']);
  const fields = fieldIds.map((id) => ({
    id, isHidden: false, isReadOnly: false, type: choices[id] ? 9 : checkboxes.has(id) ? 36 : 2,
    ...(choices[id] ? { options: choices[id].map((key) => ({ key })) } : {})
  }));
  const server = start({ origin, port: 0 });
  await once(server, 'listening');
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const realFetch = global.fetch;
  t.mock.method(global, 'fetch', async (input, options) => {
    const upstream = new URL(input);
    if (upstream.origin === apiBase) {
      assert.equal(options.headers['HAP-Appkey'], 'test-app-key');
      assert.equal(options.headers['HAP-Sign'], 'test-app-sign');
      const sheet = '/v3/app/worksheets/' + worksheetId;
      const reply = (data) => Response.json({ success: true, data });
      if (upstream.pathname === sheet && options.method === 'GET') {
        return reply({ worksheetId, views: [{ id: viewId }], fields });
      }
      const body = JSON.parse(options.body);
      if (upstream.pathname === sheet + '/rows/list') {
        assert.equal(body.viewId, viewId);
        const selected = body.filter ? [[body.filter.value, rows.get(body.filter.value)]] : [...rows.entries()];
        return reply({ rows: selected.map(([rowid, row]) => ({ rowid, ...row })) });
      }
      const id = String(rows.size + 1).padStart(24, '0');
      const values = Object.fromEntries(body.fields.map(({ id: field, value }) => [field, value]));
      assert.doesNotMatch(options.body, /Initial123|Temporary123|UpdatedPass123/);
      if (upstream.pathname === sheet + '/rows' && options.method === 'POST') {
        rows.set(id, values);
        return reply({ id });
      }
      const recordId = upstream.pathname.slice((sheet + '/rows/').length);
      assert.equal(upstream.pathname, sheet + '/rows/' + recordId);
      assert.equal(options.method, 'PATCH');
      Object.assign(rows.get(recordId), values);
      return reply(true);
    }
    if (String(input) === process.env.OPS_HAP_OAUTH_TOKEN_URL) {
      assert.equal(options.body.get('code'), 'test-code');
      return Response.json({ access_token: 'test-hap-token' });
    }
    if (String(input) === process.env.OPS_HAP_OAUTH_USER_URL) {
      assert.equal(options.headers.Authorization, 'Bearer test-hap-token');
      return Response.json({ success: true, data: { accountId: 'hap-member' } });
    }
    return realFetch(input, options);
  });

  async function request(path, status, payload, token, from = origin) {
    const response = await fetch(url + path, {
      method: payload === undefined ? 'GET' : 'POST',
      headers: { Origin: from, 'X-Ops-Toolkit': 'plugin-v1',
        ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    assert.equal(response.status, status, path + ' ' + result.code);
    return result;
  }
  const login = (account, password) => request('/api/auth/login', 200, { account, password });
  const session = (token) => request('/api/auth/session', 200, undefined, token);

  await auth.bootstrapAdministrator('Admin', 'Initial123');
  await assert.rejects(auth.bootstrapAdministrator('Other', 'Initial456'), { code: 'already_initialized' });
  assert.equal((await realFetch(url + '/api/auth/session', {
    headers: { Origin: 'https://other.example.test', 'X-Ops-Toolkit': 'plugin-v1' }
  })).status, 404);
  assert.equal((await realFetch(url + '/api/auth/session')).status, 404);
  const preflight = await realFetch(url + '/api/auth/login', {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Headers': 'content-type,x-ops-toolkit' }
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  const { default: serviceToolkit } = await import('../hap-view-plugin/src/service.mjs');
  const plugin = serviceToolkit('https://auth.example.test', {
    fetch(input, options) {
      assert.equal(new URL(input).origin, 'https://auth.example.test');
      assert.equal(options.credentials, 'omit');
      return realFetch(url + new URL(input).pathname, {
        ...options, headers: { ...options.headers, Origin: origin }
      });
    }
  });
  assert.equal((await plugin.request('/api/auth/session', 'GET')).loggedIn, false);
  const { token: admin } = await plugin.request('/api/auth/login', 'POST', { account: 'Admin', password: 'Initial123' });
  assert.equal((await plugin.request('/api/auth/session', 'GET')).isAdmin, true);
  await request('/api/auth/admin/accounts', 200, { account: 'Member', password: 'Initial123' }, admin);
  const { token: member } = await login('Member', 'Initial123');
  const accounts = await request('/api/auth/admin/accounts', 200, undefined, admin);
  const target = accounts.accounts.find(({ account }) => account === 'Member');
  assert.ok(target.rowId);
  await request('/api/auth/admin/policy', 200, {
    minLength: 12, maxLength: 64, requireLetter: true, requireDigit: true, requireSymbol: false
  }, admin);
  await request('/api/auth/admin/reset-password', 400, { rowId: target.rowId, newPassword: 'TooShort123' }, admin);
  await request('/api/auth/admin/reset-password', 403, { rowId: target.rowId, newPassword: 'Temporary123' }, member);
  await request('/api/auth/admin/reset-password', 200, { rowId: target.rowId, newPassword: 'Temporary123' }, admin);
  assert.equal((await session(member)).loggedIn, false);
  await request('/api/site/modules', 401, undefined, member);
  const { token: temporary } = await plugin.request('/api/auth/login', 'POST', { account: 'Member', password: 'Temporary123' });
  assert.equal((await session(temporary)).mustChangePassword, true);
  await request('/api/auth/password', 400, { oldPassword: 'Temporary123', newPassword: 'Temporary123', confirmPassword: 'Temporary123' }, temporary);
  await plugin.request('/api/auth/password', 'POST', {
    oldPassword: 'Temporary123', newPassword: 'UpdatedPass123', confirmPassword: 'UpdatedPass123'
  });
  assert.equal((await plugin.request('/api/auth/session', 'GET')).loggedIn, false);
  assert.equal((await session(temporary)).loggedIn, false);
  const { token: updated } = await login('Member', 'UpdatedPass123');

  const verifier = 'f'.repeat(64);
  const challenge = createHash('sha256').update(verifier).digest('hex');
  const begin = (action, token) => request('/api/auth/sso/start', 200, { action, challenge }, token);
  const complete = (state, status, token) => request('/api/auth/sso/complete', status, { state, code: 'test-code', verifier }, token);
  await complete((await begin('login')).state, 403);
  await complete((await begin('bind', updated)).state, 200, updated);
  assert.match(rows.get(target.rowId)[binding], /^hap:/);
  const { token: hapSession } = await complete((await begin('login')).state, 200);
  assert.equal((await session(hapSession)).isAdmin, false);
  await request('/api/auth/admin/accounts', 403, undefined, hapSession);
  await request('/api/auth/logout', 200, {}, hapSession);
  assert.equal((await session(hapSession)).loggedIn, false);
});
