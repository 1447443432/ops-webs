'use strict';
const http = require('node:http');
const MAX_BODY_BYTES = 16777216;
const identity = require('./mingo_identity.json');
const handler = require('./app.js').handler;
if (typeof handler !== 'function') throw new Error('invalid_handler');
http.createServer((req,res) => {
  const path = req.url.split('?')[0];
  if (path === "/api/site/_mingo/health") {
    res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'});
    console.log(JSON.stringify(identity));
    res.end(JSON.stringify(identity)); return;
  }
  if (path.startsWith("/api/site/_mingo")) { res.writeHead(404); res.end(); return; }
  const size = Number(req.headers['content-length'] || 0);
  if (!Number.isFinite(size) || size > MAX_BODY_BYTES) {res.writeHead(413);res.end();return;}
  // 不能注册data监听来计量：它会提前进入flowing，异步业务稍后读body时已丢失数据。
  // 在原Readable入缓冲口计数，不消费数据或改变背压；实际读取仍完全交给业务处理器。
  let seen = req.readableLength;
  const push = req.push;
  req.push = function(chunk, encoding) {
    if (chunk !== null) {
      seen += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk, encoding);
      if (seen > MAX_BODY_BYTES) {this.destroy();return false;}
    }
    return push.call(this, chunk, encoding);
  };
  try {Promise.resolve(handler(req,res)).catch(() => {if(!res.headersSent) res.writeHead(500);res.end();});}
  catch (_) {if(!res.headersSent) res.writeHead(500);res.end();}
}).listen(9000,'0.0.0.0');
