import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const coreSource = readFileSync(path.join(root, 'src', 'chatfx.js'), 'utf8');

// A minimal stand-in for the Zoom web client's chat panel. The real page is
// not reachable from a test, so we mirror the selector ChatFX looks for.
export const mockZoomChatHtml = `<!doctype html>
<html><head><title>Zoom Meeting (mock)</title></head>
<body>
  <div id="chat-list-content"></div>
</body></html>`;

// Set CHATFX_CHROMIUM to a Chromium binary if Playwright's own is not installed.
export async function launchBrowser(extraArgs = []) {
  return chromium.launch({
    headless: true,
    executablePath: process.env.CHATFX_CHROMIUM || undefined,
    args: extraArgs
  });
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
