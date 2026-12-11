// TakeTakeTake Keyboard Moves
// Types like "e2e4" (or "e7e8q" for promotion) are turned into synthetic
// pointer/mouse events on the board <canvas>.
//
// Hotkeys:
//   Alt+K  toggle the extension on/off
//   Alt+F  flip orientation (set to "Black" when you're playing black)
//   Alt+M  switch input mode: click-click  <->  drag
//   Esc    clear what you've typed
//   Enter  play immediately (queen if it looks like a promotion)

(() => {
  const CONFIG = {
    stepDelay: 35,        // ms between synthetic events
    idleClear: 4000,      // clear a half-typed move after this many ms
    promoWait: 800,       // wait this long for a 5th (promotion) char
    // Order of promotion choices as they appear going away from the edge.
    // Chess.com / Lichess style: queen on the target square, then knight, rook, bishop.
    promoOrder: ["q", "n", "r", "b"],
  };

  const state = {
    enabled: true,
    flipped: false,         // false = white at bottom
    mode: "click",          // "click" | "drag"
    buf: "",
    idleTimer: null,
    promoTimer: null,
    busy: false,
  };

  // ---------- HUD ----------
  const hud = document.createElement("div");
  hud.style.cssText = [
    "position:fixed", "left:50%", "bottom:14px", "transform:translateX(-50%)",
    "z-index:2147483647", "pointer-events:none", "font:600 14px/1.2 ui-monospace,Menlo,Consolas,monospace",
    "background:rgba(20,20,20,.88)", "color:#fff", "padding:8px 12px", "border-radius:10px",
    "box-shadow:0 4px 16px rgba(0,0,0,.35)", "display:flex", "gap:10px", "align-items:center",
  ].join(";");
  const bufEl = document.createElement("span");
  bufEl.style.cssText = "min-width:5ch;font-size:18px;letter-spacing:1px";
  const infoEl = document.createElement("span");
  infoEl.style.cssText = "opacity:.7;font-size:12px";
  hud.append(bufEl, infoEl);
  document.documentElement.appendChild(hud);

  function renderHud(flash) {
    hud.style.display = "flex";
    hud.style.opacity = state.enabled ? "1" : "0.5";
    bufEl.textContent = state.buf || "…";
    bufEl.style.color = flash === "err" ? "#ff6b6b" : flash === "ok" ? "#7CFC9A" : "#fff";
    infoEl.textContent = state.enabled
      ? `${state.flipped ? "Black" : "White"} · ${state.mode}`
      : "off (Alt+K)";
  }
  renderHud();

  // ---------- helpers ----------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function findBoard() {
    const canvases = [...document.querySelectorAll("canvas")].filter((c) => {
      const r = c.getBoundingClientRect();
      return r.width >= 200 && Math.abs(r.width - r.height) < 6 &&
        r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    });
    canvases.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
    return canvases[0] || null;
  }

  function squareCenter(rect, sq) {
    const file = sq.charCodeAt(0) - 97;      // a..h -> 0..7
    const rank = parseInt(sq[1], 10) - 1;    // 1..8 -> 0..7
    const s = rect.width / 8;
    const col = state.flipped ? 7 - file : file;
    const row = state.flipped ? rank : 7 - rank;
    return { x: rect.left + (col + 0.5) * s, y: rect.top + (row + 0.5) * s, s };
  }

  function fire(target, type, x, y, down) {
    const base = {
      bubbles: true, cancelable: true, composed: true, view: window,
      clientX: x, clientY: y, screenX: x + window.screenX, screenY: y + window.screenY,
      button: 0, buttons: down ? 1 : 0, detail: 1,
    };
    if (type.startsWith("pointer")) {
      target.dispatchEvent(new PointerEvent(type, {
        ...base, pointerId: 1, pointerType: "mouse", isPrimary: true,
        width: 1, height: 1, pressure: down ? 0.5 : 0,
      }));
    } else {
      target.dispatchEvent(new MouseEvent(type, base));
    }
  }

  async function click(canvas, x, y) {
    fire(canvas, "pointerover", x, y, false);
    fire(canvas, "pointermove", x, y, false);
    fire(canvas, "mousemove", x, y, false);
    fire(canvas, "pointerdown", x, y, true);
    fire(canvas, "mousedown", x, y, true);
    await sleep(15);
    fire(canvas, "pointerup", x, y, false);
    fire(canvas, "mouseup", x, y, false);
    fire(canvas, "click", x, y, false);
  }

  async function drag(canvas, a, b) {
    fire(canvas, "pointermove", a.x, a.y, false);
    fire(canvas, "pointerdown", a.x, a.y, true);
    fire(canvas, "mousedown", a.x, a.y, true);
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const x = a.x + ((b.x - a.x) * i) / steps;
      const y = a.y + ((b.y - a.y) * i) / steps;
      fire(canvas, "pointermove", x, y, true);
      fire(canvas, "mousemove", x, y, true);
      await sleep(12);
    }
    fire(canvas, "pointerup", b.x, b.y, false);
    fire(canvas, "mouseup", b.x, b.y, false);
  }

  async function playMove(move) {
    const canvas = findBoard();
    if (!canvas) { renderHud("err"); console.warn("[ttt-kb] board canvas not found"); return; }
    const rect = canvas.getBoundingClientRect();
    const from = move.slice(0, 2), to = move.slice(2, 4), promo = move[4];
    const a = squareCenter(rect, from), b = squareCenter(rect, to);

    state.busy = true;
    try {
      if (state.mode === "click") {
        await click(canvas, a.x, a.y);
        await sleep(CONFIG.stepDelay);
        await click(canvas, b.x, b.y);
      } else {
        await drag(canvas, a, b);
      }

      if (promo) {
        // Best guess: promotion picker appears stacked from the target square,
        // growing toward the middle of the board.
        await sleep(250);
        const idx = Math.max(0, CONFIG.promoOrder.indexOf(promo));
        const dir = b.y < rect.top + rect.height / 2 ? 1 : -1;
        await click(canvas, b.x, b.y + dir * idx * b.s);
      }
    } finally {
      state.busy = false;
    }
  }

  // ---------- typing ----------
  function isEditable(el) {
    if (!el) return false;
    const t = el.tagName;
    return t === "INPUT" || t === "TEXTAREA" || t === "SELECT" || el.isContentEditable;
  }

  function resetIdle() {
    clearTimeout(state.idleTimer);
    state.idleTimer = setTimeout(() => { state.buf = ""; renderHud(); }, CONFIG.idleClear);
  }

  function looksLikePromotion(m) {
    return (m[1] === "7" && m[3] === "8") || (m[1] === "2" && m[3] === "1");
  }

  async function commit(move) {
    clearTimeout(state.promoTimer);
    clearTimeout(state.idleTimer);
    state.buf = move;
    renderHud("ok");
    await playMove(move);
    state.buf = "";
    bufEl.textContent = move;   // briefly show what was played
    bufEl.style.color = "#7CFC9A";
    setTimeout(() => { if (!state.buf) renderHud(); }, 700);
  }

  function accepts(ch) {
    const n = state.buf.length;
    if (n === 0 || n === 2) return /[a-h]/.test(ch);
    if (n === 1 || n === 3) return /[1-8]/.test(ch);
    if (n === 4) return /[qrbn]/.test(ch);
    return false;
  }

  window.addEventListener("keydown", (e) => {
    // global hotkeys
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.code === "KeyK") { state.enabled = !state.enabled; state.buf = ""; renderHud(); e.preventDefault(); return; }
      if (e.code === "KeyF") { state.flipped = !state.flipped; renderHud(); e.preventDefault(); return; }
      if (e.code === "KeyM") { state.mode = state.mode === "click" ? "drag" : "click"; renderHud(); e.preventDefault(); return; }
    }

    if (!state.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditable(e.target) || isEditable(document.activeElement)) return;
    if (state.busy) return;

    const key = e.key;

    if (state.buf) {
      if (key === "Escape") { state.buf = ""; clearTimeout(state.promoTimer); renderHud(); e.preventDefault(); e.stopPropagation(); return; }
      if (key === "Backspace") { state.buf = state.buf.slice(0, -1); clearTimeout(state.promoTimer); renderHud(); e.preventDefault(); e.stopPropagation(); return; }
      if (key === "Enter" && state.buf.length >= 4) {
        const m = state.buf.slice(0, 4) + (state.buf[4] || (looksLikePromotion(state.buf) ? "q" : ""));
        e.preventDefault(); e.stopPropagation(); commit(m); return;
      }
    }

    if (key.length !== 1) return;
    const ch = key.toLowerCase();

    if (!accepts(ch)) {
      if (state.buf) { e.preventDefault(); e.stopPropagation(); renderHud("err"); }
      return; // nothing typed yet: let the site have its own shortcuts
    }

    e.preventDefault();
    e.stopPropagation();
    clearTimeout(state.promoTimer);
    state.buf += ch;
    resetIdle();
    renderHud();

    if (state.buf.length === 4) {
      if (looksLikePromotion(state.buf)) {
        // wait briefly for a promotion letter, otherwise play as typed
        state.promoTimer = setTimeout(() => commit(state.buf), CONFIG.promoWait);
      } else {
        commit(state.buf);
      }
    } else if (state.buf.length === 5) {
      commit(state.buf);
    }
  }, true);
})();
