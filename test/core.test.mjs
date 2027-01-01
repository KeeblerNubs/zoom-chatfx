// Runs the shared core in a real Chromium page that mimics the Zoom chat panel.
import { test, before, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, coreSource, mockZoomChatHtml, sleep } from './helpers.mjs';

// Serve the mock from a real origin so localStorage works, as it does on zoom.us.
const MOCK_URL = 'https://app.zoom.us/wc/mock/meeting';

let browser;
let context;
before(async () => {
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
});

// Fresh context per test so localStorage settings don't leak between tests.
beforeEach(async () => {
  context = await browser.newContext();
  await context.route(MOCK_URL, (route) =>
    route.fulfill({ contentType: 'text/html', body: mockZoomChatHtml })
  );
});
afterEach(async () => {
  await context?.close();
});

async function openMockPage() {
  const page = await context.newPage();
  await page.goto(MOCK_URL);
  await page.addScriptTag({ content: coreSource });
  // The overlay is created immediately; the chat hook is attached by the observer.
  await page.waitForSelector('#chatfx-panel');
  await page.waitForFunction(() =>
    document.querySelector('#chatfx-status')?.textContent === 'Chat hooked (live)'
  );
  return page;
}

async function postChatMessage(page, text) {
  await page.evaluate((t) => {
    const row = document.createElement('div');
    row.className = 'chat-message';
    row.textContent = t;
    document.querySelector('#chat-list-content').appendChild(row);
  }, text);
}

async function particleCount(page) {
  return page.evaluate(() => document.querySelectorAll('.chatfx-particle').length);
}

test('creates the overlay panel and hooks the chat list', async () => {
  const page = await openMockPage();
  try {
    assert.equal(await page.locator('#chatfx-layer').count(), 1);
    assert.equal(await page.locator('#chatfx-panel').count(), 1);
    assert.equal(await page.textContent('#chatfx-status'), 'Chat hooked (live)');
  } finally {
    await page.close();
  }
});

test('a chat message containing a trigger word plays its effect', async () => {
  const page = await openMockPage();
  try {
    await postChatMessage(page, 'gg everyone');
    await page.waitForFunction(() => document.querySelectorAll('.chatfx-particle').length > 0);
    assert.ok((await particleCount(page)) > 0);
  } finally {
    await page.close();
  }
});

test('trigger words only match whole words', async () => {
  const page = await openMockPage();
  try {
    await postChatMessage(page, 'eggs for breakfast');
    await sleep(300);
    assert.equal(await particleCount(page), 0);
  } finally {
    await page.close();
  }
});

test('toggling the overlay off stops effects', async () => {
  const page = await openMockPage();
  try {
    await page.click('#chatfx-toggle');
    assert.equal(await page.textContent('#chatfx-toggle'), 'Off');
    await postChatMessage(page, 'gg');
    await sleep(300);
    assert.equal(await particleCount(page), 0);
  } finally {
    await page.close();
  }
});

test('loading the core twice on one page creates a single overlay', async () => {
  const page = await openMockPage();
  try {
    await page.addScriptTag({ content: coreSource });
    await sleep(100);
    assert.equal(await page.locator('#chatfx-panel').count(), 1);
    assert.equal(await page.locator('#chatfx-layer').count(), 1);
  } finally {
    await page.close();
  }
});

test('settings are restored after a page reload', async () => {
  const page = await openMockPage();
  try {
    await page.click('#chatfx-toggle'); // turn off
    await page.click('[data-level="3"]'); // intensity 3x
  } finally {
    await page.close();
  }

  const reloaded = await openMockPage();
  try {
    assert.equal(await reloaded.textContent('#chatfx-toggle'), 'Off');
    assert.equal(await reloaded.locator('[data-level="3"].active').count(), 1);
  } finally {
    await reloaded.close();
  }
});

test('yields when the v2.3.1 overlay is already on the page', async () => {
  const page = await context.newPage();
  try {
    await page.goto(MOCK_URL);
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.id = 'zcfx-styles'; // the id the v2.3.1 userscript adds
      document.head.appendChild(style);
    });
    await page.addScriptTag({ content: coreSource });
    await sleep(200);
    assert.equal(await page.locator('#chatfx-panel').count(), 0);
    assert.equal(await page.locator('#chatfx-layer').count(), 0);
  } finally {
    await page.close();
  }
});

test('removes its overlay when the v2.3.1 overlay appears later', async () => {
  const page = await openMockPage();
  try {
    assert.equal(await page.locator('#chatfx-panel').count(), 1);
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.id = 'zcfx-styles';
      document.head.appendChild(style);
    });
    await page.waitForFunction(() => !document.querySelector('#chatfx-panel'));
    assert.equal(await page.locator('#chatfx-layer').count(), 0);
    assert.equal(await page.locator('#chatfx-styles').count(), 0);
  } finally {
    await page.close();
  }
});
