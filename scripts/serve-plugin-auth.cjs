'use strict';

const http = require('node:http');

function configuration(env = process.env) {
  const origin = new URL(env.OPS_TOOLKIT_PLUGIN_ORIGIN || 'invalid');
  const port = Number(env.OPS_TOOLKIT_AUTH_PORT || 8788);
  const bind = env.OPS_TOOLKIT_AUTH_BIND || '127.0.0.1';
  if (origin.protocol !== 'https:' || origin.origin !== env.OPS_TOOLKIT_PLUGIN_ORIGIN ||
      !Number.isInteger(port) || port < 1 || port > 65535 ||
      (env.SESSION_SIGNING_KEY || '').length < 32 ||
      !env.HAP_CONNECTIONS?.startsWith('json:') ||
      new URL(env.HAP_API_BASE_URL).protocol !== 'https:') {
    throw new Error('Invalid plugin origin, port, signing key or worksheet configuration.');
  }
  process.env.OPS_TOOLKIT_WORKSHEET_MODE = 'current';
  return { origin: origin.origin, port, bind };
}

function start({ origin, port, bind = '127.0.0.1' }) {
  const auth = require('../functions/auth/app.js');
  const site = require('../functions/site/app.js');
  return http.createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname.replace(/\/+$/, '');
    const callback = req.method === 'GET' && path === '/api/auth/sso/callback';
    const fromPlugin = req.headers.origin === origin && (req.headers['x-ops-toolkit'] === 'plugin-v1' ||
      (req.method === 'OPTIONS' && req.headers['access-control-request-headers']?.toLowerCase().split(/,\s*/).includes('x-ops-toolkit')));
    if (callback || (fromPlugin && path.startsWith('/api/auth/'))) return auth.handler(req, res);
    if (fromPlugin && path.startsWith('/api/site/')) return site.handler(req, res);
    res.writeHead(404, { 'Cache-Control': 'no-store' }).end();
  }).listen(port, bind);
}

async function main() {
  const settings = configuration();
  if (process.argv[2] === '--bootstrap') {
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 8192) throw new Error('Invalid bootstrap input.');
      chunks.push(chunk);
    }
    const { account, password } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    await require('../functions/auth/app.js').bootstrapAdministrator(account, password);
    console.log('Administrator created.');
    return;
  }
  start(settings)
    .on('listening', function () { console.log('Plugin API listening on %s:%d', this.address().address, this.address().port); })
    .on('error', (error) => {
      console.error(error.code || 'Plugin API could not start.');
      process.exitCode = 1;
    });
}

module.exports = { start };

if (require.main === module) main().catch((error) => {
  console.error(error.code || 'Check the plugin service configuration or bootstrap input.');
  process.exitCode = 1;
});
