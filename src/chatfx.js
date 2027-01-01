// Shared core for every ChatFX build (userscript, Chrome extension, desktop app).
// Edit this file only; run `npm run build` to regenerate the copies.
(function () {
  'use strict';

  // Guard against running twice on the same page (e.g. the desktop app
  // re-injecting after an in-app navigation).
  if (window.__chatfxLoaded) return;
  window.__chatfxLoaded = true;

  // Another ChatFX overlay (the v2.3.1 userscript) draws elements with ids
  // starting "zcfx-". Two overlays on one page fight over the chat, so this
  // build yields to it. Userscript sandboxes don't share window globals, so
  // the check uses the DOM, which they do share.
  function otherOverlayPresent() {
    return !!document.querySelector('[id^="zcfx-"]');
  }
  if (otherOverlayPresent()) return;

  const STORAGE_KEY = 'zoom_chatfx_config_v1';
  const DEFAULT_CONFIG = {
    enabled: true,
    intensity: 1, // 1 = subtle, 2 = lively, 3 = chaos
    collapsed: false,
    pos: { right: 20, top: 76 },
    triggers: {
      gg: 'confetti',
      clap: 'burst:👏',
      fire: 'burst:🔥',
      heart: 'float:❤️',
      lol: 'burst:😂',
      wave: 'float:👋',
      pulse: 'pulse'
    }
  };

  const config = loadConfig();
  const seenMessages = new WeakSet();
  const seenMessageKeys = new Set();

  let overlayRoot = null;
  let fxLayer = null;
  let statusEl = null;
  let chatObserver = null;
  let activeChatContainer = null;

  function loadConfig() {
    try {
      const raw = typeof GM_getValue === 'function'
        ? GM_getValue(STORAGE_KEY, null)
        : localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_CONFIG);
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return {
        ...DEFAULT_CONFIG,
        ...parsed,
        pos: { ...DEFAULT_CONFIG.pos, ...(parsed.pos || {}) },
        triggers: { ...DEFAULT_CONFIG.triggers, ...(parsed.triggers || {}) }
      };
    } catch {
      return structuredClone(DEFAULT_CONFIG);
    }
  }

  function saveConfig() {
    try {
      const serialized = JSON.stringify(config);
      if (typeof GM_setValue === 'function') {
        GM_setValue(STORAGE_KEY, serialized);
      } else {
        localStorage.setItem(STORAGE_KEY, serialized);
      }
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  function injectStyles() {
    if (document.getElementById('chatfx-styles')) return;
    const style = document.createElement('style');
    style.id = 'chatfx-styles';
    style.textContent = `
      #chatfx-layer {
        position: fixed;
        inset: 0;
        pointer-events: none;
        overflow: hidden;
        z-index: 2147483640;
      }

      #chatfx-layer.chatfx-pulse {
        animation: chatfx-screen-pulse 650ms ease-out;
      }

      @keyframes chatfx-screen-pulse {
        0% { box-shadow: inset 0 0 0 0 rgba(99, 102, 241, 0); }
        35% { box-shadow: inset 0 0 90px 18px rgba(99, 102, 241, 0.35); }
        100% { box-shadow: inset 0 0 0 0 rgba(99, 102, 241, 0); }
      }

      .chatfx-particle {
        position: fixed;
        will-change: transform, opacity;
        pointer-events: none;
        user-select: none;
        filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.25));
      }

      @keyframes chatfx-float-up {
        0% {
          opacity: 0;
          transform: translate3d(0, 0, 0) scale(0.7) rotate(0deg);
        }
        15% {
          opacity: 1;
        }
        100% {
          opacity: 0;
          transform: translate3d(var(--dx, 0px), -36vh, 0) scale(1.15) rotate(var(--rot, 12deg));
        }
      }

      @keyframes chatfx-confetti-fall {
        0% {
          opacity: 1;
          transform: translate3d(0, 0, 0) rotate(0deg);
        }
        100% {
          opacity: 0;
          transform: translate3d(var(--dx, 0px), var(--dy, 45vh), 0) rotate(var(--rot, 540deg));
        }
      }

      #chatfx-panel {
        position: fixed;
        z-index: 2147483645;
        width: 248px;
        background: rgba(17, 24, 39, 0.9);
        backdrop-filter: blur(12px);
        color: #f9fafb;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 12px;
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 12px;
        pointer-events: auto;
      }

      .chatfx-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 10px;
        cursor: grab;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        user-select: none;
      }

      .chatfx-header:active {
        cursor: grabbing;
      }

      .chatfx-title {
        display: flex;
        align-items: center;
        gap: 6px;
        font-weight: 600;
        font-size: 12px;
        letter-spacing: 0.02em;
      }

      .chatfx-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: #22c55e;
      }

      .chatfx-dot.paused {
        background: #f59e0b;
      }

      .chatfx-controls {
        display: flex;
        gap: 4px;
      }

      .chatfx-btn {
        background: rgba(255, 255, 255, 0.08);
        color: #f9fafb;
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 6px;
        padding: 3px 7px;
        font-size: 11px;
        cursor: pointer;
      }

      .chatfx-btn:hover {
        background: rgba(255, 255, 255, 0.16);
      }

      .chatfx-btn.active {
        background: #4f46e5;
        border-color: #6366f1;
      }

      .chatfx-body {
        padding: 10px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .chatfx-body.hidden {
        display: none;
      }

      .chatfx-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .chatfx-presets {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 5px;
      }

      .chatfx-status {
        font-size: 11px;
        color: #9ca3af;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    `;
    document.head.appendChild(style);
  }

  function createOverlay() {
    injectStyles();

    if (!fxLayer) {
      fxLayer = document.createElement('div');
      fxLayer.id = 'chatfx-layer';
      document.body.appendChild(fxLayer);
    }

    if (overlayRoot) return;

    const panel = document.createElement('div');
    panel.id = 'chatfx-panel';
    panel.style.top = `${config.pos.top}px`;
    panel.style.right = `${config.pos.right}px`;

    panel.innerHTML = `
      <div class="chatfx-header" title="Drag to move">
        <div class="chatfx-title">
          <span class="chatfx-dot ${config.enabled ? '' : 'paused'}" id="chatfx-dot"></span>
          <span>ChatFX</span>
        </div>
        <div class="chatfx-controls">
          <button class="chatfx-btn ${config.enabled ? 'active' : ''}" id="chatfx-toggle">${config.enabled ? 'On' : 'Off'}</button>
          <button class="chatfx-btn" id="chatfx-collapse">${config.collapsed ? '+' : '–'}</button>
        </div>
      </div>
      <div class="chatfx-body ${config.collapsed ? 'hidden' : ''}" id="chatfx-body">
        <div class="chatfx-row">
          <span>Intensity</span>
          <div style="display:flex;gap:4px;">
            <button class="chatfx-btn ${config.intensity === 1 ? 'active' : ''}" data-level="1">1x</button>
            <button class="chatfx-btn ${config.intensity === 2 ? 'active' : ''}" data-level="2">2x</button>
            <button class="chatfx-btn ${config.intensity === 3 ? 'active' : ''}" data-level="3">3x</button>
          </div>
        </div>
        <div class="chatfx-presets">
          <button class="chatfx-btn" data-fx="confetti">🎉</button>
          <button class="chatfx-btn" data-fx="burst:🔥">🔥</button>
          <button class="chatfx-btn" data-fx="float:❤️">❤️</button>
          <button class="chatfx-btn" data-fx="pulse">⚡</button>
        </div>
        <div class="chatfx-status" id="chatfx-status">Scanning for chat panel…</div>
      </div>
    `;

    document.body.appendChild(panel);
    overlayRoot = panel;
    statusEl = panel.querySelector('#chatfx-status');

    bindPanelEvents(panel);
  }

  function bindPanelEvents(panel) {
    const header = panel.querySelector('.chatfx-header');
    const body = panel.querySelector('#chatfx-body');
    const toggleBtn = panel.querySelector('#chatfx-toggle');
    const collapseBtn = panel.querySelector('#chatfx-collapse');
    const dot = panel.querySelector('#chatfx-dot');

    // Dragging
    let dragState = null;
    header.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      const rect = panel.getBoundingClientRect();
      dragState = {
        startX: e.clientX,
        startY: e.clientY,
        origRight: window.innerWidth - rect.right,
        origTop: rect.top
      };
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragState) return;
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;
      const nextRight = Math.max(8, Math.min(window.innerWidth - panel.offsetWidth - 8, dragState.origRight - dx));
      const nextTop = Math.max(8, Math.min(window.innerHeight - panel.offsetHeight - 8, dragState.origTop + dy));
      panel.style.right = `${nextRight}px`;
      panel.style.top = `${nextTop}px`;
      panel.style.left = 'auto';
      config.pos = { right: Math.round(nextRight), top: Math.round(nextTop) };
    });

    window.addEventListener('mouseup', () => {
      if (!dragState) return;
      dragState = null;
      saveConfig();
    });

    // Enable / Disable
    toggleBtn.addEventListener('click', () => {
      config.enabled = !config.enabled;
      toggleBtn.textContent = config.enabled ? 'On' : 'Off';
      toggleBtn.classList.toggle('active', config.enabled);
      dot.classList.toggle('paused', !config.enabled);
      saveConfig();
    });

    // Collapse
    collapseBtn.addEventListener('click', () => {
      config.collapsed = !config.collapsed;
      body.classList.toggle('hidden', config.collapsed);
      collapseBtn.textContent = config.collapsed ? '+' : '–';
      saveConfig();
    });

    // Intensity
    panel.querySelectorAll('[data-level]').forEach((btn) => {
      btn.addEventListener('click', () => {
        config.intensity = Number(btn.dataset.level);
        panel.querySelectorAll('[data-level]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        saveConfig();
      });
    });

    // Manual test FX
    panel.querySelectorAll('[data-fx]').forEach((btn) => {
      btn.addEventListener('click', () => runEffect(btn.dataset.fx));
    });
  }

  function runEffect(spec) {
    if (!fxLayer) return;
    const mult = config.intensity;

    if (spec === 'pulse') {
      fxLayer.classList.remove('chatfx-pulse');
      void fxLayer.offsetWidth;
      fxLayer.classList.add('chatfx-pulse');
      return;
    }

    if (spec === 'confetti') {
      const colors = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#a855f7', '#ec4899'];
      const count = 18 * mult;
      for (let i = 0; i < count; i++) {
        const el = document.createElement('div');
        el.className = 'chatfx-particle';
        const size = 6 + Math.random() * 8;
        el.style.width = `${size}px`;
        el.style.height = `${size * 0.65}px`;
        el.style.background = colors[i % colors.length];
        el.style.borderRadius = '2px';
        el.style.left = `${15 + Math.random() * 70}vw`;
        el.style.top = `${-10 - Math.random() * 12}vh`;
        el.style.setProperty('--dx', `${(Math.random() - 0.5) * 220}px`);
        el.style.setProperty('--dy', `${45 + Math.random() * 45}vh`);
        el.style.setProperty('--rot', `${(Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 540)}deg`);
        const duration = 1200 + Math.random() * 1100;
        el.style.animation = `chatfx-confetti-fall ${duration}ms cubic-bezier(0.2, 0.8, 0.4, 1) forwards`;
        fxLayer.appendChild(el);
        setTimeout(() => el.remove(), duration + 100);
      }
      return;
    }

    const [kind, glyph = '✨'] = spec.split(':');
    const count = (kind === 'burst' ? 6 : 3) * mult;

    for (let i = 0; i < count; i++) {
      const el = document.createElement('div');
      el.className = 'chatfx-particle';
      el.textContent = glyph;
      el.style.fontSize = `${24 + Math.random() * 18}px`;
      el.style.left = `${20 + Math.random() * 60}vw`;
      el.style.bottom = `${6 + Math.random() * 14}vh`;
      el.style.setProperty('--dx', `${(Math.random() - 0.5) * (kind === 'burst' ? 240 : 90)}px`);
      el.style.setProperty('--rot', `${(Math.random() - 0.5) * 40}deg`);
      const duration = 1100 + Math.random() * 900;
      el.style.animation = `chatfx-float-up ${duration}ms ease-out forwards`;
      fxLayer.appendChild(el);
      setTimeout(() => el.remove(), duration + 100);
    }
  }

  function handleMessageText(text) {
    if (!config.enabled || !text) return;
    const normalized = text.toLowerCase();

    for (const [keyword, fxSpec] of Object.entries(config.triggers)) {
      const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegex(keyword.toLowerCase())}([^a-z0-9]|$)`);
      if (pattern.test(normalized)) {
        runEffect(fxSpec);
      }
    }
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function inspectAddedNode(node) {
    if (!(node instanceof Element)) return;
    if (node.closest('#chatfx-panel, #chatfx-layer')) return;
    if (seenMessages.has(node)) return;

    const text = (node.textContent || '').trim();
    if (!text || text.length > 500) return;

    // Deduplicate rapid re-renders of the same message
    const key = `${text.slice(0, 120)}::${Math.floor(Date.now() / 1500)}`;
    if (seenMessageKeys.has(key)) return;

    seenMessages.add(node);
    seenMessageKeys.add(key);
    if (seenMessageKeys.size > 400) {
      const first = seenMessageKeys.values().next().value;
      seenMessageKeys.delete(first);
    }

    handleMessageText(text);
  }

  function findChatContainer() {
    const selectors = [
      '[class*="chat-message__list"]',
      '[class*="chat-container"]',
      '[aria-label*="Chat" i][role="log"]',
      '[aria-label*="Chat" i] [role="list"]',
      '.chat-box__chat-list',
      '#chat-list-content'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  function attachChatObserver(container) {
    if (activeChatContainer === container) return;

    if (chatObserver) {
      chatObserver.disconnect();
      chatObserver = null;
    }

    activeChatContainer = container;
    if (statusEl) {
      statusEl.textContent = container ? 'Chat hooked (live)' : 'Open Chat panel to hook';
    }

    if (!container) return;

    chatObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const added of m.addedNodes) {
          if (added instanceof Element) {
            inspectAddedNode(added);
            added.querySelectorAll?.('p, span, div, li').forEach((child) => {
              if (child.children.length === 0) inspectAddedNode(child);
            });
          }
        }
      }
    });

    chatObserver.observe(container, { childList: true, subtree: true });
  }

  let shellObserver = null;

  // Remove this build's overlay and stop watching the page, so only the other
  // overlay runs.
  function yieldToOtherOverlay() {
    shellObserver?.disconnect();
    shellObserver = null;
    chatObserver?.disconnect();
    chatObserver = null;
    activeChatContainer = null;
    overlayRoot?.remove();
    overlayRoot = null;
    fxLayer?.remove();
    fxLayer = null;
    statusEl = null;
    document.getElementById('chatfx-styles')?.remove();
  }

  function init() {
    if (otherOverlayPresent()) {
      yieldToOtherOverlay();
      return;
    }

    createOverlay();
    attachChatObserver(findChatContainer());

    // Zoom Web App mounts/unmounts the Chat panel dynamically
    shellObserver = new MutationObserver(() => {
      if (otherOverlayPresent()) {
        yieldToOtherOverlay();
        return;
      }
      const found = findChatContainer();
      if (found && found !== activeChatContainer) {
        attachChatObserver(found);
      } else if (!found && activeChatContainer) {
        attachChatObserver(null);
      }
    });

    // Watch the whole document: the other overlay adds its styles to <head>.
    shellObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  init();
})();