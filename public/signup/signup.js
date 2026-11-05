/* =====================================================================
   Signup Halftone Experience
   Adaptive progressive-disclosure registration with dynamic halftone art.
   Theme-adaptive for both light and dark systems.
   ===================================================================== */
(function () {
  'use strict';

  /* ── Configurable parameters ── */
  const CELDAS = [34, 22, 14, 8.5, 4.4];           // Cell sizes (px) for 0, 1, 2, 3, 4 steps
  const ANGULO = Math.PI / 4;                      // 45° grid angle
  const REGLAS = {
    nombre: v => v.trim().length >= 3,
    correo: v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()),
    clave: v => v.length >= 8 && /[0-9]/.test(v) && /[A-Za-z]/.test(v),
  };
  const ERRORES = {
    nombre: 'Please enter at least 3 characters for the account name.',
    correo: 'Please enter a valid email address (e.g. you@company.com).',
    clave: 'Use 8 or more characters with letters and at least one number.',
    acepto: 'Please accept the terms and conditions to proceed.',
  };
  const PIES = [
    'Each field you complete refines the image.',
    'One step in and the halftone begins to sharpen.',
    'The landscape is coming into focus.',
    'Almost there: one final step.',
    'The image is resolved. Ready to create your account.'
  ];

  /* ── Utilities ── */
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const mqReduced = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mqReduced.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const TAU = Math.PI * 2;

  // Spring simulation
  const resorte = (x, par, e) => ({ x, v: 0, meta: x, k: par.k, c: par.c, e: e || .0008 });
  function avanza(r, dt) {
    for (let t = dt; t > 0;) {
      const h = Math.min(t, 1 / 240);
      r.v += (r.k * (r.meta - r.x) - r.c * r.v) * h;
      r.x += r.v * h;
      t -= h;
    }
  }
  const enReposo = r => Math.abs(r.v) < r.e * 10 && Math.abs(r.meta - r.x) < r.e;
  const fija = r => { r.x = r.meta; r.v = 0; };

  const SOPORTA_LINEAR = !!(window.CSS && CSS.supports && CSS.supports('animation-timing-function', 'linear(0, 1)'));
  function muelle(par) {
    if (!SOPORTA_LINEAR) return 'cubic-bezier(.34, 1.56, .64, 1)';
    const pts = [0];
    let x = 0, v = 0, t = 0;
    while (t < 3) {
      v += (par.k * (1 - x) - par.c * v) / 240; x += v / 240; t += 1 / 240;
      pts.push(x);
      if (t > .15 && Math.abs(1 - x) < .002 && Math.abs(v) < .02) break;
    }
    const out = [];
    for (let i = 0; i <= 40; i++) out.push(pts[Math.round(i / 40 * (pts.length - 1))].toFixed(4));
    out[40] = '1';
    return 'linear(' + out.join(', ') + ')';
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  const MUELLES = {
    celda: { k: 115, c: 17 },
    destello: { k: 52, c: 10.5 },
    pieza: { k: 420, c: 20 },
  };

  /* ── Procedural landscape generator ── */
  function ruido(semilla, nodos) {
    const r = mulberry32(semilla);
    const v = Array.from({ length: nodos + 3 }, () => r());
    return x => {
      const t = lim(x, 0, .9999) * nodos, i = Math.floor(t), f = t - i, s = f * f * (3 - 2 * f);
      return v[i] * (1 - s) + v[i + 1] * s;
    };
  }

  function paisaje(W, H) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    const gris = t => { const k = Math.round(lim(t, 0, 1) * 255); return 'rgb(' + k + ',' + k + ',' + k + ')'; };

    // Sky
    let gr = g.createLinearGradient(0, 0, 0, H * .78);
    gr.addColorStop(0, gris(.5)); gr.addColorStop(.5, gris(.74)); gr.addColorStop(1, gris(.96));
    g.fillStyle = gr; g.fillRect(0, 0, W, H);

    // Sun and halo
    const sx = W * .64, sy = H * .4, sr = W * .1;
    gr = g.createRadialGradient(sx, sy, sr * .4, sx, sy, sr * 4.4);
    gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(.35, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = gris(1); g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.fill();

    // Cloud streaks
    g.lineCap = 'round';
    [[.12, .2, .46, 3], [.34, .27, .62, 2], [.5, .15, .84, 2.5]].forEach(([x0, y0, x1, w]) => {
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = w;
      g.beginPath(); g.moveTo(x0 * W, y0 * H); g.bezierCurveTo((x0 + .08) * W, (y0 - .015) * H, (x1 - .08) * W, (y0 + .012) * H, x1 * W, y0 * H + 2); g.stroke();
    });

    // 4 mountain ridges
    const capas = [
      { base: .55, amp: .15, tono: .66, semilla: 11, picos: 1.5 },
      { base: .66, amp: .2, tono: .46, semilla: 29, picos: 1.4 },
      { base: .79, amp: .2, tono: .26, semilla: 53, picos: 1.2 },
      { base: .93, amp: .16, tono: .08, semilla: 71, picos: 1 },
    ];
    capas.forEach(cp => {
      const n1 = ruido(cp.semilla, 3), n2 = ruido(cp.semilla + 7, 8), n3 = ruido(cp.semilla + 13, 21);
      const cresta = x => {
        const v = .55 * n1(x) + .3 * n2(x) + .15 * n3(x);
        return H * (cp.base - cp.amp * Math.pow(v, cp.picos));
      };
      g.beginPath(); g.moveTo(0, H);
      for (let x = 0; x <= W; x += 3) g.lineTo(x, cresta(x / W));
      g.lineTo(W, H); g.closePath();
      const alto = H * (cp.base - cp.amp);
      const gradiente = g.createLinearGradient(0, alto, 0, alto + H * .34);
      gradiente.addColorStop(0, gris(cp.tono)); gradiente.addColorStop(1, gris(Math.min(.97, cp.tono + .3)));
      g.fillStyle = gradiente; g.fill();

      // Ridge sunlit edge
      g.strokeStyle = gris(Math.min(.98, cp.tono + .22)); g.lineWidth = 1.6; g.beginPath();
      for (let x = 0; x <= W; x += 3) { const y = cresta(x / W); if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); }
      g.stroke();
    });

    const d = g.getImageData(0, 0, W, H).data, lum = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) lum[i] = d[i * 4] / 255;
    return { w: W, h: H, lum };
  }

  /* ── Main Component ── */
  function SignupHalftone(raiz, opc) {
    opc = opc || {};
    const reinicioMs = opc.reinicio != null ? opc.reinicio : 7000;
    const q = s => raiz.querySelector(s);
    const panel = q('[data-panel]'), lienzo = q('[data-trama]'), ctx = lienzo.getContext('2d');
    const destello = q('[data-destello]'), pie = q('[data-pie]');
    const form = q('[data-form]'), enviar = q('[data-enviar]');
    const registro = q('[data-registro]'), bienvenida = q('[data-bienvenida]'), voz = q('[data-voz]');
    const segs = Array.from(raiz.querySelectorAll('[data-segs] i')), nTxt = q('[data-n]');
    const campos = {};
    ['nombre', 'correo', 'clave'].forEach(k => {
      const el = q('[data-campo="' + k + '"]') || q('[data-field="' + k + '"]');
      if (el) campos[k] = { el, input: el.querySelector('input'), error: el.querySelector('.sm-error'), valido: false, t: 0 };
    });
    const aceptoEl = q('[data-campo="acepto"]') || q('[data-field="terms"]');
    const aceptoIn = q('[data-acepto]') || (aceptoEl ? aceptoEl.querySelector('input[type="checkbox"]') : null);
    const fuerza = Array.from(raiz.querySelectorAll('[data-fuerza] i')), fuerzaT = q('[data-fuerza-t]');
    const ver = q('[data-ver]');

    const curvaMuelle = muelle(MUELLES.pieza);
    document.documentElement.style.setProperty('--sm-resorte', curvaMuelle);

    /* ── Halftone canvas rendering ── */
    const img = paisaje(360, 480);
    let cw = 0, ch = 0, dpr = 1, tinta = '#1f4dff', invierte = false;

    function detectDarkMode() {
      const root = document.documentElement;
      if (root.classList.contains('dark') || root.dataset.theme === 'dark' || root.dataset.tema === 'oscuro') return true;
      if (root.classList.contains('light') || root.dataset.theme === 'light' || root.dataset.tema === 'claro') return false;
      return mq.matches;
    }

    function mide() {
      const r = panel.getBoundingClientRect();
      cw = Math.max(1, Math.round(r.width)); ch = Math.max(1, Math.round(r.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      lienzo.width = Math.round(cw * dpr); lienzo.height = Math.round(ch * dpr);
      invierte = detectDarkMode();
      tinta = getComputedStyle(raiz).getPropertyValue('--sm-azul').trim() || (invierte ? '#5b7dff' : '#1f4dff');
      pinta();
    }

    function muestra(x, y, k) {
      const u = (x - k.ox) / k.w, v = (y - k.oy) / k.h;
      const ix = lim(Math.floor(u * img.w), 0, img.w - 1), iy = lim(Math.floor(v * img.h), 0, img.h - 1);
      return img.lum[iy * img.w + ix];
    }

    function pinta() {
      if (!cw) return;
      const escala = lim(cw / 560, .6, 1);
      const s = Math.exp(rS.x) * escala, f = lim(rF.x, 0, 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      const ia = img.w / img.h, pa = cw / ch;
      const k = pa > ia ? { w: cw, h: cw / ia, ox: 0, oy: ch - cw / ia } : { w: ch * ia, h: ch, ox: (cw - ch * ia) / 2, oy: 0 };
      const cos = Math.cos(ANGULO), sin = Math.sin(ANGULO);
      const n = Math.ceil((Math.hypot(cw, ch) / 2 + s) / s);
      ctx.fillStyle = tinta;
      ctx.beginPath();
      for (let j = -n; j <= n; j++) {
        for (let i = -n; i <= n; i++) {
          const px = cw / 2 + (i * cos - j * sin) * s, py = ch / 2 + (i * sin + j * cos) * s;
          if (px < -s || px > cw + s || py < -s || py > ch + s) continue;
          const l = muestra(px, py, k);
          const oscuro = invierte ? lim((l - .08) * 1.2, 0, 1) : lim((1 - l - .05) * 1.22, 0, 1);
          let r = s * .5 * Math.sqrt(oscuro) * 1.06;
          if (f > 0) r += (s * .8 - r) * f;
          if (r < .28) continue;
          ctx.moveTo(px + r, py);
          ctx.arc(px, py, r, 0, TAU);
        }
      }
      ctx.fill();
    }

    /* ── Springs and animation loop ── */
    let nivel = 0, exito = false, cargando = false;
    const rS = resorte(Math.log(CELDAS[0]), MUELLES.celda, .002);
    const rF = resorte(0, MUELLES.destello, .002);
    const muelles = [rS, rF];
    let raf = 0, ult = 0;

    function bucle(ts) {
      const dt = Math.min(.05, ult ? (ts - ult) / 1000 : 1 / 60);
      ult = ts;
      let vivo = false;
      muelles.forEach(r => { avanza(r, dt); if (enReposo(r)) fija(r); else vivo = true; });
      pinta();
      if (vivo) raf = requestAnimationFrame(bucle); else { raf = 0; ult = 0; }
    }

    function despierta() {
      if (quieto()) { muelles.forEach(fija); pinta(); return; }
      if (!raf) raf = requestAnimationFrame(bucle);
    }

    /* ── Progress and validation ── */
    const hechos = () => Object.keys(campos).filter(k => campos[k]?.valido).length + (aceptoIn && aceptoIn.checked ? 1 : 0);

    function recalcula(ruidoso) {
      const n = hechos();
      const cambio = n !== nivel;
      nivel = n;
      rS.meta = Math.log(CELDAS[exito ? 4 : n]);
      segs.forEach((s, i) => s.classList.toggle('is-on', i < n));
      if (nTxt && String(n) !== nTxt.textContent) {
        nTxt.textContent = n;
        nTxt.classList.remove('is-pop'); void nTxt.offsetWidth; nTxt.classList.add('is-pop');
      }
      if (pie) pie.textContent = PIES[n];
      const listo = n === 4;
      if (enviar) {
        enviar.setAttribute('aria-disabled', listo ? 'false' : 'true');
        if (listo && cambio) { enviar.classList.remove('is-listo'); void enviar.offsetWidth; enviar.classList.add('is-listo'); }
        else if (!listo) enviar.classList.remove('is-listo');
      }
      if (cambio && ruidoso && voz) voz.textContent = n + ' of 4 steps completed' + (listo ? '. Ready to create account.' : '.');
      despierta();
    }

    function muestraError(k, on) {
      const c = k === 'acepto' ? { el: aceptoEl, error: null } : campos[k];
      if (!c || !c.el) return;
      c.el.classList.toggle('is-malo', on);
      if (c.error) c.error.textContent = on ? ERRORES[k] : '';
      const inp = c.input || aceptoIn;
      if (inp) {
        if (on) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid');
      }
    }

    function evalua(k, final) {
      const c = campos[k];
      if (!c || !c.input) return;
      clearTimeout(c.t);
      const v = REGLAS[k] ? REGLAS[k](c.input.value) : false;
      c.valido = v;
      c.el.classList.toggle('is-hecho', v);
      if (v) muestraError(k, false);
      else if (final && c.input.value) muestraError(k, true);
      recalcula(true);
    }

    Object.keys(campos).forEach(k => {
      const c = campos[k];
      if (!c || !c.input) return;
      c.input.addEventListener('input', () => {
        if (k === 'clave') pintaFuerza();
        clearTimeout(c.t);
        if (c.el.classList.contains('is-malo')) muestraError(k, false);
        c.t = setTimeout(() => evalua(k, false), 320);
      });
      c.input.addEventListener('blur', () => evalua(k, true));
      c.input.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        evalua(k, true);
        const orden = ['nombre', 'correo', 'clave'], sig = orden[orden.indexOf(k) + 1];
        if (!c.valido) return;
        if (sig && campos[sig]) campos[sig].input.focus();
        else if (aceptoIn && !aceptoIn.checked) aceptoIn.focus();
        else envia();
      });
    });

    if (aceptoIn) {
      aceptoIn.addEventListener('change', () => { muestraError('acepto', false); recalcula(true); });
    }

    function pintaFuerza() {
      if (!campos.clave || !campos.clave.input) return;
      const v = campos.clave.input.value;
      let p = 0;
      if (v.length >= 8) p++;
      if (/[0-9]/.test(v) && /[A-Za-z]/.test(v)) p++;
      if ((/[A-Z]/.test(v) && /[a-z]/.test(v)) || /[^A-Za-z0-9]/.test(v)) p++;
      if (v.length >= 12) p++;
      if (!v) p = 0;
      fuerza.forEach((b, i) => b.classList.toggle('is-on', i < p));
      if (fuerzaT) fuerzaT.textContent = v ? ['Weak', 'Fair', 'Good', 'Strong', 'Very strong'][p] : '';
    }

    if (ver && campos.clave && campos.clave.input) {
      ver.addEventListener('click', () => {
        const oculto = campos.clave.input.type === 'password';
        campos.clave.input.type = oculto ? 'text' : 'password';
        ver.setAttribute('aria-pressed', oculto ? 'true' : 'false');
        ver.setAttribute('aria-label', oculto ? 'Hide password' : 'Show password');
      });
    }

    /* ── Submission ── */
    function sacude(el) {
      if (!el) return;
      el.classList.remove('is-sacude'); void el.offsetWidth; el.classList.add('is-sacude');
      setTimeout(() => el.classList.remove('is-sacude'), 520);
    }

    function envia() {
      if (exito || cargando) return;
      const faltan = [];
      Object.keys(campos).forEach(k => {
        evalua(k, true);
        if (!campos[k]?.valido) { faltan.push(k); muestraError(k, true); }
      });
      if (aceptoIn && !aceptoIn.checked) { faltan.push('acepto'); muestraError('acepto', true); }
      if (faltan.length) {
        const k = faltan[0];
        sacude(k === 'acepto' ? aceptoEl : campos[k]?.el);
        (k === 'acepto' ? aceptoIn : campos[k]?.input)?.focus();
        if (voz) voz.textContent = 'Missing step: ' + ERRORES[k];
        return;
      }

      cargando = true;
      if (enviar) enviar.classList.add('is-carga');

      const payload = {
        name: campos.nombre?.input.value.trim() || '',
        email: campos.correo?.input.value.trim() || '',
        password: campos.clave?.input.value || ''
      };

      if (opc.onSubmit) {
        Promise.resolve(opc.onSubmit(payload))
          .then(abreExito)
          .catch((err) => {
            cargando = false;
            if (enviar) enviar.classList.remove('is-carga');
            if (campos.correo) {
              muestraError('correo', true);
              if (campos.correo.error) campos.correo.error.textContent = err?.message || 'Failed to create account.';
            }
          });
      } else {
        setTimeout(abreExito, quieto() ? 50 : 640);
      }
    }

    if (form) form.addEventListener('submit', e => { e.preventDefault(); envia(); });
    if (enviar) enviar.addEventListener('click', e => {
      if (enviar.getAttribute('aria-disabled') === 'true') { e.preventDefault(); envia(); }
    });

    /* ── Welcome and Reset ── */
    let tReinicio = 0;
    function abreExito() {
      cargando = false; exito = true;
      if (enviar) enviar.classList.remove('is-carga');
      const emailBadge = q('[data-correo]') || q('[data-email]');
      if (emailBadge && campos.correo?.input) emailBadge.textContent = campos.correo.input.value.trim();
      rF.meta = 1;
      rS.meta = Math.log(CELDAS[4]);
      if (destello) {
        destello.classList.remove('is-vivo'); void destello.offsetWidth;
        if (!quieto()) destello.classList.add('is-vivo');
      }
      if (panel) panel.classList.add('is-exito');
      if (pie) {
        pie.classList.add('is-cambia');
        setTimeout(() => { pie.textContent = 'All set. Welcome aboard.'; pie.classList.remove('is-cambia'); }, 260);
      }
      setTimeout(() => {
        if (registro) { registro.classList.add('is-oculta'); registro.inert = true; registro.setAttribute('aria-hidden', 'true'); }
        if (bienvenida) {
          bienvenida.classList.remove('is-oculta'); bienvenida.inert = false; bienvenida.setAttribute('aria-hidden', 'false');
          const t = q('[data-bienvenida-t]') || q('h1', bienvenida);
          if (t) t.focus({ preventScroll: true });
        }
      }, quieto() ? 0 : 520);
      if (voz) voz.textContent = 'Account created. Confirmation email sent.';
      if (opc.alEnviar) opc.alEnviar({ nombre: campos.nombre?.input.value.trim(), correo: campos.correo?.input.value.trim() });
      clearTimeout(tReinicio);
      if (reinicioMs > 0) tReinicio = setTimeout(reinicia, reinicioMs);
      despierta();
    }

    function reinicia() {
      clearTimeout(tReinicio);
      cargando = false; exito = false;
      if (panel) panel.classList.remove('is-exito');
      Object.keys(campos).forEach(k => {
        const c = campos[k];
        if (!c || !c.input) return;
        clearTimeout(c.t);
        c.input.value = ''; c.valido = false;
        c.el.classList.remove('is-hecho', 'is-malo');
        c.input.removeAttribute('aria-invalid');
        if (c.error) c.error.textContent = '';
      });
      if (campos.clave?.input) {
        campos.clave.input.type = 'password';
        if (ver) { ver.setAttribute('aria-pressed', 'false'); ver.setAttribute('aria-label', 'Show password'); }
      }
      if (aceptoIn) { aceptoIn.checked = false; }
      if (aceptoEl) aceptoEl.classList.remove('is-malo');
      pintaFuerza();
      if (registro) { registro.classList.remove('is-oculta'); registro.inert = false; registro.setAttribute('aria-hidden', 'false'); }
      if (bienvenida) { bienvenida.classList.add('is-oculta'); bienvenida.inert = true; bienvenida.setAttribute('aria-hidden', 'true'); }
      rF.meta = 0;
      recalcula(false);
      if (voz) voz.textContent = 'Form reset.';
      despierta();
    }

    const reiniciarBtn = q('[data-reiniciar]');
    if (reiniciarBtn) reiniciarBtn.addEventListener('click', reinicia);
    raiz.addEventListener('pointerdown', () => {
      clearTimeout(tReinicio);
      if (exito && reinicioMs > 0) tReinicio = setTimeout(reinicia, reinicioMs);
    });

    /* ── Theme Adaptivity: Listen to system/app theme changes ── */
    const observer = new MutationObserver(() => {
      const nextDark = detectDarkMode();
      if (nextDark !== invierte) {
        invierte = nextDark;
        tinta = getComputedStyle(raiz).getPropertyValue('--sm-azul').trim() || (invierte ? '#5b7dff' : '#1f4dff');
        pinta();
      }
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-tema'] });

    if (mq.addEventListener) {
      mq.addEventListener('change', () => {
        invierte = detectDarkMode();
        tinta = getComputedStyle(raiz).getPropertyValue('--sm-azul').trim() || (invierte ? '#5b7dff' : '#1f4dff');
        pinta();
      });
    }

    /* ── Mount ── */
    new ResizeObserver(mide).observe(panel);
    mide();
    recalcula(false);
    if (!quieto()) { rS.x = Math.log(CELDAS[0] * 1.9); despierta(); }
    else { fija(rS); pinta(); }

    return {
      reinicia,
      estado() { return { pasos: nivel, exito }; },
      destroy() {
        observer.disconnect();
        cancelAnimationFrame(raf);
      }
    };
  }

  window.SignupHalftone = SignupHalftone;
  document.querySelectorAll('[data-semitono], [data-signup-halftone]').forEach(el => SignupHalftone(el));
})();

