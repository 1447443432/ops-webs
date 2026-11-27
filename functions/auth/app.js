'use strict';

// 本地复刻的账号服务，接口与已归档前端一致。
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);
const pbkdf2 = promisify(crypto.pbkdf2);
const MOUNT = '/api/auth';
const COOKIE = 'mgt_session';
const DAY = 86400000;
const LOCK_MS = 300000;
const TABLE = 'module-config';
const F = {
  name: '6b07dd5b9c1bf5966b8055b0', visible: '6b07dd5b9c1bf5966b8055b3',
  mode: '6b07dd5b9c1bf5966b8055b5', type: '6b07ef5b9a405a48c08962dc',
  account: '6b07ef5b9a405a48c08962dd', hash: '6b07ef5b9a405a48c08962de',
  salt: '6b07ef5b9a405a48c08962df', enabled: '6b07ef5b9a405a48c08962e0',
  admin: '6b07ef5b9a405a48c08962e1', mustChange: '6b07ef5b9a405a48c08962e2',
  value: '6b07ef5b9a405a48c08962e3'
};
const TYPES = { account: ['1a00b558-45db-4b12-a9b2-f2cf8ae7b901', '站点账号'], config: ['13a5d7b6-09c0-4894-9684-cbff8f4e8eb7', '系统配置'] };
const DEFAULT_POLICY = { minLength: 8, maxLength: 64, requireLetter: true, requireDigit: true, requireSymbol: false };
const POLICY = 'password-policy';
const SESSION_KEY = 'session-signing-key';
const PLACEHOLDERS = {
  [F.visible]: '67e9c2bf-4398-4f77-a68b-600734051e22',
  [F.mode]: '9d4d4565-b49c-4841-886a-3ba73bc8e356'
};
const failures = new Map();
let injectedHap;
let pendingWrite = Promise.resolve();

function store() {
  return injectedHap || require('./mingo_hap_read.cjs');
}

function fail(status, code, message, field) {
  throw Object.assign(new Error(message), { status, code, field });
}

function invalid(field, message = '参数不正确') {
  fail(400, 'invalid_parameter', message, field);
}

function send(res, status, data, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', ...headers
  });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
    fail(415, 'unsupported_media_type', '请求体必须是 JSON');
  }
  if (['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) {
    fail(403, 'forbidden', '请求来源不被允许');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 8192) {
      req.resume();
      fail(413, 'payload_too_large', '请求内容过大');
    }
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks)); }
  catch (_) { fail(400, 'invalid_json', '请求体不是合法 JSON'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('body');
  return body;
}

function isType(row, type) {
  return [row[F.type]].flat().some((item) =>
    [item, item?.key, item?.value, item?.label].some((value) => TYPES[type].includes(value)));
}

function checked(value) {
  return [true, 1, '1', 'true', 'yes', '是'].includes(typeof value === 'string' ? value.trim().toLowerCase() : value);
}

function normalize(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

async function readRows() {
  const result = [];
  try {
    for (let pageIndex = 1; pageIndex <= 21; pageIndex++) {
      const { rows, recordIds } = await store().queryRows(TABLE, { pageIndex, pageSize: 200 });
      if (!Array.isArray(rows) || !Array.isArray(recordIds) || rows.length !== recordIds.length ||
          result.length + rows.length > 4000) throw new Error('invalid_page');
      result.push(...rows.map((row, i) => ({ row, rowId: String(recordIds[i]) })));
      if (rows.length < 200) return result;
    }
  } catch (_) {
    fail(502, 'hap_unavailable', '数据服务暂不可用，请稍后重试');
  }
  fail(502, 'hap_unavailable', '数据服务返回记录过多');
}

async function writeRow(rowId, values) {
  try {
    return rowId ? await store().updateRow(TABLE, rowId, values) : await store().createRow(TABLE, values);
  } catch (error) {
    if (error.code === 'hap_write_result_unknown') fail(502, 'write_result_unknown', '操作结果未知，请刷新核对，不要重复提交');
    if (['hap_write_business_failed', 'hap_write_not_authorized'].includes(error.code)) fail(409, 'write_rejected', '写入未被接受');
    fail(502, 'hap_unavailable', '数据服务暂不可用，请稍后重试');
  }
}

function serializeWrite(action) {
  // 单进程串行保护首管理员、末管理员和配置写入。
  const operation = pendingWrite.then(action);
  pendingWrite = operation.catch(() => {});
  return operation;
}

function accounts(rows) {
  return rows.filter(({ row }) => isType(row, 'account') && normalize(row[F.account]));
}

function accountDto({ rowId, row }, initialId) {
  return {
    rowId, account: row[F.account], enabled: checked(row[F.enabled]),
    isAdmin: checked(row[F.admin]), mustChangePassword: checked(row[F.mustChange]),
    isProtected: rowId === initialId
  };
}

function enabledAdmins(entries) {
  return entries.filter(({ row }) => checked(row[F.enabled]) && checked(row[F.admin]));
}

function setupRequired(rows, initialId) {
  const admins = enabledAdmins(accounts(rows));
  return initialId === undefined ? admins.length === 0 : !admins.some(({ rowId }) => rowId === initialId);
}

function initialAdminId() {
  return store().initialAdministratorId?.();
}

function config(rows, name) {
  return rows.find(({ row }) => isType(row, 'config') && row[F.name] === name);
}

function validPolicy(value) {
  return value && Number.isInteger(value.minLength) && Number.isInteger(value.maxLength) &&
    value.minLength >= 8 && value.maxLength <= 64 && value.minLength <= value.maxLength &&
    ['requireLetter', 'requireDigit', 'requireSymbol'].every((field) => typeof value[field] === 'boolean');
}

function policyValues(value) {
  return Object.fromEntries(Object.keys(DEFAULT_POLICY).map((field) => [field, value[field]]));
}

function policy(rows) {
  try {
    const value = JSON.parse(config(rows, POLICY)?.row[F.value]);
    if (validPolicy(value)) return { ...policyValues(value), isDefault: false };
  } catch (_) { /* 使用默认策略。 */ }
  return { ...DEFAULT_POLICY, isDefault: true };
}

function validatePassword(value, rules, field) {
  if (typeof value !== 'string' || value.length < rules.minLength || value.length > rules.maxLength ||
      (rules.requireLetter && !/[A-Za-z]/.test(value)) ||
      (rules.requireDigit && !/[0-9]/.test(value)) ||
      (rules.requireSymbol && !/[^A-Za-z0-9]/.test(value))) {
    invalid(field, '密码不符合当前密码策略');
  }
}

function equal(a, b) {
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function passwordFields(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, 64);
  return { [F.salt]: salt, [F.hash]: 'scrypt:' + hash.toString('hex') };
}

async function checkPassword(password, row = {}) {
  const stored = typeof row[F.hash] === 'string' ? row[F.hash] : '';
  const salt = typeof row[F.salt] === 'string' ? row[F.salt] : '00000000000000000000000000000000';
  const legacy = /^pbkdf2:(\d+):([a-f0-9]{64}|[a-f0-9]{128})$/i.exec(stored);
  if (legacy && Number(legacy[1]) >= 1 && Number(legacy[1]) <= 1000000) {
    const expected = Buffer.from(legacy[2], 'hex');
    return equal(await pbkdf2(password, salt, Number(legacy[1]), expected.length, 'sha256'), expected);
  }
  const expected = /^(?:scrypt:)?([a-f0-9]{128})$/i.exec(stored);
  const actual = await scrypt(password, salt, 64);
  return Boolean(expected && equal(actual, Buffer.from(expected[1], 'hex')));
}

function signature(value, key) {
  return crypto.createHmac('sha256', key).update(value).digest('base64url');
}

function keyFrom(rows) {
  const env = [process.env.SESSION_SIGNING_KEY, process.env.MINGO_SESSION_SECRET].find((value) => value?.length >= 32);
  return env || rows.filter(({ row }) => isType(row, 'config') && row[F.name] === SESSION_KEY)
    .sort((left, right) => left.rowId < right.rowId ? -1 : left.rowId > right.rowId ? 1 : 0)
    .map(({ row }) => row[F.value]).find((value) => typeof value === 'string' && value.length >= 32);
}

function accountStamp(entry, key) {
  return signature(JSON.stringify([entry.rowId, entry.row[F.hash], entry.row[F.salt]]), key);
}

function tokenOf(entry, key, remember, initialId) {
  const payload = { a: entry.row[F.account], e: Date.now() + (remember ? 7 : 1) * DAY, v: accountStamp(entry, key), b: initialId };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return encoded + '.' + signature(encoded, key);
}

function currentAccount(req, rows) {
  const initialId = initialAdminId();
  const cookie = (req.headers.cookie || '').split(';').map((item) => item.trim()).find((item) => item.startsWith(COOKIE + '='));
  const key = cookie && keyFrom(rows);
  if (!key) return null;
  const [encoded, mac, extra] = cookie.slice(COOKIE.length + 1).split('.');
  if (!encoded || !mac || extra !== undefined || !equal(Buffer.from(mac), Buffer.from(signature(encoded, key)))) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(encoded, 'base64url')); } catch (_) { return null; }
  if (typeof payload?.a !== 'string' || !Number.isFinite(payload.e) || payload.e <= Date.now() ||
      payload.b !== initialId || (initialId !== undefined && setupRequired(rows, initialId))) return null;
  return accounts(rows).find((entry) => normalize(entry.row[F.account]) === normalize(payload.a) &&
    checked(entry.row[F.enabled]) && payload.v === accountStamp(entry, key)) || null;
}

function requireAccount(req, rows, administrator = false) {
  checkActiveSite(rows);
  const entry = currentAccount(req, rows);
  if (!entry) fail(401, 'site_login_required', '请先登录');
  if (administrator && !checked(entry.row[F.admin])) fail(403, 'forbidden', '需要管理员权限');
  if (administrator && checked(entry.row[F.mustChange])) fail(403, 'password_change_required', '请先修改密码');
  return entry;
}

function checkActiveSite(rows, initialId = initialAdminId()) {
  if (initialId && setupRequired(rows, initialId)) fail(409, 'setup_required', '请重新初始化站点管理员');
}

function cookieHeader(req, value, age) {
  return { 'Set-Cookie': COOKIE + '=' + value + '; Path=' + (req.opsBasePath || '') + '/; HttpOnly; Secure; SameSite=Lax' +
    (age === undefined ? '' : '; Max-Age=' + age) };
}

function configFields(name, value) {
  return { ...PLACEHOLDERS, [F.name]: name, [F.type]: TYPES.config[0], [F.value]: value };
}

function validateAccount(body, rows) {
  const name = typeof body.account === 'string' ? body.account.trim() : '';
  if (!name || name.length > 64 || /[\u0000-\u001f\u007f]/.test(name)) invalid('account', '账号须为 1 至 64 个字符');
  if (body.confirmPassword !== undefined && body.password !== body.confirmPassword) invalid('confirmPassword', '两次输入的密码不一致');
  if (accounts(rows).some(({ row }) => normalize(row[F.account]) === normalize(name))) fail(409, 'account_exists', '账号已存在');
  validatePassword(body.password, policy(rows), 'password');
  return name;
}

async function newAccountRow(body, rows, administrator) {
  const name = validateAccount(body, rows);
  return {
    ...PLACEHOLDERS, ...await passwordFields(body.password),
    [F.name]: name, [F.account]: name, [F.type]: TYPES.account[0],
    [F.enabled]: true, [F.admin]: administrator, [F.mustChange]: false
  };
}

function checkSetup(req, rows) {
  if (!setupRequired(rows, initialAdminId()) || currentAccount(req, rows)) {
    fail(409, 'already_initialized', '已存在启用的管理员或当前已登录');
  }
}

async function initializeAdmin(req, res, body, rows) {
  checkSetup(req, rows);
  const row = await newAccountRow(body, rows, true);
  const adapter = store();
  if (!adapter.initializeSite) {
    await writeRow(null, row);
    return send(res, 200, { ok: true });
  }
  const { rowId, key } = adapter.initializeSite((latest) => {
    checkSetup(req, latest);
    validateAccount(body, latest);
    const existingKey = keyFrom(latest);
    const key = existingKey || crypto.randomBytes(32).toString('base64url');
    return { row, key, keyRow: existingKey ? null : configFields(SESSION_KEY, key) };
  });
  return send(res, 200, { ok: true, loggedIn: true }, cookieHeader(req, tokenOf({ rowId, row }, key, false, rowId)));
}

function targetAccount(rows, body) {
  if (typeof body.rowId !== 'string' || !body.rowId.trim()) invalid('rowId');
  const target = accounts(rows).find((entry) => entry.rowId === body.rowId);
  if (!target) fail(404, 'account_not_found', '账号不存在');
  return target;
}

async function login(req, res, body) {
  const name = normalize(body.account);
  if (!name || name.length > 64 || typeof body.password !== 'string' || body.password.length > 256 || !body.password) {
    fail(401, 'invalid_credentials', '账号或密码错误');
  }
  const now = Date.now();
  for (const [account, state] of failures) if (state.expires <= now) failures.delete(account);
  if (!failures.has(name) && failures.size >= 1024) fail(429, 'login_rate_limited', '尝试次数过多，请稍后再试');
  const state = failures.get(name) || { count: 0, expires: now + LOCK_MS };
  if (state.count >= 5) fail(429, 'login_rate_limited', '尝试次数过多，请 5 分钟后再试');
  failures.set(name, state);
  state.count++;
  if (state.count === 5) state.expires = now + LOCK_MS;
  let rows = await readRows();
  const initialId = initialAdminId();
  checkActiveSite(rows, initialId);
  const entry = accounts(rows).find(({ row }) => normalize(row[F.account]) === name);
  if (!await checkPassword(body.password, entry?.row)) {
    fail(401, 'invalid_credentials', '账号或密码错误');
  }
  failures.delete(name);
  if (!checked(entry.row[F.enabled])) fail(403, 'account_disabled', '账号已停用，请联系管理员。');
  let key = keyFrom(rows);
  if (!key) {
    key = await serializeWrite(async () => {
      rows = await readRows();
      const existing = keyFrom(rows);
      if (existing) return existing;
      const generated = crypto.randomBytes(32).toString('base64url');
      await writeRow(null, configFields(SESSION_KEY, generated));
      return keyFrom(await readRows()) || fail(503, 'session_key_unavailable', '会话签名密钥未配置');
    });
  }
  const remember = body.remember === true;
  return send(res, 200, { ok: true }, cookieHeader(req, tokenOf(entry, key, remember, initialId), remember ? 7 * DAY / 1000 : undefined));
}

const getRoutes = new Set(['/session', '/policy', '/admin/accounts']);
const postRoutes = new Set(['/login', '/logout', '/password', '/admin/init', '/admin/accounts',
  '/admin/accounts/update', '/admin/reset-password', '/admin/policy']);

async function handler(req, res) {
  try {
    const path = new URL(req.url, 'http://localhost').pathname.replace(/\/+$/, '');
    const route = path.startsWith(MOUNT + '/') ? path.slice(MOUNT.length) : '';
    const allowed = [getRoutes.has(route) && 'GET', postRoutes.has(route) && 'POST'].filter(Boolean);
    if (!allowed.length) return send(res, 404, { code: 'not_found', message: '接口不存在' });
    if (!allowed.includes(req.method)) return send(res, 405, { code: 'method_not_allowed', message: '请求方法不被允许' }, { Allow: allowed.join(', ') });
    if (req.method === 'GET') {
      const rows = await readRows();
      if (route === '/policy') return send(res, 200, policy(rows));
      if (route === '/session') {
        const initialId = initialAdminId();
        const user = currentAccount(req, rows);
        return send(res, 200, {
          loggedIn: Boolean(user), ...(user ? accountDto(user, initialId) : {}),
          initAvailable: !user && setupRequired(rows, initialId), serviceAvailable: true
        });
      }
      requireAccount(req, rows, true);
      const initialId = initialAdminId();
      return send(res, 200, { accounts: accounts(rows).map((entry) => accountDto(entry, initialId)) });
    }
    const body = await readBody(req);
    if (route === '/logout') return send(res, 200, { ok: true }, cookieHeader(req, '', 0));
    if (route === '/login') return await login(req, res, body);
    await serializeWrite(async () => {
      const rows = await readRows();
      if (route === '/admin/init') {
        return await initializeAdmin(req, res, body, rows);
      } else if (route === '/password') {
        const entry = requireAccount(req, rows);
        if (typeof body.oldPassword !== 'string' || body.oldPassword.length > 256 ||
            !await checkPassword(body.oldPassword, entry.row)) invalid('oldPassword', '当前密码错误');
        if (body.newPassword !== body.confirmPassword) invalid('confirmPassword', '两次输入的密码不一致');
        validatePassword(body.newPassword, policy(rows), 'newPassword');
        await writeRow(entry.rowId, { ...await passwordFields(body.newPassword), [F.mustChange]: false });
        return send(res, 200, { ok: true }, cookieHeader(req, '', 0));
      } else {
        requireAccount(req, rows, true);
        if (route === '/admin/accounts') {
          if (typeof body.isAdmin !== 'boolean' && body.isAdmin !== undefined) invalid('isAdmin');
          await writeRow(null, await newAccountRow(body, rows, body.isAdmin === true));
        } else if (route === '/admin/policy') {
          if (!validPolicy(body)) invalid('minLength', '密码策略参数不正确');
          await writeRow(config(rows, POLICY)?.rowId, configFields(POLICY, JSON.stringify(policyValues(body))));
        } else {
          const target = targetAccount(rows, body);
          if (route === '/admin/reset-password') {
            validatePassword(body.newPassword, policy(rows), 'newPassword');
            await writeRow(target.rowId, { ...await passwordFields(body.newPassword), [F.mustChange]: true });
          } else {
            const changes = {};
            for (const [field, id] of [['enabled', F.enabled], ['isAdmin', F.admin]]) {
              if (Object.hasOwn(body, field)) {
                if (typeof body[field] !== 'boolean') invalid(field);
                changes[id] = body[field];
              }
            }
            if (Object.values(changes).includes(false)) {
              if (target.rowId === initialAdminId()) fail(409, 'initial_admin_protected', '首任管理员不能停用或撤销管理员权限');
              if (enabledAdmins(accounts(rows)).length === 1 && checked(target.row[F.enabled]) &&
                  checked(target.row[F.admin])) fail(409, 'last_admin_protected', '至少保留一个启用的管理员');
            }
            if (Object.keys(changes).length) await writeRow(target.rowId, changes);
          }
        }
      }
      return send(res, 200, { ok: true });
    });
  } catch (error) {
    if (res.headersSent) return res.end();
    const status = error.status || 500;
    return send(res, status, {
      code: error.status ? error.code : 'internal_error',
      message: error.status ? error.message : '服务暂时不可用',
      ...(error.field ? { field: error.field } : {})
    });
  }
}

async function authorizeSite(req, res) {
  try {
    // 强制改密期间保留只读模块列表，便于前端完成会话引导和跳转。
    requireAccount(req, await readRows(), req.method === 'POST');
    return true;
  } catch (error) {
    send(res, error.status || 500, { code: error.code || 'internal_error', message: error.status ? error.message : '服务暂时不可用' });
    return false;
  }
}

module.exports = {
  handler, authorizeSite,
  firstEnabledAdminId: (rows) => enabledAdmins(accounts(rows))[0]?.rowId,
  setupRequired,
  _setHapForTests(impl) {
    injectedHap = impl;
    failures.clear();
  }
};
