// Browser helpers for the page tests (CM_BROWSER=1): Playwright, a Chromium
// it can launch, and a static file server over the repository.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function playwright() {
  const tries = ['playwright'];
  try {
    const g = require('node:child_process').execSync('npm root -g', { encoding: 'utf8' }).trim();
    tries.push(path.join(g, 'playwright'), path.join(g, '@playwright/mcp/node_modules/playwright'));
  } catch (e) { /* no npm */ }
  for (const t of tries) { try { return require(t); } catch (e) { /* next */ } }
  return null;
}
// A Chromium Playwright can drive: its own, else the newest headless shell
// in the Playwright cache (the installed library may want a newer build).
async function launch(pw) {
  try { return await pw.chromium.launch(); } catch (e) {
    const cache = path.join(require('node:os').homedir(), 'Library/Caches/ms-playwright');
    const shells = fs.existsSync(cache) ? fs.readdirSync(cache).filter(n => /^chromium_headless_shell-\d+$/.test(n)).sort().reverse() : [];
    for (const s of shells) {
      const dir = path.join(cache, s);
      for (const sub of fs.readdirSync(dir)) {
        const exe = path.join(dir, sub, 'chrome-headless-shell');
        if (fs.existsSync(exe)) return pw.chromium.launch({ executablePath: exe });
      }
    }
    throw e;
  }
}
function serve(root) {
  const http = require('node:http');
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.ttf': 'font/ttf', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(p).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(server)));
}

module.exports = { playwright, launch, serve };
