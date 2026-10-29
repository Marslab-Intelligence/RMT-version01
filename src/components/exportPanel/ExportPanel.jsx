import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { X, Rows3, Sheet, Braces, GripVertical, Check, Copy, Upload, Inbox } from 'lucide-react';
import * as XC from '../../lib/exportCore';
import './exportPanel.css';

/*
 * ExportPanel — exports a table exactly as the user sees it, and shows the file before it is downloaded.
 *
 * · Three formats: CSV (RFC 4180, with its separator and BOM and a note on why), a real hand-built .xlsx (numbers as
 *   numbers, dates as dates, frozen header and filters) and JSON. Scopes come from the page (everything, this view,
 *   the selected rows) with their row counts; a scope can load its rows on demand. Columns are ticked and reordered by
 *   dragging the handle (or ↑ ↓ on it), and the date format is chosen.
 * · The preview is rebuilt on every change: the CSV text with separators in purple, quotes in coral and line breaks
 *   inside a cell marked ↵; or the sheet grid with each cell's type by colour and a bar saying how the hovered cell is
 *   stored; or the JSON with its keys.
 * · A separate check reads the file back (exportCore.verify) and compares it with the table cell by cell: the
 *   "round trip" seal only shows when everything matches.
 * · On export the preview rows gather into a parcel, a string ties it, and it drops into the dock; the download
 *   starts as it lands. "Copy as table" puts HTML and plain text on the clipboard together.
 *
 *   <ExportPanel open onClose title="Export renewals" fileBase="renewals" sheetName="Renewals"
 *     columns={[{ id, key, title, type, width, get }]} initialColumns={['client', …]}
 *     scopes={[{ id: 'view', label: 'This view', sub: '…', rows } | { id: 'all', …, count, load: async () => rows }]}
 *     defaultScope="view" orderLabel="Renewal date ↑" />
 */
const FORMATS = [
  { id: 'csv', name: 'CSV', sub: 'Opens in any program', Icon: Rows3 },
  { id: 'xlsx', name: 'Excel (.xlsx)', sub: 'Real numbers and dates', Icon: Sheet },
  { id: 'json', name: 'JSON', sub: 'A list of objects', Icon: Braces },
];
const TYPE_NAME = { text: 'text', int: 'number', decimal: 'decimal', date: 'date' };
const PREVIEW_ROWS = 10;
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const plural = (n, one, many) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
const escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, u) => a + (b - a) * u;
const easeOut = u => 1 - (1 - u) ** 3;
const easeInOut = u => (u < .5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const easeBack = u => { const c = 2.2; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };
const SPRING = 'cubic-bezier(.34, 1.5, .64, 1)';

function csvNote(sep, bom) {
  const dec = sep === ';' ? '194,75' : '194.75';
  if (sep === ',' && bom) return { warn: false, html: `<b>Best for Excel and Google Sheets.</b> Commas between fields and a dot for decimals, as in <code>${dec}</code>. The BOM (<code>EF BB BF</code>) tells Excel the text is UTF-8, so <code>₹</code> and accented names arrive intact.` };
  if (sep === ',') return { warn: true, html: `<b>Without the BOM</b>, Excel may read the file in an old encoding and break symbols (<code>â‚¹</code> instead of <code>₹</code>). Decimals use a dot, as in <code>${dec}</code>.` };
  if (sep === '\t') return { warn: !bom, html: `<b>Tab-separated:</b> never clashes with commas inside text. Decimals use a dot, as in <code>${dec}</code>${bom ? ', and the BOM protects symbols.' : '. Without the BOM, symbols like ₹ may break.'}` };
  return { warn: true, html: `<b>Semicolons</b> suit spreadsheets set to European locales, where the comma is the decimal (<code>${dec}</code>). An Excel set to English (India) may put everything in <b>one column</b>.` };
}

/* the CSV line, coloured: separators in purple, quotes in coral, a line break inside quotes as ↵ */
function CsvLine({ line, sep }) {
  const out = []; let q = false, buf = '', k = 0;
  const flush = () => { if (buf) { out.push(buf); buf = ''; } };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') {
        flush();
        if (line[i + 1] === '"') { out.push(<span key={k++} className="xp-q">""</span>); i++; } else { q = false; out.push(<span key={k++} className="xp-q">"</span>); }
      } else if (ch === '\n') { flush(); out.push(<span key={k++} className="xp-nl">↵</span>, '\n'); } else buf += ch;
    } else if (ch === '"') { flush(); q = true; out.push(<span key={k++} className="xp-q">"</span>); }
    else if (ch === sep) { flush(); out.push(<span key={k++} className="xp-s">{ch === '\t' ? '⇥' : ch}</span>); }
    else buf += ch;
  }
  flush();
  return out;
}

export default function ExportPanel({
  open, onClose, title = 'Export table', fileBase = 'export', sheetName = 'Export',
  columns, initialColumns, scopes, defaultScope, orderLabel = 'as shown',
}) {
  const [closing, setClosing] = useState(false);
  const [format, setFormat] = useState('xlsx');
  const [scope, setScope] = useState(defaultScope || scopes[0]?.id);
  const [cols, setCols] = useState([]);
  const [opt, setOpt] = useState({ sep: ',', bom: true, date: 'dmy', freeze: true, widths: true, indent: 2 });
  const [loaded, setLoaded] = useState({});            // rows of scopes that load on demand
  const [loading, setLoading] = useState(null);
  const [file, setFile] = useState(null);              // the full file: { name, bytes, size, check }
  const [busy, setBusy] = useState(false);
  const [dock, setDock] = useState(null);              // { name, meta, ready }
  const [copied, setCopied] = useState('');
  const [cell, setCell] = useState(null);              // the hovered sheet cell
  const [said, setSaid] = useState('');
  const sealWas = useRef(null);
  const [sealNew, setSealNew] = useState(false);

  const veilRef = useRef(null), dialogRef = useRef(null), sceneRef = useRef(null), previewRef = useRef(null), dockRef = useRef(null), listRef = useRef(null);
  const returnFocus = useRef(null), focusGrip = useRef(null), rafRef = useRef(0), timers = useRef([]);
  const later = (fn, ms) => { const id = setTimeout(() => { timers.current = timers.current.filter(t => t !== id); fn(); }, ms); timers.current.push(id); };
  const announce = t => { setSaid(''); later(() => setSaid(t), 30); };

  /* opening: columns as the table shows them, then the hidden ones switched off */
  useEffect(() => {
    if (!open) return undefined;
    returnFocus.current = document.activeElement;
    const on = (initialColumns || columns.map(c => c.id)).filter(id => columns.some(c => c.id === id));
    setCols(on.map(id => ({ id, on: true })).concat(columns.filter(c => !on.includes(c.id)).map(c => ({ id: c.id, on: false }))));
    setScope(defaultScope || scopes[0]?.id);
    setClosing(false); setBusy(false); setDock(null); setCopied(''); setFile(null); sealWas.current = null;
    later(() => dialogRef.current?.querySelector('input[name="xp-format"]:checked')?.focus({ preventScroll: true }), reduced() ? 0 : 480);
    announce('Export panel open');
    return () => { cancelAnimationFrame(rafRef.current); timers.current.forEach(clearTimeout); timers.current = []; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const scopeDef = scopes.find(s => s.id === scope) || scopes[0];
  const rows = scopeDef?.rows || loaded[scopeDef?.id] || null;
  const activeCols = useMemo(() => cols.filter(k => k.on).map(k => columns.find(c => c.id === k.id)).filter(Boolean), [cols, columns]);
  const name = `${fileBase}-${scope}.${format}`;

  // a scope that loads its rows: fetched the first time it is picked
  useEffect(() => {
    if (!open || !scopeDef || scopeDef.rows || loaded[scopeDef.id] || !scopeDef.load) return;
    let live = true;
    setLoading(scopeDef.id);
    Promise.resolve(scopeDef.load()).then(r => { if (live) setLoaded(m => ({ ...m, [scopeDef.id]: r || [] })); })
      .catch(() => { if (live) toast.error('Could not load the rows for this export.'); })
      .finally(() => { if (live) setLoading(null); });
    return () => { live = false; };
  }, [open, scopeDef, loaded]);

  /* the full file and its round-trip check, a beat after the last change so typing-fast clicks don't each build it */
  useEffect(() => {
    if (!open || !rows || !activeCols.length) { setFile(null); return undefined; }
    const id = setTimeout(() => {
      const g = XC.generate(format, rows, activeCols, { ...opt, sheet: sheetName });
      const check = XC.verify(format, rows, activeCols, opt, g);
      setFile({ name, bytes: g.bytes, size: XC.fileSize(g.bytes.length), check, mime: g.mime });
      if (check.ok && sealWas.current === false) { setSealNew(false); requestAnimationFrame(() => setSealNew(true)); }
      sealWas.current = check.ok;
    }, 90);
    return () => clearTimeout(id);
  }, [open, rows, activeCols, format, opt, name, sheetName]);

  const close = useCallback((now) => {
    if (busy && !now) return;
    const done = () => { setClosing(false); onClose?.(); returnFocus.current?.focus?.({ preventScroll: true }); };
    if (now || reduced()) { done(); return; }
    setClosing(true); later(done, 270);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, onClose]);

  /* Esc closes; Tab stays inside the dialog */
  useEffect(() => {
    if (!open) return undefined;
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const f = [...dialogRef.current.querySelectorAll('input:not(:disabled), button:not(:disabled), [tabindex="0"]')].filter(x => x.offsetParent !== null);
      if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === a || !dialogRef.current.contains(document.activeElement))) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && (document.activeElement === z || !dialogRef.current.contains(document.activeElement))) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);

  /* ── column list: move with ↑ ↓ on the handle, or drag it ── */
  const flip = useCallback((mutate, focusId) => {
    const ul = listRef.current, before = {};
    ul?.querySelectorAll('.xp-ci').forEach(li => { before[li.dataset.id] = li.getBoundingClientRect().top; });
    focusGrip.current = { focusId, before };
    mutate();
  }, []);
  useLayoutEffect(() => {
    const f = focusGrip.current; if (!f || !listRef.current) return;
    focusGrip.current = null;
    listRef.current.querySelectorAll('.xp-ci').forEach(li => {
      const d = (f.before[li.dataset.id] ?? 0) - li.getBoundingClientRect().top;
      if (Math.abs(d) > 1 && !reduced() && f.before[li.dataset.id] != null) li.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: f.rest ? 260 : 320, easing: SPRING });
    });
    if (f.focusId) listRef.current.querySelector(`[data-id="${f.focusId}"] .xp-grip`)?.focus({ preventScroll: true });
  }, [cols]);
  const move = (id, to) => {
    const i = cols.findIndex(k => k.id === id), j = clamp(to, 0, cols.length - 1);
    if (i === j) return;
    flip(() => setCols(c => { const n = c.slice(); const [k] = n.splice(i, 1); n.splice(j, 0, k); return n; }), id);
    announce(`${columns.find(c => c.id === id).title}: position ${j + 1} of ${cols.length}`);
  };
  const onGripKey = (e, id) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    move(id, cols.findIndex(k => k.id === id) + (e.key === 'ArrowUp' ? -1 : 1));
  };
  /* the dragged row follows the pointer and the others step aside; on release it drops into its gap */
  const onGripDown = (e, id) => {
    if (e.button > 0) return;
    e.preventDefault();
    const grip = e.currentTarget, li = grip.closest('.xp-ci'), items = [...listRef.current.querySelectorAll('.xp-ci')], idx = items.indexOf(li), n = items.length;
    const h = items[1] ? items[1].getBoundingClientRect().top - items[0].getBoundingClientRect().top : 39;
    const y0 = e.clientY; let to = idx, dy = 0;
    try { grip.setPointerCapture(e.pointerId); } catch { /* no capture */ }
    li.classList.add('is-held');
    items.forEach(x => { if (x !== li) x.style.transition = 'transform .24s cubic-bezier(.22, 1, .36, 1)'; });
    const onMove = ev => {
      dy = clamp(ev.clientY - y0, -idx * h, (n - 1 - idx) * h);
      li.style.transform = `translateY(${dy}px)`;
      to = clamp(Math.round(idx + dy / h), 0, n - 1);
      items.forEach((x, k) => { if (x === li) return; x.style.transform = to > idx && k > idx && k <= to ? `translateY(${-h}px)` : to < idx && k < idx && k >= to ? `translateY(${h}px)` : ''; });
    };
    const onUp = () => {
      grip.removeEventListener('pointermove', onMove); grip.removeEventListener('pointerup', onUp); grip.removeEventListener('pointercancel', onUp);
      const rest = dy - (to - idx) * h, seenTop = li.getBoundingClientRect().top;   // where it was let go, transform included
      items.forEach(x => { x.style.transition = ''; x.style.transform = ''; });
      li.classList.remove('is-held');
      if (to === idx) { if (Math.abs(rest) > 1 && !reduced()) li.animate([{ transform: `translateY(${rest}px)` }, { transform: 'none' }], { duration: 260, easing: SPRING }); return; }
      // after the reorder the row slides the last few pixels from where it was let go
      focusGrip.current = { before: { [id]: seenTop }, rest: true };
      setCols(c => { const nn = c.slice(); const [k] = nn.splice(idx, 1); nn.splice(to, 0, k); return nn; });
      announce(`${columns.find(c => c.id === id).title}: position ${to + 1} of ${n}`);
    };
    grip.addEventListener('pointermove', onMove); grip.addEventListener('pointerup', onUp); grip.addEventListener('pointercancel', onUp);
  };
  const toggleCol = id => setCols(c => c.map(k => (k.id === id ? { ...k, on: !k.on } : k)));
  const setAllCols = on => setCols(c => c.map(k => ({ ...k, on })));

  /* ── export: the parcel ── */
  const download = (bytes, fileName, mime) => {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const a = document.createElement('a');
    a.href = url; a.download = fileName; a.style.display = 'none';
    document.body.appendChild(a); a.click(); a.remove();
    later(() => URL.revokeObjectURL(url), 5000);
  };
  const doExport = () => {
    if (busy || !rows || !activeCols.length) return;
    // written again at this moment: what downloads is what is shown
    const g = XC.generate(format, rows, activeCols, { ...opt, sheet: sheetName });
    const size = XC.fileSize(g.bytes.length), meta = `${size} · ${plural(rows.length, 'row', 'rows')}`;
    setBusy(true); setDock(null);
    const land = () => {
      download(g.bytes, name, g.mime);
      setDock({ name, meta, ready: false });
      announce(`Downloaded ${name}, ${size}`);
    };
    const ready = () => setDock(d => d && { ...d, ready: true });
    const finish = () => {
      setBusy(false);
      later(() => { close(true); toast.success(`${name} · ${meta}`); }, reduced() ? 700 : 560);
    };
    if (reduced()) { land(); ready(); finish(); return; }
    scene(rows.length, land, ready, finish);
  };

  /* The scene: the preview rows gather into a parcel, three bands of string tie it, it lifts and drops into the dock.
     One timeline (t, seconds) drawn every frame; nothing depends on animation events. */
  const T = { gather: .46, string0: .36, knot: .86, squeeze: 1.02, lift: 1.2, fall0: 1.3, fall1: 1.72, end: 2.45 };
  function scene(count, land, ready, finish) {
    cancelAnimationFrame(rafRef.current);
    const sc = sceneRef.current, pv = previewRef.current, dk = dockRef.current, dlg = dialogRef.current;
    if (!sc || !pv || !dk || !dlg) { land(); ready(); finish(); return; }
    const rd = dlg.getBoundingClientRect(), rel = el => { const r = el.getBoundingClientRect(); return { x: r.left - rd.left, y: r.top - rd.top, w: r.width, h: r.height }; };
    const P = rel(pv), A = rel(dk);
    const n = clamp(Math.min(count, PREVIEW_ROWS) + 1, 4, 11), BW = 216, BH = 150;
    const cx = P.x + P.w / 2, cy = P.y + P.h / 2 - 6, fx = cx - BW / 2, fy = cy - BH / 2;
    const th = BH / n, h0 = Math.min(24, (P.h - 24) / n), w0 = P.w - 22;
    sc.innerHTML = '';
    const strips = [];
    for (let i = 0; i < n; i++) {
      const s = document.createElement('i'); s.className = 'xp-strip';
      s.style.cssText = `width:${BW}px;height:${th}px;left:${fx}px;top:${fy + i * th}px;opacity:0`;
      sc.appendChild(s);
      strips.push({ el: s, dx: (P.x + 11) - fx, dy: (P.y + 12 + i * h0) - (fy + i * th), sx: w0 / BW, sy: (h0 * .78) / th });
    }
    const gr = document.createElement('div');
    gr.style.cssText = `position:absolute;left:${fx}px;top:${fy}px;width:${BW}px;height:${BH}px;transform-origin:50% 100%;will-change:transform`;
    gr.innerHTML = `<div class="xp-bundle" style="width:${BW}px;height:${BH}px"><div class="xp-label"><b>${escHtml(format.toUpperCase())}</b><small>${escHtml(plural(count, 'row', 'rows'))}</small></div></div>` +
      `<svg class="xp-string" width="${BW}" height="${BH}" viewBox="0 0 ${BW} ${BH}">` +
      '<path class="xp-str-b" d="M62 -5C58 38 68 104 64 156" data-c/><path class="xp-str-b" d="M152 -5C156 52 148 106 152 156" data-c/><path class="xp-str-b" d="M-5 80C48 75 158 85 221 78" data-c/>' +
      '<path class="xp-str-f" d="M62 -5C58 38 68 104 64 156" data-c/><path class="xp-str-f" d="M152 -5C156 52 148 106 152 156" data-c/><path class="xp-str-f" d="M-5 80C48 75 158 85 221 78" data-c/>' +
      '<g data-knot><path class="xp-str-b" d="M64 80c-12 8-22 18-26 34M64 80c8 12 18 20 22 36" data-tail/><circle class="xp-knot" cx="64" cy="80" r="9"/></g></svg>';
    sc.appendChild(gr);
    const bundle = gr.querySelector('.xp-bundle'), knot = gr.querySelector('[data-knot]');
    const bands = [...gr.querySelectorAll('path[data-c]')].map(p => { const L = p.getTotalLength(); p.style.strokeDasharray = L; p.style.strokeDashoffset = L; return { el: p, L }; });
    const tails = [...gr.querySelectorAll('path[data-tail]')]; tails.forEach(t => { t.style.opacity = 0; });
    const dust = [];
    for (let i = 0; i < 7; i++) { const d = document.createElement('i'); d.className = 'xp-dust'; sc.appendChild(d); dust.push(d); }
    // where it lands: the left of the dock, where the small parcel shows
    const tx = A.x + 34, ty = A.y + A.h / 2 + 15, ex = tx - cx, ey = ty - (cy + BH / 2), sF = 40 / BW;
    pv.style.transition = 'none';
    setDock(null);
    dk.classList.add('is-receiving');
    const draw = t => {
      strips.forEach((r, i) => {
        const p = easeInOut(clamp((t - i * .018) / T.gather, 0, 1));
        r.el.style.transform = `translate(${r.dx * (1 - p)}px,${r.dy * (1 - p)}px) scale(${lerp(r.sx, 1, p)},${lerp(r.sy, 1, p)})`;
        r.el.style.opacity = t < .2 ? clamp((t - i * .018) / .06, 0, 1) : 1;
      });
      pv.style.opacity = lerp(1, .16, clamp(t / .3, 0, 1));
      const ub = clamp((t - .4) / .12, 0, 1);
      bundle.style.opacity = ub; if (ub >= 1) strips.forEach(r => { r.el.style.opacity = 0; });
      const u = [clamp((t - T.string0) / .2, 0, 1), clamp((t - T.string0 - .12) / .2, 0, 1), clamp((t - T.string0 - .24) / .24, 0, 1)];
      bands.forEach((z, k) => { z.el.style.strokeDashoffset = z.L * (1 - easeOut(u[k % 3])); });
      const un = clamp((t - T.knot) / .26, 0, 1);
      knot.style.opacity = un ? 1 : 0; knot.style.transformOrigin = '64px 80px'; knot.style.transform = `scale(${un ? easeBack(un) : 0})`;
      tails.forEach(c => { c.style.opacity = un ? 1 : 0; });
      let x = 0, y = 0, sx = 1, sy = 1, rot = 0;
      if (t >= T.squeeze && t < T.lift) { const s = Math.sin((t - T.squeeze) * 30) * Math.exp(-(t - T.squeeze) * 11) * .06; sy = 1 - s; sx = 1 + s * .7; }
      if (t >= T.lift && t < T.fall0) { const w = easeOut((t - T.lift) / (T.fall0 - T.lift)); y = -14 * w; rot = -3 * w; }
      if (t >= T.fall0) {
        const w = clamp((t - T.fall0) / (T.fall1 - T.fall0), 0, 1);
        x = lerp(0, ex, easeInOut(w)); y = lerp(-14, ey, w * w); rot = lerp(-3, 1.5, w);
        const s = lerp(1, sF, w ** 1.35); sx = s; sy = s;
        if (t > T.fall1) { const sq = Math.sin(clamp((t - T.fall1) / .2, 0, 1) * Math.PI) * .22; sx = sF * (1 + sq); sy = sF * (1 - sq * 1.1); }
      }
      gr.style.transform = `translate(${x}px,${y}px) rotate(${rot}deg) scale(${sx},${sy})`;
      gr.style.opacity = t > T.fall1 + .14 ? 0 : 1;
      dust.forEach((d, i) => {
        const q = clamp((t - T.fall1) / .5, 0, 1);
        if (q <= 0 || q >= 1) { d.style.opacity = 0; return; }
        const a = (i / (dust.length - 1)) * Math.PI, dir = i % 2 ? 1 : -1, rr = 16 + 22 * easeOut(q) + (i % 3) * 7;
        d.style.transform = `translate(${tx + Math.cos(a) * rr * dir * .9 - 4}px,${ty - 6 - Math.sin(a) * rr * .5 * (1 - q * .4)}px) scale(${1 - q * .7})`;
        d.style.opacity = (1 - q) * .8;
      });
    };
    let t0 = null, landed = false, readied = false;
    const step = ts => {
      if (t0 == null) t0 = ts;
      const t = (ts - t0) / 1000;
      draw(t);
      if (!landed && t >= T.fall1) { landed = true; land(); }
      if (!readied && t >= T.fall1 + .22) { readied = true; ready(); }
      if (t < T.end) { rafRef.current = requestAnimationFrame(step); return; }
      sc.innerHTML = ''; pv.style.opacity = ''; pv.style.transition = ''; dk.classList.remove('is-receiving');
      finish();
    };
    rafRef.current = requestAnimationFrame(step);
  }

  /* ── copy as table: HTML and text together ── */
  const copy = async () => {
    if (!rows || !activeCols.length) return;
    const html = XC.tableHtml(rows, activeCols, opt), text = XC.tableText(rows, activeCols, opt);
    let ok = false;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
      ok = true;
    } catch {
      // fallback: the copy event with the same two versions, which needs no permission
      const onCopy = ev => { ev.clipboardData.setData('text/html', html); ev.clipboardData.setData('text/plain', text); ev.preventDefault(); };
      document.addEventListener('copy', onCopy, { once: true });
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      document.removeEventListener('copy', onCopy);
    }
    setCopied(ok ? `Copied ${plural(rows.length, 'row', 'rows')}` : 'Could not copy');
    if (ok) announce(`Table copied as HTML and text: ${plural(rows.length, 'row', 'rows')}`);
    later(() => setCopied(''), 2200);
  };

  if (!open) return null;

  /* ── preview ── */
  const sample = rows ? rows.slice(0, PREVIEW_ROWS) : [];
  const dateFmt = XC.DATE_FORMATS.find(f => f.id === opt.date);
  let preview = null, footer = null;
  if (!activeCols.length) preview = <p className="xp-empty">Tick at least one column.</p>;
  else if (!rows) preview = <p className="xp-empty">{loading ? 'Loading rows…' : 'No rows.'}</p>;
  else if (format === 'csv') {
    const lines = XC.csv(sample, activeCols, opt).lines, more = rows.length - sample.length;
    preview = (
      <div className="xp-csv">
        {lines.map((l, i) => (
          <div key={i} className={`xp-rec ${i === 0 ? 'xp-rec-h' : ''}`}>
            <span className="xp-rec-n">{i === 0 ? '' : i}</span>
            <code>{i === 0 && opt.bom && <span className="xp-bom" title="Three bytes at the start: EF BB BF">BOM</span>}<CsvLine line={l} sep={opt.sep} /></code>
          </div>
        ))}
        {more > 0 && <div className="xp-more">… and {plural(more, 'more record', 'more records')}</div>}
      </div>
    );
    footer = <span><b>{plural(rows.length, 'record', 'records')}</b> + header, each ending in CRLF</span>;
  } else if (format === 'xlsx') {
    const grid = XC.sheetCells(sample, activeCols, opt), more = rows.length - sample.length;
    const on = cell || grid.flatMap((r, i) => r.map((c, j) => ({ ...c, ref: XC.colLetter(j) + (i + 2) }))).find(c => c.type === 'date') || null;
    preview = (
      <>
        <div className="xp-fx">
          <b>{on?.ref || 'A1'}</b><i>{on ? { date: 'date', number: 'number', empty: 'empty', text: 'text' }[on.type] : 'title'}</i>
          <span>{!on ? '' : on.type === 'date' ? `stored as ${on.value} with format ${dateFmt.code}` : on.type === 'number' ? `stored as ${on.value} (can be summed)` : on.type === 'empty' ? 'no cell in the file' : `shared string: “${String(on.value).split('\n')[0]}”`}</span>
        </div>
        <table className="xp-sheet">
          <thead><tr><th className="xp-rn" />{activeCols.map((c, j) => <th key={c.id}>{XC.colLetter(j)}</th>)}</tr></thead>
          <tbody>
            <tr className="xp-hr"><td className="xp-rn">1</td>{activeCols.map(c => <td key={c.id} className={c.type === 'text' ? '' : 'is-num'}>{c.title}</td>)}</tr>
            {grid.map((r, i) => (
              <tr key={i}><td className="xp-rn">{i + 2}</td>
                {r.map((c, j) => {
                  const ref = XC.colLetter(j) + (i + 2), lines = String(c.text).split('\n');
                  return (
                    <td key={j} className={`${c.type === 'number' ? 'xp-tn' : c.type === 'date' ? 'xp-td' : ''} ${on?.ref === ref ? 'is-on' : ''}`} onMouseEnter={() => setCell({ ...c, ref })}>
                      {lines[0]}{lines.length > 1 && <u>↵</u>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
    footer = (
      <>
        <span className="xp-legend"><i style={{ background: 'var(--xp-ink-2)' }} />text</span>
        <span className="xp-legend"><i style={{ background: 'var(--xp-accent)' }} />number</span>
        <span className="xp-legend"><i style={{ background: 'var(--xp-rope)' }} />date</span>
        <span style={{ marginLeft: 'auto' }}>{more > 0 ? `… and ${plural(more, 'more row', 'more rows')}` : plural(rows.length, 'row', 'rows')}</span>
      </>
    );
  } else {
    let t = XC.json(rows.slice(0, 3), activeCols, opt);
    if (!opt.indent) t = t.replace(/\},\{/g, '},\n{');
    const html = escHtml(t)
      .replace(/(&quot;[^&]*?&quot;)(:)/g, '<span class="xp-j-k">$1</span>$2')
      .replace(/(: )(-?\d+(?:\.\d+)?|null)/g, '$1<span class="xp-j-n">$2</span>')
      .replace(/([[\]{},])(?=\n|$)/g, '<span class="xp-j-p">$1</span>');
    preview = <pre className="xp-json" dangerouslySetInnerHTML={{ __html: html + (rows.length > 3 ? `\n<span class="xp-j-p">… and ${escHtml(plural(rows.length - 3, 'more object', 'more objects'))}</span>` : '') }} />;
    footer = <span><b>{plural(rows.length, 'object', 'objects')}</b> with {plural(activeCols.length, 'key', 'keys')} each</span>;
  }
  const note = format === 'csv' ? csvNote(opt.sep, opt.bom) : null;
  const radios = (group, list, value, set) => (
    <div className="xp-chips" role="radiogroup">
      {list.map(x => (
        <label key={x.v} className="xp-opt"><input type="radio" name={group} checked={x.v === value} onChange={() => set(x.v)} />{x.k && <kbd>{x.k}</kbd>}{x.t}</label>
      ))}
    </div>
  );
  const check = file?.check;

  return createPortal(
    <div ref={veilRef} className={`xp-veil ${closing ? 'is-closing' : ''}`} onPointerDown={e => { if (e.target === veilRef.current) close(); }}>
      <section ref={dialogRef} className="xp-dialog" role="dialog" aria-modal="true" aria-labelledby="xp-title">
        <header className="xp-head">
          <div>
            <h2 id="xp-title">{title}</h2>
            <p>{activeCols.length
              ? <><b>{rows ? plural(rows.length, 'row', 'rows') : '…'}</b> · <b>{plural(activeCols.length, 'column', 'columns')}</b> · order: {orderLabel}</>
              : 'No columns chosen'}</p>
          </div>
          <button type="button" className="xp-close" onClick={() => close()} aria-label="Close (Esc)"><X /></button>
        </header>

        <div className="xp-body">
          <div className="xp-col">
            <fieldset className="xp-group">
              <legend>Format</legend>
              <div className="xp-stack xp-formats">
                {FORMATS.map(({ id, name: n, sub, Icon }) => (
                  <label key={id} className="xp-opt">
                    <input type="radio" name="xp-format" value={id} checked={format === id} onChange={() => setFormat(id)} />
                    <span className="xp-opt-ico"><Icon /></span>
                    <span className="xp-opt-t"><b>{n}</b><em>{sub}</em></span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="xp-group">
              <legend>Rows</legend>
              <div className="xp-stack xp-scopes">
                {scopes.map(s => {
                  const n = s.rows ? s.rows.length : loaded[s.id] ? loaded[s.id].length : s.count;
                  return (
                    <label key={s.id} className="xp-opt">
                      <input type="radio" name="xp-scope" value={s.id} checked={scope === s.id} disabled={s.disabled} onChange={() => setScope(s.id)} />
                      <span className="xp-radio" />
                      <span className="xp-opt-t"><b>{s.label}</b><em>{s.sub}</em></span>
                      <span className="xp-opt-n">{n == null ? '—' : n.toLocaleString('en-IN')}<small>{n === 1 ? 'row' : 'rows'}</small></span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </div>

          <div className="xp-col">
            <fieldset className="xp-group">
              <legend>Columns <small>drag, or use the arrow keys</small></legend>
              <ul className="xp-cols" ref={listRef}>
                {cols.map((k, i) => {
                  const c = columns.find(x => x.id === k.id);
                  return (
                    <li key={k.id} data-id={k.id} className={`xp-ci ${k.on ? '' : 'is-off'}`}>
                      <button type="button" className="xp-grip" aria-label={`Move ${c.title}: position ${i + 1} of ${cols.length}. Arrow up and down`} onKeyDown={e => onGripKey(e, k.id)} onPointerDown={e => onGripDown(e, k.id)}><GripVertical /></button>
                      <label className="xp-ci-l">
                        <span className="xp-check"><input type="checkbox" checked={k.on} onChange={() => toggleCol(k.id)} /><i><Check /></i></span>
                        <span className="xp-ci-n">{c.title}</span><span className="xp-ci-t">{TYPE_NAME[c.type]}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <div className="xp-mini-btns"><button type="button" className="xp-link" onClick={() => setAllCols(true)}>All</button><button type="button" className="xp-link" onClick={() => setAllCols(false)}>None</button></div>
            </fieldset>
            <fieldset className="xp-group">
              <legend>Date</legend>
              <div className="xp-dates">
                {XC.DATE_FORMATS.map(f => (
                  <label key={f.id} className="xp-opt"><input type="radio" name="xp-date" checked={opt.date === f.id} disabled={format === 'json'} onChange={() => setOpt(o => ({ ...o, date: f.id }))} />{f.name}</label>
                ))}
              </div>
              <p className="xp-date-note">
                {format === 'json' ? <>JSON always carries dates in <b>ISO 8601</b> (<code>2026-10-14</code>), so any program understands them.</>
                  : format === 'xlsx' ? <>In the sheet it is a <b>real date</b>: <code>14/10/2026</code> is stored as <code>{XC.dateSerial('2026-10-14')}</code> with format <code>{dateFmt.code}</code>, so it sorts and subtracts.</>
                    : <>In a CSV the date is <b>text</b> ({dateFmt.name}): {dateFmt.note}.</>}
              </p>
            </fieldset>
          </div>

          <div className="xp-col xp-col-c">
            <div className="xp-options">
              {format === 'csv' && (
                <>
                  <div className="xp-orow"><span>Separator</span>{radios('xp-sep', [{ v: ',', k: ',', t: 'Comma' }, { v: ';', k: ';', t: 'Semicolon' }, { v: '\t', k: '⇥', t: 'Tab' }], opt.sep, v => setOpt(o => ({ ...o, sep: v })))}</div>
                  <div className="xp-orow"><span>Encoding</span>{radios('xp-enc', [{ v: true, t: 'UTF-8 with BOM' }, { v: false, t: 'UTF-8, no BOM' }], opt.bom, v => setOpt(o => ({ ...o, bom: v })))}</div>
                  <p className={`xp-note ${note.warn ? 'is-warn' : ''}`} dangerouslySetInnerHTML={{ __html: note.html }} />
                </>
              )}
              {format === 'xlsx' && (
                <>
                  <label className="xp-switch"><span className="xp-check"><input type="checkbox" checked={opt.freeze} onChange={e => setOpt(o => ({ ...o, freeze: e.target.checked }))} /><i><Check /></i></span>Frozen header with filters <em>(row 1)</em></label>
                  <label className="xp-switch"><span className="xp-check"><input type="checkbox" checked={opt.widths} onChange={e => setOpt(o => ({ ...o, widths: e.target.checked }))} /><i><Check /></i></span>Fit column widths <em>(to their content)</em></label>
                  <p className="xp-note">A <b>real .xlsx</b>: a ZIP with its CRC-32 and seven XML parts. <b>Amounts</b> are numbers and <b>dates</b> are dates (a serial number with a date format), so you can sum, sort and filter without converting anything, and Excel never asks to “repair” it.</p>
                </>
              )}
              {format === 'json' && (
                <>
                  <div className="xp-orow"><span>Indent</span>{radios('xp-indent', [{ v: 2, t: 'Two spaces' }, { v: 0, t: 'Compact' }], opt.indent, v => setOpt(o => ({ ...o, indent: v })))}</div>
                  <p className="xp-note">A <b>list of objects</b>, one per row, keyed by each column’s name. Amounts are numbers, not text, and empty numbers are <code>null</code>.</p>
                </>
              )}
            </div>
            <div className="xp-preview" ref={previewRef}>
              <header className="xp-pv-head">
                <span className="xp-file">{format === 'json' ? <Braces /> : format === 'xlsx' ? <Sheet /> : <Rows3 />}<b>{name}</b></span>
                <span className="xp-size">{file ? file.size : '—'}</span>
                <span className={`xp-seal ${!check ? 'is-wait' : check.ok ? (sealNew ? 'is-new' : '') : 'is-bad'}`}
                  title={check && !check.ok ? `Row ${check.differences[0]?.row}, ${check.differences[0]?.column}: expected “${check.differences[0]?.expected}”, read “${check.differences[0]?.got}”` : 'The file is read back and compared with the table'}>
                  <Check />{!check ? 'checking…' : check.ok ? `round trip · ${check.cells.toLocaleString('en-IN')} cells identical` : `differs in ${check.differences.length}${check.differences.length >= 6 ? '+' : ''} cells`}
                </span>
              </header>
              <div className="xp-pv-body" tabIndex={0} role="region" aria-label="File preview" onMouseLeave={() => setCell(null)}>{preview}</div>
              {footer && <footer className="xp-pv-foot">{footer}</footer>}
            </div>
          </div>
        </div>

        <footer className="xp-foot">
          <button type="button" className={`xp-btn ${copied && copied !== 'Could not copy' ? 'is-done' : ''}`} onClick={copy} disabled={!rows || !activeCols.length || busy} title="Copies the table as HTML and plain text together">
            <Copy /><span>{copied || 'Copy as table'}</span>
          </button>
          <div className="xp-dock" ref={dockRef} aria-live="polite">
            {!dock ? <span className="xp-dock-empty"><Inbox />The export lands here</span> : (
              <span className={`xp-dock-file ${dock.ready ? 'is-ready' : ''}`}>
                <i className="xp-parcel" aria-hidden="true" />
                <span className="xp-dock-t"><b>{dock.name}</b><em>{dock.meta}</em></span>
                <svg className="xp-dock-ok" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" className="xp-ok-c" /><path d="m7.5 12.5 3 3 6-6.5" className="xp-ok-t" /></svg>
              </span>
            )}
          </div>
          <button type="button" className="xp-btn" onClick={() => close()} disabled={busy}>Cancel</button>
          <button type="button" className="xp-btn xp-btn-pri" onClick={doExport} disabled={busy || !rows || !activeCols.length}>
            <Upload /><span>Export {format.toUpperCase()} · {rows ? plural(rows.length, 'row', 'rows') : '…'}</span>
          </button>
        </footer>

        <div className="xp-scene" ref={sceneRef} aria-hidden="true" />
        <p className="xp-sr" role="status" aria-live="polite">{said}</p>
      </section>
    </div>,
    document.body,
  );
}
