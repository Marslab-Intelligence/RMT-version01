/**
 * Halftone Progressive Disclosure Engine
 * Procedural mountain landscape sampled at 45° halftone grid.
 * Dynamically sharpens as form steps are fulfilled.
 * Fully theme-adaptive: inverts dot luminosity and updates ink palette on light/dark mode.
 */

export const CELDAS = [34, 22, 14, 8.5, 4.4];
const ANGULO = Math.PI / 4;
const TAU = Math.PI * 2;

const lim = (v, a, b) => Math.max(a, Math.min(b, v));

function resorte(x, par, e) {
  return { x, v: 0, meta: x, k: par.k, c: par.c, e: e || 0.0008 };
}

function avanza(r, dt) {
  for (let t = dt; t > 0;) {
    const h = Math.min(t, 1 / 240);
    r.v += (r.k * (r.meta - r.x) - r.c * r.v) * h;
    r.x += r.v * h;
    t -= h;
  }
}

const enReposo = (r) => Math.abs(r.v) < r.e * 10 && Math.abs(r.meta - r.x) < r.e;
const fija = (r) => { r.x = r.meta; r.v = 0; };

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MUELLES = {
  celda: { k: 115, c: 17 },
  destello: { k: 52, c: 10.5 },
  pieza: { k: 420, c: 20 },
};

function ruido(semilla, nodos) {
  const r = mulberry32(semilla);
  const v = Array.from({ length: nodos + 3 }, () => r());
  return (x) => {
    const t = lim(x, 0, 0.9999) * nodos;
    const i = Math.floor(t);
    const f = t - i;
    const s = f * f * (3 - 2 * f);
    return v[i] * (1 - s) + v[i + 1] * s;
  };
}

function generarPaisaje(W, H) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  const gris = (t) => {
    const k = Math.round(lim(t, 0, 1) * 255);
    return `rgb(${k},${k},${k})`;
  };

  // Sky gradient
  let gr = g.createLinearGradient(0, 0, 0, H * 0.78);
  gr.addColorStop(0, gris(0.5));
  gr.addColorStop(0.5, gris(0.74));
  gr.addColorStop(1, gris(0.96));
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);

  // Sun & radial aura
  const sx = W * 0.64;
  const sy = H * 0.4;
  const sr = W * 0.1;
  gr = g.createRadialGradient(sx, sy, sr * 0.4, sx, sy, sr * 4.4);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.5)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  g.fillStyle = gris(1);
  g.beginPath();
  g.arc(sx, sy, sr, 0, TAU);
  g.fill();

  // Cloud streaks
  g.lineCap = 'round';
  [
    [0.12, 0.2, 0.46, 3],
    [0.34, 0.27, 0.62, 2],
    [0.5, 0.15, 0.84, 2.5],
  ].forEach(([x0, y0, x1, w]) => {
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x0 * W, y0 * H);
    g.bezierCurveTo((x0 + 0.08) * W, (y0 - 0.015) * H, (x1 - 0.08) * W, (y0 + 0.012) * H, x1 * W, y0 * H + 2);
    g.stroke();
  });

  // Mountain ridges
  const capas = [
    { base: 0.55, amp: 0.15, tono: 0.66, semilla: 11, picos: 1.5 },
    { base: 0.66, amp: 0.2, tono: 0.46, semilla: 29, picos: 1.4 },
    { base: 0.79, amp: 0.2, tono: 0.26, semilla: 53, picos: 1.2 },
    { base: 0.93, amp: 0.16, tono: 0.08, semilla: 71, picos: 1 },
  ];
  capas.forEach((cp) => {
    const n1 = ruido(cp.semilla, 3);
    const n2 = ruido(cp.semilla + 7, 8);
    const n3 = ruido(cp.semilla + 13, 21);
    const cresta = (x) => {
      const v = 0.55 * n1(x) + 0.3 * n2(x) + 0.15 * n3(x);
      return H * (cp.base - cp.amp * Math.pow(v, cp.picos));
    };
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W; x += 3) g.lineTo(x, cresta(x / W));
    g.lineTo(W, H);
    g.closePath();
    const alto = H * (cp.base - cp.amp);
    const gradiente = g.createLinearGradient(0, alto, 0, alto + H * 0.34);
    gradiente.addColorStop(0, gris(cp.tono));
    gradiente.addColorStop(1, gris(Math.min(0.97, cp.tono + 0.3)));
    g.fillStyle = gradiente;
    g.fill();

    // Illuminated crest ridge
    g.strokeStyle = gris(Math.min(0.98, cp.tono + 0.22));
    g.lineWidth = 1.6;
    g.beginPath();
    for (let x = 0; x <= W; x += 3) {
      const y = cresta(x / W);
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  });

  const d = g.getImageData(0, 0, W, H).data;
  const lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lum[i] = d[i * 4] / 255;
  return { w: W, h: H, lum };
}

export function createHalftoneEngine({ canvas, panel, isDark = false, reducedMotion = false }) {
  if (!canvas || !panel) return null;
  const ctx = canvas.getContext('2d');
  const img = generarPaisaje(360, 480);

  let cw = 0;
  let ch = 0;
  let dpr = 1;
  let invierte = Boolean(isDark);
  let tinta = invierte ? '#5b7dff' : '#1f4dff';

  const rS = resorte(Math.log(CELDAS[0]), MUELLES.celda, 0.002);
  const rF = resorte(0, MUELLES.destello, 0.002);
  const muelles = [rS, rF];

  let raf = 0;
  let ult = 0;

  function sample(x, y, k) {
    const u = (x - k.ox) / k.w;
    const v = (y - k.oy) / k.h;
    const ix = lim(Math.floor(u * img.w), 0, img.w - 1);
    const iy = lim(Math.floor(v * img.h), 0, img.h - 1);
    return img.lum[iy * img.w + ix];
  }

  function pinta() {
    if (!cw || !ch) return;
    const escala = lim(cw / 560, 0.6, 1);
    const s = Math.exp(rS.x) * escala;
    const f = lim(rF.x, 0, 1);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const ia = img.w / img.h;
    const pa = cw / ch;
    const k =
      pa > ia
        ? { w: cw, h: cw / ia, ox: 0, oy: ch - cw / ia }
        : { w: ch * ia, h: ch, ox: (cw - ch * ia) / 2, oy: 0 };

    const cos = Math.cos(ANGULO);
    const sin = Math.sin(ANGULO);
    const n = Math.ceil((Math.hypot(cw, ch) / 2 + s) / s);

    ctx.fillStyle = tinta;
    ctx.beginPath();
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        const px = cw / 2 + (i * cos - j * sin) * s;
        const py = ch / 2 + (i * sin + j * cos) * s;
        if (px < -s || px > cw + s || py < -s || py > ch + s) continue;

        const l = sample(px, py, k);
        // Adaptive dot formula: on dark theme, points represent light; on light theme, ink represents shadow
        const oscuro = invierte ? lim((l - 0.08) * 1.2, 0, 1) : lim((1 - l - 0.05) * 1.22, 0, 1);
        let r = s * 0.5 * Math.sqrt(oscuro) * 1.06;
        if (f > 0) r += (s * 0.8 - r) * f;
        if (r < 0.28) continue;

        ctx.moveTo(px + r, py);
        ctx.arc(px, py, r, 0, TAU);
      }
    }
    ctx.fill();
  }

  function bucle(ts) {
    const dt = Math.min(0.05, ult ? (ts - ult) / 1000 : 1 / 60);
    ult = ts;
    let vivo = false;
    muelles.forEach((r) => {
      avanza(r, dt);
      if (enReposo(r)) fija(r);
      else vivo = true;
    });
    pinta();
    if (vivo) {
      raf = requestAnimationFrame(bucle);
    } else {
      raf = 0;
      ult = 0;
    }
  }

  function despierta() {
    if (reducedMotion) {
      muelles.forEach(fija);
      pinta();
      return;
    }
    if (!raf) raf = requestAnimationFrame(bucle);
  }

  function resize() {
    const r = panel.getBoundingClientRect();
    cw = Math.max(1, Math.round(r.width));
    ch = Math.max(1, Math.round(r.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);

    // Read current theme variables from DOM
    const computedInk = getComputedStyle(panel).getPropertyValue('--sm-azul').trim();
    if (computedInk) tinta = computedInk;

    pinta();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(panel);
  resize();

  if (!reducedMotion) {
    rS.x = Math.log(CELDAS[0] * 1.9);
    despierta();
  } else {
    fija(rS);
    pinta();
  }

  return {
    setStep(stepIndex) {
      const idx = lim(stepIndex, 0, CELDAS.length - 1);
      rS.meta = Math.log(CELDAS[idx]);
      despierta();
    },
    setTheme(dark) {
      invierte = Boolean(dark);
      const computedInk = getComputedStyle(panel).getPropertyValue('--sm-azul').trim();
      tinta = computedInk || (invierte ? '#5b7dff' : '#1f4dff');
      pinta();
    },
    triggerFlash(callback) {
      rF.meta = 1;
      rS.meta = Math.log(CELDAS[4]);
      despierta();
      if (callback) setTimeout(callback, reducedMotion ? 50 : 600);
    },
    reset() {
      rF.meta = 0;
      rF.x = 0;
      rS.meta = Math.log(CELDAS[0]);
      despierta();
    },
    destroy() {
      observer.disconnect();
      if (raf) cancelAnimationFrame(raf);
    },
  };
}

