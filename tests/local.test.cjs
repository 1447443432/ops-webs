'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtemp, unlink, rmdir } = require('node:fs/promises');
const { request: httpRequest } = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { createLocalServer } = require('../dev-server.cjs');
const { decodeBase64ToText, decodeMountValue, encodeUtf8Base64, formatJsonContent, formatMountEntry, parseEnvInput } = require('../frontend/tools-core.js');
const { inspect: inspectConfig } = require('../frontend/config-text.js');

test('validates Base64 endings before trying to read UTF-8 config text', () => {
  const decode = (value) => decodeMountValue(parseEnvInput(value).value);
  assert.equal(decode('111').code, 'err.b64InvalidFormat');
  assert.equal(decode('11122').code, 'err.b64InvalidLength');
  assert.equal(decode('110').code, 'err.b64NotUtf8');
  assert.equal(decode('Z!').code, 'err.b64InvalidChars');
  for (const value of ['111=', 'Zh', 'Zg=', 'Z=g=', 'Zg===', '+_8=']) {
    assert.equal(decodeBase64ToText(value).code, 'err.b64InvalidFormat', value);
  }
  assert.equal(decode('Zg==').body, 'f');
  assert.equal(decode('Zg').body, 'f');
  assert.equal(decode('Zm\t9v\n').body, 'foo');
  assert.equal(decode('8J-YgA').body, '😀');

  const path = '/app/config.json';
  const text = '{"名称":"配置"}';
  const entry = formatMountEntry('ENV_SERVICE_CONFIG_APP', path, text);
  assert.deepEqual(decode(entry), { ok: true, path, body: text, combined: true });
  assert.equal(decodeMountValue('110:111').code, 'err.b64CombinedInvalid');
  assert.equal(decodeMountValue(encodeUtf8Base64(path) + ':/w==').code, 'err.b64NotUtf8');
});

test('formats JSON config without changing its values', () => {
  const text = String.raw`"\u0061  {,[]} \" \\"`;
  const source = '{"2":9223372036854775807,"1":[' + text + ',{ },[ ],-0,1e+309]}';
  const formatted = [
    '{',
    '  "2": 9223372036854775807,',
    '  "1": [',
    '    ' + text + ',',
    '    {},',
    '    [],',
    '    -0,',
    '    1e+309',
    '  ]',
    '}'
  ].join('\n');
  assert.equal(formatJsonContent(source), formatted);
  assert.equal(formatJsonContent(formatted), formatted);
  assert.equal(formatJsonContent(' [ { "ok":true } ] '), '[\n  {\n    "ok": true\n  }\n]');
  assert.equal(formatJsonContent('server:\r\n  port: 8080\r\n'), 'server:\r\n  port: 8080\r\n');
  assert.equal(formatJsonContent('{ "draft":'), '{ "draft":');
});

test('recognizes pasted configuration and reports syntax errors without a file path', () => {
  assert.deepEqual(inspectConfig('{"enabled":true}'), { format: 'JSON', ok: true });
  assert.deepEqual(inspectConfig('enabled: true\n'), { format: 'YAML', ok: true });
  assert.deepEqual(inspectConfig('{enabled: true}'), { format: 'YAML', ok: true });
  assert.equal(inspectConfig('{"enabled":true,}', true).code, 'invalid');
  const missingValue = inspectConfig('{\n  "service": }');
  assert.equal(missingValue.format, 'JSON');
  assert.equal(missingValue.code, 'invalid');
  assert.equal(missingValue.line, 2);

  const yamlError = inspectConfig('service:\n  ports: [80, 443\n', true);
  assert.equal(yamlError.format, 'YAML');
  assert.equal(yamlError.code, 'invalid');
  assert.equal(yamlError.line, 3);
  assert.equal(yamlError.text, undefined);
  assert.equal(inspectConfig('service: *missing\n').code, 'invalid');
  assert.equal(inspectConfig('name: one\nname: two\n').code, 'invalid');
  assert.equal(inspectConfig('<settings>demo</settings>').code, 'unsupported');
  assert.equal(inspectConfig('  \n').code, 'empty');
});

test('formats pasted configuration without changing numbers, comments or YAML references', () => {
  assert.equal(inspectConfig('{"id":9223372036854775807}', true).text,
    '{\n  "id": 9223372036854775807\n}');
  const yaml = '# Demo settings\ndefaults: &default\n    id: 9223372036854775807\n' +
    '    threshold: 0.1234567890123456789\nservice: *default\n---\nmode: "yes"\n';
  const expected = yaml.replace(/^ {4}/gm, '  ');
  assert.equal(inspectConfig(yaml, true).text, expected);
  assert.equal(inspectConfig(expected, true).text, expected);
});

test('reports several syntax error locations in JSON and YAML without formatting invalid input', () => {
  const json = '{\n  "a": {\n    "delay"22: 300\n  },\n  "b": {\n    "on"33: true\n  },\n  "c": {\n    "label"44: "sample"\n  }\n}';
  const jsonResult = inspectConfig(json, true);
  assert.equal(jsonResult.code, 'invalid');
  assert.equal(jsonResult.text, undefined);
  assert.deepEqual(jsonResult.issues, [
    { line: 3, column: 12 }, { line: 6, column: 9 }, { line: 9, column: 12 }
  ]);

  const sameLine = inspectConfig('{\n  "a"11: 1, "b"22: 2,\n}');
  assert.deepEqual(sameLine.issues, [
    { line: 2, column: 6 }, { line: 2, column: 16 }, { line: 3, column: 1 }
  ]);

  const yaml = 'service:\n  name: first\n  name: second\n  missing: *one\n---\nlist:\n  value: *two\n  kind: A\n  kind: B\n';
  const yamlResult = inspectConfig(yaml, true);
  assert.equal(yamlResult.code, 'invalid');
  assert.equal(yamlResult.text, undefined);
  assert.deepEqual(yamlResult.issues, [
    { line: 3, column: 3 }, { line: 4, column: 12 }, { line: 7, column: 10 }, { line: 9, column: 3 }
  ]);
});

test('keeps a JSON object with a missing opening brace in the JSON validator', () => {
  const fragment = '\r\n  "profile": "sample",\r\n  "options": {\r\n    "ready"33: false,\r\n    "rate"22: 300\r\n  }\r\n}\r\n';
  const result = inspectConfig(fragment, true);
  assert.equal(result.format, 'JSON');
  assert.equal(result.code, 'invalid');
  assert.equal(result.text, undefined);
  assert.deepEqual(result.issues, [
    { line: 1, column: 1, token: '{', reason: 'missingOpening', related: { line: 7, column: 1, token: '}' } },
    { line: 4, column: 12 }, { line: 5, column: 11 }
  ]);

  const yaml = '"profile": "sample"\n"options": {"ready": false}\n';
  assert.deepEqual(inspectConfig(yaml), { format: 'YAML', ok: true });
  assert.deepEqual(inspectConfig('"label": true }\n'), { format: 'YAML', ok: true });
});

test('locates unmatched JSON brackets and reports parentheses outside strings', () => {
  const missingEnd = inspectConfig('{\n  "items": [1]\n');
  assert.deepEqual(missingEnd.issues, [
    { line: 1, column: 1, token: '{', reason: 'unclosedBracket', expected: '}' }
  ]);
  const missingArrayEnd = inspectConfig('{\n  "items": [1\n}');
  assert.deepEqual(missingArrayEnd.issues, [
    { line: 2, column: 12, token: '[', reason: 'unclosedBefore', expected: ']', related: { line: 3, column: 1, token: '}' } }
  ]);
  const wrongEnd = inspectConfig('{\n  "items": 1\n]\n');
  assert.deepEqual(wrongEnd.issues, [
    { line: 3, column: 1, token: ']', reason: 'wrongClosing', expected: '}', related: { line: 1, column: 1, token: '{' } }
  ]);
  assert.deepEqual(inspectConfig('{})').issues, [
    { line: 1, column: 3, token: ')', reason: 'unmatchedClosing', expected: '(' }
  ]);
  assert.deepEqual(inspectConfig('{"count": (1)}').issues, [
    { line: 1, column: 11, token: '(', reason: 'jsonParentheses', related: { line: 1, column: 13, token: ')' } }
  ]);
  assert.equal(inspectConfig('{"count": (1}').issues[0].expected, ')');
  assert.equal(inspectConfig('{"label":"([)] { \\"quote"}').ok, true);
  assert.equal(inspectConfig('command: echo (demo)\n').ok, true);
});

test('finds foldable multiline JSON pairs despite unrelated syntax errors', () => {
  const { jsonFolds } = require('../frontend/config-text.js');
  const value = '{\r\n  "items": [\r\n    "] ( {",\r\n    {"value"22: 1}\r\n  ]\r\n';
  const ranges = jsonFolds(value);
  assert.equal(ranges.length, 1);
  const [range] = ranges;
  assert.equal(range.line, 2);
  assert.equal(value.slice(range.from, range.to), '\r\n    "] ( {",\r\n    {"value"22: 1}');
  assert.equal(value.slice(range.to), '\r\n  ]\r\n');
  assert.deepEqual(jsonFolds('{\n}'), []);
});

test('local SQLite site handles the account and module lifecycle', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'ops-toolkit-test-'));
  const file = join(dir, 'rows.sqlite');
  let server;
  let origin;
  async function start() {
    server = createLocalServer(file);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
  }
  async function stop() {
    if (!server?.listening) return;
    const closed = once(server, 'close');
    server.close();
    await closed;
  }
  t.after(async () => {
    await stop();
    await unlink(file);
    await rmdir(dir);
  });

  async function request(path, status, { payload, cookie } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(origin + path, {
      method: payload === undefined ? 'GET' : 'POST', headers, body: JSON.stringify(payload)
    });
    const json = await response.json();
    assert.equal(response.status, status, path + ' ' + (json.code || ''));
    return { json, setCookie: response.headers.get('set-cookie') };
  }
  function cookieOf(response) {
    assert.match(response.setCookie, /HttpOnly; Secure; SameSite=Lax/);
    return response.setCookie.split(';')[0];
  }

  await start();
  const homepage = await fetch(origin + '/');
  assert.equal(homepage.status, 200);
  assert.match(await homepage.text(), /tools-core\.js\?v=\d+/);
  const toolPage = await fetch(origin + '/tools/decode?lang=ja');
  assert.equal(toolPage.status, 200);
  assert.match(await toolPage.text(), /<html data-routing="path"/);
  assert.equal((await fetch(origin + '/tools/missing.js')).status, 404);
  assert.equal((await fetch(origin + '/__assets/compute-access.json')).status, 200);
  assert.equal((await fetch(origin + '/.local/ops-toolkit.sqlite')).status, 404);
  assert.equal((await request('/api/auth/session', 200)).json.initAvailable, true);
  assert.equal((await request('/api/auth/policy', 200)).json.isDefault, true);
  await request('/api/site/modules', 401);
  await request('/api/auth/admin/init', 400, { payload: { account: 'LocalAdmin', password: 'weak' } });
  assert.equal((await request('/api/auth/session', 200)).json.initAvailable, true);
  const init = await request('/api/auth/admin/init', 200, { payload: { account: 'LocalAdmin', password: 'LocalAdmin123' } });
  const initialSession = cookieOf(init);
  assert.doesNotMatch(init.setCookie, /Max-Age/);
  assert.equal((await request('/api/auth/session', 200, { cookie: initialSession })).json.isAdmin, true);
  const { json: initialized } = await request('/api/site/modules', 200, { cookie: initialSession });
  assert.equal(initialized.supportsModuleIcons, true);
  assert.deepEqual(initialized.modules.map((module) => module.key), [
    'base64-encode', 'base64-decode', 'password-generator', 'prometheus-config'
  ]);
  await request('/api/auth/admin/init', 409, { payload: { account: 'SecondAdmin', password: 'SecondAdmin123' } });

  const login = await request('/api/auth/login', 200, {
    payload: { account: 'localadmin', password: 'LocalAdmin123', remember: true }
  });
  assert.match(login.setCookie, /Max-Age=604800/);
  const admin = cookieOf(login);
  assert.equal((await request('/api/auth/session', 200, { cookie: admin })).json.isAdmin, true);
  await request('/api/site/modules/init', 409, { cookie: admin, payload: {} });
  await request('/api/site/modules/update', 200, { cookie: admin, payload: { rowId: initialized.modules[0].rowId, name: 'Local encoder' } });
  await request('/api/auth/admin/accounts', 200, { cookie: admin, payload: { account: 'Reader', password: 'Reader123' } });
  await request('/api/auth/admin/accounts', 200, { cookie: admin, payload: { account: 'PeerAdmin', password: 'PeerAdmin123', isAdmin: true } });
  const peer = cookieOf(await request('/api/auth/login', 200, { payload: { account: 'PeerAdmin', password: 'PeerAdmin123' } }));
  const { json: listing } = await request('/api/auth/admin/accounts', 200, { cookie: admin });
  const account = listing.accounts.find((item) => item.account === 'Reader');
  assert.deepEqual(Object.keys(account).sort(), ['account', 'enabled', 'isAdmin', 'isProtected', 'mustChangePassword', 'rowId']);
  const administrator = listing.accounts.find((item) => item.account === 'LocalAdmin');
  const peerAdmin = listing.accounts.find((item) => item.account === 'PeerAdmin');
  assert.equal(administrator.isProtected, true);
  assert.equal(peerAdmin.isProtected, false);
  for (const cookie of [admin, peer]) {
    for (const update of [{ enabled: false }, { isAdmin: false }]) {
      const { json } = await request('/api/auth/admin/accounts/update', 409, { cookie, payload: { rowId: administrator.rowId, ...update } });
      assert.equal(json.code, 'initial_admin_protected');
    }
  }
  const reader = cookieOf(await request('/api/auth/login', 200, { payload: { account: 'Reader', password: 'Reader123' } }));
  const hiddenBuiltin = initialized.modules[3];
  const visibilityPath = '/api/site/modules/update';
  const legacyStore = new DatabaseSync(file);
  try {
    legacyStore.prepare("UPDATE records SET body = json_set(body, '$.6b07dd5b9c1bf5966b8055b9', json('true')) WHERE row_id = ?")
      .run(hiddenBuiltin.rowId);
  } finally {
    legacyStore.close();
  }
  await request(visibilityPath, 403, { cookie: reader, payload: { rowId: hiddenBuiltin.rowId, visible: false } });
  const { json: hiddenModule } = await request(visibilityPath, 200, { cookie: admin, payload: { rowId: hiddenBuiltin.rowId, visible: false } });
  assert.equal(hiddenModule.module.visible, false);
  const { json: adminModules } = await request('/api/site/modules', 200, { cookie: admin });
  assert.equal(adminModules.modules.find(({ rowId }) => rowId === hiddenBuiltin.rowId).visible, false);
  const { json: readerModules } = await request('/api/site/modules', 200, { cookie: reader });
  assert.equal(readerModules.modules.some(({ rowId }) => rowId === hiddenBuiltin.rowId), false);
  const { json: publicModules } = await request('/api/site/modules/public', 200);
  assert.deepEqual(publicModules, { keys: ['base64-encode', 'base64-decode', 'password-generator'] });
  await request(visibilityPath, 200, { cookie: admin, payload: { rowId: hiddenBuiltin.rowId, visible: true } });
  await request('/api/auth/admin/accounts', 403, { cookie: reader });
  await request('/api/site/modules/init', 403, { cookie: reader, payload: {} });
  await request('/api/auth/admin/accounts/update', 200, { cookie: admin, payload: { rowId: account.rowId, enabled: false } });
  const disabledWrongPassword = await request('/api/auth/login', 401, { payload: { account: 'Reader', password: 'Incorrect123' } });
  const disabledCorrectPassword = await request('/api/auth/login', 403, { payload: { account: 'Reader', password: 'Reader123' } });
  assert.equal(disabledWrongPassword.json.code, 'invalid_credentials');
  assert.equal(disabledCorrectPassword.json.code, 'account_disabled');
  assert.equal(disabledCorrectPassword.setCookie, null);
  await request('/api/auth/admin/accounts/update', 200, { cookie: admin, payload: { rowId: account.rowId, enabled: true } });
  await request('/api/auth/admin/policy', 200, { cookie: admin, payload: {
    minLength: 10, maxLength: 64, requireLetter: true, requireDigit: true, requireSymbol: false
  } });
  await request('/api/auth/admin/reset-password', 200, { cookie: admin, payload: { rowId: account.rowId, newPassword: 'Temporary123' } });
  await request('/api/site/modules', 401, { cookie: reader });
  const reset = cookieOf(await request('/api/auth/login', 200, { payload: { account: 'Reader', password: 'Temporary123' } }));
  assert.equal((await request('/api/auth/session', 200, { cookie: reset })).json.mustChangePassword, true);
  const changed = await request('/api/auth/password', 200, {
    cookie: reset, payload: { oldPassword: 'Temporary123', newPassword: 'NewReader123', confirmPassword: 'NewReader123' }
  });
  assert.match(changed.setCookie, /Max-Age=0/);
  assert.equal((await request('/api/auth/session', 200, { cookie: reset })).json.loggedIn, false);
  for (let attempt = 0; attempt < 5; attempt++) {
    await request('/api/auth/login', 401, { payload: { account: 'Missing', password: 'incorrect' } });
  }
  await request('/api/auth/login', 429, { payload: { account: 'missing', password: 'incorrect' } });
  await stop();
  await start();
  assert.equal((await request('/api/auth/policy', 200)).json.minLength, 10);
  const fresh = cookieOf(await request('/api/auth/login', 200, { payload: { account: 'Reader', password: 'NewReader123' } }));
  const { json: persisted } = await request('/api/site/modules', 200, { cookie: fresh });
  assert.equal(persisted.modules.length, 4);
  assert.equal(persisted.modules[0].name, 'Local encoder');

  await stop();
  const oldDatabase = new DatabaseSync(file);
  const remove = oldDatabase.prepare('DELETE FROM records WHERE row_id = ?');
  for (const module of persisted.modules) remove.run(module.rowId);
  oldDatabase.close();
  await start();
  const { json: repaired } = await request('/api/site/modules', 200, { cookie: initialSession });
  assert.deepEqual(repaired.modules.map(({ key }) => key), initialized.modules.map(({ key }) => key));

  await request('/api/site/modules/update', 200, { cookie: initialSession, payload: { rowId: repaired.modules[0].rowId, name: 'Keep this module' } });
  const { json: beforeRecovery } = await request('/api/site/modules', 200, { cookie: initialSession });
  const edited = new DatabaseSync(file);
  edited.prepare('DELETE FROM records WHERE row_id = ?').run(administrator.rowId);
  edited.close();
  const pending = await request('/api/auth/session', 200, { cookie: peer });
  assert.equal(pending.json.initAvailable, true);
  assert.equal(pending.json.loggedIn, false);
  assert.equal((await request('/api/site/modules', 409, { cookie: peer })).json.code, 'setup_required');
  await request('/api/auth/login', 409, { payload: { account: 'PeerAdmin', password: 'PeerAdmin123' } });
  await stop();
  await start();
  assert.equal((await request('/api/auth/session', 200)).json.initAvailable, true);
  await request('/api/auth/admin/init', 409, { payload: { account: 'PeerAdmin', password: 'PeerAdmin123' } });
  const recovered = cookieOf(await request('/api/auth/admin/init', 200, {
    cookie: peer, payload: { account: 'RecoveryAdmin', password: 'RecoveryAdmin123' }
  }));
  assert.equal((await request('/api/auth/session', 200, { cookie: peer })).json.loggedIn, false);
  const peerReentry = cookieOf(await request('/api/auth/login', 200, { payload: { account: 'PeerAdmin', password: 'PeerAdmin123' } }));
  const { json: after } = await request('/api/auth/admin/accounts', 200, { cookie: peerReentry });
  assert.deepEqual(after.accounts.find(({ rowId }) => rowId === peerAdmin.rowId), peerAdmin);
  assert.deepEqual(after.accounts.filter(({ isProtected }) => isProtected).map(({ account }) => account), ['RecoveryAdmin']);
  const { json: modulesAfter } = await request('/api/site/modules', 200, { cookie: recovered });
  assert.deepEqual(modulesAfter.modules, beforeRecovery.modules);

  await stop();
  const legacy = new DatabaseSync(file);
  legacy.exec('DROP TABLE site_setup');
  legacy.close();
  await start();
  const legacyPeer = cookieOf(await request('/api/auth/login', 200, { payload: { account: 'PeerAdmin', password: 'PeerAdmin123' } }));
  const { json: migrated } = await request('/api/auth/admin/accounts', 200, { cookie: legacyPeer });
  assert.deepEqual(migrated.accounts.filter(({ isProtected }) => isProtected).map(({ rowId }) => rowId), [peerAdmin.rowId]);
  for (const openMode of ['iframe', 'newWindow', 'external']) {
    const { json } = await request('/api/site/modules/create', 400, {
      cookie: legacyPeer, payload: { name: 'Missing URL', openMode }
    });
    assert.equal(json.field, 'externalUrl');
  }
  const { json: manual } = await request('/api/site/modules/create', 200, {
    cookie: legacyPeer, payload: { name: 'Manual order', openMode: 'newWindow', externalUrl: 'https://example.com/manual', sortOrder: 20, visible: false }
  });
  assert.equal(manual.module.sortOrder, 20);
  const { json: auto } = await request('/api/site/modules/create', 200, {
    cookie: legacyPeer, payload: { name: 'Automatic order', openMode: 'newWindow', externalUrl: 'https://example.com/auto', icon: 'server' }
  });
  assert.equal(auto.module.sortOrder, 21);
  assert.equal(auto.module.icon, 'server');
  const { json: rejectedUrl } = await request('/api/site/modules/update', 400, {
    cookie: legacyPeer, payload: { rowId: auto.module.rowId, externalUrl: '' }
  });
  assert.equal(rejectedUrl.field, 'externalUrl');
  const { json: rejectedIcon } = await request('/api/site/modules/update', 400, {
    cookie: legacyPeer, payload: { rowId: auto.module.rowId, icon: '<svg></svg>' }
  });
  assert.equal(rejectedIcon.field, 'icon');
  const { json: updatedIcon } = await request('/api/site/modules/update', 200, {
    cookie: legacyPeer, payload: { rowId: auto.module.rowId, icon: 'database' }
  });
  assert.equal(updatedIcon.module.icon, 'database');
  const pngIcon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvWQAAAAASUVORK5CYII=';
  const fakePng = 'data:image/png;base64,' + Buffer.from('<svg></svg>').toString('base64');
  await request('/api/site/modules/update', 400, {
    cookie: legacyPeer, payload: { rowId: auto.module.rowId, icon: fakePng }
  });
  const { json: customIcon } = await request('/api/site/modules/update', 200, {
    cookie: legacyPeer, payload: { rowId: auto.module.rowId, icon: pngIcon }
  });
  assert.equal(customIcon.module.icon, pngIcon);
  await stop();
  await start();
  const { json: savedIcons } = await request('/api/site/modules', 200, { cookie: legacyPeer });
  assert.equal(savedIcons.modules.find(({ rowId }) => rowId === auto.module.rowId).icon, pngIcon);
  const { json: resetIcon } = await request('/api/site/modules/update', 200, {
    cookie: legacyPeer, payload: { rowId: auto.module.rowId, icon: '' }
  });
  assert.equal(resetIcon.module.icon, undefined);
});

test('a configured subpath scopes pages, APIs and session cookies', async (t) => {
  const server = createLocalServer(':memory:', {
    basePath: '/internal/ops/',
    publicOrigin: 'https://tools.example.com'
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const prefix = '/internal/ops';

  const redirect = await fetch(origin + prefix + '?lang=ja', { redirect: 'manual' });
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('location'), prefix + '/?lang=ja');
  const page = await fetch(origin + prefix + '/tools/decode?lang=ja');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<base href="\/internal\/ops\/">/);
  assert.equal((await fetch(origin + prefix + '/styles.css')).status, 200);
  assert.equal((await fetch(origin + '/styles.css')).status, 404);
  assert.equal((await fetch(origin + '/api/auth/session')).status, 404);

  const initUrl = origin + prefix + '/api/auth/admin/init';
  const credentials = { account: 'PathAdmin', password: 'PathAdmin123' };
  const post = (url, payload, requestOrigin = origin) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: requestOrigin },
    body: JSON.stringify(payload)
  });
  assert.equal((await post(initUrl, credentials, 'https://other.example')).status, 403);
  const init = await post(initUrl, credentials);
  assert.equal(init.status, 200);
  const setCookie = init.headers.get('set-cookie');
  assert.match(setCookie, /Path=\/internal\/ops\/; HttpOnly; Secure; SameSite=Lax/);
  const modules = await fetch(origin + prefix + '/api/site/modules', {
    headers: { Cookie: setCookie.split(';')[0] }
  });
  assert.equal(modules.status, 200);
  assert.equal((await modules.json()).modules.length, 4);
  const logout = await post(origin + prefix + '/api/auth/logout', {});
  assert.match(logout.headers.get('set-cookie'), /Path=\/internal\/ops\/.*Max-Age=0/);

  const viaProxy = (host, originHeader) => new Promise((resolve, reject) => {
    const req = httpRequest(origin + prefix + '/api/auth/logout', {
      method: 'POST',
      headers: { Host: host, Origin: originHeader, 'Content-Type': 'application/json' }
    }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end('{}');
  });
  assert.equal(await viaProxy('tools.example.com', 'https://tools.example.com'), 200);
  assert.equal(await viaProxy('tools.example.com', 'http://tools.example.com'), 403);
  assert.equal(await viaProxy('other.example.com', 'https://other.example.com'), 403);
});
