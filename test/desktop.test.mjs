// Launches the real Electron desktop app and checks that the ChatFX overlay is
// injected into a Zoom web client page.
//
// Zoom is not reachable from a test, so zoom.us is mapped to a local HTTPS
// server with a self-signed certificate. This needs a display (use xvfb-run on
// headless Linux) and root or a port 443 permission.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { _electron as electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { root, mockZoomChatHtml } from './helpers.mjs';

const require = createRequire(import.meta.url);
const electronBinary = require('electron');

const skip =
  process.platform === 'linux' && !process.env.DISPLAY
    ? 'needs a display: run with xvfb-run -a'
    : false;

// Strip proxy settings so the app reaches the local mock server directly.
function withoutProxyVars(env) {
  const copy = { ...env };
  for (const key of Object.keys(copy)) {
    if (/^(https?|all|no)_proxy$/i.test(key)) delete copy[key];
  }
  return copy;
}

let server;
let electronApp;
let page;

before(async () => {
  if (skip) return;

  const dir = mkdtempSync(path.join(tmpdir(), 'chatfx-tls-'));
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', path.join(dir, 'key.pem'),
    '-out', path.join(dir, 'cert.pem'),
    '-days', '1',
    '-subj', '/CN=zoom.us',
    '-addext', 'subjectAltName=DNS:zoom.us,DNS:*.zoom.us'
  ], { stdio: 'ignore' });

  server = createServer(
    {
      key: readFileSync(path.join(dir, 'key.pem')),
      cert: readFileSync(path.join(dir, 'cert.pem'))
    },
    (req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(mockZoomChatHtml);
    }
  );
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(443, '127.0.0.1', resolve);
  });

  electronApp = await electron.launch({
    executablePath: electronBinary,
    args: [
      '--no-sandbox',
      '--no-proxy-server', // the host-resolver mapping must reach the local server directly
      '--ignore-certificate-errors',
      '--host-resolver-rules=MAP zoom.us 127.0.0.1, MAP *.zoom.us 127.0.0.1',
      root
    ],
    env: withoutProxyVars(process.env)
  });
  page = await electronApp.firstWindow();
  await page.waitForLoadState('domcontentloaded');
});

after(async () => {
  await electronApp?.close();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
});

test('desktop window starts on the Zoom join page', { skip }, async () => {
  assert.match(page.url(), /^https:\/\/zoom\.us\/join/);
  assert.equal(await page.locator('#chatfx-panel').count(), 0,
    'overlay must not load outside the meeting client (/wc/)');
});

test('desktop window presents a Chrome user agent, not Electron', { skip }, async () => {
  const ua = await page.evaluate(() => navigator.userAgent);
  assert.match(ua, /Chrome\/\d+/);
  assert.doesNotMatch(ua, /Electron\//);
});

test('renderer has no Node.js access', { skip }, async () => {
  const types = await page.evaluate(() => ({
    require: typeof require,
    process: typeof process
  }));
  assert.deepEqual(types, { require: 'undefined', process: 'undefined' });
});

test('overlay is injected into a Zoom meeting client page', { skip }, async () => {
  await page.goto('https://app.zoom.us/wc/mock/meeting', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#chatfx-panel', { timeout: 10000 });
  await page.waitForFunction(() =>
    document.querySelector('#chatfx-status')?.textContent === 'Chat hooked (live)'
  );

  await page.evaluate(() => {
    const row = document.createElement('div');
    row.textContent = 'gg';
    document.querySelector('#chat-list-content').appendChild(row);
  });
  await page.waitForFunction(() => document.querySelectorAll('.chatfx-particle').length > 0, null, {
    timeout: 5000
  });
});
