// Generates the Chrome extension and desktop app from the shared core in
// src/chatfx.js.
//
//   extension/chatfx.js   Chrome extension content script
//   desktop/chatfx.js     Desktop app content injected into the Zoom web client
//
// The version comes from package.json and is written into the extension
// manifest. zoom-chatfx.user.js is not generated: it is maintained by hand
// (currently v2.3.1) and this script leaves it alone.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const write = (p, s) => writeFileSync(path.join(root, p), s);

const pkg = JSON.parse(read('package.json'));
const core = read('src/chatfx.js');

write('extension/chatfx.js', core);
write('desktop/chatfx.js', core);

const manifestPath = 'extension/manifest.json';
const manifest = JSON.parse(read(manifestPath));
manifest.version = pkg.version;
write(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Built ChatFX ${pkg.version}: extension, desktop`);
