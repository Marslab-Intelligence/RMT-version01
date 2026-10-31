import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  LayoutDashboard, FileText, Building2, FileSpreadsheet, Radar, MessagesSquare, Users, CreditCard, History, BarChart3, TrendingUp,
  Coins, Mail, MapPin, Bell, CalendarRange, LineChart, AlertOctagon, FileBarChart, Settings, Check, LayoutTemplate,
} from 'lucide-react';
import { springEasing } from '../../lib/useTableMotion';
import { NAV, PANELS, ROLES } from './roleWorkspaces';

/*
 * WorkspacePreview — a live mock of the workspace a member will get, rebuilt as the role and departments change.
 *
 * · Every change is reconciled with FLIP: pieces that stay fly to their new place on a spring (a Web Animation of
 *   `transform` from the before/after difference), pieces that leave fade out as fixed ghosts, new ones scale in.
 * · A thread joins the choice to what it added: a Bézier stroke drawn from the chosen card to the new piece, with a dot
 *   at each end and a pulse on arrival, then it fades. Older threads go out as soon as a new batch starts.
 * · `ready` draws a ✓ in the middle that flies to the "Ready" badge in the bar (after a successful save).
 * The mock is decorative (aria-hidden); the dialog announces changes. With reduced motion everything just swaps.
 */
const ICONS = {
  home: LayoutDashboard, renewals: FileText, clients: Building2, quotations: FileSpreadsheet, intel: Radar, ask: MessagesSquare, users: Users,
  billing: CreditCard, audit: History, analytics: BarChart3, team: Users, insights: BarChart3, finance: Coins, email: Mail, visits: MapPin,
  alerts: Bell, brief: FileText, quarter: CalendarRange, performance: TrendingUp, departments: Building2, forecast: LineChart,
  risk: AlertOctagon, reports: FileBarChart, settings: Settings,
};
const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const LINEAR = typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', 'linear(0, 1)');
const R1 = LINEAR ? { ease: springEasing(280, 21), ms: 520 } : { ease: 'cubic-bezier(.34, 1.4, .64, 1)', ms: 520 };   // pieces
const R3 = LINEAR ? { ease: springEasing(380, 22), ms: 440 } : { ease: 'cubic-bezier(.34, 1.5, .64, 1)', ms: 440 };   // seal, label

function Fig({ fig }) {
  if (fig.kind === 'num') return <><div className="ws-fig ws-num"><strong>{fig.n}</strong>{fig.tag && <b className="ws-up">{fig.tag}</b>}</div><small>{fig.cap}</small></>;
  if (fig.kind === 'bars') return <><div className="ws-fig ws-bars">{fig.v.map((h, i) => <i key={i} style={{ height: `${h}%` }} className={i === fig.v.length - 1 ? 'is-now' : ''} />)}</div><small>{fig.cap}</small></>;
  if (fig.kind === 'list') return <div className="ws-fig ws-list">{fig.rows.map(([t, w, k], i) => <p key={i}><i className={`ws-dot ${k ? 'is-on' : ''}`} /><span>{t}</span><em>{w}</em></p>)}</div>;
  if (fig.kind === 'checks') return <div className="ws-fig ws-list">{fig.rows.map(([t, ok], i) => <p key={i}><i className={`ws-ck ${ok ? 'is-on' : ''}`} /><span>{t}</span></p>)}</div>;
  if (fig.kind === 'prog') return <div className="ws-fig ws-prog">{fig.rows.map(([t, v], i) => <p key={i}><span>{t}</span><u><s style={{ width: `${v}%` }} /></u></p>)}</div>;
  // line
  const w = 118, d = fig.pts.map((y, i) => `${i ? 'L' : 'M'}${(i * w / (fig.pts.length - 1)).toFixed(1)} ${(26 - y * 22).toFixed(1)}`).join(' ');
  return <><div className="ws-fig ws-num"><svg className="ws-line" viewBox="0 0 118 28"><path className="ws-area" d={`${d} L118 28 L0 28Z`} /><path d={d} /></svg>{fig.tag && <b className="ws-up">{fig.tag}</b>}</div><small>{fig.cap}</small></>;
}

/* the pieces in `box` keyed by data-k: animate moves, entries and exits against the last commit; returns the new ones */
function reconcile(box, memo, kind) {
  if (!box) return [];
  const now = new Map([...box.children].filter(e => e.dataset.k).map(e => [e.dataset.k, { el: e, rect: e.getBoundingClientRect() }]));
  const fresh = [];
  const still = reduced() || !memo.size;
  if (!still) {
    memo.forEach((p, k) => {
      if (now.has(k)) return;
      // a ghost: a fixed copy that fades where the piece was
      const g = document.createElement('div');
      g.innerHTML = p.html;
      const el = g.firstElementChild; if (!el) return;
      el.removeAttribute('data-k'); el.classList.add('is-ghost');
      el.style.cssText = `position:fixed;left:${p.rect.left}px;top:${p.rect.top}px;width:${p.rect.width}px;height:${p.rect.height}px;margin:0;z-index:125;pointer-events:none;`;
      document.body.appendChild(el);
      el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.86)' }], { duration: 260, easing: 'ease-in', fill: 'forwards' });
      setTimeout(() => el.remove(), 300);
    });
    let i = 0;
    now.forEach((n, k) => {
      const p = memo.get(k);
      if (!p) {
        fresh.push(n.el);
        n.el.animate(kind === 'nav'
          ? [{ opacity: 0, transform: 'translateX(-16px) scale(.94)' }, { opacity: 1, transform: 'none' }]
          : [{ opacity: 0, transform: 'translateY(18px) scale(.84)' }, { opacity: 1, transform: 'none' }],
        { duration: R1.ms, delay: 60 + i * 80, easing: R1.ease, fill: 'backwards' });
        if (kind === 'nav') n.el.animate([{ backgroundColor: 'rgba(165, 89, 165, .32)' }, { backgroundColor: 'rgba(165, 89, 165, 0)' }], { duration: 1100, delay: 200 + i * 80, easing: 'ease-out' });
        i++;
        return;
      }
      const dx = p.rect.left - n.rect.left, dy = p.rect.top - n.rect.top;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) n.el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: R1.ms, easing: R1.ease });
    });
  }
  memo.clear();
  now.forEach((n, k) => memo.set(k, { rect: n.rect, html: n.el.outerHTML }));
  return fresh;
}

export default function WorkspacePreview({ role, departments = [], memberName = '', source, ready = false, onReadyDone }) {
  const navRef = useRef(null), gridRef = useRef(null), mockRef = useRef(null), sealRef = useRef(null), okRef = useRef(null), labelRef = useRef(null);
  const navMemo = useRef(new Map()), gridMemo = useRef(new Map());
  const [threads, setThreads] = useState([]);
  const lastSource = useRef(source?.n);
  const [label, setLabel] = useState(null);
  const [okOn, setOkOn] = useState(false);

  const r = ROLES[role] || ROLES.user;
  const navKeys = [...r.nav, 'settings'];
  const deptPanels = role === 'infra_manager' ? departments.map(d => `dept:${d.id}`) : [];
  const panelKeys = [...r.panels, ...deptPanels];
  const scope = role === 'infra_manager'
    ? (departments.length ? `${departments.length} department${departments.length === 1 ? '' : 's'}, read-only` : 'No departments yet')
    : (role === 'user' || role === 'dept_admin') ? (departments[0] ? `Department · ${departments[0].name}` : 'Choose a department') : 'Whole organization';
  const sig = `${navKeys.join()}|${panelKeys.join()}|${scope}`;
  const first = memberName.trim().split(/\s+/)[0];

  /* reconcile, then draw threads from the choice that caused this change to what it added */
  useLayoutEffect(() => {
    const freshNav = reconcile(navRef.current, navMemo.current, 'nav');
    const freshPanels = reconcile(gridRef.current, gridMemo.current, 'panel');
    if (!source || source.n === lastSource.current || reduced() || !source.el) { lastSource.current = source?.n; return; }
    lastSource.current = source.n;
    const targets = freshPanels.concat(freshNav).slice(0, 3);
    if (!targets.length) return;
    const a = source.el.getBoundingClientRect();
    setThreads(ts => ts.map(t => ({ ...t, out: true })).concat(targets.map((el, i) => {
      const b = el.getBoundingClientRect();
      const side = b.left > a.right - 4;   // preview beside the form; otherwise it is below
      let d;
      if (side) {
        const x1 = a.right, y1 = a.top + a.height / 2, x2 = b.left, y2 = b.top + Math.min(b.height / 2, 28), dx = Math.max(60, Math.abs(x2 - x1) * .5);
        d = { d: `M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`, x1, y1, x2, y2 };
      } else {
        const x1 = a.left + a.width / 2, y1 = a.bottom, x2 = b.left + Math.min(b.width / 2, 40), y2 = b.top, dy = Math.max(40, (y2 - y1) * .5);
        d = { d: `M${x1} ${y1} C${x1} ${y1 + dy} ${x2} ${y2 - dy} ${x2} ${y2}`, x1, y1, x2, y2 };
      }
      const delay = i * 140, draw = 620;
      el.animate([{ boxShadow: '0 0 0 0 rgba(165, 89, 165, .6)' }, { boxShadow: '0 0 0 12px rgba(165, 89, 165, 0)' }], { duration: 800, delay: delay + 80 + draw - 60, easing: 'ease-out' });
      return { id: `${source.n}-${i}`, batch: source.n, ...d, delay };
    })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, source?.n]);

  // each batch removes itself once it has faded; a batch pushed aside by a newer one goes in 240 ms
  useEffect(() => {
    const batches = [...new Set(threads.map(t => t.batch))];
    const ids = batches.map(b => {
      const out = threads.some(t => t.batch === b && t.out);
      const last = Math.max(...threads.filter(t => t.batch === b).map(t => t.delay));
      return setTimeout(() => setThreads(ts => ts.filter(t => t.batch !== b)), out ? 240 : last + 80 + 620 + 520 + 460);
    });
    return () => ids.forEach(clearTimeout);
  }, [threads]);

  /* the template label turns over like a card when it changes */
  useLayoutEffect(() => {
    const el = labelRef.current; if (!el || reduced()) return;
    el.animate([{ opacity: 0, transform: 'translateY(70%)' }, { opacity: 1, transform: 'none' }], { duration: R3.ms, easing: R3.ease });
  }, [r.template]);

  /* ready: a ✓ draws in the middle, flies to the badge and the badge lights */
  useEffect(() => {
    if (!ready) { setOkOn(false); return undefined; }
    const seal = sealRef.current;
    if (reduced() || !seal) { setOkOn(true); const t = setTimeout(() => onReadyDone?.(), 500); return () => clearTimeout(t); }
    seal.classList.add('is-on');
    seal.animate([{ opacity: 0, transform: 'translate(-50%, -50%) scale(.5)' }, { opacity: 1, transform: 'translate(-50%, -50%) scale(1.06)', offset: .55 }, { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }], { duration: R3.ms + 120, easing: 'ease-out', fill: 'forwards' });
    const t1 = setTimeout(() => {
      const b = okRef.current.getBoundingClientRect(), s = seal.querySelector('svg').getBoundingClientRect();
      const dx = (b.left + 12) - (s.left + s.width / 2), dy = (b.top + b.height / 2) - (s.top + s.height / 2);
      seal.animate([{ opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }, { opacity: 1, transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(.18)`, offset: .8 }, { opacity: 0, transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(.14)` }], { duration: 720, easing: 'cubic-bezier(.6, 0, .3, 1)', fill: 'forwards' });
    }, 700);
    const t2 = setTimeout(() => setOkOn(true), 1340);
    const t3 = setTimeout(() => onReadyDone?.(), 1900);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const deptName = id => departments.find(d => `dept:${d.id}` === id)?.name || '';
  return (
    <div className="ws-mock" ref={mockRef} aria-hidden="true">
      <header className="ws-bar">
        <span className="ws-lights"><i /><i /><i /></span>
        <span className="ws-who">{memberName.trim() ? `${memberName.trim()} · ${r.label}` : r.label}</span>
        <span className="ws-template"><LayoutTemplate /><span key={r.template} ref={labelRef}>{r.template}</span></span>
        <span className={`ws-ok ${okOn ? 'is-on' : ''}`} ref={okRef}><Check />Ready</span>
      </header>
      <div className="ws-body">
        <nav className="ws-nav" ref={navRef}>
          {navKeys.map((k, i) => {
            const Icon = ICONS[k] || LayoutDashboard;
            return <div key={k} data-k={k} className={`ws-ni ${i === 0 ? 'is-act' : ''} ${k === 'settings' ? 'is-end' : ''}`}><Icon /><span>{k === 'settings' ? 'Settings' : k === 'home' ? (role === 'ceo' ? 'Executive Dashboard' : r.workspace) : NAV[k]}</span></div>;
          })}
        </nav>
        <div className="ws-main">
          <div className="ws-hello">
            <h4>{first ? `${first}’s ${r.own || r.workspace}` : r.workspace}</h4>
            <p>{scope}</p>
          </div>
          <div className="ws-grid" ref={gridRef}>
            {panelKeys.map(k => {
              const p = PANELS[k];
              if (p) return <div key={k} data-k={k} className="ws-w"><header>{p.title}</header><Fig fig={p.fig} /></div>;
              return (
                <div key={k} data-k={k} className="ws-w">
                  <header>{deptName(k)} · renewals</header>
                  <Fig fig={{ kind: 'list', rows: [['Client · service · vendor', 'date'], ['Quantity and status', 'live'], ['No values or pricing', '', 'a']] }} />
                </div>
              );
            })}
            {role === 'infra_manager' && !departments.length && <div className="ws-hint">Tick departments to add their views</div>}
          </div>
        </div>
      </div>
      <div className="ws-seal" ref={sealRef}>
        <svg viewBox="0 0 64 64"><circle className="ws-seal-d" cx="32" cy="32" r="30" /><path className="ws-seal-c" d="M19 33.5l9 9L46 23" /></svg>
        <p>{first ? `${first}’s workspace is ready` : 'Workspace is ready'}</p>
      </div>
      {createPortal(
        <svg className="ws-threads">
          {threads.map(t => (
            <g key={t.id} className={t.out ? 'is-out' : ''} style={{ '--ws-delay': `${t.delay}ms` }}>
              <path className="ws-thread" d={t.d} pathLength="1" />
              <circle className="ws-thread-p ws-p0" cx={t.x1} cy={t.y1} r="4" />
              <circle className="ws-thread-p ws-p1" cx={t.x2} cy={t.y2} r="5" />
            </g>
          ))}
        </svg>,
        document.body,
      )}
    </div>
  );
}
