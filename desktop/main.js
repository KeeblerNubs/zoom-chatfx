// Zoom ChatFX desktop app.
//
// A small Electron window that loads the Zoom Web App and injects the same
// ChatFX core used by the userscript and the Chrome extension. Nothing here
// talks to Zoom's API or any ChatFX server.

const { app, BrowserWindow, session, shell } = require('electron');
const { shouldInject, loadCoreSource } = require('./inject');

const START_URL = 'https://zoom.us/join';

// Permissions the Zoom web client needs for a meeting. Everything else is denied.
const ALLOWED_PERMISSIONS = new Set([
  'media', // camera and microphone
  'notifications',
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen',
  'pointerLock'
]);

let mainWindow = null;
let coreSource = null;

// Electron's default user agent says "Electron", and Zoom's web client can
// degrade or refuse to run for unknown browsers. Present it like Chrome.
function chromeUserAgent() {
  return app
    .userAgentFallback
    .replace(/\s?Electron\/\S+/, '')
    .replace(/\s?zoom-chatfx\/\S+/i, '')
    .replace(/\s?Zoom ChatFX\/\S+/i, '');
}

function isZoomUrl(url) {
  return /^https:\/\/([a-z0-9-]+\.)*zoom\.us\//i.test(String(url || ''));
}

function configureSession() {
  const ses = session.defaultSession;

  ses.setUserAgent(chromeUserAgent());

  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });
  ses.setPermissionCheckHandler((_webContents, permission) => ALLOWED_PERMISSIONS.has(permission));
}

function injectChatFx(webContents) {
  if (!coreSource) coreSource = loadCoreSource();
  const url = webContents.getURL();
  if (!shouldInject(url)) return;
  webContents.executeJavaScript(coreSource).catch((err) => {
    console.error('ChatFX: injection failed', err);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    title: 'Zoom ChatFX',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  const { webContents } = mainWindow;

  // Zoom opens some sign-in and meeting flows in popups. Keep Zoom popups
  // inside the app; send everything else to the system browser.
  webContents.setWindowOpenHandler(({ url }) => {
    if (isZoomUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { autoHideMenuBar: true }
      };
    }
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Run the overlay once the Zoom page's DOM exists. The core is guarded
  // against double-loading, so repeated navigations are safe.
  webContents.on('dom-ready', () => injectChatFx(webContents));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(START_URL);
}

// One app instance at a time; a second launch focuses the existing window.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    configureSession();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
