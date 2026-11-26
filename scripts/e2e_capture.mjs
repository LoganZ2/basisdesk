import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanPath = (req.url || '/').split('?')[0];
      const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
      const full = path.join(DIST, rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        const ext = path.extname(full);
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        fs.createReadStream(full).pipe(res);
      } else {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function waitForDevTools(port) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timed out waiting for Chrome DevTools');
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'Eval exception');
    }
    return res.result?.value;
  }
  async screenshot(filename) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, filename), Buffer.from(data, 'base64'));
    console.log('Saved screenshot:', filename);
  }
  close() {
    this.ws.close();
  }
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const { server, port } = await startStaticServer();
  const cdpPort = 9333;
  const userDataDir = `/tmp/basisdesk-cdp-${Date.now()}`;
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  try {
    const wsUrl = await waitForDevTools(cdpPort);
    const cdp = new CDPClient(wsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
    await sleep(3500);

    const statusText = await cdp.eval(`document.querySelector('.tape-status')?.textContent || ''`);
    const rowCount = await cdp.eval(`document.querySelectorAll('.ledger-table tbody tr').length`);
    console.log('Live tape status:', statusText, '| visible rows:', rowCount);

    // 1. Default Carry Matrix + Live Blotter
    await cdp.screenshot('01-carry-matrix.png');

    // 2. Trigger TEST RISK BLOCK to prove live margin-tier hard block & scroll blotter to show crimson block
    await cdp.eval(`
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('TEST RISK BLOCK'))?.click();
      document.querySelector('.blotter')?.scrollTo(0, 420);
    `);
    await sleep(450);
    const blockBtnText = await cdp.eval(`document.querySelector('.btn-arm')?.textContent || ''`);
    console.log('After TEST RISK BLOCK:', blockBtnText.trim());
    await cdp.screenshot('02-risk-block.png');

    // 3. Reset to SAFE 2x $5K -> ARM -> CONFIRM & STAGE -> scroll blotter to show staged Python SDK
    await cdp.eval(`
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('SAFE 2'))?.click();
    `);
    await sleep(350);
    await cdp.eval(`
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('01 · ARM RISK TICKET'))?.click();
    `);
    await sleep(350);
    await cdp.eval(`
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('02 · CONFIRM'))?.click();
    `);
    await sleep(450);
    await cdp.eval(`document.querySelector('.blotter')?.scrollTo(0, 760);`);
    await sleep(300);
    const stagedCount = await cdp.eval(`document.querySelector('.staged-section')?.textContent?.slice(0, 120) || ''`);
    console.log('Staged section:', stagedCount);
    await cdp.screenshot('03-armed-staged.png');

    // 4. Tab 02: Spot x Perp Arbitrage
    await cdp.eval(`
      document.querySelector('.blotter')?.scrollTo(0, 0);
      Array.from(document.querySelectorAll('.section-tab')).find(b => b.textContent.includes('SPOT × PERP'))?.click();
    `);
    await sleep(450);
    await cdp.screenshot('04-spot-perp-arb.png');

    // 5. Tab 03: SoSoValue Macro & SSI Indexes
    await cdp.eval(`
      Array.from(document.querySelectorAll('.section-tab')).find(b => b.textContent.includes('SOSOVALUE'))?.click();
    `);
    await sleep(450);
    await cdp.screenshot('05-sosovalue-ssi.png');

    // 6. Tab 04: Mirror Capital Router
    await cdp.eval(`
      Array.from(document.querySelectorAll('.section-tab')).find(b => b.textContent.includes('MIRROR'))?.click();
    `);
    await sleep(450);
    await cdp.screenshot('06-mirror-router.png');

    // Check console errors & uncaught exceptions
    const consoleErrors = cdp.events.filter(
      (e) =>
        (e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error') ||
        e.method === 'Runtime.exceptionThrown' ||
        (e.method === 'Log.entryAdded' && e.params?.entry?.level === 'error'),
    );
    console.log('Console/Runtime errors:', consoleErrors.length);
    if (consoleErrors.length > 0) {
      console.error(JSON.stringify(consoleErrors, null, 2));
      process.exitCode = 1;
    }

    cdp.close();
  } finally {
    chrome.kill('SIGTERM');
    server.close();
    await sleep(350);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
