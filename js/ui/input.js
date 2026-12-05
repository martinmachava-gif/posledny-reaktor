// Vstup: dotyk a myš na ploche (ťuknutie vs. ťahanie, pinch zoom, koliesko, prejdenie myšou, pravé tlačidlo)
// a klávesnica. Ťuknutie hlási aj druh ukazovateľa ('mouse' | 'touch'), lebo myš stavia jedným kliknutím
// a dotyk dvoma ťuknutiami.

const TAP_SLOP_TOUCH = 10;
const TAP_SLOP_MOUSE = 5;

export function attachInput(canvas, handlers) {
  const pointers = new Map();
  let dragging = false;
  let multi = false;
  let pinchDist = 0;
  let pinchMidX = 0;
  let pinchMidY = 0;

  function local(e) {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  function pinchState() {
    const ps = [...pointers.values()];
    const a = ps[0];
    const b = ps[1];
    return {
      d: Math.hypot(a.x - b.x, a.y - b.y),
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
    };
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button === 2) {
      // pravé tlačidlo = zrušiť (ponuku, opakovanú stavbu, mierenie)
      e.preventDefault();
      if (handlers.onCancel) handlers.onCancel();
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType !== 'mouse' && handlers.onHover) handlers.onHover(null);
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* nič */ }
    const [x, y] = local(e);
    pointers.set(e.pointerId, { x, y, sx: x, sy: y, type: e.pointerType });
    if (pointers.size === 1) {
      dragging = false;
      multi = false;
    } else if (pointers.size === 2) {
      multi = true;
      const p = pinchState();
      pinchDist = p.d;
      pinchMidX = p.mx;
      pinchMidY = p.my;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      // prejdenie myšou bez stlačenia: zvýraznenie miesta a náhľad pod kurzorom
      if (e.pointerType === 'mouse' && handlers.onHover) {
        const [x, y] = local(e);
        handlers.onHover(x, y);
      }
      return;
    }
    e.preventDefault();
    const [x, y] = local(e);
    const dx = x - p.x;
    const dy = y - p.y;
    p.x = x;
    p.y = y;
    if (pointers.size >= 2) {
      const ps = pinchState();
      if (pinchDist > 0 && ps.d > 0) handlers.onZoom(ps.d / pinchDist, ps.mx, ps.my);
      handlers.onPan(ps.mx - pinchMidX, ps.my - pinchMidY);
      pinchDist = ps.d;
      pinchMidX = ps.mx;
      pinchMidY = ps.my;
      return;
    }
    if (!dragging) {
      const slop = p.type === 'mouse' ? TAP_SLOP_MOUSE : TAP_SLOP_TOUCH;
      if (Math.hypot(x - p.sx, y - p.sy) > slop) {
        dragging = true;
        handlers.onPan(x - p.sx - dx, y - p.sy - dy);
      }
    }
    if (dragging) handlers.onPan(dx, dy);
    else if (p.type === 'mouse' && handlers.onHover) handlers.onHover(x, y);
  });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && !pointers.has(e.pointerId) && handlers.onHover) handlers.onHover(null);
  });

  function end(e, cancelled) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    if (pointers.size === 1) {
      // z pinch späť na jeden prst: ďalej len posun, žiadne ťuknutie
      dragging = true;
    }
    if (pointers.size === 0) {
      if (!cancelled && !dragging && !multi) handlers.onTap(p.x, p.y, p.type === 'mouse' ? 'mouse' : 'touch');
      dragging = false;
      multi = false;
    }
  }
  canvas.addEventListener('pointerup', (e) => end(e, false));
  canvas.addEventListener('pointercancel', (e) => end(e, true));
  canvas.addEventListener('lostpointercapture', (e) => {
    if (pointers.has(e.pointerId)) end(e, true);
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [x, y] = local(e);
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= 300;
    const factor = Math.exp(-Math.max(-300, Math.min(300, dy)) * 0.0018);
    handlers.onZoom(factor, x, y);
  }, { passive: false });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const code = e.code || '';
    // číslice podľa fyzickej klávesy (na slovenskej klávesnici dá „1“ znak „+“)
    const dm = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (dm || (!code && k >= '1' && k <= '9')) {
      if (handlers.onDigit(Number(dm ? dm[1] : k))) e.preventDefault();
    } else if (k === ' ' || k === 'Spacebar' || k === 'Enter') {
      // Enter a medzerník v hre spustia/privolajú vlnu; mimo hry (okná, výber levelu) ostanú tlačidlám
      if (e.repeat) {
        if (handlers.inGame && handlers.inGame()) e.preventDefault();
      } else if (handlers.onSpace()) e.preventDefault();
    } else if (code === 'KeyU' || code === 'KeyT' || code === 'KeyX' || (!code && /^[utxUTX]$/.test(k))) {
      const c = code ? code.slice(3).toLowerCase() : k.toLowerCase();
      const map = { u: 'up', t: 'target', x: 'sell' };
      if (!e.repeat && handlers.onTowerKey && handlers.onTowerKey(map[c])) e.preventDefault();
    } else if (code === 'KeyQ' || code === 'KeyW' || (!code && (k === 'q' || k === 'Q' || k === 'w' || k === 'W'))) {
      if (handlers.onStrikeKey(code ? (code === 'KeyQ' ? 0 : 1) : (k.toLowerCase() === 'q' ? 0 : 1))) e.preventDefault();
    } else if (code === 'KeyR' || (!code && (k === 'r' || k === 'R'))) {
      // R = prepnúť rýchlosť ×1 → ×2 → ×3 → ×1 („+“ je na slovenskej klávesnici na klávese 1)
      e.preventDefault();
      if (!e.repeat) handlers.onSpeed(0);
    } else if (code === 'KeyP' || (!code && (k === 'p' || k === 'P'))) {
      e.preventDefault();
      handlers.onPause();
    } else if (code === 'KeyM' || (!code && (k === 'm' || k === 'M'))) {
      // M = vypnúť / zapnúť všetok zvuk (funguje na každej obrazovke)
      if (!e.repeat && handlers.onMute) {
        e.preventDefault();
        handlers.onMute();
      }
    } else if (k === '+' || k === '=' || e.code === 'NumpadAdd') {
      e.preventDefault();
      handlers.onSpeed(1);
    } else if (k === '-' || k === '_' || e.code === 'NumpadSubtract') {
      e.preventDefault();
      handlers.onSpeed(-1);
    } else if (k === 'Escape') {
      handlers.onEscape();
    }
  });
}

// Zabráni posúvaniu a približovaniu celej stránky (iOS ignoruje user-scalable=no)
export function lockPage() {
  const block = (e) => e.preventDefault();
  document.addEventListener('gesturestart', block, { passive: false });
  document.addEventListener('gesturechange', block, { passive: false });
  document.addEventListener('dblclick', block, { passive: false });
  document.addEventListener('touchmove', (e) => {
    if (e.touches && e.touches.length > 1) {
      e.preventDefault();
      return;
    }
    let n = e.target;
    while (n && n !== document.body) {
      if (n.classList && (n.classList.contains('scroll-x') || n.classList.contains('modal-body') || n.classList.contains('screen-box'))) return;
      n = n.parentNode;
    }
    e.preventDefault();
  }, { passive: false });
  document.addEventListener('selectstart', (e) => {
    const t = e.target;
    if (!(t && t.tagName === 'INPUT')) e.preventDefault();
  });
}
