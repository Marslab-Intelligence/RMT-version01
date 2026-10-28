import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { springEasing } from '../lib/useTableMotion';
import {
  subscribeTasks, getTasks, pauseTask, cancelTask, retryTask, markTaskActioned, clearFinishedTasks,
} from '../lib/backgroundTasks';

/*
 * The background-task tray, ported from the Obrador prototype. Rendered once (main.jsx); tasks come from
 * runTask() in lib/backgroundTasks.js.
 *
 *  · A new task grows the tray on a spring and slides in a row with a progress bar, pause and cancel.
 *  · The chevron folds the tray into a pill: a ring averaging every task's progress and a "3 running" counter
 *    whose digit rolls. Clicking the pill opens it again; Esc folds it.
 *  · A finished row collapses its bar, draws a green ✓ and slides in its action (Download). A failed row shakes,
 *    turns coral and offers Retry, without holding up the others.
 *  · When everything is done the tray folds, the pill says "All done" and dissolves a moment later, unless the
 *    pointer or keyboard focus is on it. With reduced motion there are no springs, but progress still moves.
 */

const SIZE = { closedW: 232, closedH: 56, openW: 392, head: 62, row: 78, foot: 4, maxRows: 4 };
const SPRINGS = { open: { k: 250, c: 24 }, height: { k: 230, c: 21 } };
const FOLD_AFTER = 700;     // ms from "all done" until the tray folds itself
const LINGER = 1400;        // ms the "All done" pill stays before it dissolves

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const spring = (x, p) => ({ x, v: 0, meta: x, k: p.k, c: p.c });
function stepSpring(s, dt) {
  for (let t = dt; t > 0;) {
    const h = Math.min(t, 1 / 240);
    s.v += (s.k * (s.meta - s.x) - s.c * s.v) * h;
    s.x += s.v * h;
    t -= h;
  }
  if (Math.abs(s.v) < 0.02 && Math.abs(s.meta - s.x) < 0.01) { s.x = s.meta; s.v = 0; return false; }
  return true;
}

const ICONS = {
  export: <path d="M12 4.8v10.2M8 11.2l4 4 4-4M5.6 19.4h12.8" />,
  import: <path d="M12 15.2V5M8 8.8l4-4 4 4M5.6 19.4h12.8" />,
};

function subText(task, status, shown) {
  const p = Math.floor(shown * 100);
  if (status === 'done') return task.result?.summary || 'Done';
  if (status === 'error') return `${task.error} · ${p} %`;
  if (status === 'paused') return `Paused · ${p} %`;
  const phase = p < 12 ? 'Preparing' : p < 88 ? 'Processing' : 'Finishing';
  return `${phase}${task.meta ? ` · ${task.meta}` : ''} · ${p} %`;
}

export default function TaskTray() {
  const tasks = useSyncExternalStore(subscribeTasks, getTasks);
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(true);
  const [landed, setLanded] = useState(() => new Set());     // finished tasks whose bar has reached the end
  const [leaving, setLeaving] = useState(() => new Set());
  const [entering, setEntering] = useState(false);
  const [dissolving, setDissolving] = useState(false);
  const [cheer, setCheer] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const trayRef = useRef(null), detailRef = useRef(null), pillRef = useRef(null), arcRef = useRef(null), foldRef = useRef(null);
  const rowRefs = useRef(new Map());
  const live = useRef({ shown: new Map(), sim: new Map(), open: spring(1, SPRINGS.open), height: spring(SIZE.head, SPRINGS.height), raf: 0, last: 0, width: SIZE.openW, hover: false, timers: [] });
  const tasksRef = useRef(tasks), landedRef = useRef(landed), leavingRef = useRef(leaving), openRef = useRef(open);
  tasksRef.current = tasks; landedRef.current = landed; leavingRef.current = leaving; openRef.current = open;

  const statusOf = useCallback((t) => (landedRef.current.has(t.id) ? 'done' : t.status === 'done' ? 'running' : t.status), []);
  const counts = { running: 0, error: 0, done: 0 };
  tasks.forEach(t => { const s = landed.has(t.id) ? 'done' : t.status === 'done' ? 'running' : t.status; counts[s === 'paused' ? 'running' : s]++; });
  const allDone = tasks.length > 0 && counts.done === tasks.length;
  const summary = allDone ? 'All done'
    : [counts.running && `${counts.running} running`, counts.done && `${counts.done} done`, counts.error && `${counts.error} failed`].filter(Boolean).join(' · ') || 'Nothing running';

  const later = (fn, ms) => { const id = setTimeout(fn, ms); live.current.timers.push(id); return id; };
  const clearTimers = () => { live.current.timers.forEach(clearTimeout); live.current.timers = []; };
  const say = (text) => { setAnnouncement(''); setTimeout(() => setAnnouncement(text), 40); };

  /* ── painting: tray size, ring, bars and their text — straight to the DOM, every frame ── */
  const paint = useCallback(() => {
    const L = live.current, tray = trayRef.current;
    if (!tray) return;
    const t = clamp(L.open.x, 0, 1.15), tt = clamp(L.open.x, 0, 1);
    const w = lerp(SIZE.closedW, L.width, t), h = lerp(SIZE.closedH, Math.max(SIZE.head, L.height.x), t);
    tray.style.width = `${w.toFixed(1)}px`;
    tray.style.height = `${Math.max(SIZE.closedH, h).toFixed(1)}px`;
    tray.style.borderRadius = `${lerp(28, 22, tt).toFixed(1)}px`;
    if (detailRef.current) { detailRef.current.style.opacity = clamp((tt - 0.35) / 0.55, 0, 1).toFixed(3); detailRef.current.inert = !openRef.current; }
    if (pillRef.current) {
      pillRef.current.style.opacity = clamp(1 - tt / 0.45, 0, 1).toFixed(3);
      pillRef.current.style.pointerEvents = tt < 0.5 ? 'auto' : 'none';
      pillRef.current.tabIndex = openRef.current ? -1 : 0;
    }
    let sum = 0;
    tasksRef.current.forEach(task => {
      const d = L.shown.get(task.id) ?? 0;
      sum += d;
      const r = rowRefs.current.get(task.id);
      if (!r) return;
      r.bar.style.transform = `scaleX(${d.toFixed(4)})`;
      r.track.setAttribute('aria-valuenow', String(Math.floor(d * 100)));
      const text = subText(task, statusOf(task), d);
      if (r.sub.textContent !== text) r.sub.textContent = text;
    });
    if (arcRef.current) arcRef.current.style.strokeDashoffset = String(1 - clamp(tasksRef.current.length ? sum / tasksRef.current.length : 0, 0, 1));
  }, [statusOf]);

  /* ── the loop: simulated progress for tasks that don't report any, bars chasing their target, springs ── */
  const frame = useCallback((ts) => {
    const L = live.current;
    L.raf = 0;
    const dt = L.last ? Math.min(0.05, (ts - L.last) / 1000) : 1 / 60;
    L.last = ts;
    const still = reduced();
    let busy = false;
    const arrived = [];
    tasksRef.current.forEach(task => {
      let sim = L.sim.get(task.id);
      if (!sim) { sim = { p: 0, time: 0, phase: task.id * 1.7 }; L.sim.set(task.id, sim); }
      if (task.status === 'running') {
        busy = true;
        if (!task.reported) {
          // stutters like real work, and eases off near 92 %: it never claims to be finished before the work is
          sim.time += dt;
          const v = (1 / task.estimate) * (1 + 0.55 * Math.sin(sim.time * 6.3 / Math.max(0.8, task.estimate * 0.5) + sim.phase));
          sim.p += Math.max(0.18 / task.estimate, v) * dt * clamp((0.92 - sim.p) / 0.25, 0, 1);
        }
      }
      const target = task.status === 'done' ? 1 : task.reported ? task.progress : sim.p;
      let d = L.shown.get(task.id) ?? 0;
      if (still || Math.abs(target - d) < 0.0005) d = target;
      else { d += clamp(target - d, -1.4 * dt, 1.4 * dt); busy = true; }
      L.shown.set(task.id, d);
      if (task.status === 'done' && d >= 1 && !landedRef.current.has(task.id)) arrived.push(task.id);
    });
    const n = tasksRef.current.filter(t => !leavingRef.current.has(t.id)).length;
    L.height.meta = SIZE.head + Math.min(n, SIZE.maxRows) * SIZE.row + (n ? SIZE.foot : 0);
    for (const s of [L.open, L.height]) {
      if (still) { s.x = s.meta; s.v = 0; } else if (stepSpring(s, dt)) busy = true;
    }
    paint();
    if (arrived.length) setLanded(prev => new Set([...prev, ...arrived]));
    if (busy) L.raf = requestAnimationFrame(frame); else L.last = 0;
  }, [paint]);

  const wake = useCallback(() => {
    const L = live.current;
    if (!L.raf) { L.last = 0; L.raf = requestAnimationFrame(frame); }
  }, [frame]);

  useEffect(() => {
    const L = live.current;
    const el = document.documentElement;
    el.style.setProperty('--tt-spring', springEasing(380, 20));
    el.style.setProperty('--tt-spring-ok', springEasing(330, 16));
    el.style.setProperty('--tt-spring-row', springEasing(220, 17));
    const measure = () => {
      L.width = clamp(window.innerWidth - 24, 280, SIZE.openW);
      el.style.setProperty('--tt-width', `${L.width}px`);
      paint();
    };
    measure();
    window.addEventListener('resize', measure);
    return () => { window.removeEventListener('resize', measure); cancelAnimationFrame(L.raf); L.raf = 0; L.timers.forEach(clearTimeout); clearTimeout(L.hideTimer); };
  }, [paint]);

  /* ── arriving and leaving ── */
  const prevCount = useRef(0);
  useLayoutEffect(() => {
    const L = live.current;
    if (tasks.length > prevCount.current) {
      clearTimers();
      clearTimeout(L.hideTimer);
      setDissolving(false); setCheer(false);
      if (!shown) {
        setShown(true); setOpen(true); setEntering(true);
        L.open = spring(1, SPRINGS.open); L.height = spring(SIZE.head, SPRINGS.height);
        requestAnimationFrame(() => requestAnimationFrame(() => setEntering(false)));
      }
    } else if (tasks.length === 0 && shown) {
      // its own timer: the "all done" timers are cleared as soon as the list empties
      clearTimeout(L.hideTimer);
      L.hideTimer = setTimeout(() => {
        setShown(false); setDissolving(false); setLanded(new Set()); L.shown.clear(); L.sim.clear();
      }, reduced() || dissolving ? 0 : 380);
    }
    prevCount.current = tasks.length;
    wake();
  }, [tasks, shown, dissolving, wake]);

  useLayoutEffect(() => { live.current.open.meta = open ? 1 : 0; wake(); }, [open, wake]);
  useLayoutEffect(() => { paint(); });

  /* ── what to say out loud when a task changes state ── */
  const prevStatus = useRef(new Map());
  useEffect(() => {
    const prev = prevStatus.current, next = new Map();
    tasks.forEach(t => {
      const s = landed.has(t.id) ? 'done' : t.status === 'done' ? 'running' : t.status;
      next.set(t.id, s);
      const was = prev.get(t.id);
      if (was === s) return;
      if (!was) say(`${t.title}: started`);
      else if (s === 'done') say(`${t.title}: done`);
      else if (s === 'error') say(`${t.title}: failed. You can retry it.`);
    });
    prevStatus.current = next;
  }, [tasks, landed]);

  /* ── folding ── */
  const fold = useCallback((moveFocus = true) => {
    if (!openRef.current) return;
    setOpen(false);
    const finished = tasksRef.current.length > 0 && tasksRef.current.every(t => landedRef.current.has(t.id));
    if (finished && !reduced()) later(() => { if (!openRef.current) setCheer(true); }, 460);   // the ripple goes out once the pill is in view
    if (moveFocus && trayRef.current?.querySelector(':focus-visible')) setTimeout(() => pillRef.current?.focus({ preventScroll: true }), 30);
  }, []);
  const unfold = useCallback(() => {
    if (openRef.current) return;
    setOpen(true); setCheer(false);
    if (document.activeElement === pillRef.current) setTimeout(() => foldRef.current?.focus({ preventScroll: true }), 30);
  }, []);

  // all done: fold into the pill, then dissolve, unless the pointer or keyboard focus is on it
  const scheduleDissolve = useCallback(() => {
    later(() => {
      const L = live.current;
      if (!tasksRef.current.length || !tasksRef.current.every(t => landedRef.current.has(t.id))) return;
      if (L.hover || trayRef.current?.querySelector(':focus-visible')) return;   // pointerleave reschedules
      setDissolving(true);
      later(() => clearFinishedTasks(), reduced() ? 0 : 620);
    }, reduced() ? 100 : LINGER + (openRef.current ? 600 : 0));
  }, []);
  useEffect(() => {
    if (!allDone) return undefined;
    const id = later(() => { if (openRef.current && !live.current.hover) fold(false); }, reduced() ? 50 : FOLD_AFTER);
    scheduleDissolve();
    return () => { clearTimeout(id); clearTimers(); };
  }, [allDone, fold, scheduleDissolve]);

  /* ── row actions ── */
  const cancel = (id) => {
    setLeaving(prev => new Set(prev).add(id));
    later(() => { cancelTask(id); setLeaving(prev => { const n = new Set(prev); n.delete(id); return n; }); }, reduced() ? 0 : 300);
    const t = tasks.find(x => x.id === id);
    if (t) say(`${t.title}: cancelled`);
    wake();
  };

  if (!shown) return createPortal(<p className="sr-only" role="status" aria-live="polite">{announcement}</p>, document.body);

  const ringTone = allDone ? 'is-done' : counts.error > 0 && counts.running === 0 ? 'is-only-error' : '';
  const pillCount = counts.running || counts.error;
  const pillText = allDone ? 'All done' : counts.running ? 'running' : 'failed';

  return createPortal(
    <>
      <section
        ref={trayRef}
        className={['tt-tray', entering && 'is-entering', dissolving && 'is-dissolving', allDone && 'is-done', counts.error > 0 && !allDone && 'is-error', ringTone, cheer && 'is-cheer'].filter(Boolean).join(' ')}
        aria-label="Background tasks"
        onKeyDown={(e) => { if (e.key === 'Escape' && openRef.current) { e.preventDefault(); fold(); } }}
        onPointerEnter={() => { live.current.hover = true; }}
        onPointerLeave={() => { live.current.hover = false; if (allDone) scheduleDissolve(); }}
      >
        <div ref={detailRef} className="tt-detail">
          <header className="tt-head">
            <div><h2>Background tasks</h2><p>{summary}</p></div>
            <button ref={foldRef} className="tt-fold" type="button" aria-expanded={open} aria-label="Fold the task tray" onClick={() => fold()}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.4 6 4.6 4.6L12.6 6" /></svg>
            </button>
          </header>
          <ol className="tt-list" aria-label="Tasks">
            {tasks.map(task => {
              const status = landed.has(task.id) ? 'done' : task.status === 'done' ? 'running' : task.status;
              return (
                <TaskRow
                  key={task.id}
                  task={task}
                  status={status}
                  leaving={leaving.has(task.id)}
                  register={(r) => { if (r) rowRefs.current.set(task.id, r); else rowRefs.current.delete(task.id); }}
                  onPause={() => { pauseTask(task.id); wake(); }}
                  onCancel={() => cancel(task.id)}
                  onRetry={() => { retryTask(task.id); say(`${task.title}: retrying`); wake(); }}
                  onAction={() => { task.result?.action?.onClick?.(); markTaskActioned(task.id); }}
                />
              );
            })}
          </ol>
        </div>

        <button ref={pillRef} className="tt-pill" type="button" tabIndex={-1} aria-label={`Open the task tray: ${summary}`} onClick={unfold}>
          <span className="tt-ring" aria-hidden="true">
            <svg viewBox="0 0 36 36"><circle className="tt-ring-track" cx="18" cy="18" r="14" /><circle ref={arcRef} className="tt-ring-arc" cx="18" cy="18" r="14" pathLength="1" /></svg>
            <svg className="tt-ring-ok" viewBox="0 0 24 24"><path d="m6.6 12.8 3.8 3.8 7-7.8" pathLength="1" /></svg>
            <i className="tt-badge" />
          </span>
          <span className="tt-pill-text">
            {!allDone && (
              <span className="tt-wheel" aria-hidden="true">
                <span className="tt-strip" style={{ '--d': Math.min(9, pillCount) }}>{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => <i key={n}>{n}</i>)}</span>
              </span>
            )}
            <span>{pillText}</span>
          </span>
          <svg className="tt-up" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.4 10 4.6-4.6L12.6 10" /></svg>
        </button>
      </section>
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
    </>,
    document.body,
  );
}

function TaskRow({ task, status, leaving, register, onPause, onCancel, onRetry, onAction }) {
  const rowRef = useRef(null), barRef = useRef(null), trackRef = useRef(null), subRef = useRef(null);
  const [visible, setVisible] = useState(false);
  useLayoutEffect(() => {
    register({ bar: barRef.current, track: trackRef.current, sub: subRef.current });
    const id = requestAnimationFrame(() => setVisible(true));
    return () => { cancelAnimationFrame(id); register(null); };
    // register is recreated each render; the row only needs to register once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const action = task.result?.action;
  const label = `${task.title}: ${status === 'done' ? 'done' : status === 'error' ? 'failed' : status === 'paused' ? 'paused' : 'in progress'}`;
  return (
    <li
      ref={rowRef}
      className={['tt-row', (visible || reduced()) && !leaving && 'is-visible', leaving && 'is-leaving', status === 'done' && 'is-done', status === 'error' && 'is-error', status === 'paused' && 'is-paused', task.downloaded && 'is-actioned'].filter(Boolean).join(' ')}
      aria-label={label}
    >
      <span className="tt-icon" aria-hidden="true">
        <svg className="tt-i-kind" viewBox="0 0 24 24">{ICONS[task.kind] || ICONS.export}</svg>
        <svg className="tt-i-ok" viewBox="0 0 24 24"><path d="m6.2 12.6 3.9 3.9 7.7-8.4" pathLength="1" /></svg>
        <svg className="tt-i-err" viewBox="0 0 24 24"><path d="M12 6.6v6.4M12 16.8v.2" pathLength="1" /></svg>
      </span>
      <div className="tt-body">
        <span className="tt-title" title={task.title}>{task.title}</span>
        <span ref={subRef} className="tt-sub" title={status === 'error' ? task.error : undefined} />
        <div className="tt-bar-box"><div>
          <div ref={trackRef} className="tt-track" role="progressbar" aria-label={`${task.title} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}>
            <div ref={barRef} className="tt-fill" />
          </div>
        </div></div>
      </div>
      <div className="tt-actions">
        {(status === 'running' || status === 'paused') && task.pausable && (
          <button className="tt-mini" type="button" data-pause aria-label={`${status === 'paused' ? 'Resume' : 'Pause'} ${task.title}`} onClick={onPause}>
            <svg className="tt-i-pause" viewBox="0 0 24 24"><path d="M9 6.6v10.8M15 6.6v10.8" /></svg>
            <svg className="tt-i-play" viewBox="0 0 24 24"><path d="M8.6 6.4v11.2l8.8-5.6Z" /></svg>
          </button>
        )}
        {status !== 'done' && task.cancellable && (
          <button className="tt-mini" type="button" data-cancel aria-label={`Cancel ${task.title}`} onClick={onCancel}>
            <svg viewBox="0 0 24 24"><path d="m7.4 7.4 9.2 9.2M16.6 7.4l-9.2 9.2" /></svg>
          </button>
        )}
        {status === 'done' && action && (
          <button className="tt-btn tt-btn-action" type="button" aria-label={task.downloaded ? `${task.title}: ${action.doneLabel || 'done'}` : `${action.label} ${task.title}`} onClick={onAction}>
            <svg viewBox="0 0 24 24"><path d="M12 5v10M8 11.4l4 4 4-4M6 19.4h12" /></svg>
            <span>{task.downloaded ? (action.doneLabel || 'Done') : action.label}</span>
          </button>
        )}
        {status === 'error' && (
          <button className="tt-btn tt-btn-retry" type="button" aria-label={`Retry ${task.title}`} onClick={onRetry}>
            <svg viewBox="0 0 24 24"><path d="M5.2 12a6.8 6.8 0 1 0 2.2-5" /><path d="M5 4.6v3.8h3.8" /></svg>
            <span>Retry</span>
          </button>
        )}
      </div>
    </li>
  );
}
