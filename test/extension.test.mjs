// Loads the unpacked Chrome extension and checks that its content script runs
// on a Zoom web client page, without the page injecting anything itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { root, mockZoomChatHtml, sleep } from './helpers.mjs';

const MOCK_URL = 'https://app.zoom.us/wc/mock/meeting';
const extensionPath = path.join(root, 'extension');

test('Chrome extension content script runs on the Zoom web client', async () => {
  // Extensions need a persistent profile and a Chromium build that supports them.
  const userDataDir = mkdtempSync(path.join(tmpdir(), 'chatfx-ext-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    executablePath: process.env.CHATFX_CHROMIUM || undefined,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      '--no-sandbox'
    ]
  });

  try {
    await context.route(MOCK_URL, (route) =>
      route.fulfill({ contentType: 'text/html', body: mockZoomChatHtml })
    );

    const page = await context.newPage();
    await page.goto(MOCK_URL);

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
  } finally {
    await context.close();
  }
});

test('extension does not run on non-Zoom pages', async () => {
  const userDataDir = mkdtempSync(path.join(tmpdir(), 'chatfx-ext-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    executablePath: process.env.CHATFX_CHROMIUM || undefined,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      '--no-sandbox'
    ]
  });

  try {
    const OTHER = 'https://example.test/meeting';
    await context.route(OTHER, (route) =>
      route.fulfill({ contentType: 'text/html', body: mockZoomChatHtml })
    );
    const page = await context.newPage();
    await page.goto(OTHER);
    await sleep(500);
    assert.equal(await page.locator('#chatfx-panel').count(), 0);
  } finally {
    await context.close();
  }
});
