/**
 * Retícula Background Engine
 * Interactive dot-grid background that reacts to cursor movement.
 * Dots near the cursor push away, grow and brighten; a click sends a wave
 * across the entire grid. Without cursor activity the grid breathes slowly.
 * Adapted from Retícula · Moxen for the Login/Signup canvas panel.
 *
 * API mirrors halftoneEngine so Login.jsx can swap with minimal changes:
 *   createReticulaEngine({ canvas, panel, isDark, reducedMotion })
 *   => { setStep, setTheme, triggerFlash, reset, destroy }
 */

const lim = (v, a, b) => Math.max(a, Math.min(b, v));

export function createReticulaEngine({ canvas, panel, isDark = false, reducedMotion = false }) {
  if (!canvas || !panel) return null;

  const ctx = canvas.getContext('2d');

  // ── tunables ──
  const PASO   = 28;   // spacing between dots
  const RADIO  = 210;  // cursor influence radius (px)
  const EMPUJE = 44;   // how far dots push away
  const TAM    = 1.2;  // base dot radius
  const RIGIDEZ = 170;
  const FRENO   = 12;

  // ── grid state (flat arrays for speed) ──
  let W = 0, H = 0, n = 0;
  let rx, ry, dx, dy, vx, vy;
  let color = '#fff';
  let dpr = 1;
  const tandas = Array.from({ length: 14 }, () => []);

  // ── cursor tracking ──
  let mx = 0, my = 0, cx = 0, cy = 0;
  let dentro = false, visto = false, asienta = false, fuerza = 0;
  let vcx = 0, vcy = 0;
  let ondas = [];
  let reloj = 0, previo = 0;
  let raf = 0;

  // ── theme palette ──
  function pickColor() {
    const v = getComputedStyle(panel).getPropertyValue('--sm-azul').trim();
    if (v) return v;
    return isDark ? '#5b7dff' : '#1f4dff';
  }

  // ── build / rebuild grid ──
  function ajusta() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = panel.getBoundingClientRect();
    W = Math.max(1, Math.round(rect.width));
    H = Math.max(1, Math.round(rect.height));
    canvas.width  = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width  = W + 'px';
    canvas.style.height = H + 'px';

    const cols = Math.ceil(W / PASO) + 1;
    const filas = Math.ceil(H / PASO) + 1;
    const ox = (W - (cols - 1) * PASO) / 2;
    const oy = (H - (filas - 1) * PASO) / 2;
    n = cols * filas;
    rx = new Float32Array(n);
    ry = new Float32Array(n);
    dx = new Float32Array(n);
    dy = new Float32Array(n);
    vx = new Float32Array(n);
    vy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      rx[i] = ox + (i % cols) * PASO;
      ry[i] = oy + Math.floor(i / cols) * PASO;
    }
    color = pickColor();
  }

  ajusta();
  const observer = new ResizeObserver(ajusta);
  observer.observe(panel);

  // ── pointer events (scoped to panel) ──
  function apunta(e) {
    const r = panel.getBoundingClientRect();
    mx = e.clientX - r.left;
    my = e.clientY - r.top;
    const antes = dentro;
    dentro = mx >= 0 && my >= 0 && mx <= r.width && my <= r.height;
    if (dentro && !antes && fuerza < 0.01) { cx = mx; cy = my; }
    if (!visto) {
      visto = true;
      if (dentro) { fuerza = 1; cx = mx; cy = my; asienta = true; }
    }
  }

  function handleDown(e) {
    apunta(e);
    if (dentro && !reducedMotion) ondas.push({ x: mx, y: my, t: 0 });
  }

  function handleLeave() { dentro = false; }

  window.addEventListener('pointermove', apunta, { passive: true });
  window.addEventListener('pointerdown', handleDown, { passive: true });
  document.documentElement.addEventListener('pointerleave', handleLeave);

  // ── animation loop ──
  function paso(t) {
    const dt = previo ? Math.min(0.05, (t - previo) / 1000) : 0;
    previo = t;
    reloj += dt;

    // smoothly follow cursor
    const k = 1 - Math.exp(-dt * 20);
    const cx0 = cx, cy0 = cy;
    cx += (mx - cx) * k;
    cy += (my - cy) * k;
    if (dt) {
      vcx += ((cx - cx0) / dt - vcx) * Math.min(1, dt * 10);
      vcy += ((cy - cy0) / dt - vcy) * Math.min(1, dt * 10);
    }
    fuerza += ((dentro ? 1 : 0) - fuerza) * (1 - Math.exp(-dt * 4));

    // advance wave timers
    ondas.forEach(w => { w.t += dt; });
    ondas = ondas.filter(w => w.t < 1.6);

    // ── draw ──
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = color;

    const NIVELES = 14;
    for (let l = 0; l < NIVELES; l++) tandas[l].length = 0;

    const R = RADIO;
    const pasos = dt > 1 / 70 ? 2 : 1;
    const h = dt / pasos;

    // trail drag direction
    const rap = Math.hypot(vcx, vcy);
    const arr = Math.min(1, rap / 2200) * 26;
    const ax = rap ? vcx / rap : 0;
    const ay = rap ? vcy / rap : 0;

    for (let i = 0; i < n; i++) {
      const ex = rx[i] - cx, ey = ry[i] - cy;
      const d = Math.sqrt(ex * ex + ey * ey);
      const c = (d < R ? 1 - d / R : 0) * fuerza;
      const empuje = Math.pow(c, 1.4) * EMPUJE;
      let f = c * c;

      let tx = d ? ex / d * empuje : 0;
      let ty = d ? ey / d * empuje : 0;
      tx += ax * arr * c;
      ty += ay * arr * c;

      // click waves
      for (let w = 0; w < ondas.length; w++) {
        const q = ondas[w];
        const qx = rx[i] - q.x, qy = ry[i] - q.y;
        const qd = Math.sqrt(qx * qx + qy * qy) || 1;
        const frente = q.t * 900;
        const g = (qd - frente) / 70;
        const a = Math.exp(-g * g) * (1 - q.t / 1.6);
        if (a < 0.01) continue;
        tx += qx / qd * a * 26;
        ty += qy / qd * a * 26;
        f = Math.max(f, a * 0.8);
      }

      if (reducedMotion || asienta) {
        dx[i] = tx; dy[i] = ty; vx[i] = vy[i] = 0;
      } else {
        for (let s = 0; s < pasos; s++) {
          vx[i] += (RIGIDEZ * (tx - dx[i]) - FRENO * vx[i]) * h;
          vy[i] += (RIGIDEZ * (ty - dy[i]) - FRENO * vy[i]) * h;
          dx[i] += vx[i] * h;
          dy[i] += vy[i] * h;
        }
      }

      // gentle breathing wave
      const ola = reducedMotion ? 0 : Math.sin(reloj * 1.1 - (rx[i] + ry[i]) * 0.009) * 0.5 + 0.5;
      const alfa = Math.min(1, 0.16 + ola * 0.12 + f * 0.84);
      tandas[Math.min(NIVELES - 1, Math.round(alfa * (NIVELES - 1)))].push(i, TAM + f * 3.2);
    }

    for (let l = 0; l < NIVELES; l++) {
      const tn = tandas[l];
      if (!tn.length) continue;
      ctx.globalAlpha = l / (NIVELES - 1);
      ctx.beginPath();
      for (let j = 0; j < tn.length; j += 2) {
        const i = tn[j], x = rx[i] + dx[i], y = ry[i] + dy[i];
        ctx.moveTo(x + tn[j + 1], y);
        ctx.arc(x, y, tn[j + 1], 0, 6.2832);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    asienta = false;
    raf = requestAnimationFrame(paso);
  }

  raf = requestAnimationFrame(paso);

  // ── public API (compatible with halftoneEngine) ──
  return {
    /** setStep is a no-op for Reticula (no progressive disclosure) but keeps API compat */
    setStep(_stepIndex) { /* no-op */ },

    setTheme(dark) {
      isDark = Boolean(dark);
      color = pickColor();
    },

    triggerFlash(callback) {
      // fire a wave from the center
      if (!reducedMotion) {
        ondas.push({ x: W / 2, y: H / 2, t: 0 });
      }
      if (callback) setTimeout(callback, reducedMotion ? 50 : 600);
    },

    reset() {
      ondas = [];
      for (let i = 0; i < n; i++) {
        dx[i] = dy[i] = vx[i] = vy[i] = 0;
      }
    },

    destroy() {
      observer.disconnect();
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', apunta);
      window.removeEventListener('pointerdown', handleDown);
      document.documentElement.removeEventListener('pointerleave', handleLeave);
    },

    /** expose canvas element */
    lienzo: canvas,
  };
}

