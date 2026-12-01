'use strict';

/**
 * /api/site — 模块配置读取与管理员维护。
 * 业务只通过平台供应的 mingo_hap_read.cjs 访问已批准连接 module-config。
 */

const crypto = require('node:crypto');

const ALIAS = 'module-config';
const MOUNT = '/api/site';
const COOKIE = 'mgt_session';
const MAX_BODY = 64 * 1024;
const MAX_ROWS = 4000;

const currentWorksheet = require('./worksheet-scope.cjs')[ALIAS]?.worksheetId === '6b0956e6c6718e4e9eb1d585';
const F = Object.freeze(currentWorksheet ? {
  name: '6b0956e69d68901ba4a192db',
  key: '6b0957bdc6718e4e9eb1d77e',
  visible: '6b0957bdc6718e4e9eb1d77f',
  sort: '6b0956e69d68901ba4a192e0',
  openMode: '6b0957bdc6718e4e9eb1d780',
  externalUrl: '6b0956e69d68901ba4a192de',
  recordType: '6b0957bdc6718e4e9eb1d77d',
  account: '6b0957bdc6718e4e9eb1d782',
  passwordHash: '6b0956e69d68901ba4a192e3',
  passwordSalt: '6b0956e69d68901ba4a192e4',
  enabled: '6b0956e69d68901ba4a192e1',
  isAdmin: '6b0956e69d68901ba4a192e2',
  mustChangePassword: '6b0957bdc6718e4e9eb1d783',
  policy: '6b0957bdc6718e4e9eb1d784'
} : {
  name: '6b07dd5b9c1bf5966b8055b0',
  key: '6b07dd5b9c1bf5966b8055b1',
  visible: '6b07dd5b9c1bf5966b8055b3',
  sort: '6b07dd5b9c1bf5966b8055b4',
  openMode: '6b07dd5b9c1bf5966b8055b5',
  externalUrl: '6b07dd5b9c1bf5966b8055b6',
  locked: '6b07dd5b9c1bf5966b8055b9',
  recordType: '6b07ef5b9a405a48c08962dc',
  account: '6b07ef5b9a405a48c08962dd',
  passwordHash: '6b07ef5b9a405a48c08962de',
  passwordSalt: '6b07ef5b9a405a48c08962df',
  enabled: '6b07ef5b9a405a48c08962e0',
  isAdmin: '6b07ef5b9a405a48c08962e1',
  mustChangePassword: '6b07ef5b9a405a48c08962e2',
  policy: '6b07ef5b9a405a48c08962e3'
});

const OPT = Object.freeze(currentWorksheet ? {
  type: { module: 'module_config', account: 'site_account', config: 'system_config' },
  visible: { show: 'show', hide: 'hide' },
  openMode: { iframe: 'embed', newWindow: 'new_window', external: 'external_link' }
} : {
  type: Object.freeze({
    module: '6d82653e-6b92-4aaf-8575-58303fc83411',
    account: '1a00b558-45db-4b12-a9b2-f2cf8ae7b901',
    config: '13a5d7b6-09c0-4894-9684-cbff8f4e8eb7'
  }),
  visible: Object.freeze({ show: '9026d22c-9e80-4c8b-874d-a8462ea256a9', hide: '67e9c2bf-4398-4f77-a68b-600734051e22' }),
  openMode: Object.freeze({
    iframe: '9d4d4565-b49c-4841-886a-3ba73bc8e356',
    newWindow: '784f3e65-3fec-4472-a3b4-e89f2f4e4a1b',
    external: '97e70166-c761-4ad1-8929-4d7b5e47d93c'
  })
});

const LABEL = Object.freeze({
  type: Object.freeze({ module: '模块配置', account: '站点账号', config: '系统配置' }),
  visible: Object.freeze({ show: '显示', hide: '隐藏' }),
  openMode: Object.freeze({ iframe: '内嵌页面', newWindow: '新窗口打开', external: '外部链接跳转' })
});

const OPEN_MODES = ['iframe', 'newWindow', 'external'];
const SESSION_KEY_NAME = 'session-signing-key';
const BUILTIN_MODULES = Object.freeze([
  { name: '编码', key: 'base64-encode', sortOrder: 1 },
  { name: '解码', key: 'base64-decode', sortOrder: 2 },
  { name: '密码生成器', key: 'password-generator', sortOrder: 3 },
  { name: 'Prometheus 生成', key: 'prometheus-config', sortOrder: 4 }
]);

let hapImpl = null;
let cachedSessionKey = null;

// The function bundle gets its own copy from npm run prepare:hap.
function packagedModuleIcons() {
  if (process.env.OPS_TOOLKIT_WORKSHEET_MODE === 'current') return require('../../frontend/module-icons.js');
  try {
    return require('./module-icons.cjs');
  } catch (err) {
    if (err.code !== 'MODULE_NOT_FOUND') throw err;
    return null;
  }
}

function hapClient() {
  if (hapImpl) return hapImpl;
  return require('./mingo_hap_read.cjs');
}

function setHapForTests(impl) {
  hapImpl = impl;
  cachedSessionKey = null;
}

/* ------------------------------ 通用工具 ------------------------------ */

function appError(status, code, message, extra) {
  const err = new Error(message || code);
  err.code = code;
  err.status = status;
  if (extra && typeof extra === 'object') err.extra = extra;
  return err;
}

function send(res, status, payload, headers) {
  const body = JSON.stringify(payload === undefined ? {} : payload);
  const h = Object.assign(
    {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    },
    headers || {}
  );
  res.writeHead(status, h);
  res.end(body);
}

function sendError(res, err) {
  const code = err && typeof err.code === 'string' ? err.code : '';
  const status = err && Number.isInteger(err.status) ? err.status : 0;
  if (status) {
    const extra = err.extra && typeof err.extra === 'object' ? err.extra : {};
    const message = err && typeof err.message === 'string' && err.message.length <= 300 ? err.message : '请求处理失败';
    return send(res, status, Object.assign({ code, message }, extra));
  }
  switch (code) {
    case 'payload_too_large':
      return send(res, 413, { code, message: '请求内容过大' });
    case 'invalid_json':
      return send(res, 400, { code, message: '请求体不是合法 JSON' });
    case 'hap_unavailable':
      return send(res, 502, { code, message: '数据服务暂不可用，请稍后重试' });
    case 'write_result_unknown':
      return send(res, 502, { code, message: '操作结果未知，请刷新核对，不要重复提交' });
    default:
      return send(res, 500, { code: 'internal_error', message: '服务暂时不可用' });
  }
}

function textOf(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (item == null) return '';
        if (typeof item === 'string') return item;
        if (typeof item === 'number' || typeof item === 'boolean') return String(item);
        if (typeof item === 'object' && typeof item.value === 'string') return item.value;
        if (typeof item === 'object' && typeof item.label === 'string') return item.label;
        return '';
      })
      .filter(Boolean)
      .join(', ');
  }
  if (typeof value === 'object') {
    if (typeof value.value === 'string') return value.value;
    if (typeof value.label === 'string') return value.label;
  }
  return '';
}

function boolOf(value) {
  if (value === true || value === 1) return true;
  if (value === false || value === 0 || value == null) return false;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    return v === 'true' || v === '是' || v === '1' || v === 'yes';
  }
  return false;
}

function selectTokens(value) {
  const out = [];
  const push = (v) => {
    if (v == null) return;
    if (Array.isArray(v)) return v.forEach(push);
    if (typeof v === 'string') {
      out.push(v);
      return;
    }
    if (typeof v === 'object') {
      if (typeof v.key === 'string') out.push(v.key);
      if (typeof v.value === 'string') out.push(v.value);
    }
  };
  push(value);
  return out;
}

function matchesOption(value, group, key) {
  const tokens = selectTokens(value);
  const wanted = [OPT[group][key], LABEL[group][key]];
  return tokens.some((t) => wanted.includes(t));
}

function numberOrNull(value) {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(n) ? n : null;
}

function sameAccount(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function byRowIdAsc(a, b) {
  const x = String(a.rowId || '');
  const y = String(b.rowId || '');
  return x < y ? -1 : x > y ? 1 : 0;
}

function isHttpUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch (_) {
    return false;
  }
}

/* ------------------------------ HAP 访问 ------------------------------ */

async function readAllRows() {
  const client = hapClient();
  const out = [];
  const pageSize = 200;
  for (let pageIndex = 1; pageIndex <= 1000; pageIndex++) {
    let result;
    try {
      result = await client.queryRows(ALIAS, { pageIndex, pageSize });
    } catch (err) {
      throw appError(502, 'hap_unavailable', '数据服务暂不可用，请稍后重试');
    }
    const rows = result && Array.isArray(result.rows) ? result.rows : [];
    const ids = result && Array.isArray(result.recordIds) ? result.recordIds : [];
    if (rows.length > 0 && ids.length !== rows.length) {
      throw appError(502, 'hap_unavailable', '数据服务返回格式异常');
    }
    for (let i = 0; i < rows.length; i++) {
      out.push({ row: rows[i] || {}, rowId: String(ids[i] || '') });
    }
    if (rows.length < pageSize) break;
    if (out.length > MAX_ROWS) {
      throw appError(502, 'hap_unavailable', '数据服务返回记录过多');
    }
  }
  return out;
}

async function hapCreate(values) {
  try {
    return await hapClient().createRow(ALIAS, values);
  } catch (err) {
    throw mapWriteError(err);
  }
}

async function hapUpdate(recordId, values) {
  try {
    return await hapClient().updateRow(ALIAS, recordId, values);
  } catch (err) {
    throw mapWriteError(err);
  }
}

function mapWriteError(err) {
  const code = err && typeof err.code === 'string' ? err.code : '';
  if (code === 'hap_write_result_unknown') {
    return appError(502, 'write_result_unknown', '操作结果未知，请刷新核对，不要重复提交');
  }
  if (code === 'hap_write_business_failed' || code === 'hap_write_not_authorized') {
    return appError(409, 'write_rejected', '写入未被接受，请检查填写内容或权限');
  }
  return appError(502, 'hap_unavailable', '数据服务暂不可用，请稍后重试');
}

/* ------------------------------ 会话校验 ------------------------------ */

async function resolveSessionKey() {
  if (cachedSessionKey) return cachedSessionKey;
  const envKey = process.env.SESSION_SIGNING_KEY || process.env.MINGO_SESSION_SECRET || '';
  if (typeof envKey === 'string' && envKey.length >= 32) {
    cachedSessionKey = Buffer.from(envKey, 'utf8');
    return cachedSessionKey;
  }
  const rows = await readAllRows();
  const entries = rows
    .filter((entry) => matchesOption(entry.row[F.recordType], 'type', 'config'))
    .filter((entry) => textOf(entry.row[F.name]).trim() === SESSION_KEY_NAME)
    .sort(byRowIdAsc);
  for (const entry of entries) {
    const key = textOf(entry.row[F.policy]).trim();
    if (key.length >= 32) {
      cachedSessionKey = Buffer.from(key, 'utf8');
      return cachedSessionKey;
    }
  }
  // 由 auth 函数创建密钥记录；此处并发调用时再创建一份也可收敛到同一 rowId 记录。
  const generated = crypto.randomBytes(32).toString('base64url');
  await hapCreate({
    [F.name]: SESSION_KEY_NAME,
    [F.recordType]: OPT.type.config,
    [F.policy]: generated,
    [F.visible]: OPT.visible.hide,
    [F.openMode]: OPT.openMode.iframe
  });
  const refreshed = (await readAllRows())
    .filter((entry) => matchesOption(entry.row[F.recordType], 'type', 'config'))
    .filter((entry) => textOf(entry.row[F.name]).trim() === SESSION_KEY_NAME)
    .sort(byRowIdAsc);
  for (const entry of refreshed) {
    const key = textOf(entry.row[F.policy]).trim();
    if (key.length >= 32) {
      cachedSessionKey = Buffer.from(key, 'utf8');
      return cachedSessionKey;
    }
  }
  throw appError(503, 'session_key_unavailable', '会话签名密钥未配置');
}

function verifyToken(token, key) {
  if (typeof token !== 'string') return null;
  const idx = token.lastIndexOf('.');
  if (idx <= 0) return null;
  const encoded = token.slice(0, idx);
  const signature = token.slice(idx + 1);
  const expected = crypto.createHmac('sha256', key).update(encoded).digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch (_) {
    return null;
  }
  if (!payload || typeof payload.a !== 'string' || !Number.isFinite(payload.e)) return null;
  if (payload.e < Date.now()) return null;
  return payload;
}

function parseCookie(header, name) {
  if (typeof header !== 'string' || !header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      const value = part.slice(eq + 1).trim();
      return value || null;
    }
  }
  return null;
}

function accountOfEntry(entry) {
  const row = entry.row;
  if (!matchesOption(row[F.recordType], 'type', 'account')) return null;
  const account = textOf(row[F.account]).trim();
  if (!account) return null;
  return {
    rowId: entry.rowId,
    account,
    enabled: boolOf(row[F.enabled]),
    isAdmin: boolOf(row[F.isAdmin])
  };
}

async function currentAccount(req) {
  const token = req.toolkitEmbed ? /^Bearer ([A-Za-z0-9_.-]{1,4096})$/.exec(req.headers.authorization || '')?.[1]
    : parseCookie(req.headers && req.headers.cookie, COOKIE);
  if (!token) return null;
  let key;
  try {
    key = await resolveSessionKey();
  } catch (err) {
    if (err && err.code === 'session_key_unavailable') return null;
    throw err;
  }
  const payload = verifyToken(token, key);
  if (!payload || (req.toolkitEmbed ? payload.aud !== req.headers.origin : payload.aud !== undefined)) return null;
  const rows = await readAllRows();
  for (const entry of rows) {
    const account = accountOfEntry(entry);
    if (!account?.enabled || !sameAccount(account.account, payload.a)) continue;
    if (req.toolkitEmbed) {
      const stamp = crypto.createHmac('sha256', key)
        .update(JSON.stringify([entry.rowId, entry.row[F.passwordHash], entry.row[F.passwordSalt], entry.row[F.policy] || ''])).digest('base64url');
      if (payload.v !== stamp) continue;
      account.mustChangePassword = boolOf(entry.row[F.mustChangePassword]);
    }
    return account;
  }
  return null;
}

async function requireAdmin(req, res) {
  const account = await currentAccount(req);
  if (!account) {
    send(res, 401, { code: 'site_login_required', message: '请先登录' });
    return null;
  }
  if (!account.isAdmin) {
    send(res, 403, { code: 'forbidden', message: '需要管理员权限' });
    return null;
  }
  if (account.mustChangePassword) {
    send(res, 403, { code: 'password_change_required', message: '请先修改密码' });
    return null;
  }
  return account;
}

/* ------------------------------ 模块逻辑 ------------------------------ */

function moduleIconField() {
  if (hapImpl) return hapImpl.moduleIcons ? 'moduleIcon' : '';
  const fieldId = process.env.HAP_MODULE_ICON_FIELD_ID?.trim();
  if (!fieldId || Object.values(F).includes(fieldId)) return '';
  const scope = require('./worksheet-scope.cjs')[ALIAS];
  return scope?.fieldIds?.includes(fieldId) && packagedModuleIcons() ? fieldId : '';
}

function moduleIconFields(body) {
  if (!Object.hasOwn(body, 'icon')) return {};
  const field = moduleIconField();
  if (!field) {
    throw appError(400, 'invalid_parameter', '当前数据源未启用模块图标字段', { field: 'icon' });
  }
  if (body.icon !== '' && !validModuleIcon(body.icon)) {
    throw appError(400, 'invalid_parameter', '请选择内置图标或上传有效的 PNG 缩略图', { field: 'icon' });
  }
  return { [field]: body.icon };
}

function validModuleIcon(icon) {
  if (typeof icon !== 'string' || !icon) return false;
  const catalogue = hapImpl?.moduleIcons || packagedModuleIcons();
  if (!catalogue || (!hapImpl && icon.length > catalogue.hapTextLimit)) return false;
  return catalogue.keys.includes(icon) || catalogue.isCustom(icon);
}

function moduleOfEntry(entry) {
  const row = entry.row;
  if (!matchesOption(row[F.recordType], 'type', 'module')) return null;
  let openMode = 'iframe';
  if (matchesOption(row[F.openMode], 'openMode', 'newWindow')) openMode = 'newWindow';
  else if (matchesOption(row[F.openMode], 'openMode', 'external')) openMode = 'external';
  const visible = matchesOption(row[F.visible], 'visible', 'show')
    ? true
    : matchesOption(row[F.visible], 'visible', 'hide')
      ? false
      : boolOf(row[F.visible]);
  const iconField = moduleIconField();
  const icon = iconField ? textOf(row[iconField]) : '';
  return {
    rowId: entry.rowId,
    name: textOf(row[F.name]).trim(),
    key: textOf(row[F.key]).trim(),
    visible,
    sortOrder: numberOrNull(row[F.sort]),
    openMode,
    externalUrl: textOf(row[F.externalUrl]).trim(),
    ...(validModuleIcon(icon) ? { icon } : {})
  };
}

function modulesOf(rows) {
  return rows.map(moduleOfEntry).filter(Boolean);
}

function sortModules(list) {
  return list.slice().sort((a, b) => {
    const sa = a.sortOrder == null ? Number.MAX_SAFE_INTEGER : a.sortOrder;
    const sb = b.sortOrder == null ? Number.MAX_SAFE_INTEGER : b.sortOrder;
    if (sa !== sb) return sa - sb;
    return byRowIdAsc(a, b);
  });
}

function normalizeOpenMode(value) {
  const tokens = selectTokens(value);
  if (tokens.some((t) => [OPT.openMode.iframe, LABEL.openMode.iframe, 'iframe'].includes(t))) return 'iframe';
  if (tokens.some((t) => [OPT.openMode.newWindow, LABEL.openMode.newWindow, 'newWindow'].includes(t))) return 'newWindow';
  if (tokens.some((t) => [OPT.openMode.external, LABEL.openMode.external, 'external'].includes(t))) return 'external';
  return null;
}

function validateName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw appError(400, 'invalid_parameter', '请输入模块名称', { field: 'name' });
  if (name.length > 200) throw appError(400, 'invalid_parameter', '模块名称不能超过 200 个字符', { field: 'name' });
  return name;
}

function normalizeSortOrder(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(n) || n < 0 || n > 1000000) {
    throw appError(400, 'invalid_parameter', '排序号须为非负整数', { field: 'sortOrder' });
  }
  return n;
}

function requiresExternalUrl(openMode, key) {
  return openMode !== 'iframe' || !BUILTIN_MODULES.some((module) => module.key === key);
}

function ensureExternalUrl(url, required, enforcePrefix = true) {
  const value = typeof url === 'string' ? url.trim() : '';
  if (!value && required) {
    throw appError(400, 'invalid_parameter', '请填写外部链接', { field: 'externalUrl' });
  }
  if (value && ((!/^https?:\/\//i.test(value) && enforcePrefix) || !isHttpUrl(value))) {
    throw appError(400, 'invalid_parameter', '外部链接必须以 http:// 或 https:// 开头', { field: 'externalUrl' });
  }
  if (value.length > 2000) throw appError(400, 'invalid_parameter', '外部链接过长', { field: 'externalUrl' });
  return value;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    size += buf.length;
    if (size > MAX_BODY) throw appError(413, 'payload_too_large', '请求内容过大');
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (_) {
    throw appError(400, 'invalid_json', '请求体不是合法 JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw appError(400, 'invalid_json', '请求体必须是 JSON 对象');
  }
  return parsed;
}

/* ------------------------------ 路由实现 ------------------------------ */

async function handlePublicModules(req, res) {
  const modules = sortModules(modulesOf(await readAllRows()));
  const builtins = BUILTIN_MODULES.map((module) => module.key);
  const keys = modules.length === 0 && !req.toolkitEmbed ? builtins : modules
    .filter((module) => module.visible && builtins.includes(module.key))
    .map((module) => module.key);
  return send(res, 200, { keys });
}

async function handleListModules(req, res) {
  const account = await currentAccount(req);
  if (!account) {
    return send(res, 401, { code: 'site_login_required', message: '请先登录' });
  }
  const rows = await readAllRows();
  const modules = sortModules(modulesOf(rows));
  return send(res, 200, {
    modules: account.isAdmin && !account.mustChangePassword ? modules : modules.filter((module) => module.visible),
    ...(modules.length === 0 ? { usingDefaults: true } : {}),
    ...(moduleIconField() && account.isAdmin ? { supportsModuleIcons: true } : {})
  });
}

async function handleCreateModule(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  const body = await readBody(req);
  const name = validateName(body.name);
  const openMode = normalizeOpenMode(body.openMode);
  if (!openMode) {
    throw appError(400, 'invalid_parameter', '打开方式只能是内嵌页面、新窗口打开或外部链接跳转', { field: 'openMode' });
  }
  const key = typeof body.key === 'string' ? body.key.trim() : '';
  if (key.length > 100) throw appError(400, 'invalid_parameter', '内置标识不能超过 100 个字符', { field: 'key' });
  const externalUrl = ensureExternalUrl(body.externalUrl, requiresExternalUrl(openMode, key));
  const visible = body.visible === undefined ? true : body.visible;
  if (typeof visible !== 'boolean') {
    throw appError(400, 'invalid_parameter', '是否显示必须是布尔值', { field: 'visible' });
  }
  const rows = await readAllRows();
  const modules = modulesOf(rows);
  if (key && modules.some((m) => m.key && m.key.toLowerCase() === key.toLowerCase())) {
    throw appError(409, 'module_key_exists', '内置标识已存在');
  }
  if (!visible && modules.filter((m) => m.visible).length === 0) {
    throw appError(409, 'last_visible_module', '至少需要保留一个可见模块');
  }
  const maxSort = modules.reduce((acc, m) => (m.sortOrder != null && m.sortOrder > acc ? m.sortOrder : acc), 0);
  const sortOrder = normalizeSortOrder(body.sortOrder, maxSort + 1);
  const values = {
    [F.recordType]: OPT.type.module,
    [F.name]: name,
    [F.visible]: visible ? OPT.visible.show : OPT.visible.hide,
    [F.openMode]: OPT.openMode[openMode],
    [F.sort]: sortOrder,
    ...moduleIconFields(body)
  };
  if (key) values[F.key] = key;
  if (externalUrl) values[F.externalUrl] = externalUrl;
  const icon = values[moduleIconField()];
  const result = await hapCreate(values);
  return send(res, 200, {
    ok: true,
    module: {
      rowId: String((result && result.recordId) || ''),
      name,
      key,
      visible,
      sortOrder,
      openMode,
      externalUrl,
      ...(icon ? { icon } : {})
    }
  });
}

function defaultModuleRows() {
  return BUILTIN_MODULES.map((item) => ({
    [F.recordType]: OPT.type.module,
    [F.name]: item.name,
    [F.key]: item.key,
    [F.visible]: OPT.visible.show,
    [F.openMode]: OPT.openMode.iframe,
    [F.sort]: item.sortOrder
  }));
}

function hasModules(entries) {
  return entries.some(({ row }) => matchesOption(row[F.recordType], 'type', 'module'));
}

async function handleInitModules(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  await readBody(req);
  const rows = await readAllRows();
  if (hasModules(rows)) throw appError(409, 'modules_exist', '模块配置已存在，不能重复初始化');
  for (const row of defaultModuleRows()) await hapCreate(row);
  const fresh = sortModules(modulesOf(await readAllRows()));
  return send(res, 200, { ok: true, modules: fresh });
}

async function handleReorderModules(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  const body = await readBody(req);
  const rows = await readAllRows();
  const modules = sortModules(modulesOf(rows));
  if (modules.length === 0) throw appError(409, 'modules_empty', '当前没有可排序的模块');
  let ordered;
  if (Array.isArray(body.orderedRowIds)) {
    const ids = body.orderedRowIds.map((id) => String(id || ''));
    const current = modules.map((m) => m.rowId);
    const sameSet = ids.length === current.length && new Set(ids).size === ids.length && ids.every((id) => current.includes(id));
    if (!sameSet) throw appError(400, 'invalid_order', '排序列表必须包含全部模块且不重复', { field: 'orderedRowIds' });
    ordered = ids.map((id) => modules.find((m) => m.rowId === id));
  } else {
    const rowId = typeof body.rowId === 'string' ? body.rowId.trim() : '';
    const direction = body.direction;
    if (!rowId) throw appError(400, 'invalid_parameter', '缺少模块标识', { field: 'rowId' });
    if (direction !== 'up' && direction !== 'down') {
      throw appError(400, 'invalid_parameter', '方向只能是 up 或 down', { field: 'direction' });
    }
    const index = modules.findIndex((m) => m.rowId === rowId);
    if (index === -1) throw appError(404, 'not_found', '模块不存在');
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= modules.length) {
      throw appError(409, 'reorder_boundary', '已经到达排序边界');
    }
    ordered = modules.slice();
    const tmp = ordered[index];
    ordered[index] = ordered[target];
    ordered[target] = tmp;
  }
  const updated = [];
  const failures = [];
  for (let i = 0; i < ordered.length; i++) {
    const module = ordered[i];
    const nextSort = i + 1;
    if (module.sortOrder === nextSort) continue;
    try {
      await hapUpdate(module.rowId, { [F.sort]: nextSort });
      updated.push({ rowId: module.rowId, sortOrder: nextSort });
    } catch (err) {
      failures.push({ rowId: module.rowId, reason: err && err.code ? String(err.code) : 'write_failed' });
    }
  }
  const fresh = sortModules(modulesOf(await readAllRows()));
  return send(res, 200, { ok: failures.length === 0, updated, failures, modules: fresh });
}

async function handleUpdateModule(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  const body = await readBody(req);
  const rowId = typeof body.rowId === 'string' ? body.rowId.trim() : '';
  if (!rowId) throw appError(400, 'invalid_parameter', '缺少模块标识', { field: 'rowId' });
  const rows = await readAllRows();
  const modules = modulesOf(rows);
  const target = modules.find((m) => m.rowId === rowId);
  if (!target) throw appError(404, 'not_found', '模块不存在');

  const values = {};
  let nextVisible = target.visible;
  let nextOpenMode = target.openMode;
  let nextExternalUrl = target.externalUrl;

  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    const name = validateName(body.name);
    if (name !== target.name) values[F.name] = name;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'visible')) {
    if (typeof body.visible !== 'boolean') {
      throw appError(400, 'invalid_parameter', '是否显示必须是布尔值', { field: 'visible' });
    }
    nextVisible = body.visible;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'openMode')) {
    const openMode = normalizeOpenMode(body.openMode);
    if (!openMode) {
      throw appError(400, 'invalid_parameter', '打开方式只能是内嵌页面、新窗口打开或外部链接跳转', { field: 'openMode' });
    }
    nextOpenMode = openMode;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'externalUrl')) {
    nextExternalUrl = typeof body.externalUrl === 'string' ? body.externalUrl.trim() : '';
  }
  const destinationChanged = nextOpenMode !== target.openMode || nextExternalUrl !== target.externalUrl;
  const mergedExternalUrl = ensureExternalUrl(
    nextExternalUrl,
    nextOpenMode === 'external' || (destinationChanged && requiresExternalUrl(nextOpenMode, target.key)),
    destinationChanged
  );

  if (target.visible && !nextVisible) {
    const otherVisible = modules.filter((m) => m.rowId !== target.rowId && m.visible).length;
    if (otherVisible === 0) throw appError(409, 'last_visible_module', '至少需要保留一个可见模块');
  }

  if (Object.prototype.hasOwnProperty.call(body, 'visible')) {
    values[F.visible] = nextVisible ? OPT.visible.show : OPT.visible.hide;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'openMode')) {
    values[F.openMode] = OPT.openMode[nextOpenMode];
  }
  if (Object.prototype.hasOwnProperty.call(body, 'externalUrl') || (nextOpenMode !== target.openMode)) {
    values[F.externalUrl] = mergedExternalUrl;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'sortOrder')) {
    values[F.sort] = normalizeSortOrder(body.sortOrder, target.sortOrder == null ? 0 : target.sortOrder);
  }
  Object.assign(values, moduleIconFields(body));
  if (Object.keys(values).length === 0) {
    return send(res, 200, { ok: true, module: target });
  }
  const icon = values[moduleIconField()] ?? target.icon;
  await hapUpdate(target.rowId, values);
  return send(res, 200, {
    ok: true,
    module: {
      rowId: target.rowId,
      name: Object.prototype.hasOwnProperty.call(values, F.name) ? values[F.name] : target.name,
      key: target.key,
      visible: nextVisible,
      sortOrder: Object.prototype.hasOwnProperty.call(values, F.sort) ? values[F.sort] : target.sortOrder,
      openMode: nextOpenMode,
      externalUrl: mergedExternalUrl,
      ...(icon ? { icon } : {})
    }
  });
}

/* ------------------------------ 入口 ------------------------------ */

const ROUTES = [
  ['GET', '/modules/public', handlePublicModules],
  ['GET', '/modules', handleListModules],
  ['POST', '/modules/create', handleCreateModule],
  ['POST', '/modules/init', handleInitModules],
  ['POST', '/modules/reorder', handleReorderModules],
  ['POST', '/modules/update', handleUpdateModule]
];

function subPathOf(url) {
  let pathname;
  try {
    pathname = new URL(String(url || '/'), 'http://localhost').pathname;
  } catch (_) {
    return null;
  }
  if (pathname === MOUNT || pathname === MOUNT + '/') return '/';
  if (!pathname.startsWith(MOUNT + '/')) return null;
  let sub = pathname.slice(MOUNT.length);
  if (sub.length > 1 && sub.endsWith('/')) sub = sub.replace(/\/+$/, '');
  return sub;
}

async function handler(req, res) {
  try {
    const sub = subPathOf(req.url);
    if (!sub) return send(res, 404, { code: 'not_found', message: '接口不存在' });
    const method = String(req.method || 'GET').toUpperCase();
    const origin = process.env.OPS_TOOLKIT_PLUGIN_ORIGIN;
    const preflight = method === 'OPTIONS' && req.headers['access-control-request-headers']?.toLowerCase().split(/,\s*/).includes('x-ops-toolkit');
    if (preflight || req.headers['x-ops-toolkit'] === 'plugin-v1') {
      if (!origin?.startsWith('https://') || req.headers.origin !== origin) {
        return send(res, 403, { code: 'forbidden', message: '插件请求不被允许' });
      }
      req.toolkitEmbed = true;
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      if (preflight) {
        const allowed = ROUTES.filter((item) => item[1] === sub).map((item) => item[0]);
        if (!allowed.length) return send(res, 404, { code: 'not_found', message: '接口不存在' });
        res.writeHead(204, { 'Access-Control-Allow-Methods': allowed.join(', '), 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Ops-Toolkit' });
        return res.end();
      }
    }
    const route = ROUTES.find((item) => item[0] === method && item[1] === sub);
    if (!route) {
      const allowed = ROUTES.filter((item) => item[1] === sub).map((item) => item[0]);
      if (allowed.length > 0) {
        return send(res, 405, { code: 'method_not_allowed', message: '请求方法不被允许' }, { Allow: allowed.join(', ') });
      }
      return send(res, 404, { code: 'not_found', message: '接口不存在' });
    }
    return await route[2](req, res);
  } catch (err) {
    if (err && err.code && typeof console !== 'undefined') {
      try {
        console.error(JSON.stringify({ scope: 'site_handler_error', code: String(err.code).slice(0, 64) }));
      } catch (_) {
        /* 日志失败不影响响应。 */
      }
    }
    try {
      sendError(res, err);
    } catch (_) {
      /* 响应已发送时忽略。 */
    }
    return undefined;
  }
}

module.exports = {
  handler,
  defaultModuleRows,
  hasModules,
  _setHapForTests: setHapForTests,
  _internals: { openModeKey: (m) => OPT.openMode[m], sortModules }
};
