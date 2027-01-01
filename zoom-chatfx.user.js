// ==UserScript==
// @name         Zoom ChatFX
// @namespace    https://github.com/chicksonspeed/zoom-chatfx
// @version      2.3.1
// @description  Rich-text ASCII/Unicode chat animations and announcements for the Zoom Web App.
// @author       chicksonspeed
// @match        https://app.zoom.us/wc/*
// @match        https://*.zoom.us/wc/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(function () {
  'use strict';

  // Prevent duplicate overlays when Zoom mounts a same-origin #webclient iframe
  try {
    if (window.top !== window.self && window.top.document && window.top.__ZOOM_CHATFX_ACTIVE__) {
      return;
    }
    window.__ZOOM_CHATFX_ACTIVE__ = true;
  } catch {
    // Cross-origin frame boundary; continue in current frame
  }

  const VERSION = 'v2.3.1';
  const STORAGE_KEY = 'zoom_chatfx_v231_state';
  const PASSCODE_CACHE_KEY = 'zoom_chatfx_cached_pwd';

  const DEFAULT_ANNOUNCE_TEMPLATE =
    'Please read this!\n\n\n{NAME} IS ABOUT TO RESET!\n\n{LINK}\n{LINK}\n{LINK}';

  const RAINBOW = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'];
  const PRIDE6 = ['#ef4444', '#f97316', '#facc15', '#16a34a', '#2563eb', '#9333ea'];

  // Capture passcode immediately before Zoom's SPA router strips query params
  (function cacheJoinLinkPasscode() {
    try {
      const url = new URL(window.location.href);
      const pwd = url.searchParams.get('pwd') || new URLSearchParams(url.hash.replace(/^#/, '')).get('pwd');
      if (pwd) sessionStorage.setItem(PASSCODE_CACHE_KEY, pwd);
    } catch { /* ignore */ }
  })();

  // ---------------------------------------------------------------------------
  // Unicode Text Style Engine ("TEXT STYLE: Auto >")
  // ---------------------------------------------------------------------------
  const TEXT_STYLES = [
    { id: 'auto', label: 'Auto' },
    { id: 'plain', label: 'Plain' },
    { id: 'bold', label: 'Bold' },
    { id: 'italic', label: 'Italic' },
    { id: 'script', label: 'Script' },
    { id: 'fraktur', label: 'Fraktur' },
    { id: 'doublestruck', label: 'Double-struck' },
    { id: 'monospace', label: 'Monospace' },
    { id: 'smallcaps', label: 'Small Caps' },
    { id: 'fullwidth', label: 'Fullwidth' },
    { id: 'circled', label: 'Circled' },
    { id: 'squared', label: 'Squared' }
  ];

  function mapAlphaRange(str, upperBase, lowerBase, digitBase, overrides = {}) {
    let out = '';
    for (const ch of str) {
      if (overrides[ch]) { out += overrides[ch]; continue; }
      const code = ch.codePointAt(0);
      if (upperBase && code >= 65 && code <= 90) {
        out += String.fromCodePoint(upperBase + (code - 65));
      } else if (lowerBase && code >= 97 && code <= 122) {
        out += String.fromCodePoint(lowerBase + (code - 97));
      } else if (digitBase && code >= 48 && code <= 57) {
        out += String.fromCodePoint(digitBase + (code - 48));
      } else {
        out += ch;
      }
    }
    return out;
  }

  function transformTextStyle(str, styleId) {
    if (!str || styleId === 'auto' || styleId === 'plain') return str;
    switch (styleId) {
      case 'bold':
        return mapAlphaRange(str, 0x1D5D4, 0x1D5EE, 0x1D7EC);
      case 'italic':
        return mapAlphaRange(str, 0x1D608, 0x1D622, null);
      case 'script':
        return mapAlphaRange(str, 0x1D4D0, 0x1D4EA, null);
      case 'fraktur':
        return mapAlphaRange(str, 0x1D504, 0x1D51E, null, {
          C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ'
        });
      case 'doublestruck':
        return mapAlphaRange(str, 0x1D538, 0x1D552, 0x1D7D8, {
          C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ'
        });
      case 'monospace':
        return mapAlphaRange(str, 0x1D670, 0x1D68A, 0x1D7F6);
      case 'fullwidth':
        return [...str].map((c) => {
          const k = c.charCodeAt(0);
          if (c === ' ') return ' ';
          return (k >= 33 && k <= 126) ? String.fromCharCode(0xFF01 + (k - 33)) : c;
        }).join('');
      case 'circled':
        return mapAlphaRange(str, 0x24B6, 0x24D0, null);
      case 'squared':
        return mapAlphaRange(str.toUpperCase(), 0x1F130, null, null);
      case 'smallcaps': {
        const sc = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ';
        return [...str].map((c) => {
          const idx = c.toLowerCase().charCodeAt(0) - 97;
          return (idx >= 0 && idx < 26) ? sc[idx] : c;
        }).join('');
      }
      default:
        return str;
    }
  }

  // ---------------------------------------------------------------------------
  // Rich Span / Frame Helpers
  // ---------------------------------------------------------------------------
  const S = (t, c = '#f3f4f6', opts = {}) => ({
    t: String(t),
    c,
    b: Boolean(opts.b),
    i: Boolean(opts.i),
    u: Boolean(opts.u),
    bg: opts.bg || null
  });

  const L = (...parts) => parts.map((p) => (typeof p === 'string' ? S(p) : p));

  function rainbowLine(text, phase = 0, opts = {}) {
    return [...text].map((ch, idx) =>
      S(ch, ch.trim() ? RAINBOW[(idx + phase) % RAINBOW.length] : '#f3f4f6', opts)
    );
  }

  function padCenter(str, width) {
    const len = [...str].length;
    if (len >= width) return str;
    const left = Math.floor((width - len) / 2);
    return ' '.repeat(left) + str + ' '.repeat(width - len - left);
  }

  // Compact 4-row dot-matrix pixel font for LED Sign & Countdown
  const PIXEL_FONT = {
    A: [' ▄▄ ', '█▄▄█', '█  █', '▀  ▀'], B: ['██▄ ', '██▄▀', '█  █', '▀▀▀ '],
    C: [' ▄▄▀', '█   ', '█   ', ' ▀▀▄'], D: ['██▄ ', '█  █', '█  █', '▀▀▀ '],
    E: ['▄▄▄▄', '█▄▄ ', '█   ', '▀▀▀▀'], F: ['▄▄▄▄', '█▄▄ ', '█   ', '▀   '],
    G: [' ▄▄▀', '█ ▄▄', '█  █', ' ▀▀ '], H: ['█  █', '████', '█  █', '▀  ▀'],
    I: ['▄▄▄', ' █ ', ' █ ', '▀▀▀'], J: ['  ▄█', '   █', '█  █', ' ▀▀ '],
    K: ['█ ▄▀', '██  ', '█ ▀▄', '▀  ▀'], L: ['█   ', '█   ', '█   ', '▀▀▀▀'],
    M: ['█▄ ▄█', '█ ▀ █', '█   █', '▀   ▀'], N: ['█▄  █', '█ ▀▄█', '█   █', '▀   ▀'],
    O: [' ▄▄ ', '█  █', '█  █', ' ▀▀ '], P: ['██▄ ', '█▄▄▀', '█   ', '▀   '],
    Q: [' ▄▄ ', '█  █', '█ ▄█', ' ▀▀▀'], R: ['██▄ ', '█▄▄▀', '█ ▀▄', '▀  ▀'],
    S: [' ▄▄▀', ' ▀▀▄', '   █', '▄▄▀ '], T: ['▄▄▄▄▄', '  █  ', '  █  ', '  ▀  '],
    U: ['█  █', '█  █', '█  █', ' ▀▀ '], V: ['█  █', '█  █', ' ▀▄▀', '  ▀ '],
    W: ['█   █', '█ ▄ █', '█▀ ▀█', '▀   ▀'], X: ['▀▄ ▄▀', '  █  ', '▄▀ ▀▄', '▀   ▀'],
    Y: ['▀▄ ▄▀', '  █  ', '  █  ', '  ▀  '], Z: ['▄▄▄▄', '  ▄▀', '▄▀  ', '▀▀▀▀'],
    '0': [' ▄▄ ', '█  █', '█  █', ' ▀▀ '], '1': [' ▄█ ', '  █ ', '  █ ', '▄▄█▄'],
    '2': ['▄▄▀ ', '  ▄▀', '▄▀  ', '▀▀▀▀'], '3': ['▄▄▀ ', ' ▀▀▄', '   █', '▄▄▀ '],
    '4': ['█  █', '▀▀▀▀', '   █', '   ▀'], '5': ['▄▄▄▄', '█▄▄ ', '   █', '▄▄▀ '],
    '6': [' ▄▄ ', '█▄▄ ', '█  █', ' ▀▀ '], '7': ['▄▄▄▄', '  ▄▀', ' ▄▀ ', ' ▀  '],
    '8': [' ▄▄ ', ' ▀▀ ', '█  █', ' ▀▀ '], '9': [' ▄▄ ', '█▄▄█', '   █', ' ▀▀ '],
    '!': ['█', '█', ' ', '▀'], "'": ['▀', ' ', ' ', ' '], ' ': ['   ', '   ', '   ', '   '],
    '-': ['   ', '▄▄▄', '   ', '   '], '.': [' ', ' ', ' ', '▄']
  };

  function buildDotBannerRows(text) {
    const clean = (text || 'LETS PARTY').toUpperCase();
    const rows = ['', '', '', ''];
    for (const ch of clean) {
      const glyph = PIXEL_FONT[ch] || PIXEL_FONT[' '];
      for (let r = 0; r < 4; r++) {
        const dotRow = glyph[r].replace(/[█▄▀]/g, '∷').replace(/ /g, '  ');
        rows[r] += dotRow + '  ';
      }
    }
    return rows;
  }

  function splitTwoWords(caption, fallbackA, fallbackB) {
    const parts = (caption || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return [parts[0].toUpperCase(), parts.slice(1).join(' ').toUpperCase()];
    return [fallbackA, fallbackB];
  }

  // ---------------------------------------------------------------------------
  // Complete 78-Effect Library (Exact Categories, Counts & Visuals)
  // 14 Party + 9 Pride + 9 Clouds & smoke + 7 Motion + 5 Colour + 7 Type + 20 Patterns + 7 Christmas = 78
  // ---------------------------------------------------------------------------
  const EFFECTS = [
    // ==================== PARTY (14) ====================
    {
      id: 'dance-floor', name: 'Dance Floor', category: 'Party',
      desc: 'Lit club floor tiles flashing beneath your text', defaultCaption: "LET'S PARTY", frames: 8,
      render(cap, f) {
        const tiles = ['#16a34a', '#9333ea', '#dc2626', null, '#16a34a', '#7c3aed', null, '#ea580c'];
        const chars = [...cap];
        return [
          L(''),
          chars.map((ch, i) => {
            const bg = ch === ' ' ? tiles[(i + f) % tiles.length] : tiles[(i * 3 + f) % tiles.length];
            return S(ch, '#ffffff', { b: true, bg });
          }),
          L('')
        ];
      }
    },
    {
      id: 'dance-pad', name: 'Dance Pad', category: 'Party',
      desc: 'Arcade rhythm arrows lighting up on the beat', defaultCaption: "LET'S PARTY", frames: 8,
      render(cap, f) {
        const dirs = ['←', '↓', '↑', '→'];
        const active = f % 4;
        const row1 = [];
        dirs.forEach((d, idx) => {
          if (idx > 0) row1.push(S('  '));
          if (idx === active) row1.push(S(`[${d}]`, '#ec4899', { b: true })); else row1.push(S(`·${d}·`, '#e5e7eb'));
        });
        const slashPad = ' '.repeat(2 + active * 5);
        return [row1, L(S(slashPad + '▰', '#f9fafb', { b: true })), L(S(cap, '#ffffff', { b: true }))];
      }
    },
    {
      id: 'disco-ball', name: 'Disco Ball', category: 'Party',
      desc: 'A turning mirror ball throwing sparkles', defaultCaption: "LET'S DANCE", frames: 8,
      render(cap, f) {
        const glints = ['#ef4444', '#22c55e', '#38bdf8', '#facc15', '#ec4899'];
        const g1 = glints[f % glints.length];
        const g2 = glints[(f + 2) % glints.length];
        const dA = f % 2 === 0 ? '⠇⠋⠇⠋' : '⠋⠇⠋⠇';
        const dB = f % 2 === 0 ? '⠸⠴⠸⠴⠸' : '⠴⠸⠴⠸⠴';
        return [
          L(S('         ⋮         ', '#e5e7eb')),
          L(S('      · ', g1), S(dA, '#e5e7eb'), S(' ·     ', g2)),
          L(S('    ', '#fff'), S(dB + '⠇', '#f3f4f6'), S('✦', g1)),
          L(S('   ', '#fff'), S('✦', g2), S(dB + '⠋', '#e5e7eb')),
          L(S('      ', '#fff'), S(dA, '#d1d5db'), S('  ·  ', g1)),
          L(S('   ' + cap, '#8b5cf6', { b: true }))
        ];
      }
    },
    {
      id: 'mirror-ball', name: 'Mirror Ball', category: 'Party',
      desc: 'Mosaic disco facets glinting neon colours', defaultCaption: "LET'S PARTY", frames: 8,
      render(cap, f) {
        const c = (n) => ['#eab308', '#a855f7', '#ec4899', '#f97316', '#38bdf8'][(n + f) % 5];
        return [
          L(S('      │      ', '#9ca3af')),
          L(S('    ┌', '#e5e7eb'), S('▓▒', c(0)), S('┐    ', '#e5e7eb')),
          L(S('   ', '#fff'), S('█', c(1)), S('▓', c(2)), S('▒', c(3)), S('█', c(4))),
          L(S('    └', '#e5e7eb'), S('▒▓', c(2)), S('┘  ✧ ', '#facc15')),
          L(S(f % 2 ? '  ✧          ·' : '     ·    ✧   ', '#e5e7eb')),
          L(S('  ' + cap, '#ffffff', { b: true }))
        ];
      }
    },
    {
      id: 'club-lasers', name: 'Club Lasers', category: 'Party',
      desc: 'Sweeping neon laser beams cutting the dark', defaultCaption: "LET'S PARTY", frames: 8,
      render(cap, f) {
        const p = f % 4;
        const b = '#3b82f6', m = '#ec4899';
        return [
          L(S(' '.repeat(2 + p) + '/', b, { b: true }), S(' '.repeat(8 - p) + '\\', m, { b: true })),
          L(S(' '.repeat(6 - p) + '/', b, { b: true }), S(' '.repeat(4 + p) + '\\', m, { b: true })),
          L(S(p % 2 ? ' \\      /    ' : '   /      \\  ', p % 2 ? m : b, { b: true })),
          L(S(cap, '#ffffff', { b: true }))
        ];
      }
    },
    {
      id: 'confetti', name: 'Confetti', category: 'Party',
      desc: 'Colorful party shapes tumbling around your text', defaultCaption: "LET'S PARTY", frames: 10,
      render(cap, f) {
        const g = ['●', '■', '★', '▲', '♥', '◆'];
        const row = (seed) => L(
          S(' '.repeat((seed + f) % 4) + g[(seed + f) % 6], RAINBOW[(seed + f) % 7]),
          S(' '.repeat(4 + ((seed * 2 + f) % 5)) + g[(seed + 2 + f) % 6], RAINBOW[(seed + 3 + f) % 7]),
          S(' '.repeat(3) + g[(seed + 4 + f) % 6], RAINBOW[(seed + 5 + f) % 7])
        );
        return [row(1), row(3), L(S('  ' + cap, '#ffffff', { b: true })), row(5)];
      }
    },
    {
      id: 'confetti-cannon', name: 'Confetti Cannon', category: 'Party',
      desc: 'Party popper blasting gems into the air', defaultCaption: "LET'S PARTY", frames: 10,
      render(cap, f) {
        const top = L(
          S('  ✶ ', '#facc15'), S(' ◆ ', '#ec4899'), S(' ✺ ', '#a855f7'),
          S(' ◆ ', '#facc15'), S(' ✶ ', '#22c55e'), S(' ◆', '#8b5cf6')
        );
        const mid = L(
          S('    ▪ ', '#38bdf8'), S(' ✦ ', '#22c55e'), S(' ▪ ', '#f59e0b'), S(' ✦', '#ec4899')
        );
        const blank = L('');
        const stage = f % 3 === 0 ? [blank, top, mid] : f % 3 === 1 ? [top, mid, blank] : [top, blank, mid];
        return [
          ...stage,
          L(S('└──────────────────┘', '#9ca3af')),
          L(S(cap, '#ffffff', { b: true }))
        ];
      }
    },
    {
      id: 'fireworks', name: 'Fireworks', category: 'Party',
      desc: ' Pyrotechnic shells bursting across the sky', defaultCaption: "LET'S GET LIT", frames: 10,
      render(cap, f) {
        const c1 = RAINBOW[f % 7], c2 = RAINBOW[(f + 3) % 7];
        if (f % 3 === 0) {
          return [
            L(S('           ·    ', c2)),
            L(S('     :          ', '#e5e7eb')),
            L(S('          ·     ', '#facc15')),
            L(S(cap, '#ffffff', { b: true }))
          ];
        }
        return [
          L(S('   · ✦ ·     *  ', c1)),
          L(S('  ✦  ●  ✦  · ✺ ·', c2)),
          L(S('   · ✦ ·     *  ', c1)),
          L(S(cap, '#ffffff', { b: true }))
        ];
      }
    },
    {
      id: 'vip-rope', name: 'VIP Rope', category: 'Party',
      desc: 'Velvet stanchions parting for the guest list', defaultCaption: 'GUEST LIST', frames: 8,
      render(cap, f) {
        const gap = [2, 4, 6, 8, 8, 6, 4, 2][f % 8];
        const bar = '━'.repeat(Math.max(2, 7 - Math.floor(gap / 2)));
        return [
          L(S('🟡', '#facc15'), S(bar, '#ef4444', { b: true }), S(' '.repeat(gap)), S(bar, '#ef4444', { b: true }), S('🟡', '#facc15')),
          L(S(`〖  ${cap}  〗`, '#f9fafb', { b: true })) ]; } }, { id: 'record-scratch', name: 'Record Scratch', category: 'Party', desc: 'Turntable decks scrubbing back on the beat', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const scratch = f \% 3 === 1; return [ L(S(scratch ? '          \\   ' : '           \\  ', '#8b5cf6')), L(S('  ◎', '#9ca3af'), S('●', '#ec4899'), S('◎    ┘  ', '#9ca3af')), L(S(scratch ? '◄◄ SCRATCH ►' : '◄   PLAY   ►', '#e5e7eb', { b: scratch })), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'graphic-eq', name: 'Graphic EQ', category: 'Party', desc: '8-band spectrum analyzer peaking to the rhythm', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const heights = [0, 1, 2, 3, 4, 5, 6, 7].map((col) => 1 + ((col * 3 + f * 2) \% 6)); const rowColors = ['#ef4444', '#f97316', '#facc15', '#16a34a', '#16a34a', '#15803d']; const lines = []; for (let r = 0; r < 6; r++) { const level = 6 - r; const spans = []; heights.forEach((h, idx) => { if (idx > 0) spans.push(S(' ')); if (h >= level) spans.push(S('█', rowColors[r])); else if (h + 1 === level) spans.push(S('▫', '#e5e7eb')); else spans.push(S('▒', '#374151')); }); lines.push(spans); } if (cap) lines.push(L(S(cap, '#ffffff', { b: true }))); return lines; } }, { id: 'led-sign', name: 'LED Sign', category: 'Party', desc: 'Giant pixel letters scroll past', defaultCaption: "LET'S PARTY", frames: 28, render(cap, f) { const banner = buildDotBannerRows(cap + '   '); const total = banner[0].length \vert{}\vert{} 1; const win = 22; const offset = Math.floor((f / 28) * total); const rail = L(S('·· ·· ·· ·· ·· ·· ·· ··', '#f59e0b')); const mid = banner.map((rowStr, rIdx) => { const doubled = rowStr + rowStr; const slice = doubled.slice(offset, offset + win); return [...slice].map((ch, i) => S(ch, ch === ' ' ? '#9ca3af' : RAINBOW[(i + rIdx + f) \% 7], { b: true }) ); }); return [rail, ...mid, rail]; } }, { id: 'countdown', name: 'Countdown', category: 'Party', desc: 'Dot-matrix numbers counting down inside a ring', defaultCaption: "LET'S PARTY", frames: 12, render(cap, f) { if (f >= 9) { return [ L(S('  ·  ·  ✦  ·  ·  ', '#22c55e')), L(S(' ·               ·', '#22c55e')), L(S('   ' + cap + '   ', '#facc15', { b: true })), L(S('  ·  ·  ✦  ·  ·  ', '#22c55e')) ]; } const num = String(3 - Math.floor(f / 3)); const g = PIXEL_FONT[num]; return g.map((row, idx) => L( S(idx === 1 \vert{}\vert{} idx === 2 ? '·  ' : ' · ', '#e5e7eb'), S(row.replace(/[█▄▀]/g, '∷'), '#22c55e', { b: true }), S(idx === 1 \vert{}\vert{} idx === 2 ? '  ·' : ' · ', '#22c55e') )); } }, { id: 'bass-countdown', name: 'Bass Countdown', category: 'Party', desc: 'Symmetric sub-bass bars counting down to DROP', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { if (f >= 6) { return [ L(S('▂▄▆█ ', '#ec4899'), S('DROP', '#f9fafb', { b: true }), S(' █▆▄▂', '#ec4899')), L(S(cap, '#ffffff', { b: true })) ]; } const n = 3 - Math.floor(f / 2); const barsL = f \% 2 === 0 ? '▂▃▅█' : '▁▂▄▆'; const barsR = f \% 2 === 0 ? '█▅▃▂' : '▆▄▂▁'; return [ L(S(barsL + ' ', '#e5e7eb'), S(String(n), '#a855f7', { b: true }), S(' ' + barsR, '#e5e7eb')), L(S(cap, '#9ca3af')) ]; } },  // ==================== PRIDE (9) ==================== { id: 'rainbow', name: 'Rainbow', category: 'Pride', desc: 'Bold spectrum colours flowing across your caption', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { return [L(''), rainbowLine(cap, f, { b: true }), L('')]; } }, { id: 'rainbow-wall', name: 'Rainbow Wall', category: 'Pride', desc: 'Four stacked italic rows of shifting pride waves', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { return [0, 1, 2, 3].map((row) => rainbowLine(cap, f + row * 2, { b: true, i: true })); } }, { id: 'pride-flag', name: 'Pride Flag', category: 'Pride', desc: 'A waving six-stripe flag', defaultCaption: 'LOVE IS LOVE', frames: 12, render(cap, f) { const shades = ['█', '█', '█', '▓', '▒', '▓', '█', '█', '▓', '▒', '░', '▓']; const lines = PRIDE6.map((color, r) => { let stripe = ''; for (let c = 0; c < 14; c++) { stripe += shades[(c + f + r) \% shades.length]; } return L(S('│ ', '#f9fafb', { b: true }), S(stripe, color)); }); lines.push(L(S('│', '#f9fafb', { b: true }))); lines.push(rainbowLine(cap, f, { b: true })); return lines; } }, { id: 'pride-banner', name: 'Pride Banner', category: 'Pride', desc: 'Six staggered block stripes unfurling on a pole', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const activeRows = Math.min(6, 2 + (f \% 6)); const lines = PRIDE6.map((col, idx) => { if (idx >= activeRows) return L(S('│', '#d1d5db')); const indent = ' '.repeat(idx \% 3); const blocks = '■'.repeat(4 + (idx \% 3)); return L(S('│ ', '#d1d5db'), S(indent + blocks, col)); }); lines.push(L(S('  ' + cap, '#ffffff', { b: true }))); return lines; } }, { id: 'pride-heart', name: 'Pride Heart', category: 'Pride', desc: 'A beating rainbow heart', defaultCaption: 'LOVE IS LOVE', frames: 8, render(cap, f) { const big = f \% 2 === 0; const shape = big ? ['  ⣿⣿⠿⠿  ⠿⠿⣿⣿  ', ' ⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿ ', ' ⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿ ', '  ⣿⣿⣿⣿⣿⣿⣿⣿  ', '    ⣿⣿⣿⣿⣿⣿    ', '      ⣿⣿      '] : ['   ⣿⠿  ⠿⣿   ', '  ⣿⣿⣿⣿⣿⣿⣿  ', '  ⣿⣿⣿⣿⣿⣿⣿  ', '   ⣿⣿⣿⣿⣿   ', '     ⣿⣿⣿     ', '      ⣿      ']; const lines = shape.map((row, idx) => L(S(row, PRIDE6[idx]))); lines.push(rainbowLine('  ' + cap, f, { b: true })); return lines; } }, { id: 'heart-beat', name: 'Heart Beat', category: 'Pride', desc: 'Neon pink hearts pulsing above your message', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const up = f \% 2 === 0; return [ L(S(up ? '  ♥     ♥  ' : '    ♥     ♥', '#ec4899', { b: true })), L(S(up ? '     ♥     ' : '  ♥        ', '#f43f5e', { b: true })), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'fan-snap', name: 'Fan Snap', category: 'Pride', desc: 'Hot-pink clack fan snapping wide open', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { if (f \% 4 === 0) { return [ L(S('      │      ', '#ec4899', { b: true })), L(S('      │      ', '#ec4899', { b: true })), L(S('      ╵      ', '#ec4899', { b: true })), L(S(cap, '#ffffff', { b: true })) ]; } return [ L(S(' ┌──────────┐ ', '#ec4899', { b: true })), L(S('  \\ \\ │ │ / / ', '#ec4899', { b: true })), L(S('    \\ │ /    ', '#ec4899', { b: true })), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'vogue-runway', name: 'Vogue Runway', category: 'Pride', desc: 'Strutting and posing down a lit catwalk', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const pos = [2, 5, 8, 11, 13, 13, 10, 7, 4, 2][f \% 10]; return [ L(S('✦════════════════✦', '#f9fafb')), L(S(' '.repeat(pos) + '◆', '#ec4899', { b: true })), L(S('╚════════════════╝', '#d1d5db')), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'kiss-relay', name: 'Kiss Relay', category: 'Pride', desc: 'Blowing kisses and hearts across the room', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const pad = ' '.repeat(1 + (f \% 7)); return [ L(S(pad + '💋 ', '#ef4444'), S('♥ ', '#f9fafb'), S('💋', '#ef4444')), L(S(cap, '#ffffff', { b: true })) ]; } },  // ==================== CLOUDS & SMOKE (9) ==================== { id: 'cloud-nine', name: 'Cloud Nine', category: 'Clouds & smoke', desc: 'Drifting through dotted clouds and golden sparks', defaultCaption: 'ON CLOUD NINE', frames: 10, render(cap, f) { const shift = ' '.repeat(f \% 5); return [ L(S(' ∷   ', '#e5e7eb'), S('   ·   ', '#facc15')), L(S(' ∷∷  ' + shift + '  ⣠⣤⣤⣄ ', '#f3f4f6')), L(S('     ' + shift + ' ⣿⣿⣿⠿⣿⣿', '#e5e7eb'), S(' ·', '#f59e0b')), L(S(cap, '#2563eb', { b: true, i: true })) ]; } }, { id: 'cloud-drift', name: 'Cloud Drift', category: 'Clouds & smoke', desc: 'Soft outlined clouds floating with notes and stars', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const s1 = ' '.repeat(6 - (f \% 5)); const s2 = ' '.repeat(1 + (f \% 5)); return [ L(S(s1 + '( ☁ ) ✧', '#e5e7eb')), L(S('  ' + cap, '#ffffff', { b: true })), L(S(s2 + '( ☁ ) ♪ ⋆', '#d1d5db')) ]; } }, { id: 'cloud-curtain', name: 'Cloud Curtain', category: 'Clouds & smoke', desc: 'Stage clouds parting to reveal your caption', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const open = [0, 2, 4, 6, 8, 8, 6, 4, 2, 0][f \% 10]; const gap = ' '.repeat(2 + open); return [ L(S('  ☁' + gap + '☁  ', '#f9fafb')), L(S(open >= 4 ? '  ' + cap + '  ' : '    · · ·    ', '#ffffff', { b: true })), L(S('  ☁' + gap + '☁  ', '#f9fafb')) ]; } }, { id: 'smoke-rings', name: 'Smoke Rings', category: 'Clouds & smoke', desc: 'Expanding dotted smoke rings drifting upward', defaultCaption: 'PUFF PUFF PASS', frames: 10, render(cap, f) { const rings = [ '       · · ·       ', '     ·       ·     ', '       · · ·       ' ]; return [ L(S(' '.repeat(f \% 4) + rings[0], '#e5e7eb')), L(S(' '.repeat(f \% 4) + rings[1], '#d1d5db')), L(S('    ┌cdots┐'.replace('cdots', '····'), '#e5e7eb')), L(S('····┘', '#f97316')), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'smoke-trail', name: 'Smoke Trail', category: 'Clouds & smoke', desc: 'Velvet violet rings floating into the night', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const p = f \% 5; return [ L(S(' '.repeat(8 + p) + '◯', '#a855f7', { b: true })), L(S(' '.repeat(5 + p) + '·   ◌', '#8b5cf6')), L(S(' '.repeat(2 + p) + '∘', '#c084fc')), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'hotbox', name: 'Hotbox', category: 'Clouds & smoke', desc: 'Dense swirling haze filling the entire stage', defaultCaption: 'HOTBOX', frames: 10, render(cap, f) { const w1 = f \% 2 ? '  ·  ∷   ·  ∷  · ' : ' ∷  ·   ∷  ·   ∷ '; const w2 = f \% 2 ? ' ∷   ·  ∷   ·  ∷ ' : '  · ∷    ·  ∷ ·  '; return [ L(S(w1, '#e5e7eb')), L(S(' ∷ ', '#d1d5db'), S(cap, '#ffffff', { b: true }), S('  ∷ ·', '#e5e7eb')), L(S(w2, '#d1d5db')) ]; } }, { id: 'fog-machine', name: 'Fog Machine', category: 'Clouds & smoke', desc: 'Stage chiller blasting plumes of low-lying mist', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const len = 2 + (f \% 8); const plume = '▓▒░'.repeat(3).slice(0, len); return [ L(S('│', '#e5e7eb'), S(plume, '#3b82f6')), L(S('│', '#e5e7eb'), S(' ' + plume, '#64748b')), L(S('│', '#e5e7eb')), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'lava-lamp', name: 'Lava Lamp', category: 'Clouds & smoke', desc: 'Warm amber wax blobs drifting in violet glow', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const row = (shift, cBlob) => { const pos = (shift + f) \% 9; return L( S('░'.repeat(pos), '#581c87'), S('▒██▒', cBlob), S('░'.repeat(Math.max(1, 10 - pos)), '#4c1d95') ); }; return [ row(1, '#f59e0b'), row(5, '#ea580c'), row(3, '#eab308'), row(7, '#d97706'), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'drop-and-splash', name: 'Drop & Splash', category: 'Clouds & smoke', desc: 'A falling droplet rippling across blue water', defaultCaption: 'SPLASH!', frames: 10, render(cap, f) { const hit = f \% 5 >= 2; return [ L(S(!hit ? '        ·        ' : '     ·     ·     ', '#f9fafb')), L(S(hit ? '   ·  ▄   ▄  ·   ' : '                 ', '#38bdf8')), L(S('·················', '#2563eb', { b: true })), L(S(cap, '#ffffff', { b: true })) ]; } },  // ==================== MOTION (7) ==================== { id: 'slide', name: 'Slide', category: 'Motion', desc: 'Caption gliding smoothly across the line', defaultCaption: "LET'S PARTY", frames: 12, render(cap, f) { const offset = Math.abs(6 - (f \% 12)) * 2; return [L(''), L(S(' '.repeat(offset) + cap, '#f9fafb')), L('')]; } }, { id: 'marquee', name: 'Marquee', category: 'Motion', desc: 'Continuous ticker loop inside vertical rails', defaultCaption: "LET'S PARTY", frames: 14, render(cap, f) { const belt = `${cap}   ✦   `;
        const doubled = belt + belt + belt;
        const pos = f % belt.length;
        const slice = doubled.slice(pos, pos + Math.max(14, belt.length));
        return [L(''), L(S('│', '#e5e7eb'), S(slice, '#ffffff'), S('│', '#e5e7eb')), L('')];
      }
    },
    {
      id: 'sine-wave', name: 'Sine Wave', category: 'Motion',
      desc: 'Rainbow letters riding a moving wave', defaultCaption: "LET'S PARTY", frames: 10,
      render(cap, f) {
        const chars = [...cap.slice(0, 18)];
        const grid = Array.from({ length: 5 }, () => []);
        chars.forEach((ch, idx) => {
          const y = Math.round(2 + 1.8 * Math.sin((idx + f) * 0.75));
          for (let r = 0; r < 5; r++) {
            grid[r].push(r === y ? S(ch + ' ', RAINBOW[(idx + f) % 7], { b: true }) : S('  '));
          }
        });
        return grid;
      }
    },
    {
      id: 'typewriter', name: 'Typewriter', category: 'Motion',
      desc: 'Typed out live with a blinking green block cursor', defaultCaption: "LET'S PARTY", frames: 14,
      render(cap, f) {
        const chars = [...cap];
        const count = Math.min(chars.length, Math.ceil(((f + 1) / 11) * chars.length));
        const shown = chars.slice(0, count).join('');
        const cursorOn = f < 11 || f % 2 === 0;
        return [L(''), L(S('  ' + shown, '#ffffff'), S(cursorOn ? '█' : ' ', '#22c55e')), L('')];
      }
    },
    {
      id: 'spinner', name: 'Spinner', category: 'Motion',
      desc: 'Rotary terminal glyph locking each letter in', defaultCaption: "LET'S PARTY", frames: 12,
      render(cap, f) {
        const spin = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
        const chars = [...cap];
        const count = Math.min(chars.length, Math.floor(((f + 1) / 12) * (chars.length + 1)));
        const tail = count < chars.length ? spin[f % spin.length] : '';
        return [L(''), L(S('  ' + chars.slice(0, count).join(''), '#ffffff'), S(tail, '#38bdf8')), L('')];
      }
    },
    {
      id: 'bass-drop', name: 'Bass Drop', category: 'Motion',
      desc: 'Heavy caption slamming down onto a sub-wave', defaultCaption: "LET'S PARTY", frames: 8,
      render(cap, f) {
        const y = [0, 0, 1, 2, 2, 1, 2, 2][f % 8];
        const rows = [L(''), L(''), L('')];
        rows[y] = L(S('   ' + cap, '#f97316', { b: true }));
        rows.push(L(S(y === 2 ? ' ▂▃▅▃▂     ' : ' ▁▂▃▂▁     ', '#a855f7', { b: true })));
        return rows;
      }
    },
    {
      id: 'rocket-launch', name: 'Rocket Launch', category: 'Motion',
      desc: 'Ignition and vertical liftoff from the pad', defaultCaption: 'LIFTOFF', frames: 10,
      render(cap, f) {
        const altitude = Math.min(3, Math.floor(f / 2));
        const stage = [L(''), L(''), L(''), L('')];
        const rRow = 3 - altitude;
        stage[rRow] = L(S('      🚀      '));
        if (rRow + 1 < 4) stage[rRow + 1] = L(S('      🔥      '));
        if (rRow + 2 < 4) stage[rRow + 2] = L(S('      💨      '));
        return [
          ...stage,
          L(S('  ──────────  ', '#f97316')),
          L(S('  ' + cap, '#22c55e', { b: true }))
        ];
      }
    },

    // ==================== COLOUR (5) ====================
    {
      id: 'pulse', name: 'Pulse', category: 'Colour',
      desc: 'Breathing crimson, scarlet, and neon rose glow', defaultCaption: "LET'S PARTY", frames: 8,
      render(cap, f) {
        const hues = ['#7f1d1d', '#b91c1c', '#ef4444', '#f43f5e', '#ef4444', '#dc2626', '#991b1b', '#ef4444'];
        return [L(''), L(S(cap, hues[f % 8], { b: true })), L('')];
      }
    },
    {
      id: 'fire', name: 'Fire', category: 'Colour',
      desc: 'Flickering ember, orange, and bright flame gold', defaultCaption: "LET'S PARTY", frames: 8,
      render(cap, f) {
        const flame = ['#ef4444', '#f97316', '#facc15', '#ea580c'];
        const mid = [...cap].map((ch, i) => S(ch, flame[(i + f) % 4], { b: true }));
        return [L(''), [S('♨️'), ...mid, S('🔥')], L('')];
      }
    },
    {
      id: 'sparkle', name: 'Sparkle', category: 'Colour',
      desc: 'Twinkling golden stars framing your text', defaultCaption: "LET'S PARTY", frames: 8,
      render(cap, f) {
        const top = f % 2 === 0 ? '      ✦✶      ✦★·' : '  ★·      ✦✶     ';
        const bot = f % 2 === 0 ? '  ★·      ✦✶✦    ' : '      ✦✶✦     ★· ';
        return [
          L(S(top, '#facc15')),
          L(S('  ' + cap, '#ffffff', { b: true })),
          L(S(bot, '#facc15'))
        ];
      }
    },
    {
      id: 'highlighter', name: 'Highlighter', category: 'Colour',
      desc: 'Sweeping violet underline spotlight across text', defaultCaption: "LET'S PARTY", frames: 10,
      render(cap, f) {
        const chars = [...cap];
        const win = Math.max(2, Math.ceil(chars.length / 4));
        const start = Math.floor((f / 10) * chars.length);
        return [
          L(''),
          chars.map((ch, i) => {
            const on = i >= start && i < start + win;
            return S(ch, on ? '#a855f7' : '#ffffff', { b: on, u: on });
          }),
          L('')
        ];
      }
    },
    {
      id: 'matrix', name: 'Matrix', category: 'Colour',
      desc: 'Falling green digital rain decoding your text', defaultCaption: "LET'S PARTY", frames: 12,
      render(cap, f) {
        const kana = 'アコテキスエタナハマヤラワ01';
        const row = (seed) => {
          let s = '';
          for (let i = 0; i < 15; i++) {
            s += ((i * 3 + seed + f) % 4 === 0) ? kana[(i + seed + f) % kana.length] : ' ';
          }
          return L(S(s, '#22c55e'));
        };
        const shown = f >= 8 ? cap : cap.slice(0, Math.ceil((f / 8) * cap.length)) + '…';
        return [row(1), row(4), row(7), L(S(`〖 ${shown} 〗`, '#d1fae5', { b: true }))]; } },  // ==================== TYPE (7) ==================== { id: 'font-cycle', name: 'Font Cycle', category: 'Type', desc: 'Cycling through bold, italic, script, and fraktur', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const styles = ['italic', 'bold', 'script', 'fraktur', 'doublestruck', 'monospace', 'smallcaps', 'fullwidth']; const colors = ['#2563eb', '#ec4899', '#facc15', '#a855f7', '#38bdf8', '#22c55e', '#f97316', '#f3f4f6']; const st = styles[f \% styles.length]; return [L(''), L(S(transformTextStyle(cap, st), colors[f \% 8], { i: st === 'italic', b: true })), L('')]; } }, { id: 'ransom-note', name: 'Ransom Note', category: 'Type', desc: 'Cut-out magazine characters in wild mixed fonts', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const pool = ['plain', 'script', 'doublestruck', 'fraktur', 'bold', 'italic']; const line = [...cap].map((ch, idx) => { const st = pool[(idx * 3 + f) \% pool.length]; return S(transformTextStyle(ch, st), RAINBOW[(idx * 2 + f) \% 7], { b: true }); }); return [L(''), line, L('')]; } }, { id: 'scramble', name: 'Scramble', category: 'Type', desc: 'Cipher symbols decrypting left-to-right', defaultCaption: "LET'S PARTY", frames: 12, render(cap, f) { const syms = '\%&=+?#@*'; const chars = [...cap]; const locked = Math.floor(((f + 1) / 12) * chars.length); const left = chars.slice(0, locked).join(''); const right = chars.slice(locked).map((c, i) => (c === ' ' ? ' ' : syms[(i + f * 2) \% syms.length])).join(''); return [L(''), L(S(left, '#ffffff', { b: true }), S(right, '#a855f7', { b: true })), L('')]; } }, { id: 'glitch', name: 'Glitch', category: 'Type', desc: 'Signal corruption, block artifacts, and RGB split', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { if (f === 7) return [L(''), L(S(cap, '#ffffff', { b: true })), L('')]; const palette = ['#ffffff', '#ec4899', '#facc15', '#38bdf8']; const line = [...cap].map((ch, i) => { if ((i + f * 3) \% 7 === 0 && ch !== ' ') return S('█', '#f3f4f6'); const glitchMark = (i + f) \% 5 === 0 && ch !== ' ' ? ch + '\u0303' : ch; return S(glitchMark, palette[(i + f) \% palette.length], { b: true }); }); return [L(''), line, L('')]; } }, { id: 'zoom-punch', name: 'Zoom Punch', category: 'Type', desc: 'High-impact typographic punch in neon magenta', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const mode = f \% 4; if (mode === 0) return [L(''), L(S(cap.toLowerCase(), '#9ca3af')), L('')]; if (mode === 2) return [L(''), L(S([...cap.toUpperCase()].join(' '), '#ec4899', { b: true })), L('')]; return [L(''), L(S(cap.toUpperCase(), '#ec4899', { b: true })), L('')]; } }, { id: 'flip', name: 'Flip', category: 'Type', desc: '180-degree inverted tumble landing upright', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const flipMap = { A: '∀', B: 'ᗺ', C: 'Ɔ', D: 'ᗡ', E: 'Ǝ', F: 'Ⅎ', G: 'פ', H: 'H', I: 'I', J: 'ſ', K: 'ʞ', L: '˥', M: 'W', N: 'N', O: 'O', P: 'Ԁ', Q: 'Ό', R: 'ᴚ', S: 'S', T: '⊥', U: '∩', V: 'Λ', W: 'M', X: 'X', Y: '⅄', Z: 'Z', "'": ',' }; const inverted = [...cap.toUpperCase()].reverse().map((c) => flipMap[c] \vert{}\vert{} c).join(''); const text = f \% 4 === 0 ? inverted : f \% 4 === 1 ? '─'.repeat(Math.min(16, cap.length)) : cap; return [L(''), L(S(text, '#ffffff', { b: true })), L('')]; } }, { id: 'custom', name: 'Custom', category: 'Type', desc: 'Write custom frames separated by --- or new lines', defaultCaption: 'frame one\n---\nframe two\n---\nframe three', frames: 6, render(cap, f) { const raw = (cap \vert{}\vert{} 'frame one').trim(); const chunks = raw.includes('---') ? raw.split(/\n?\s*---\s*\n?/).filter(Boolean) : raw.split(/\n+/).filter(Boolean); const list = chunks.length ? chunks : ['frame one']; const pick = list[f \% list.length]; return pick.split('\n').map((line) => L(S(line, '#ffffff'))); } },  // ==================== PATTERNS (20) ==================== { id: 'wave', name: 'Wave', category: 'Patterns', desc: 'Crossing blue sine ribbons weaving above text', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const rows = [0, 1, 2, 3].map((r) => { let s = ''; for (let c = 0; c < 16; c++) { const y1 = Math.round(1.5 + 1.4 * Math.sin((c + f) * 0.5)); const y2 = Math.round(1.5 - 1.4 * Math.sin((c + f) * 0.5)); s += (r === y1 \vert{}\vert{} r === y2) ? '~' : ' '; } return L(S(s, '#3b82f6')); }); rows.push(L(S(cap, '#ffffff', { b: true }))); return rows; } }, { id: 'braided-lines', name: 'Braided Lines', category: 'Patterns', desc: 'Double-helix strands knotted with golden beads', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const pat = [ L(S('  :   :    :   : ', '#6366f1')), L(S('   ', '#fff'), S('⠿', f \% 2 ? '#eab308' : '#a855f7'), S('        ', '#fff'), S('⠿', f \% 2 ? '#a855f7' : '#eab308')), L(S('  :   :    :   : ', '#a855f7')), L(S(' :     :  :     :', '#3b82f6')), L(S(cap, '#ffffff', { b: true })) ]; return f \% 2 ? [pat[2], pat[1], pat[0], pat[3], pat[4]] : pat; } }, { id: 'diamond-lattice', name: 'Diamond Lattice', category: 'Patterns', desc: 'Interlocking neon pink and cyan dotted lattice', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const c1 = f \% 2 ? '#ec4899' : '#38bdf8'; const c2 = f \% 2 ? '#38bdf8' : '#ec4899'; return [ L(S(' :     :  :     :', c1)), L(S('  :   :    :   : ', c2)), L(S('   : :      : :  ', c1)), L(S('  :   :    :   : ', c2)), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'hourglass', name: 'Hourglass', category: 'Patterns', desc: 'Trickling gold and cobalt sand grains', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const cA = f \% 2 ? '#f59e0b' : '#3b82f6'; const cB = f \% 2 ? '#3b82f6' : '#f59e0b'; return [ L(S('  ∷∷∷      ∷∷∷  ', cA)), L(S('   ∷∷ ··· ∷∷   ', cB)), L(S('    ∷  ·  ∷    ', '#facc15')), L(S('  ∷∷∷ ···· ∷∷∷ ', cA)), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'zipper', name: 'Zipper', category: 'Patterns', desc: 'Alternating green teeth zipping open and shut', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const closed = f \% 5; const rows = [0, 1, 2, 3].map((r) => { const left = r \% 2 === 0; if (r <= closed) return L(S('   │', '#e5e7eb'), S(left ? '─── ' : ' ───', '#22c55e'), S('│', '#e5e7eb')); return L(S('  │ ', '#e5e7eb'), S(left ? '──  ' : '  ──', '#22c55e'), S(' │', '#e5e7eb')); }); rows.push(L(S(cap, '#ffffff', { b: true }))); return rows; } }, { id: 'checkerboard', name: 'Checkerboard', category: 'Patterns', desc: 'Alternating magenta and violet Braille tiles', defaultCaption: "LET'S PARTY", frames: 6, render(cap, f) { const rows = [0, 1, 2].map((r) => { const spans = []; for (let c = 0; c < 6; c++) { const on = (r + c + f) \% 2 === 0; spans.push(S(on ? '⠿⠿ ' : '   ', (r + c) \% 2 ? '#ec4899' : '#8b5cf6')); } return spans; }); rows.push(L(S(cap, '#ffffff', { b: true }))); return rows; } }, { id: 'falling-stars', name: 'Falling Stars', category: 'Patterns', desc: 'Gold and sapphire stars drifting across night', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const p = f \% 5; return [ L(S(' '.repeat(p) + '*     +    · ', '#facc15')), L(S(' '.repeat(4 - p) + '  +     *    ', '#3b82f6')), L(S(' '.repeat(p) + '·    *     + ', '#facc15')), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'snow-and-flurries', name: 'Snow & Flurries', category: 'Patterns', desc: 'Crisp winter flurries swirling softly downward', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const s = f \% 4; return [ L(S(' '.repeat(s) + '*    +    *  ', '#3b82f6')), L(S(' '.repeat(3 - s) + '  +    ·    +', '#f9fafb')), L(S(' '.repeat(s) + '·   *    +   ', '#3b82f6')), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'rain', name: 'Rain', category: 'Patterns', desc: 'Cobalt rain streaks pattering down the pane', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const r1 = '  │   :   !   │ '; const r2 = ' :  !   │   :   '; const r3 = '   │  :   │   ! '; const seq = [r1, r2, r3]; return [ L(S(seq[f \% 3], '#3b82f6')), L(S(seq[(f + 1) \% 3], '#2563eb')), L(S(seq[(f + 2) \% 3], '#60a5fa')), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'orbit', name: 'Orbit', category: 'Patterns', desc: 'Planets revolving around a glowing sun', defaultCaption: "LET'S PARTY", frames: 12, render(cap, f) { const pos = f \% 4; const top = ['    +      *  ', '  *      +    ', '      *    +  ', '   +    *     '][pos]; const bot = ['  *      +    ', '    +      *  ', '   +    *     ', '      *    +  '][pos]; return [ L(S(top, '#3b82f6')), L(S('   ·   ', '#e5e7eb'), S('o', '#facc15', { b: true }), S('   * ', '#ec4899')), L(S(bot, '#ec4899')), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'signal-bars', name: 'Signal Bars', category: 'Patterns', desc: 'Radiating wedge of green-to-red signal meters', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const w = 1 + (f \% 4); return [ L(S('     ││', '#22c55e')), L(S('     ││', '#22c55e'), S('││'.slice(0, w), '#eab308')), L(S('     ││', '#22c55e'), S('││', '#eab308'), S('││'.slice(0, w), '#f97316'), S(w > 2 ? '│' : '', '#ef4444')), L(S('     ││', '#22c55e'), S('││'.slice(0, w), '#eab308')), L(S('     ││', '#22c55e')), L(S('   ' + cap, '#ffffff', { b: true })) ]; } }, { id: 'heartbeat-line', name: 'Heartbeat Line', category: 'Patterns', desc: 'Live ECG pulse spike sweeping across baseline', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const pos = (f \% 10); const left = '_'.repeat(pos); const right = '_'.repeat(Math.max(0, 10 - pos)); return [ L(S(left, '#e5e7eb'), S('/\\/\\', '#ef4444', { b: true }), S(right, '#e5e7eb')), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'scalloped-line', name: 'Scalloped Line', category: 'Patterns', desc: 'Rippling o.oOo garland cycling vivid hues', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const str = 'o.oOo.oOo.oOOoOo.oO'; const spans = [...str].map((ch, i) => S(ch, RAINBOW[(Math.floor(i / 3) + f) \% 7], { b: true })); return [spans, L(S(cap, '#ffffff', { b: true }))]; } }, { id: 'arrow-line', name: 'Arrow Line', category: 'Patterns', desc: 'Electric cyan and hot-pink chevrons colliding', defaultCaption: "LET'S PARTY", frames: 8, render(cap, f) { const n = 2 + (f \% 5); return [ L(S('>'.repeat(n), '#38bdf8', { b: true }), S('<'.repeat(8 - n), '#ec4899', { b: true }), S(' < >', '#38bdf8', { b: true })), L(S(cap, '#ffffff', { b: true })) ]; } }, { id: 'alternating-words', name: 'Alternating Words', category: 'Patterns', desc: 'Zig-zag staircase alternating two contrasting words', defaultCaption: 'LOUD QUIET', frames: 10, render(cap, f) { const [wA, wB] = splitTwoWords(cap, 'LOUD', 'QUIET'); const offsets = [2, 5, 8, 11, 8, 5, 2]; return offsets.map((off, idx) => { const useA = (idx + f) \% 2 === 0; return L(S(' '.repeat(off) + (useA ? wA : wB), useA ? '#ec4899' : '#38bdf8', { b: true })); }); } }, { id: 'call-and-response', name: 'Call & Response', category: 'Patterns', desc: 'Bouncing dialogue staircase across the chat', defaultCaption: 'HELLO HI', frames: 8, render(cap, f) { const [wA, wB] = splitTwoWords(cap, 'HELLO', 'HI'); const steps = [4, 8, 11, 7, 3, 1]; return steps.map((off, i) => { const a = (i + f) \% 2 === 0; return L(S(' '.repeat(off) + (a ? wA : wB), a ? '#ec4899' : '#38bdf8', { b: true })); }); } }, { id: 'wide-to-narrow', name: 'Wide to Narrow', category: 'Patterns', desc: 'Stacked rows breathing wide and tight in sync', defaultCaption: 'ECHO', frames: 8, render(cap, f) { const word = (cap \vert{}\vert{} 'ECHO').trim().slice(0, 10).toUpperCase(); return [0, 1, 2, 3].map((r) => { const gap = (r + f) \% 3; const spaced = [...word].join(' '.repeat(gap)); return L(S(padCenter(spaced, 18), gap === 0 ? '#ec4899' : '#38bdf8', { b: true })); }); } }, { id: 'letter-cross', name: 'Letter Cross', category: 'Patterns', desc: 'Crisscrossing diamond of first and last letters', defaultCaption: 'AZ', frames: 8, render(cap, f) { const clean = (cap \vert{}\vert{} 'AZ').replace(/\s+/g, '').toUpperCase(); const a = clean[0] \vert{}\vert{} 'A'; const b = clean[clean.length - 1] \vert{}\vert{} 'Z'; const cA = f \% 2 ? '#ec4899' : '#38bdf8'; const cB = f \% 2 ? '#38bdf8' : '#ec4899'; return [ L(S(`  ${a}     ${b}  `, cA)), L(S(`    ${a} ${b}    `, cB)), L(S(`     ${a}${b}    `, '#ec4899', { b: true })), L(S(`    ${b} ${a}    `, cB)), L(S(`  ${b}     ${a}  `, cA)) ]; } }, { id: 'number-ladder', name: 'Number Ladder', category: 'Patterns', desc: 'Golden two-digit steps climbing out and back', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const steps = ['  02', '    03', '      04', '        05', '      04', '    03', '  02', '01']; const lines = steps.map((s, idx) => L(S(s, idx === (f \% steps.length) ? '#fde047' : '#eab308', { b: true })) ); lines.push(L(S(cap, '#ffffff', { b: true }))); return lines; } }, { id: 'two-sided-steps', name: 'Two-Sided Steps', category: 'Patterns', desc: 'Left and right steps zig-zagging across the lane', defaultCaption: 'LEFT RIGHT', frames: 10, render(cap, f) { const [wL, wR] = splitTwoWords(cap, 'LEFT', 'RIGHT'); const rows = [ [2, true], [5, true], [8, true], [11, false], [8, false], [5, false], [2, true] ]; return rows.map(([off, isL], idx) => { const flip = (idx + f) \% 7 === 0 ? !isL : isL; return L(S(' '.repeat(off) + (flip ? wL : wR), flip ? '#ec4899' : '#2563eb', { b: true })); }); } },  // ==================== CHRISTMAS (7) ==================== { id: 'christmas-lights', name: 'Christmas Lights', category: 'Christmas', desc: 'Blinking fairy bulbs strung along a pine wire', defaultCaption: 'merry christmas', frames: 8, render(cap, f) { const bulbs = ['#ef4444', '#f9fafb', '#2563eb', '#22c55e', '#ef4444', '#facc15']; const rowBulbs = []; for (let i = 0; i < 6; i++) { rowBulbs.push(S(' ⠿ ', bulbs[(i + f) \% bulbs.length], { b: true })); } return [ L(S(transformTextStyle(cap, 'script'), '#f3f4f6')), L(S(".·'·.·'·.·'·.·'·.", '#22c55e')), rowBulbs ]; } }, { id: 'snowfall', name: 'Snowfall', category: 'Christmas', desc: 'Winter snowflakes drifting around your greeting', defaultCaption: 'LET IT SNOW', frames: 10, render(cap, f) { const s = f \% 5; return [ L(S(' '.repeat(6 + s) + '❄   ·', '#3b82f6')), L(S(' '.repeat(2 + (4 - s)) + '·    ❄', '#60a5fa')), L(S(cap, '#ffffff', { b: true })), L(S(' '.repeat(1 + s) + '❄    ❄', '#2563eb')) ]; } }, { id: 'christmas-tree', name: 'Christmas Tree', category: 'Christmas', desc: 'Decorated pine twinkling with holiday lights', defaultCaption: 'MERRY CHRISTMAS', frames: 8, render(cap, f) { const c = (n) => ['#ef4444', '#facc15', '#3b82f6', '#ec4899'][(n + f) \% 4]; return [ L(S('      ✶      ', f \% 2 ? '#fde047' : '#f59e0b', { b: true })), L(S('     🌲', '#16a34a')), L(S('    ∷∷', '#16a34a'), S('●', c(0)), S('∷∷    ', '#16a34a')), L(S('   ∷', '#16a34a'), S('●', c(1)), S('∷∷∷', '#16a34a'), S('●', c(2)), S('∷   ', '#16a34a')), L(S('  ∷∷', '#16a34a'), S('●', c(3)), S('∷∷', '#16a34a'), S('●', c(0)), S('∷∷∷  ', '#16a34a')), L(S('     ██      ', '#15803d')), L(S(cap, '#22c55e', { b: true })) ]; } }, { id: 'tree-trimming', name: 'Tree Trimming', category: 'Christmas', desc: 'Lowering the golden star onto a minimalist tree', defaultCaption: "LET'S PARTY", frames: 10, render(cap, f) { const landed = f >= 3; return [ L(S(landed ? '      ✦      ' : '      ●      ', '#facc15', { b: true })), L(S(landed ? '      ●      ' : '             ', '#facc15', { b: true })), L(S('     ▲ ▲     ', '#16a34a')), L(S('    ▲ ▲ ▲    ', '#16a34a')), L(S('   ▲ ▲ ▲ ▲   ', '#16a34a')), L(S('      ▮      ', '#f9fafb')), L(S('  ' + cap, '#ffffff', { b: true })) ]; } }, { id: 'present', name: 'Present', category: 'Christmas', desc: 'Wrapped red gift box tied with golden ribbon', defaultCaption: 'FOR YOU', frames: 8, render(cap, f) { const sp = f \% 2 ? '  ·  🎀  ·  ' : '    ✦🎀✦    '; return [ L(S(sp, '#facc15')), L(S(' ∷∷∷∷', '#ef4444'), S('██', '#facc15'), S('∷∷∷∷ ', '#ef4444')), L(S(' ██████████ ', '#facc15')), L(S(' ∷∷∷∷', '#ef4444'), S('██', '#facc15'), S('∷∷∷∷ ', '#ef4444')), L(S(' ∷∷∷∷', '#ef4444'), S('██', '#facc15'), S('∷∷∷∷ ', '#ef4444')), L(S('  ' + cap, '#ffffff', { b: true })) ]; } }, { id: 'gift-unbox', name: 'Gift Unbox', category: 'Christmas', desc: 'Popping the ribboned lid off a surprise box', defaultCaption: 'SURPRISE!', frames: 10, render(cap, f) { const open = f >= 4; return [ L(S('      ⋈      ', '#facc15', { b: true })), open ? L(S(' ╔═════════╗ ', '#e5e7eb')) : L(''), L(S(open ? ` ║ ${padCenter(cap.slice(0, 7), 7)} ║ ` : ' ╔════╦════╗ ', '#f9fafb', { b: open })),
          L(S(' ║    ║    ║ ', '#d1d5db')),
          L(S(' ╚════╩════╝ ', '#e5e7eb'))
        ];
      }
    },
    {
      id: 'sleigh-radar', name: 'Sleigh Radar', category: 'Christmas',
      desc: 'HUD scope tracking Santa on final approach', defaultCaption: 'SLEIGH RADAR', frames: 10,
      render(cap, f) {
        const pos = 1 + (f % 11);
        return [
          L(S('┌── SLEIGH RADAR ──┐', '#d1d5db')),
          L(S('·' + ' '.repeat(pos), '#9ca3af'), S('🛷', '#f59e0b')),
          L(S('└──── APPROACH ────┘', '#d1d5db')),
          ...(cap && cap !== 'SLEIGH RADAR' ? [L(S('  ' + cap, '#ffffff', { b: true }))] : [])
        ];
      }
    }
  ];

  const CATEGORIES = [
    'All', 'Party', 'Pride', 'Clouds & smoke', 'Motion', 'Colour', 'Type', 'Patterns', 'Christmas'
  ];

  // ---------------------------------------------------------------------------
  // State Persistence
  // ---------------------------------------------------------------------------
  const DEFAULT_STATE = {
    tab: 'effects',
    selectedEffectId: 'disco-ball',
    caption: "LET'S DANCE",
    customCaptionTouched: false,
    category: 'All',
    textStyle: 'auto',
    previewPlaying: true,
    wideMode: false,
    minimized: false,
    pos: { top: 64, right: 20 },
    announce: {
      meetingName: '',
      message: DEFAULT_ANNOUNCE_TEMPLATE,
      times: 3,
      everyMs: 2000,
      includePasscode: false,
      boldRedName: true
    }
  };

  function loadState() {
    try {
      const raw = typeof GM_getValue === 'function'
        ? GM_getValue(STORAGE_KEY, null)
        : localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return {
        ...DEFAULT_STATE,
        ...parsed,
        pos: { ...DEFAULT_STATE.pos, ...(parsed.pos || {}) },
        announce: { ...DEFAULT_STATE.announce, ...(parsed.announce || {}) }
      };
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  function saveState() {
    try {
      const s = JSON.stringify(state);
      if (typeof GM_setValue === 'function') GM_setValue(STORAGE_KEY, s);
      else localStorage.setItem(STORAGE_KEY, s);
    } catch { /* ignore */ }
  }

  const state = loadState();
  let heroFrame = 0;
  let galleryTick = 0;
  let activeJob = null; // { cancel: fn }

  // ---------------------------------------------------------------------------
  // Zoom Web App DOM & Rich-Text Chat Bridge
  // ---------------------------------------------------------------------------
  function getZoomDocs() {
    const docs = [document];
    try {
      const iframe = document.querySelector('iframe#webclient, iframe.webclient, iframe[src*="/wc/"]');
      if (iframe && iframe.contentDocument) docs.unshift(iframe.contentDocument);
    } catch { /* cross-origin safe */ }
    return docs;
  }

  function findChatEditor() {
    const selectors = [
      '.ProseMirror[contenteditable="true"]',
      '.ql-editor[contenteditable="true"]',
      '[class*="chat-rtf-box"] [contenteditable="true"]',
      '[class*="chat-box"] [contenteditable="true"]',
      '[aria-label*="chat" i][contenteditable="true"]',
      '[data-placeholder*="message" i][contenteditable="true"]',
      '[role="textbox"][contenteditable="true"]',
      'textarea[class*="chat" i]',
      'textarea[placeholder*="message" i]',
      '#chatTextarea'
    ];
    for (const doc of getZoomDocs()) {
      for (const sel of selectors) {
        const candidates = [...doc.querySelectorAll(sel)];
        // Prefer main bottom composer (not an inline message edit box)
        const composer = candidates.find((el) =>
          el.offsetParent !== null &&
          !el.closest('#zcfx-root') &&
          !el.closest('[class*="chat-item"], [class*="message-item"]')
        );
        if (composer) return { el: composer, doc };
      }
    }
    return null;
  }

  function getMeetingDetails() {
    let rawId = '';
    const href = window.location.href;
    const pathMatch = href.match(/\/wc\/(?:join\/)?(\d{9,11})/);
    if (pathMatch) rawId = pathMatch[1];

    if (!rawId) {
      for (const doc of getZoomDocs()) {
        const txt = doc.body?.innerText || '';
        const m = txt.match(/\b(\d{3}\s?\d{3,4}\s?\d{3,4})\b/);
        if (m) { rawId = m[1].replace(/\D/g, ''); break; }
      }
    }
    if (!rawId) rawId = '81234567890';

    const formattedId = rawId.length === 11
      ? `${rawId.slice(0, 3)}${rawId.slice(3, 7)} ${rawId.slice(7)}` : rawId.length === 10 ? `${rawId.slice(0, 3)} ${rawId.slice(3, 6)}${rawId.slice(6)}`
        : `${rawId.slice(0, 3)}${rawId.slice(3, 6)} ${rawId.slice(6)}`;  let pwd = ''; try { pwd = new URL(href).searchParams.get('pwd') \vert{}\vert{} sessionStorage.getItem(PASSCODE_CACHE_KEY) \vert{}\vert{} ''; } catch { /* ignore */ }  let topic = 'Zoom Meeting'; for (const doc of getZoomDocs()) { const topicEl = doc.querySelector('[class*="meeting-topic"], [class*="meeting-info-icon__topic"], title'); if (topicEl && topicEl.textContent.trim()) { const cleaned = topicEl.textContent.replace(/\s*-\s*Zoom.*$/i, '').trim(); if (cleaned && cleaned.toLowerCase() !== 'zoom') { topic = cleaned; break; } } }  const host = window.location.hostname.includes('zoom.us') ? 'zoom.us' : window.location.hostname; return { rawId, formattedId, pwd, topic, baseJoinUrl: `https://${host}/j/${rawId}` }; }  function escapeHtml(str) { return str .replace(/&/g, '&amp;') .replace(/</g, '&lt;') .replace(/>/g, '&gt;') .replace(/"/g, '&quot;'); }  function preserveSpacesHtml(str) { return escapeHtml(str).replace(/ /g, '&nbsp;'); }  function frameToPayloads(lines) { const plainLines = []; const htmlLines = [];  for (const line of lines) { let pLine = ''; let hLine = ''; for (const seg of line) { pLine += seg.t; let chunk = preserveSpacesHtml(seg.t); if (!chunk) continue; const styles = []; if (seg.c) styles.push(`color:${seg.c}`);
        if (seg.bg) styles.push(`background-color:${seg.bg}`); if (seg.b) chunk = `<strong>${chunk}</strong>`;
        if (seg.i) chunk = `<em>${chunk}</em>`; if (seg.u) chunk = `<u>${chunk}</u>`;
        if (styles.length) chunk = `<span style="${styles.join(';')}">${chunk}</span>`; hLine += chunk; } plainLines.push(pLine \vert{}\vert{} '\u200B'); htmlLines.push(`<p>${hLine || '&nbsp;'}</p>`);
    }

    return {
      plain: plainLines.join('\n'),
      html: htmlLines.join('')
    };
  }

  function writeToEditor(editor, doc, payload) {
    const win = doc.defaultView || window;
    editor.focus();

    if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
      const proto = editor.tagName === 'TEXTAREA'
        ? win.HTMLTextAreaElement.prototype
        : win.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(editor, payload.plain);
      else editor.value = payload.plain;
      editor.dispatchEvent(new win.Event('input', { bubbles: true }));
      editor.dispatchEvent(new win.Event('change', { bubbles: true }));
      return;
    }

    // Contenteditable Rich Text (ProseMirror / Quill / Lexical)
    const sel = win.getSelection();
    const range = doc.createRange();
    range.selectNodeContents(editor);
    sel.removeAllRanges();
    sel.addRange(range);
    doc.execCommand('delete', false, null);

    let pasted = false;
    try {
      const dt = new win.DataTransfer();
      dt.setData('text/html', payload.html);
      dt.setData('text/plain', payload.plain);
      const pasteEvt = new win.ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      });
      editor.dispatchEvent(pasteEvt);
      pasted = (editor.textContent || '').trim().length > 0;
    } catch { /* fallback below */ }

    if (!pasted) {
      doc.execCommand('insertHTML', false, payload.html);
      if (!(editor.textContent || '').trim()) {
        doc.execCommand('insertText', false, payload.plain);
      }
      editor.dispatchEvent(new win.InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
    }
  }

  function submitComposer(editor, doc) {
    const win = doc.defaultView || window;
    const scope = editor.closest('[class*="chat-rtf-box"], [class*="chat-box"], [class*="chat-input"]') || doc;
    const sendBtn = scope.querySelector(
      'button[aria-label*="Send" i]:not([disabled]), [class*="send-btn"]:not([disabled]), [class*="chat-rtf-box__send"]:not([disabled])'
    );
    if (sendBtn) {
      sendBtn.click();
      return true;
    }
    const enterOpts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    editor.dispatchEvent(new win.KeyboardEvent('keydown', enterOpts));
    editor.dispatchEvent(new win.KeyboardEvent('keypress', enterOpts));
    editor.dispatchEvent(new win.KeyboardEvent('keyup', enterOpts));
    return true;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function openEditOnLastSentMessage(doc, mainEditor) {
    const win = doc.defaultView || window;
    const msgSelectors = [
      '[class*="new-chat-message__container"]',
      '[class*="chat-message__container"]',
      '[class*="chat-item"]',
      '[role="listitem"]'
    ];
    let items = [];
    for (const sel of msgSelectors) {
      const found = [...doc.querySelectorAll(sel)].filter((el) => !el.closest('#zcfx-root'));
      if (found.length) { items = found; break; }
    }

    // Prefer messages marked as self/myself or walk from bottom up
    const selfItems = items.filter((el) =>
      /myself|self|me\b|is-me|right/i.test(el.className + ' ' + (el.getAttribute('aria-label') || ''))
    );
    const candidates = (selfItems.length ? selfItems : items).slice(-4).reverse();

    for (const item of candidates) {
      item.dispatchEvent(new win.MouseEvent('mouseenter', { bubbles: true }));
      item.dispatchEvent(new win.MouseEvent('mouseover', { bubbles: true }));
      await sleep(45);

      let editBtn = item.querySelector('button[aria-label*="Edit" i], [title*="Edit" i], [class*="edit" i]');
      if (!editBtn) {
        const moreBtn = item.querySelector('button[aria-label*="More" i], [title*="More" i], [class*="more" i]');
        if (moreBtn) {
          moreBtn.click();
          await sleep(50);
          const menuItems = [...doc.querySelectorAll('[role="menuitem"], .zm-dropdown-menu__item, li, button')];
          editBtn = menuItems.find((m) => /^edit(\s+message)?$/i.test((m.textContent || '').trim()));
        }
      }

      if (editBtn) {
        editBtn.click();
        await sleep(65);
        const inlineEditor = [...doc.querySelectorAll('[contenteditable="true"], textarea')]
          .find((el) => el !== mainEditor && el.offsetParent !== null && !el.closest('#zcfx-root'));
        if (inlineEditor) return inlineEditor;
      }
    }

    // Shortcut fallback: Up-arrow in empty main composer
    mainEditor.focus();
    mainEditor.dispatchEvent(new win.KeyboardEvent('keydown', {
      key: 'ArrowUp', code: 'ArrowUp', keyCode: 38, which: 38, bubbles: true
    }));
    await sleep(65);
    const inlineEditor = [...doc.querySelectorAll('[contenteditable="true"], textarea')]
      .find((el) => el !== mainEditor && el.offsetParent !== null && !el.closest('#zcfx-root'));
    return inlineEditor || null;
  }

  function saveInlineEdit(inlineEditor, doc) {
    const win = doc.defaultView || window;
    const container = inlineEditor.closest('[class*="chat-message"], [class*="chat-item"], [class*="edit"]') || inlineEditor.parentElement;
    const saveBtn = container?.querySelector(
      'button[aria-label*="Save" i], button[title*="Save" i], button[aria-label*="Confirm" i], [class*="save" i]'
    );
    if (saveBtn) {
      saveBtn.click();
      return;
    }
    inlineEditor.dispatchEvent(new win.KeyboardEvent('keydown', {
      key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
    }));
  }

  function buildRenderedEffectFrames(effect) {
    const styledCap = effect.id === 'custom'
      ? state.caption
      : transformTextStyle(state.caption || effect.defaultCaption, state.textStyle);

    const total = effect.id === 'custom'
      ? Math.max(2, (state.caption.includes('---')
        ? state.caption.split(/\n?\s*---\s*\n?/).filter(Boolean).length
        : state.caption.split(/\n+/).filter(Boolean).length))
      : effect.frames;

    const out = [];
    for (let f = 0; f < total; f++) {
      out.push(effect.render(styledCap, f));
    }
    return out;
  }

  async function runChatAnimation(postFirst) {
    if (activeJob) {
      activeJob.cancelled = true;
      activeJob = null;
      updateFooterStatus();
      return;
    }

    const found = findChatEditor();
    if (!found) {
      setStatusText('Open Zoom’s Chat panel first so ChatFX can post.', 'warn');
      return;
    }

    const effect = getSelectedEffect();
    const frames = buildRenderedEffectFrames(effect);
    const job = { cancelled: false };
    activeJob = job;

    try {
      let startIdx = 0;
      if (postFirst) {
        setStatusText(`Posting frame 1 / ${frames.length} (${effect.name})…`, 'busy');
        writeToEditor(found.el, found.doc, frameToPayloads(frames[0]));
        await sleep(50);
        submitComposer(found.el, found.doc);
        startIdx = 1;
        await sleep(340);
      }

      for (let i = startIdx; i < frames.length; i++) {
        if (job.cancelled) break;
        setStatusText(`Animating frame ${i + 1} /${frames.length} — click again to stop`, 'busy');
        const inlineEditor = await openEditOnLastSentMessage(found.doc, found.el);
        if (!inlineEditor) {
          setStatusText('Posted frame 1 (message editing unavailable in this meeting).', 'warn');
          break;
        }
        writeToEditor(inlineEditor, found.doc, frameToPayloads(frames[i]));
        await sleep(45);
        saveInlineEdit(inlineEditor, found.doc);
        await sleep(320);
      }
    } finally {
      if (activeJob === job) activeJob = null;
      setTimeout(updateFooterStatus, 1400);
    }
  }

  // ---------------------------------------------------------------------------
  // Announce Builder & Batch Sender
  // ---------------------------------------------------------------------------
  function resolveAnnouncement() {
    const info = getMeetingDetails();
    const name = (state.announce.meetingName || '').trim() || info.topic;
    const link = state.announce.includePasscode && info.pwd
      ? `${info.baseJoinUrl}?pwd=${encodeURIComponent(info.pwd)}`
      : info.baseJoinUrl;
    const id = info.formattedId;

    const rawLines = (state.announce.message || '').split('\n');
    const resolvedFrames = rawLines.map((rawLine) => {
      const hasName = rawLine.includes('{NAME}');
      const text = rawLine
        .replace(/\{NAME\}/g, name)
        .replace(/\{LINK\}/g, link)
        .replace(/\{ID\}/g, id);
      if (hasName && state.announce.boldRedName) {
        return [S(text, '#ef4444', { b: true })];
      }
      return [S(text, '#f3f4f6')];
    });

    return {
      info,
      plainPreview: resolvedFrames.map((l) => l.map((s) => s.t).join('')).join('\n'),
      payload: frameToPayloads(resolvedFrames)
    };
  }

  async function postAnnouncementBatch() {
    if (activeJob) {
      activeJob.cancelled = true;
      activeJob = null;
      updateFooterStatus();
      return;
    }

    const found = findChatEditor();
    if (!found) {
      setStatusText('Open Zoom’s Chat panel first so ChatFX can post.', 'warn');
      return;
    }

    const { payload } = resolveAnnouncement();
    const total = Math.max(1, Number(state.announce.times) || 1);
    const delay = Math.max(250, Number(state.announce.everyMs) || 2000);
    const job = { cancelled: false };
    activeJob = job;

    try {
      for (let i = 0; i < total; i++) {
        if (job.cancelled) break;
        setStatusText(`Posting announcement ${i + 1} /${total}…`, 'busy');
        writeToEditor(found.el, found.doc, payload);
        await sleep(55);
        submitComposer(found.el, found.doc);
        if (i < total - 1 && !job.cancelled) await sleep(delay);
      }
    } finally {
      if (activeJob === job) activeJob = null;
      setTimeout(updateFooterStatus, 1000);
    }
  }

  // ---------------------------------------------------------------------------
  // UI Rendering (Exact v2.3.1 Dark Theme & Layout)
  // ---------------------------------------------------------------------------
  function getSelectedEffect() {
    return EFFECTS.find((e) => e.id === state.selectedEffectId) || EFFECTS[0];
  }

  function renderSpansToDom(container, lines) {
    container.innerHTML = lines.map((line) => {
      const inner = line.map((seg) => {
        const st = [];
        if (seg.c) st.push(`color:${seg.c}`); if (seg.bg) st.push(`background:${seg.bg};border-radius:2px;padding:0 1px`);
        if (seg.b) st.push('font-weight:700');
        if (seg.i) st.push('font-style:italic');
        if (seg.u) st.push('text-decoration:underline;text-underline-offset:3px');
        return `<span style="${st.join(';')}">${preserveSpacesHtml(seg.t)}</span>`;
      }).join('');
      return `<div class="zcfx-art-line">${inner || '&nbsp;'}</div>`;
    }).join('');
  }

  function injectStyles() {
    if (document.getElementById('zcfx-styles')) return;
    const style = document.createElement('style');
    style.id = 'zcfx-styles';
    style.textContent = `
      #zcfx-root {
        position: fixed;
        z-index: 2147483646;
        width: 374px;
        max-height: calc(100vh - 28px);
        display: flex;
        flex-direction: column;
        background: #13141b;
        color: #f3f4f6;
        border: 1px solid #282b37;
        border-radius: 16px;
        box-shadow: 0 22px 54px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255,255,255,0.03);
        font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
        font-size: 12.5px;
        overflow: hidden;
        user-select: none;
      }
      #zcfx-root.zcfx-wide { width: 516px; }
      #zcfx-root.zcfx-min { width: 236px; }
      #zcfx-root * { box-sizing: border-box; }

      .zcfx-topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 11px 14px 9px;
        cursor: grab;
      }
      .zcfx-topbar:active { cursor: grabbing; }
      .zcfx-brand { display: flex; align-items: center; gap: 9px; }
      .zcfx-logo {
        width: 26px; height: 26px; border-radius: 8px;
        background: linear-gradient(135deg, #6d7cff 0%, #8b64ff 55%, #5aa9ff 100%);
        display: grid; place-items: center;
        box-shadow: 0 4px 14px rgba(109, 124, 255, 0.4);
        font-size: 14px; color: #fff;
      }
      .zcfx-brand-name { font-weight: 700; font-size: 15px; color: #ffffff; letter-spacing: -0.01em; }
      .zcfx-ver {
        font-size: 11px; color: #9ca3af; background: #20222d;
        border: 1px solid #2e3140; border-radius: 999px; padding: 2px 8px;
      }
      .zcfx-win-btns { display: flex; align-items: center; gap: 6px; }
      .zcfx-icon-btn {
        background: transparent; border: none; color: #9ca3af;
        width: 26px; height: 26px; border-radius: 6px; cursor: pointer;
        display: grid; place-items: center; font-size: 14px;
      }
      .zcfx-icon-btn:hover { background: #222531; color: #f9fafb; }

      .zcfx-tabs {
        display: grid; grid-template-columns: 1fr 1fr; gap: 4px;
        margin: 0 14px 10px; padding: 3px;
        background: #0c0d12; border: 1px solid #222530; border-radius: 10px;
      }
      .zcfx-tab {
        background: transparent; border: none; color: #9ca3af;
        padding: 7px 10px; border-radius: 8px; cursor: pointer;
        font-weight: 600; font-size: 12.5px; display: flex; align-items: center; justify-content: center; gap: 6px;
      }
      .zcfx-tab.active { background: #272a36; color: #ffffff; box-shadow: 0 1px 3px rgba(0,0,0,0.35); }

      .zcfx-scroll {
        flex: 1; overflow-y: auto; padding: 2px 14px 12px;
        scrollbar-width: thin; scrollbar-color: #2f3342 transparent;
      }
      .zcfx-divider { height: 1px; background: #22242f; margin: 0 0 10px; }

      .zcfx-hero-head { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 8px; }
      .zcfx-hero-title { font-size: 16px; font-weight: 700; color: #ffffff; margin: 0 0 2px; }
      .zcfx-hero-desc { font-size: 12px; color: #8e93a6; margin: 0; }
      .zcfx-preview-pill {
        display: inline-flex; align-items: center; gap: 6px;
        background: #1a1c25; border: 1px solid #2d3140; color: #d1d5db;
        border-radius: 999px; padding: 4px 10px; font-size: 11.5px; cursor: pointer;
      }
      .zcfx-preview-dot { width: 7px; height: 7px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 8px #22c55e; }
      .zcfx-preview-dot.paused { background: #6b7280; box-shadow: none; }

      .zcfx-stage, .zcfx-thumb-box {
        background-color: #0a0b0f;
        background-image: radial-gradient(rgba(255, 255, 255, 0.085) 1px, transparent 1px);
        background-size: 12px 12px;
      }
      .zcfx-stage {
        position: relative; height: 164px; border: 1px solid #242735; border-radius: 12px;
        display: flex; align-items: center; justify-content: center;
        overflow: hidden; margin-bottom: 12px; padding: 10px;
      }
      .zcfx-frame-count {
        position: absolute; right: 11px; bottom: 8px;
        font-size: 11px; color: #6b7280;
      }
      .zcfx-art {
        font-family: "JetBrains Mono", "Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace;
        font-size: 12px; line-height: 1.28; white-space: nowrap; text-align: left;
      }
      .zcfx-thumb-box .zcfx-art { font-size: 8.5px; line-height: 1.22; transform: scale(0.94); }

      .zcfx-label-row {
        display: flex; align-items: center; justify-content: space-between;
        margin-bottom: 6px; font-size: 12px; color: #d1d5db; font-weight: 500;
      }
      .zcfx-muted { color: #7c8194; font-weight: 400; font-size: 11.5px; }
      .zcfx-section-hdr {
        font-size: 11px; font-weight: 700; letter-spacing: 0.06em;
        text-transform: uppercase; color: #8e93a6;
      }

      .zcfx-textarea, .zcfx-input {
        width: 100%; background: #0c0d12; color: #f9fafb;
        border: 1px solid #252836; border-radius: 10px;
        padding: 9px 11px; font-size: 13px; outline: none;
        user-select: text;
      }
      .zcfx-textarea:focus, .zcfx-input:focus { border-color: #6366f1; }
      .zcfx-textarea { resize: vertical; min-height: 50px; font-family: inherit; margin-bottom: 12px; }
      .zcfx-mono { font-family: "JetBrains Mono", Consolas, monospace; font-size: 12.5px; line-height: 1.42; }

      .zcfx-cats { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 11px; }
      .zcfx-cat-pill {
        background: #181a23; border: 1px solid #262937; color: #d1d5db;
        border-radius: 999px; padding: 4px 10px; font-size: 11.5px; cursor: pointer;
        display: inline-flex; align-items: center; gap: 5px;
      }
      .zcfx-cat-pill span { color: #7c8194; font-size: 11px; }
      .zcfx-cat-pill.active {
        background: #23213a; border-color: #7c6ff6; color: #ffffff;
      }
      .zcfx-cat-pill.active span { color: #c4b5fd; }

      .zcfx-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      #zcfx-root.zcfx-wide .zcfx-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }

      .zcfx-card {
        background: #181a23; border: 1.5px solid #252836; border-radius: 11px;
        padding: 7px; cursor: pointer; transition: border-color 0.14s ease;
      }
      .zcfx-card:hover { border-
