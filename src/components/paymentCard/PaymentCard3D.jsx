import React, { useRef, useEffect, useState, useMemo } from 'react';
import './paymentCard.css';

/* Reverso · Moxen — 3D Interactive Physical Titanium Card */

const RAD = Math.PI / 180;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

// Generate Guilloché security pattern SVG circles
function generateRoseta() {
  let circles = [];
  for (let k = 0; k < 36; k++) {
    const a = k * 0.5;
    const r = 9 + k * 1.15;
    const cx = (50 + 7 * Math.cos(a)).toFixed(2);
    const cy = (50 + 7 * Math.sin(a)).toFixed(2);
    circles.push(<circle key={k} cx={cx} cy={cy} r={r.toFixed(2)} />);
  }
  return (
    <svg className="rv-roseta" viewBox="0 0 100 100" aria-hidden="true">
      {circles}
    </svg>
  );
}

export default function PaymentCard3D({
  number = '•••• •••• •••• 4242',
  name = 'COMPANY ACCOUNT',
  expiry = '12/28',
  cvc = '•••',
  network = 'Visa',
  focusedField = null,
  isFlipped = false,
  onFlip = null,
  sweepTrigger = 0,
  width = 420,
  className = '',
}) {
  const rootRef = useRef(null);
  const cardRef = useRef(null);
  const shadowRef = useRef(null);
  const frontBrilloRef = useRef(null);
  const backBrilloRef = useRef(null);
  const frontTonoRef = useRef(null);
  const backTonoRef = useRef(null);
  const frontFocoRef = useRef(null);
  const backFocoRef = useRef(null);
  const holoRef = useRef(null);
  const sweepRef = useRef(null);

  const [internalFlipped, setInternalFlipped] = useState(false);

  // Determine whether card is facing back (180deg)
  const isBack = isFlipped || internalFlipped || focusedField === 'cvc';

  // Target angles and physics state
  const physics = useRef({
    th: 0,
    vth: 0,
    mth: 0,
    tx: 0,
    vtx: 0,
    mtx: 0,
    ty: 0,
    vty: 0,
    mty: 0,
    raf: 0,
    lastTime: 0,
  });

  const rosetaSvg = useMemo(() => generateRoseta(), []);

  // Update target flip angle when isBack changes
  useEffect(() => {
    physics.current.mth = isBack ? 180 : 0;
    startLoop();
  }, [isBack]);

  // Trigger light sweep across the card on success
  useEffect(() => {
    if (sweepTrigger > 0 && sweepRef.current) {
      sweepRef.current.animate(
        [
          { transform: 'translateX(-110%) skewX(-14deg)', opacity: 0 },
          { opacity: 1, offset: 0.35 },
          { transform: 'translateX(320%) skewX(-14deg)', opacity: 0 },
        ],
        { duration: 1100, delay: 200, easing: 'cubic-bezier(.45, 0, .2, 1)' }
      );
    }
  }, [sweepTrigger]);

  const startLoop = () => {
    if (!physics.current.raf) {
      physics.current.lastTime = 0;
      physics.current.raf = requestAnimationFrame(animatePhysics);
    }
  };

  const animatePhysics = (time) => {
    physics.current.raf = 0;
    const p = physics.current;
    const dt = Math.min(0.05, p.lastTime ? (time - p.lastTime) / 1000 : 1 / 60);
    p.lastTime = time;

    // Numerical integration of spring physics
    const subSteps = Math.max(1, Math.round(dt * 240));
    for (let k = subSteps; k > 0; k--) {
      // Rotation Y (flip): slightly underdamped for tactile overshoot
      p.vth += (42 * (p.mth - p.th) - 8.2 * p.vth) / 240;
      p.th += p.vth / 240;

      // Tilt X and Y: critically damped follower for mouse movement
      p.vtx += (110 * (p.mtx - p.tx) - 21 * p.vtx) / 240;
      p.tx += p.vtx / 240;

      p.vty += (110 * (p.mty - p.ty) - 21 * p.vty) / 240;
      p.ty += p.vty / 240;
    }

    const settled =
      Math.abs(p.mth - p.th) +
        Math.abs(p.vth) +
        Math.abs(p.mtx - p.tx) +
        Math.abs(p.vtx) +
        Math.abs(p.mty - p.ty) +
        Math.abs(p.vty) <
      0.02;

    if (settled) {
      p.th = p.mth;
      p.tx = p.mtx;
      p.ty = p.mty;
      p.vth = p.vtx = p.vty = 0;
    }

    render3D(p.th, p.tx, p.ty);

    if (!settled) {
      p.raf = requestAnimationFrame(animatePhysics);
    } else {
      p.lastTime = 0;
    }
  };

  const render3D = (th, tx, ty) => {
    if (!cardRef.current || !shadowRef.current || !rootRef.current) return;
    const s = Math.sin(th * RAD);
    const alza = Math.abs(s); // Lift factor during mid-turn

    // 3D Matrix transform on card
    cardRef.current.style.transform = `translate3d(0, ${(-alza * 18).toFixed(2)}px, ${(alza * 80).toFixed(2)}px) rotateX(${(tx + s * 7).toFixed(2)}deg) rotateY(${(ty + th).toFixed(2)}deg) rotateZ(${(-s * 3).toFixed(2)}deg)`;

    // Dynamic ground shadow
    shadowRef.current.style.transform = `translateX(${(-ty * 1.6).toFixed(1)}px) translateY(${(alza * 10).toFixed(1)}px) scale(${(1 + alza * 0.18).toFixed(3)}, ${(1 + alza * 0.4).toFixed(3)})`;
    shadowRef.current.style.opacity = (1 - alza * 0.55).toFixed(3);

    const W = rootRef.current.offsetWidth || 400;
    const H = rootRef.current.offsetHeight || 250;

    // Front specular highlight & edge tone
    const aFront = (ty + th) * RAD;
    if (frontBrilloRef.current) {
      frontBrilloRef.current.style.transform = `translate(${(-Math.sin(aFront) * W * 0.6).toFixed(1)}px, ${(-Math.sin(tx * RAD) * H * 1.8).toFixed(1)}px)`;
    }
    if (frontTonoRef.current) {
      frontTonoRef.current.style.opacity = ((1 - Math.abs(Math.cos(aFront))) * 0.7).toFixed(3);
    }

    // Back specular highlight & edge tone
    const aBack = (ty + th - 180) * RAD;
    if (backBrilloRef.current) {
      backBrilloRef.current.style.transform = `translate(${(Math.sin(aBack) * W * 0.6).toFixed(1)}px, ${(-Math.sin(tx * RAD) * H * 1.8).toFixed(1)}px)`;
    }
    if (backTonoRef.current) {
      backTonoRef.current.style.opacity = ((1 - Math.abs(Math.cos(aBack))) * 0.7).toFixed(3);
    }

    // Hologram chromatic shift
    if (holoRef.current) {
      holoRef.current.style.setProperty('--rv-holo', `${(ty * 5 + tx * 4 + th * 0.5).toFixed(1)}deg`);
    }
  };

  // Pointer movement tracking
  const handlePointerMove = (e) => {
    if (!rootRef.current) return;
    const rect = rootRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = (e.clientX - cx) / Math.max(1, window.innerWidth / 2);
    const dy = (e.clientY - cy) / Math.max(1, window.innerHeight / 2);

    physics.current.mty = clamp(dx, -1.2, 1.2) * 14;
    physics.current.mtx = -clamp(dy, -1, 1) * 10;
    startLoop();
  };

  const handlePointerLeave = () => {
    physics.current.mtx = 0;
    physics.current.mty = 0;
    startLoop();
  };

  // Reticle corner bracket animation when focusedField changes
  useEffect(() => {
    if (!rootRef.current) return;
    const frontFoco = frontFocoRef.current;
    const backFoco = backFocoRef.current;
    if (!frontFoco || !backFoco) return;

    frontFoco.classList.remove('is-visible');
    backFoco.classList.remove('is-visible');

    if (!focusedField) return;

    const el = rootRef.current.querySelector(`[data-zona="${focusedField}"]`);
    if (!el) return;

    const face = el.closest('.rv-cara');
    const isFrontFace = face && face.classList.contains('rv-frente');
    const foco = isFrontFace ? frontFoco : backFoco;

    // Calculate position relative to the face container
    let x = 0;
    let y = 0;
    for (let n = el; n && n !== face; n = n.offsetParent) {
      x += n.offsetLeft;
      y += n.offsetTop;
    }

    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const m = 8;
    const e = 13;

    const coords = [
      [x - m, y - m],
      [x + w + m - e, y - m],
      [x - m, y + h + m - e],
      [x + w + m - e, y + h + m - e],
    ];

    foco.querySelectorAll('i').forEach((icon, idx) => {
      icon.style.transform = `translate(${coords[idx][0].toFixed(1)}px, ${coords[idx][1].toFixed(1)}px)`;
    });

    foco.classList.add('is-visible');
  }, [focusedField, number, name, expiry, cvc]);

  // Clean 16-digit groups
  const digits = useMemo(() => {
    // '•' is a masked digit, so "•••• •••• •••• 4242" keeps the last four in the last group
    const raw = (number || '').replace(/[^\d•]/g, '').slice(0, 16).replace(/•/g, ' ');
    const groups = [];
    for (let g = 0; g < 4; g++) {
      const gDigits = [];
      for (let k = 0; k < 4; k++) {
        const idx = g * 4 + k;
        gDigits.push(raw[idx]?.trim() || null);
      }
      groups.push(gDigits);
    }
    return groups;
  }, [number]);

  const toggleFlip = () => {
    const next = !isBack;
    setInternalFlipped(next);
    onFlip?.(next);
  };

  return (
    <div
      ref={rootRef}
      className={`rv-escenario ${className}`}
      style={{ '--rv-ancho': typeof width === 'number' ? `${width}px` : width }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={toggleFlip}
      title="Click card to flip"
    >
      {/* Ground drop shadow */}
      <div ref={shadowRef} className="rv-sombra" />

      {/* 3D Rotating Card */}
      <div ref={cardRef} className="rv-carta">
        {/* Five titanium edge layers for 3D thickness */}
        <i className="rv-canto" style={{ transform: 'translateZ(-0.90px)' }} />
        <i className="rv-canto" style={{ transform: 'translateZ(-0.45px)' }} />
        <i className="rv-canto" style={{ transform: 'translateZ(0.00px)' }} />
        <i className="rv-canto" style={{ transform: 'translateZ(0.45px)' }} />
        <i className="rv-canto" style={{ transform: 'translateZ(0.90px)' }} />

        {/* ── CARD FRONT ── */}
        <div className="rv-cara rv-frente">
          {rosetaSvg}

          <div className="flex items-center justify-between">
            {/* Palladium Chip */}
            <span className="rv-chip">
              <svg viewBox="0 0 58 44">
                <path d="M0 15h17M0 29h17M41 15h17M41 29h17M17 0v44M41 0v44M17 22h24M29 0v11M29 33v11M17 11h24v22H17z" />
              </svg>
            </span>

            {/* Contactless symbol */}
            <svg className="rv-sin-contacto" viewBox="0 0 24 24">
              <path d="M7.5 8.5a5 5 0 0 1 0 7M11 6a8.5 8.5 0 0 1 0 12M14.5 3.5a12 12 0 0 1 0 17" />
            </svg>

            {/* Network Brand Badge */}
            <div className="rv-brand-badge font-mono">
              <span>{network || 'CARD'}</span>
            </div>
          </div>

          {/* 16 Digit Embossed Numbers */}
          <div className="rv-numero" data-zona="number">
            {digits.map((group, gIdx) => (
              <b key={gIdx}>
                {group.map((d, dIdx) => (
                  <i key={dIdx} className={d === null ? 'is-vacia' : ''}>
                    {d !== null ? d : '•'}
                  </i>
                ))}
              </b>
            ))}
          </div>

          {/* Card Footer: Holder & Expiry */}
          <div className="rv-pie">
            <p data-zona="name">
              <small>Cardholder</small>
              <span className="truncate max-w-[52cqw]">
                {name ? name.toUpperCase() : 'YOUR NAME'}
              </span>
            </p>
            <p data-zona="expiry">
              <small>Expires</small>
              <span>{expiry || 'MM/YY'}</span>
            </p>
          </div>

          {/* Specular highlight & edge shadow */}
          <i ref={frontBrilloRef} className="rv-brillo" />
          <i ref={frontTonoRef} className="rv-tono" />

          {/* Corner target reticle */}
          <span ref={frontFocoRef} className="rv-foco">
            <i />
            <i />
            <i />
            <i />
          </span>

          {/* Success sweep light */}
          <i ref={sweepRef} className="rv-barrido" />
        </div>

        {/* ── CARD BACK ── */}
        <div className="rv-cara rv-dorso">
          {/* Magnetic Stripe */}
          <span className="rv-banda" />

          <p className="rv-leyenda">Security Code (CVV)</p>

          {/* Signature Strip & CVC */}
          <div className="rv-firma">
            <span data-zona="cvc">
              {cvc ? cvc : '•••'}
            </span>
          </div>

          {/* Hologram */}
          <span ref={holoRef} className="rv-holo" />

          {/* Security microtext lines */}
          <span className="rv-letra">
            <i />
            <i />
            <i />
          </span>

          {/* Specular highlight & edge shadow */}
          <i ref={backBrilloRef} className="rv-brillo" />
          <i ref={backTonoRef} className="rv-tono" />

          {/* Corner target reticle for CVC */}
          <span ref={backFocoRef} className="rv-foco">
            <i />
            <i />
            <i />
            <i />
          </span>
        </div>
      </div>
    </div>
  );
}
