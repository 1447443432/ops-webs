'use strict';

const { createServer } = require('node:http');
const { randomUUID } = require('node:crypto');
const { mkdirSync, readFileSync, readdirSync } = require('node:fs');
const { dirname, extname, join, resolve } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const auth = require('./functions/auth/app.js');
const site = require('./functions/site/app.js');
const moduleIcons = require('./frontend/module-icons.js');

const frontend = join(__dirname, 'frontend');
const platform = join(__dirname, 'archive/platform');
const assets = new Map(readdirSync(frontend, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map(({ name }) => ['/' + name, join(frontend, name)]));
assets.set('/', assets.get('/index.html'));
for (const path of ['mingo_auth_client.js', '__assets/compute-access.json', '__cauth/auth-client.js',
  '__cauth/refresh-coordinator.js', '__cauth/sha256.min.js']) {
  assets.set('/' + path, join(platform, path));
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const pageRoute = /^\/(?:login|password|setup|admin|tools(?:\/[A-Za-z0-9:_%-]+)?)\/?$/;

function openStore(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS records (
      row_id TEXT PRIMARY KEY,
      body TEXT NOT NULL CHECK (json_valid(body))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS site_setup (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      administrator_id TEXT NOT NULL
    ) STRICT;
  `);
  const list = db.prepare('SELECT row_id, body FROM records ORDER BY rowid LIMIT ? OFFSET ?');
  const add = db.prepare('INSERT INTO records (row_id, body) VALUES (?, ?)');
  const get = db.prepare('SELECT body FROM records WHERE row_id = ?');
  const update = db.prepare('UPDATE records SET body = ? WHERE row_id = ?');
  const readInitialAdmin = db.prepare('SELECT administrator_id FROM site_setup WHERE id = 1');
  const writeInitialAdmin = db.prepare('INSERT INTO site_setup (id, administrator_id) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET administrator_id = excluded.administrator_id');
  const initialAdministratorId = () => readInitialAdmin.get()?.administrator_id ?? null;
  function create(values) {
    const rowId = randomUUID();
    add.run(rowId, JSON.stringify(values));
    return rowId;
  }
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function setupRows() {
    return list.all(4001, 0).map(({ row_id, body }) => ({ rowId: row_id, row: JSON.parse(body) }));
  }
  function seedDefaults(rows) {
    if (!site.hasModules(rows)) site.defaultModuleRows().forEach(create);
  }
  // 从旧库迁移首任标记。账号被删除后保留标记，等待显式重新初始化。
  transaction(() => {
    const rows = setupRows();
    if (rows.length > 4000) return;
    let initialId = initialAdministratorId();
    if (initialId === null) {
      initialId = auth.firstEnabledAdminId(rows);
      if (initialId) writeInitialAdmin.run(initialId);
    }
    if (initialId && !auth.setupRequired(rows, initialId)) seedDefaults(rows);
  });
  return {
    initialAdministratorId,
    moduleIcons,
    queryRows(_alias, { pageIndex, pageSize }) {
      const records = list.all(pageSize, (pageIndex - 1) * pageSize);
      return { rows: records.map(({ body }) => JSON.parse(body)), recordIds: records.map(({ row_id }) => row_id) };
    },
    createRow(_alias, values) {
      return { recordId: create(values) };
    },
    updateRow(_alias, rowId, values) {
      return transaction(() => {
        const current = get.get(rowId);
        if (!current) throw Object.assign(new Error('record_not_found'), { code: 'hap_write_business_failed' });
        update.run(JSON.stringify({ ...JSON.parse(current.body), ...values }), rowId);
        return { recordId: rowId };
      });
    },
    initializeSite(prepare) {
      return transaction(() => {
        const rows = setupRows();
        const { row, key, keyRow } = prepare(rows);
        const rowId = create(row);
        writeInitialAdmin.run(rowId);
        if (keyRow) create(keyRow);
        seedDefaults(rows);
        return { rowId, key };
      });
    },
    close: () => db.close()
  };
}

function respond(res, status, message) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(message);
}

function createLocalServer(file, options = {}) {
  const basePath = (options.basePath || '').replace(/\/$/, '');
  if (basePath && !/^(?:\/[A-Za-z0-9_-]+)+$/.test(basePath)) {
    throw new Error('OPS_TOOLKIT_BASE_PATH must look like /ops or /internal/ops.');
  }
  const publicOrigin = options.publicOrigin ? new URL(options.publicOrigin) : null;
  if (publicOrigin && (!['http:', 'https:'].includes(publicOrigin.protocol) || publicOrigin.href !== publicOrigin.origin + '/')) {
    throw new Error('OPS_TOOLKIT_PUBLIC_ORIGIN must be an HTTP(S) origin without a path.');
  }
  const storage = openStore(file);
  auth._setHapForTests(storage);
  site._setHapForTests(storage);
  const server = createServer(async (req, res) => {
    try {
      const authority = (req.headers.host || '').toLowerCase();
      const expectedOrigin = publicOrigin && publicOrigin.host === authority ? publicOrigin.origin
        : /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(authority) ? 'http://' + authority : null;
      if (!expectedOrigin) return respond(res, 403, 'Invalid request host');
      const origin = req.headers.origin;
      if (req.method === 'POST' && ((origin && origin !== expectedOrigin) ||
          ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']))) return respond(res, 403, 'Invalid request origin');
      const url = new URL(req.url, 'http://localhost');
      if (basePath && url.pathname === basePath && ['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(308, { Location: basePath + '/' + url.search });
        return res.end();
      }
      if (basePath && !url.pathname.startsWith(basePath + '/')) return respond(res, 404, 'Not found');
      const pathname = url.pathname.slice(basePath.length);
      req.url = pathname + url.search;
      req.opsBasePath = basePath;
      if (pathname.startsWith('/api/auth/')) return await auth.handler(req, res);
      if (pathname.startsWith('/api/site/')) {
        if ((req.method === 'GET' && pathname === '/api/site/modules/public') || await auth.authorizeSite(req, res)) {
          await site.handler(req, res);
        }
        return;
      }
      const asset = assets.get(pathname) || (pageRoute.test(pathname) ? assets.get('/') : null);
      if (!asset) return respond(res, 404, 'Not found');
      if (req.method !== 'GET' && req.method !== 'HEAD') return respond(res, 405, 'Method not allowed');
      const data = asset === assets.get('/')
        ? Buffer.from(readFileSync(asset, 'utf8')
          .replace('<html lang=', '<html data-routing="path" data-backend="sqlite" data-base-path="' + basePath + '" lang=')
          .replace('<base href="/">', '<base href="' + basePath + '/">'))
        : readFileSync(asset);
      res.writeHead(200, {
        'Content-Type': MIME[extname(asset)] + (extname(asset) === '.png' ? '' : '; charset=utf-8'),
        'Content-Length': data.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch (_) {
      if (!res.headersSent) return respond(res, 500, 'Local service unavailable');
      res.end();
    }
  });
  server.once('close', storage.close);
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.OPS_TOOLKIT_BIND || '127.0.0.1';
  const file = process.env.OPS_TOOLKIT_DB === ':memory:' ? ':memory:' :
    resolve(process.env.OPS_TOOLKIT_DB || join(__dirname, '.local', 'ops-toolkit.sqlite'));
  const basePath = process.env.OPS_TOOLKIT_BASE_PATH || '';
  const server = createLocalServer(file, { basePath, publicOrigin: process.env.OPS_TOOLKIT_PUBLIC_ORIGIN });
  server.listen(port, host, () => {
    const displayHost = host === '0.0.0.0' ? '127.0.0.1' : host;
    console.log('Ops Toolkit: http://' + displayHost + ':' + server.address().port + basePath.replace(/\/$/, '') + '/');
    console.log('SQLite: ' + file);
  });
}

module.exports = { createLocalServer };
