import React, { useEffect, useRef } from 'react';

/*
 * DotGlobe — a small sphere of dots on a canvas, for the Ask RMT dock and header.
 *
 * Dots are spread with a Fibonacci spiral (even spacing, no crowded poles); a smooth 3D noise marks "land", where
 * dots are larger and brighter. The globe spins on a tilted axis, dots under the pointer lift like a lens, and
 * `wave()` (or the pointer entering) sends a ripple across the surface. A tilted orbit ring with a satellite passes
 * in front and behind. Dot colour is the CSS variable --globe-dot ("r, g, b") read from the canvas, so it follows
 * the theme. With reduced motion the globe is drawn once and stays still.
 */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const PERSP = 3.2;   // camera distance, in radii

function mul(a, b) {
  const m = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return m;
}
function axisRot(x, y, z, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
// keep the matrix a pure rotation as small errors pile up
function orthonormal(m) {
  let a = [m[0], m[3], m[6]], b = [m[1], m[4], m[7]];
  const la = Math.hypot(...a); a = a.map(v => v / la);
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  b = b.map((v, i) => v - d * a[i]);
  const lb = Math.hypot(...b); b = b.map(v => v / lb);
  const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
}
const land = (x, y, z) =>
  Math.sin(x * 2.1 + 1.3) * Math.cos(y * 2.6 - .4) + Math.sin(z * 2.9 + y * 1.2 + .8) * .8
  + Math.sin(x * 5.3 - z * 4.1) * .28 + Math.cos(y * 6.2 + x * 3.3) * .2;
const ORBIT_AXIS = mul(axisRot(0, 0, 1, -.3), axisRot(1, 0, 0, .3));

export default function DotGlobe({ points = 520, spin = .5, radius = .34, orbit = true, className = '' }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const g = canvas.getContext('2d');
    const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const N = points;
    const P = new Float32Array(N * 3), L = new Uint8Array(N), lift = new Float32Array(N), vel = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const y = 1 - (i + .5) / N * 2, r = Math.sqrt(1 - y * y), a = i * GOLDEN;
      P[i * 3] = Math.cos(a) * r; P[i * 3 + 1] = y; P[i * 3 + 2] = Math.sin(a) * r;
      L[i] = land(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]) > .55 ? 1 : 0;
    }

    let W = 0, H = 0, R = 0, cx = 0, cy = 0, dpr = 1, color = '255, 255, 255';
    const measure = () => {
      // exactly one canvas pixel per screen pixel: any resampling (up or down) softens small dots
      dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      R = Math.min(W, H) * radius;
      cx = W / 2; cy = H / 2;
    };
    const readColor = () => { color = getComputedStyle(canvas).getPropertyValue('--globe-dot').trim() || color; };

    let M = axisRot(1, 0, 0, -.42), clock = 0, before = 0, raf = 0, frame = 0, pointer = null;
    const waves = [];
    const under = (x, y) => {
      const u = (x - cx) / R, v = (y - cy) / R, d = u * u + v * v;
      if (d >= 1) return null;
      const q = [u, v, Math.sqrt(1 - d)];
      return [M[0] * q[0] + M[3] * q[1] + M[6] * q[2], M[1] * q[0] + M[4] * q[1] + M[7] * q[2], M[2] * q[0] + M[5] * q[1] + M[8] * q[2]];
    };

    function drawOrbit(front) {
      const RO = 1.34, STEPS = 120;
      g.strokeStyle = `rgb(${color})`;
      g.lineWidth = Math.max(1, R / 200);
      g.globalAlpha = front ? .85 : .3;
      g.beginPath();
      let on = false;
      for (let j = 0; j <= STEPS; j++) {
        const a = j / STEPS * Math.PI * 2, v = [Math.cos(a) * RO, 0, Math.sin(a) * RO];
        const x = ORBIT_AXIS[0] * v[0] + ORBIT_AXIS[2] * v[2], y = ORBIT_AXIS[3] * v[0] + ORBIT_AXIS[5] * v[2], z = ORBIT_AXIS[6] * v[0] + ORBIT_AXIS[8] * v[2];
        const k = PERSP / (PERSP - z), sx = cx + x * R * k, sy = cy + y * R * k;
        if ((z > 0) === front) { on ? g.lineTo(sx, sy) : g.moveTo(sx, sy); on = true; } else on = false;
      }
      g.stroke();
      // the satellite and its trail
      for (let e = 0; e < 12; e++) {
        const a = clock * .9 - e * .03, v = [Math.cos(a) * RO, 0, Math.sin(a) * RO];
        const x = ORBIT_AXIS[0] * v[0] + ORBIT_AXIS[2] * v[2], y = ORBIT_AXIS[3] * v[0] + ORBIT_AXIS[5] * v[2], z = ORBIT_AXIS[6] * v[0] + ORBIT_AXIS[8] * v[2];
        if ((z > 0) !== front) continue;
        const k = PERSP / (PERSP - z);
        g.globalAlpha = (e ? .5 * (1 - e / 12) : 1) * (front ? 1 : .35);
        g.beginPath(); g.arc(cx + x * R * k, cy + y * R * k, (e ? 1.1 : 2.1) * k * (1 - e / 18) * Math.max(.7, R / 60), 0, 6.2832); g.fill();
      }
      g.globalAlpha = 1;
    }

    function draw(t) {
      const dt = Math.min(.05, before ? (t - before) / 1000 : 1 / 60);
      before = t; clock += dt;
      if (frame++ % 30 === 0) readColor();
      if (!reduced) M = orthonormal(mul(axisRot(0, 1, 0, -spin * dt), M));

      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      g.fillStyle = `rgb(${color})`;
      if (orbit) drawOrbit(false);

      while (waves.length && clock - waves[0].t > 2.2) waves.shift();
      const live = waves.map(w => ({ p: w.p, dist: (clock - w.t) * 2.4, force: 1 - (clock - w.t) / 2.2 }));
      const dotScale = R / 240;
      for (let i = 0; i < N; i++) {
        const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2];
        const x = M[0] * px + M[1] * py + M[2] * pz, y = M[3] * px + M[4] * py + M[5] * pz, z = M[6] * px + M[7] * py + M[8] * pz;
        let goal = 0, glow = 0;
        if (pointer && z > 0 && !reduced) {
          const d2 = ((cx + x * R - pointer[0]) ** 2 + (cy + y * R - pointer[1]) ** 2) / (R * R * .06);
          if (d2 < 9) { const e = Math.exp(-d2); goal += e * .14; glow += e; }
        }
        for (const v of live) {
          const ang = Math.acos(Math.max(-1, Math.min(1, px * v.p[0] + py * v.p[1] + pz * v.p[2])));
          const e = Math.exp(-(((ang - v.dist) / .18) ** 2)) * v.force;
          goal += e * .16; glow += e * 1.4;
        }
        // a spring per dot: up fast, down with a small bounce
        vel[i] += ((goal - lift[i]) * 260 - vel[i] * 18) * dt;
        lift[i] += vel[i] * dt;
        const r = 1 + lift[i], k = PERSP / (PERSP - z * r), front = (z + 1) / 2;
        // small globes need more light than the full-screen original: the front face is fully lit
        const a = (.3 + .7 * front ** 1.1) * (L[i] ? 1 : .62) + Math.min(.6, glow * .5);
        // radius in screen pixels, never under ~0.7px so a dot is a solid point, not a grey smudge
        const s = Math.max(.7, ((L[i] ? 1.7 : 1) + front * .8 + Math.min(1.2, glow)) * k * dotScale * 1.9);
        // centres snapped to the pixel grid keep edges crisp as the globe turns
        const sx = Math.round((cx + x * r * R * k) * dpr) / dpr, sy = Math.round((cy + y * r * R * k) * dpr) / dpr;
        g.globalAlpha = Math.min(1, a);
        g.beginPath(); g.arc(sx, sy, s, 0, 6.2832); g.fill();
      }
      g.globalAlpha = 1;
      if (orbit) drawOrbit(true);
      if (!reduced) raf = requestAnimationFrame(draw);
    }

    const local = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const onMove = (e) => { pointer = local(e); };
    const onEnter = (e) => { const p = under(...local(e)); if (p) waves.push({ p, t: clock }); };
    const onLeave = () => { pointer = null; };
    // the host (the dock button) is the hit area, so the globe reacts wherever the pointer is on it
    const host = canvas.parentElement;
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerenter', onEnter);
    host.addEventListener('pointerleave', onLeave);
    const ro = new ResizeObserver(() => { measure(); if (reduced) draw(performance.now()); });
    ro.observe(canvas);
    measure(); readColor();
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect();
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerenter', onEnter);
      host.removeEventListener('pointerleave', onLeave);
    };
  }, [points, spin, radius, orbit]);

  return <canvas ref={ref} className={`globe-canvas ${className}`} aria-hidden="true" />;
}
