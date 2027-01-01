// Pure helpers for the desktop app. No Electron imports here, so they can be
// tested with plain Node.

const fs = require('node:fs');
const path = require('node:path');

// Same scope as the userscript and extension: the Zoom Web App meeting client.
const ZOOM_WEB_CLIENT = /^https:\/\/([a-z0-9-]+\.)*zoom\.us\/wc\//i;

function shouldInject(url) {
  return ZOOM_WEB_CLIENT.test(String(url || ''));
}

function loadCoreSource() {
  return fs.readFileSync(path.join(__dirname, 'chatfx.js'), 'utf8');
}

module.exports = { shouldInject, loadCoreSource, ZOOM_WEB_CLIENT };
