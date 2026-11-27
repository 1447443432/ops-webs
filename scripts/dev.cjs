'use strict';

const { spawn } = require('node:child_process');
const { join } = require('node:path');
const { createInterface } = require('node:readline');

const server = spawn(process.execPath, ['--watch', join(__dirname, '..', 'dev-server.cjs')], {
  stdio: ['inherit', 'pipe', 'inherit']
});
let browserOpened = process.env.OPS_TOOLKIT_OPEN === '0';

createInterface({ input: server.stdout }).on('line', (line) => {
  console.log(line);
  const url = /^Ops Toolkit: (http:\/\/127\.0\.0\.1:\d+\/(?:[A-Za-z0-9_-]+\/)*)$/.exec(line)?.[1];
  if (browserOpened || !url) return;
  browserOpened = true;

  const windows = process.platform === 'win32';
  const launcher = windows
    ? ['cmd.exe', ['/d', '/c', 'start', '""', url]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  const browser = spawn(...launcher, {
    windowsHide: true, windowsVerbatimArguments: windows, stdio: 'ignore'
  });
  const fallback = () => console.warn('Could not open the browser automatically. Open ' + url);
  browser.once('error', fallback);
  browser.once('exit', (code) => { if (code !== 0) fallback(); });
  browser.unref();
});

server.once('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
server.once('exit', (code) => { process.exitCode = code ?? 0; });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.kill(signal));
}
