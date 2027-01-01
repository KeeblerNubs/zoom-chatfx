// Generates every ChatFX build from the shared core in src/chatfx.js.
//
//   zoom-chatfx.user.js   Tampermonkey / Violentmonkey userscript
//   extension/chatfx.js   Chrome extension content script
//   desktop/chatfx.js     Desktop app content injected into the Zoom web client
//
// The version comes from package.json and is written into the userscript
// header and the extension manifest.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const write = (p, s) => writeFileSync(path.join(root, p), s);

const pkg = JSON.parse(read('package.json'));
const core = read('src/chatfx.js');

const userscriptHeader = `// ==UserScript==
// @name         Zoom ChatFX
// @namespace    https://github.com/chicksonspeed/zoom-chatfx
// @version      ${pkg.version}
// @description  Floating chat effects overlay for the Zoom Web App chat panel.
// @author       chicksonspeed
// @match        https://app.zoom.us/wc/*
// @match        https://*.zoom.us/wc/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==
`;

write('zoom-chatfx.user.js', `${userscriptHeader}\n${core}`);
write('extension/chatfx.js', core);
write('desktop/chatfx.js', core);

const manifestPath = 'extension/manifest.json';
const manifest = JSON.parse(read(manifestPath));
manifest.version = pkg.version;
write(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Built ChatFX ${pkg.version}: userscript, extension, desktop`);
