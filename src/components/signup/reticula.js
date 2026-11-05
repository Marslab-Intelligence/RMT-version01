/* =====================================================================
   Retícula · Moxen
   Un fondo de puntos en rejilla que reacciona al cursor: los cercanos se
   apartan, crecen y se encienden, y al irse vuelven a su sitio con un
   pequeño vaivén; al moverlo deprisa, la estela arrastra un poco a los
   que deja atrás. Un clic suelta una onda que recorre toda la rejilla.
   Sin cursor, la rejilla respira despacio. En canvas, sin dependencias.

     Reticula(document.querySelector('[data-reticula]'), { paso: 28, radio: 210 });

   paso: distancia entre puntos · radio: alcance del cursor (px).
   El color sale de la variable CSS --rt-punto.
   ===================================================================== */
(function () {
  'use strict';

  function Reticula(caja, opciones) {
    const o = Object.assign({ paso: 28, radio: 210, empuje: 44, tam: 1.2, rigidez: 170, freno: 12 }, opciones);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

    const lienzo = document.createElement('canvas');
    lienzo.className = 'rt-lienzo';
    lienzo.setAttribute('aria-hidden', 'true');
    caja.prepend(lienzo);
    const ctx = lienzo.getContext('2d');

    // posiciones de reposo, desplazamientos y velocidades, en arreglos planos
    let W = 0, H = 0, n = 0, rx, ry, dx, dy, vx, vy, color = '#fff';
    function ajusta() {
      const r = devicePixelRatio || 1;
      W = caja.clientWidth; H = caja.clientHeight;
      lienzo.width = W * r; lienzo.height = H * r;
      ctx.setTransform(r, 0, 0, r, 0, 0);
      const cols = Math.ceil(W / o.paso) + 1, filas = Math.ceil(H / o.paso) + 1;
      // la rejilla centrada: el sobrante se reparte a los dos lados
      const ox = (W - (cols - 1) * o.paso) / 2, oy = (H - (filas - 1) * o.paso) / 2;
      n = cols * filas;
      rx = new Float32Array(n); ry = new Float32Array(n);
      dx = new Float32Array(n); dy = new Float32Array(n);
      vx = new Float32Array(n); vy = new Float32Array(n);
      for (let i = 0; i < n; i++) { rx[i] = ox + (i % cols) * o.paso; ry[i] = oy + Math.floor(i / cols) * o.paso; }
      color = getComputedStyle(caja).getPropertyValue('--rt-punto').trim() || '#fff';
    }
    ajusta();
    new ResizeObserver(ajusta).observe(caja);
    const tandas = Array.from({ length: 14 }, () => []);

    let mx = 0, my = 0, cx = 0, cy = 0, dentro = false, visto = false, asienta = false, fuerza = 0, reloj = 0, previo = 0;
    let vcx = 0, vcy = 0;          // la velocidad del punto de influencia, para la estela
    let ondas = [];                // los clics: una onda por clic, con su centro y su edad
    function apunta(e) {
      const r = caja.getBoundingClientRect();
      mx = e.clientX - r.left; my = e.clientY - r.top;
      const antes = dentro;
      dentro = mx >= 0 && my >= 0 && mx <= r.width && my <= r.height;
      if (dentro && !antes && fuerza < .01) { cx = mx; cy = my; }   // sin cruzar la pantalla al entrar
      // si el cursor ya estaba sobre la página al cargar, el efecto ya está ahí
      if (!visto) { visto = true; if (dentro) { fuerza = 1; cx = mx; cy = my; asienta = true; } }
    }
    addEventListener('pointermove', apunta, { passive: true });
    addEventListener('pointerdown', e => {
      apunta(e);
      if (dentro && !reduce) ondas.push({ x: mx, y: my, t: 0 });
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { dentro = false; });

    function paso(t) {
      const dt = previo ? Math.min(.05, (t - previo) / 1000) : 0;
      previo = t; reloj += dt;
      // el punto de influencia se desliza tras el cursor y se apaga al salir
      const k = 1 - Math.exp(-dt * 20);
      const cx0 = cx, cy0 = cy;
      cx += (mx - cx) * k; cy += (my - cy) * k;
      if (dt) { vcx += ((cx - cx0) / dt - vcx) * Math.min(1, dt * 10); vcy += ((cy - cy0) / dt - vcy) * Math.min(1, dt * 10); }
      fuerza += ((dentro ? 1 : 0) - fuerza) * (1 - Math.exp(-dt * 4));
      // las ondas viajan a 900 px/s y se apagan en 1,6 s
      ondas.forEach(w => { w.t += dt; });
      ondas = ondas.filter(w => w.t < 1.6);

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = color;
      /* Los puntos se dibujan en tandas, una por nivel de brillo: un solo
         fill() por tanda en vez de uno por punto (son más de mil). */
      const NIVELES = 14;
      for (let l = 0; l < NIVELES; l++) tandas[l].length = 0;
      const R = o.radio, pasos = dt > 1 / 70 ? 2 : 1, h = dt / pasos;
      // la estela: hacia dónde y cuánto arrastra el movimiento (limitado)
      const rap = Math.hypot(vcx, vcy), arr = Math.min(1, rap / 2200) * 26, ax = rap ? vcx / rap : 0, ay = rap ? vcy / rap : 0;
      for (let i = 0; i < n; i++) {
        const ex = rx[i] - cx, ey = ry[i] - cy, d = Math.sqrt(ex * ex + ey * ey);
        const c = (d < R ? 1 - d / R : 0) * fuerza;
        // el empuje cae más despacio que el brillo: deja un hueco alrededor
        const empuje = Math.pow(c, 1.4) * o.empuje;
        let f = c * c;
        /* Cada punto tiene un resorte hacia su «meta»: lejos del cursor,
           su sitio; cerca, un poco más allá, en la dirección contraria y
           algo arrastrado hacia donde va el cursor. El resorte da el
           vaivén al volver. */
        let tx = d ? ex / d * empuje : 0, ty = d ? ey / d * empuje : 0;
        tx += ax * arr * c; ty += ay * arr * c;
        // las ondas: un anillo que empuja hacia fuera al pasar y enciende los puntos
        for (let w = 0; w < ondas.length; w++) {
          const q = ondas[w], qx = rx[i] - q.x, qy = ry[i] - q.y, qd = Math.sqrt(qx * qx + qy * qy) || 1;
          const frente = q.t * 900, g = (qd - frente) / 70, a = Math.exp(-g * g) * (1 - q.t / 1.6);
          if (a < .01) continue;
          tx += qx / qd * a * 26; ty += qy / qd * a * 26; f = Math.max(f, a * .8);
        }
        if (reduce || asienta) { dx[i] = tx; dy[i] = ty; vx[i] = vy[i] = 0; }
        else for (let s = 0; s < pasos; s++) {
          vx[i] += (o.rigidez * (tx - dx[i]) - o.freno * vx[i]) * h;
          vy[i] += (o.rigidez * (ty - dy[i]) - o.freno * vy[i]) * h;
          dx[i] += vx[i] * h; dy[i] += vy[i] * h;
        }
        // la respiración: una onda lenta que cruza la rejilla en diagonal
        const ola = reduce ? 0 : Math.sin(reloj * 1.1 - (rx[i] + ry[i]) * .009) * .5 + .5;
        const alfa = Math.min(1, .16 + ola * .12 + f * .84);
        tandas[Math.min(NIVELES - 1, Math.round(alfa * (NIVELES - 1)))].push(i, o.tam + f * 3.2);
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
      requestAnimationFrame(paso);
    }
    requestAnimationFrame(paso);

    return { lienzo };
  }

  window.Reticula = Reticula;
})();
