import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { UploadCloud, FileSpreadsheet, X, Sparkles, ShieldCheck, Copy, AlertTriangle, CheckCircle2, Loader2, Download, Undo2, Wand2, ChevronRight, ArrowLeft, History, ListChecks, Minus, Maximize2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import ScanAnimation from './ScanAnimation';
import MissingDetailsPopup from './MissingDetailsPopup';
import GlassDatePicker from '../GlassDatePicker';
import AppSelect from '../AppSelect';
import { runTask } from '../../lib/backgroundTasks';

const flat = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const inputCls = 'text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';
const fmtINR = (n) => Number(n || 0).toLocaleString('en-IN');
const STEPS = ['Upload', 'Scan', 'Match columns', 'Review', 'Done'];

function QualityRing({ score }) {
  const r = 30, c = 2 * Math.PI * r;
  const col = score >= 85 ? '#10b981' : score >= 60 ? '#f59e0b' : '#ef4444';
  const [animatedScore, setAnimatedScore] = useState(0);

  useEffect(() => {
    let start = 0;
    const duration = 1100;
    const startTime = performance.now();
    const animate = (currentTime) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const easeProgress = 1 - Math.pow(1 - progress, 3);
      setAnimatedScore(Math.round(start + (score - start) * easeProgress));
      if (progress < 1) {
        requestAnimationFrame(animate);
      }
    };
    requestAnimationFrame(animate);
  }, [score]);

  return (
    <div className="relative w-20 h-20 flex-shrink-0 group">
      <svg viewBox="0 0 72 72" className="w-20 h-20 -rotate-90 filter drop-shadow-sm">
        <circle cx="36" cy="36" r={r} fill="none" stroke="currentColor" strokeWidth="6" className="text-slate-200 dark:text-white/10" />
        <motion.circle
          cx="36"
          cy="36"
          r={r}
          fill="none"
          stroke={col}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - score / 100) }}
          transition={{ duration: 1.2, ease: 'easeOut' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <motion.span
          key={animatedScore}
          initial={{ scale: 0.9 }}
          animate={{ scale: 1 }}
          className="text-lg font-black text-slate-900 dark:text-white leading-none"
        >
          {animatedScore}
        </motion.span>
        <span className="text-[9px] uppercase tracking-wider font-extrabold text-slate-500 mt-0.5">
          quality
        </span>
      </div>
    </div>
  );
}

const Tile = ({ label, value, tone = 'slate', onClick, active }) => {
  const tones = {
    slate: 'text-slate-800 dark:text-slate-100',
    green: 'text-emerald-600 dark:text-emerald-400',
    amber: 'text-amber-600 dark:text-amber-400',
    rose: 'text-rose-600 dark:text-rose-400',
    violet: 'text-brand-600 dark:text-brand-300',
  };
  const activeBorders = {
    slate: 'border-slate-400 bg-slate-50 dark:bg-white/10 shadow-sm',
    green: 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/15 shadow-sm shadow-emerald-500/15 ring-2 ring-emerald-500/20',
    amber: 'border-amber-500 bg-amber-50/70 dark:bg-amber-500/15 shadow-sm shadow-amber-500/15 ring-2 ring-amber-500/20',
    rose: 'border-rose-500 bg-rose-50/70 dark:bg-rose-500/15 shadow-sm shadow-rose-500/15 ring-2 ring-rose-500/20',
    violet: 'border-brand-500 bg-brand-50/70 dark:bg-brand-500/15 shadow-sm shadow-brand-500/15 ring-2 ring-brand-500/20',
  };

  return (
    <motion.button
      whileHover={{ y: -2, scale: 1.01 }}
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
      className={`text-left rounded-2xl border-2 px-3.5 py-2.5 transition-all cursor-pointer relative overflow-hidden ${
        active
          ? activeBorders[tone] || 'border-brand-500 bg-brand-50'
          : 'border-slate-200/80 dark:border-white/10 bg-white/70 dark:bg-white/5 hover:border-slate-300 dark:hover:border-white/20'
      }`}
    >
      <div className={`text-2xl font-black ${tones[tone]} tracking-tight leading-none`}>
        {value}
      </div>
      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-1">
        {label}
      </div>
      {active && (
        <span className="absolute bottom-0 left-0 right-0 h-1 bg-current opacity-70" />
      )}
    </motion.button>
  );
};

export default function SmartImportWizard({ onClose, onDone, remiDocument, onDocumentUpdate, minimized: propMinimized, onToggleMinimize }) {
  const { token, getValidToken, user } = useAuth();
  const isAdmin = user?.role === 'super_admin' || user?.role === 'dept_admin';
  const [internalMinimized, setInternalMinimized] = useState(false);
  const isMinimized = propMinimized !== undefined ? propMinimized : internalMinimized;
  const setMinimized = (val) => {
    setInternalMinimized(val);
    if (onToggleMinimize) onToggleMinimize(val);
  };
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [file, setFile] = useState(null);
  const [session, setSession] = useState(null);   // server analyze response
  const [analysis, setAnalysis] = useState(null);
  const [scanDone, setScanDone] = useState(false);
  const [mapping, setMapping] = useState({});
  const [options, setOptions] = useState({ defaults: {}, overrides: {}, serviceMap: {}, dupDecisions: {}, defaultDupAction: 'skip', skipRows: [], dayFirst: null, smartFill: false });
  const [preview, setPreview] = useState(null);
  const [checking, setChecking] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [tab, setTab] = useState('needs');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [categories, setCategories] = useState([]);
  const popupShown = useRef(false);
  const inputRef = useRef(null);
  const timer = useRef(null);
  const startedDocument = useRef(false);
  const previewRequest = useRef(0);

  const labels = useMemo(() => Object.fromEntries((session?.fields || []).map(f => [f.key, f.label])), [session]);
  const api = useCallback(async (path, init = {}) => {
    const t = (await getValidToken?.()) || token;
    const res = await fetch(`/api/import${path}`, { ...init, headers: { Authorization: `Bearer ${t}`, ...(init.json ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) }, body: init.json ? JSON.stringify(init.json) : init.body });
    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
    if (!res.ok) { const e = new Error(data?.error || data?.message || `Request failed (${res.status})`); e.status = res.status; e.data = data; throw e; }
    return data;
  }, [token, getValidToken]);

  useEffect(() => {
    if (!remiDocument) api('/history').then(setHistory).catch(() => {});
  }, [api, remiDocument]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const runPreview = useCallback(async (opts, map, importId) => {
    const request = ++previewRequest.current;
    setChecking(true);
    try {
      const data = await api(`/${importId}/preview`, { method: 'POST', json: { mapping: map, options: opts } });
      if (request !== previewRequest.current) return null;
      setPreview(data); setCategories(data.categories || []);
      onDocumentUpdate?.(data.needsDateOrder ? 'dateOrder' : 'preview', data.totals);
      return data;
    } catch (e) {
      if (request === previewRequest.current) {
        setPreview(null);
        setStep(2);
        toast.error(e.message);
        onDocumentUpdate?.('error', e.message);
      }
      return null;
    } finally {
      if (request === previewRequest.current) setChecking(false);
    }
  }, [api, onDocumentUpdate]);

  const startFile = async (f) => {
    if (!f) return;
    if (f.size > 30 * 1024 * 1024) {
      const message = 'File is larger than 30 MB.';
      if (remiDocument) {
        onDocumentUpdate('error', message);
        onClose('finished');
      } else toast.error(message);
      return;
    }
    setFile(f); setStep(1); setScanDone(false); setAnalysis(null);
    const started = Date.now();
    try {
      const body = await f.arrayBuffer();
      const data = await api(remiDocument ? '/remi/analyze' : '/analyze', { method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream', 'x-file-name': encodeURIComponent(f.name) } });
      if (data.reviewOnly) {
        onDocumentUpdate('reviewOnly', data);
        onClose('finished');
        return;
      }
      const wait = Math.max(0, 350 - (Date.now() - started));
      await new Promise(r => setTimeout(r, wait));
      setSession(data); setAnalysis(data.analysis); setCategories(data.categories || []);
      const m = {}; data.analysis.columns.forEach(c => { if (c.field) m[c.index] = c.field; });
      setMapping(m);
      setOptions(o => ({ ...o, departmentId: data.role === 'super_admin' ? (remiDocument ? '' : data.departments[0]?.id || '') : undefined }));
      onDocumentUpdate?.('analyzed', data.analysis.rowCount);
      setTimeout(() => setScanDone(true), 300);
    } catch (e) {
      if (remiDocument) {
        onDocumentUpdate('error', e.message);
        onClose('finished');
      } else { toast.error(e.message); setStep(0); setFile(null); }
    }
  };

  useEffect(() => {
    if (!remiDocument || startedDocument.current) return;
    startedDocument.current = true;
    void startFile(remiDocument);
  }, [remiDocument]);

  const changeSheet = async (idx) => {
    setBusy(true);
    try { const d = await api(`/${session.importId}/sheet`, { method: 'POST', json: { sheetIndex: +idx } }); setAnalysis(d.analysis); const m = {}; d.analysis.columns.forEach(c => { if (c.field) m[c.index] = c.field; }); setMapping(m); }
    catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };

  const goReview = async () => {
    if (session.role === 'super_admin' && !options.departmentId) return toast.error('Choose a department first.');
    popupShown.current = false;
    setBusy(true);
    const p = await runPreview(options, mapping, session.importId);
    setBusy(false);
    if (p) { setStep(3); setTab(p.totals.incomplete || p.totals.needsService ? 'needs' : p.totals.duplicates ? 'dups' : 'ready'); setPage(0); }
  };

  useEffect(() => {
    if (step === 3 && preview && !popupShown.current && (preview.colMissing.length || preview.totals.incomplete)) { popupShown.current = true; const t = setTimeout(() => setShowMissing(true), 350); return () => clearTimeout(t); }
  }, [step, preview]);

  const refresh = (next) => {
    setOptions(next);
    setChecking(true);
    previewRequest.current++;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => runPreview(next, mapping, session.importId), 350);
  };
  const setOverride = (row, field, value) => refresh({ ...options, overrides: { ...options.overrides, [row]: { ...(options.overrides[row] || {}), [field]: value } } });
  const setDup = (row, d) => refresh({ ...options, dupDecisions: { ...options.dupDecisions, [row]: d } });
  const bulkDup = (d) => { const next = { ...options, defaultDupAction: d, dupDecisions: {} }; refresh(next); };
  const skipRow = (row) => refresh({ ...options, skipRows: [...options.skipRows, row] });

  const applyDefaults = (vals, cat) => {
    const defaults = { ...options.defaults };
    Object.entries(vals).forEach(([k, v]) => { if (v) defaults[k] = v; });
    setShowMissing(false);
    refresh({ ...options, defaults, categoryId: cat || options.categoryId });
  };

  // The import runs in the background task tray: the wizard closes straight away and the tray row tracks it,
  // ending in a summary (and the held-back rows to download) or a Retry if the request fails.
  const commit = async () => {
    if (!preview?.totals.willImport || busy || checking || (remiDocument && !preview.approval)) return;
    const importId = session.importId, payload = { mapping, options }, count = preview.totals.willImport;
    if (remiDocument) {
      setBusy(true);
      onDocumentUpdate('saving');
      try {
        const receipt = await api(`/${importId}/commit`, { method: 'POST', json: { ...payload, approval: preview.approval } });
        onDocumentUpdate('saved', receipt);
        onClose('finished');
      } catch (e) {
        onDocumentUpdate('unconfirmed', e.message);
        toast.error(e.message);
        if (e.status === 409) {
          setPreview(null);
          setStep(2);
        }
      } finally {
        setBusy(false);
      }
      return;
    }
    runTask({
      kind: 'import',
      title: `Import ${file?.name || 'renewals'}`,
      meta: `${count.toLocaleString()} row${count === 1 ? '' : 's'}`,
      estimate: Math.max(2, count / 150),
      cancellable: false,   // once sent, the server finishes the import whatever the browser does
      run: async () => {
        const r = await api(`/${importId}/commit`, { method: 'POST', json: payload });
        onDone?.();
        const parts = [`Added ${r.imported}`];
        if (r.updated) parts.push(`updated ${r.updated}`);
        if (r.heldBack) parts.push(`${r.heldBack} held back`);
        return {
          summary: parts.join(' · '),
          action: r.heldBack ? { label: 'Held back', doneLabel: 'Downloaded', onClick: () => downloadHeld(r) } : undefined,
        };
      },
    });
    onClose();
  };

  const undo = async (id) => {
    try { const r = await api(`/history/${id}/undo`, { method: 'POST' }); toast.success(`Removed ${r.removed} record(s)${r.keptBecauseEdited ? `; ${r.keptBecauseEdited} kept because they were edited` : ''}.`); onDone?.(); setHistory(await api('/history')); if (result?.batchId === id) setResult({ ...result, undone: true }); }
    catch (e) { toast.error(e.message); }
  };

  const downloadHeld = (from = result) => {
    const rows = [['Row', 'Client', 'Why it was held back'], ...(from?.heldBackRows || []).map(r => [r.row, r.client || '', r.reasons.join('; ')])];
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'rows_needing_attention.csv'; a.click();
  };

  const list = useMemo(() => {
    if (!preview) return [];
    const r = preview.rows;
    if (tab === 'needs') return r.filter(x => x.status === 'incomplete' || x.status === 'needs_service');
    if (tab === 'dups') return r.filter(x => x.dup);
    if (tab === 'warn') return r.filter(x => x.status === 'ready' && x.notes.length);
    return preview.sample;
  }, [preview, tab]);
  const pageSize = 12;
  const pageRows = list.slice(page * pageSize, page * pageSize + pageSize);

  const FieldEditor = ({ row, field }) => {
    const cur = options.overrides[row.row]?.[field] ?? '';
    const common = { className: `${inputCls} w-full`, defaultValue: cur, onBlur: (e) => { if (e.target.value !== cur) setOverride(row.row, field, e.target.value); } };
    if (field === '__service_unresolved') {
      const key = flat(row.rawService);
      return (
        <AppSelect className={`${inputCls} w-full`} value={options.serviceMap[key] || ''} onChange={e => refresh({ ...options, serviceMap: { ...options.serviceMap, [key]: e.target.value === '__new__' ? '__new__' : +e.target.value } })}>
          <option value="">“{row.rawService}” → choose…</option>
          <option value="__new__">➕ Create new service “{row.rawService}”</option>
          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </AppSelect>
      );
    }
    if (field === 'renewal_date') return <GlassDatePicker className="w-full" outputFormat="YYYY-MM-DD" value={cur} onChange={(e, val) => setOverride(row.row, field, val !== undefined ? val : e.target.value)} />;
    if (field === 'service') return (<AppSelect className={`${inputCls} w-full`} value={cur} onChange={e => setOverride(row.row, 'service', e.target.value)}><option value="">Choose service…</option>{categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}</AppSelect>);
    return <input placeholder={labels[field] || field} {...common} />;
  };

  const closeIfAllowed = () => { if ((step === 4 || remiDocument) && busy) return; onClose(); };
  const t = preview?.totals;

  if (isMinimized) {
    return createPortal(
      <motion.div
        initial={{ y: 40, opacity: 0, scale: 0.95 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 40, opacity: 0, scale: 0.95 }}
        className={`smart-import-type fixed bottom-6 right-6 ${remiDocument ? 'z-[10000]' : 'z-[120]'} max-w-sm rounded-2xl border-2 border-brand-500/70 bg-white/95 dark:bg-zinc-900/95 shadow-2xl backdrop-blur-xl p-3 flex items-center gap-3.5 group cursor-pointer hover:shadow-brand-500/25 hover:scale-[1.02] transition-all`}
        onClick={() => setMinimized(false)}
      >
        <div className="relative w-10 h-10 rounded-xl bg-[var(--accent-primary)] text-white flex items-center justify-center shrink-0 shadow-md shadow-brand-500/30">
          {step === 1 && !scanDone ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <Wand2 className="w-5 h-5" />
          )}
          <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-white dark:border-zinc-900 animate-ping" />
          <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-white dark:border-zinc-900" />
        </div>

        <div className="min-w-0 pr-1 text-left flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-slate-900 dark:text-white truncate max-w-[140px]">
              {file?.name || 'Smart Import'}
            </span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full font-bold bg-brand-100 dark:bg-brand-900/40 text-brand-700 dark:text-brand-300">
              Step {step + 1}/5
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {step === 1
              ? (scanDone ? '✅ Scan complete • Click to open' : '⚡ AI Scanning in background...')
              : step === 2
              ? 'Column matching ready'
              : step === 3
              ? (preview ? `${preview.totals.willImport || 0} renewals ready` : 'Reviewing data...')
              : step === 4
              ? (result ? '✅ Import complete' : 'Adding to database...')
              : 'Import active'}
          </p>
        </div>

        <div className="flex items-center gap-1 border-l border-slate-200 dark:border-white/10 pl-2">
          <button
            onClick={(e) => { e.stopPropagation(); setMinimized(false); }}
            className="p-1.5 rounded-lg hover:bg-brand-50 dark:hover:bg-brand-500/20 text-brand-600 dark:text-brand-400"
            title="Maximize Smart Import"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); closeIfAllowed(); }}
            className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/20 text-slate-400 hover:text-rose-500"
            title="Close import"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </motion.div>,
      document.body
    );
  }

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Smart Import" className={`smart-import-type fixed inset-0 ${remiDocument ? 'z-[10000]' : 'z-[100]'} flex items-center justify-center p-2.5 sm:p-5 bg-black/60 dark:bg-[#080611]/80 backdrop-blur-md`}>
      <div className={`modal-glass w-full max-w-[1180px] rounded-2xl overflow-hidden flex flex-col ${step === 1 ? 'h-auto max-h-[94vh]' : 'h-[92vh] max-h-[860px]'}`}>
        <div className="modal-header-glass px-4 sm:px-6 py-3.5 flex items-center gap-3.5 flex-shrink-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-primary)] text-white flex items-center justify-center shadow-lg shadow-brand-500/20"><Wand2 className="w-5 h-5" /></div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-extrabold tracking-[-0.01em] text-slate-900 dark:text-white leading-tight">Smart Import</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">Upload any renewal file — RMT finds the columns, fills the gaps and catches duplicates.</p>
          </div>
          <ol className="hidden lg:flex items-center gap-1.5 ml-auto mr-3 text-[11px]" aria-label="Import progress">
            {STEPS.map((s, i) => (<li key={s} aria-current={i === step ? 'step' : undefined} className={`flex items-center gap-1.5 whitespace-nowrap ${i === step ? 'text-brand-600 dark:text-brand-300 font-bold' : i < step ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-400'}`}>{i < step ? <CheckCircle2 className="w-4 h-4" /> : <span className={`w-[18px] h-[18px] rounded-full border text-[9px] font-bold flex items-center justify-center ${i === step ? 'border-brand-500 bg-brand-500/10' : 'border-current/60'}`}>{i + 1}</span>}{s}{i < STEPS.length - 1 && <ChevronRight className="w-3 h-3 opacity-35 mx-0.5" />}</li>))}
          </ol>
          <div className="flex items-center gap-1 ml-auto md:ml-0">
            <button
              onClick={() => setMinimized(true)}
              title="Minimize Smart Import (runs in background)"
              aria-label="Minimize Smart Import"
              className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              onClick={closeIfAllowed}
              title="Close"
              aria-label="Close Smart Import"
              className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 flex flex-col">
          {/* 0 — upload */}
          {step === 0 && (
            <div className="space-y-5 max-w-3xl mx-auto my-auto w-full">
              <div onDragOver={e => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={e => { e.preventDefault(); setDragOver(false); startFile(e.dataTransfer.files[0]); }}
                onClick={() => inputRef.current?.click()}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
                role="button"
                tabIndex={0}
                className={`cursor-pointer rounded-2xl border-2 border-dashed p-12 text-center transition-[border-color,background-color,box-shadow,transform] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${dragOver ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10 scale-[1.01] shadow-lg' : 'border-slate-300 dark:border-white/15 hover:border-brand-400 hover:bg-brand-50/40 dark:hover:bg-white/5'}`}>
                <motion.div animate={{ y: [0, -6, 0] }} transition={{ repeat: Infinity, duration: 2.2 }} className="w-16 h-16 mx-auto rounded-2xl bg-[var(--accent-primary)] text-white shadow-lg shadow-brand-500/20 flex items-center justify-center mb-4"><UploadCloud className="w-8 h-8" /></motion.div>
                <p className="text-sm font-bold text-slate-800 dark:text-white">Drop your renewal file here, or click to browse</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">Excel (.xlsx) · CSV · TSV · JSON · Word (.docx) · PDF (text) · HTML table · up to 30 MB / 50,000 rows</p>
                <p className="text-[11px] text-slate-400 mt-3">Columns can be in any order and have any names — RMT works them out.</p>
                <input ref={inputRef} type="file" className="hidden" accept=".xlsx,.xlsm,.csv,.tsv,.txt,.json,.docx,.pdf,.html,.htm,.xls" onChange={e => { startFile(e.target.files[0]); e.target.value = ''; }} />
              </div>
              <div className="grid sm:grid-cols-3 gap-3 text-xs">
                {[[Sparkles, 'Understands your columns', 'Reads headings and the data itself, so “Mail ID”, “Expires On” or “Cust.” all land in the right place.'], [ListChecks, 'Tells you what is missing', 'Shows missing details in a popup and lets you fill them for all rows at once.'], [Copy, 'Catches duplicates', 'Compares against RMT and inside the file — even with spelling or date differences.']].map(([Icon, h, p]) => (
                  <div key={h} className="rounded-xl border border-slate-200 dark:border-white/10 p-3.5 bg-white/50 dark:bg-white/5 transition-colors hover:border-brand-300 dark:hover:border-brand-500/40">
                    <div className="w-7 h-7 rounded-lg bg-[var(--accent-primary)] text-white flex items-center justify-center mb-2 shadow-sm shadow-brand-500/20"><Icon className="w-3.5 h-3.5" /></div>
                    <p className="font-bold text-slate-800 dark:text-slate-100">{h}</p><p className="text-slate-500 dark:text-slate-400 mt-0.5">{p}</p>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between text-xs">
                <button onClick={async () => { const t2 = (await getValidToken?.()) || token; const r = await fetch('/api/import/template.csv', { headers: { Authorization: `Bearer ${t2}` } }); const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'RMT_Import_Template.csv'; a.click(); }} className="text-brand-600 dark:text-brand-300 font-semibold hover:underline flex items-center gap-1"><Download className="w-3.5 h-3.5" /> Download a sample template</button>
              </div>
              {history.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden">
                  <div className="px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 bg-black/[0.03] dark:bg-white/5"><History className="w-3.5 h-3.5" /> Recent imports</div>
                  {history.slice(0, 5).map(h => (
                    <div key={h.id} className="px-3 py-2 text-xs flex items-center gap-3 border-t border-slate-100 dark:border-white/5">
                      <FileSpreadsheet className="w-4 h-4 text-slate-400 flex-shrink-0" />
                      <div className="min-w-0 flex-1"><p className="font-semibold truncate text-slate-800 dark:text-slate-100">{h.file_name}</p><p className="text-slate-500">{new Date(h.created_at).toLocaleString('en-IN')} · {h.imported} added{h.updated ? `, ${h.updated} updated` : ''}{h.skipped ? `, ${h.skipped} skipped` : ''}{h.held_back ? `, ${h.held_back} held back` : ''}</p></div>
                      {h.undone_at ? <span className="text-slate-400">Undone</span> : isAdmin && h.still_present > 0 && Date.now() - new Date(h.created_at) < 72 * 3600e3 && <button onClick={() => undo(h.id)} className="text-rose-600 hover:underline font-semibold flex items-center gap-1"><Undo2 className="w-3 h-3" /> Undo</button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 1 — scan */}
          {step === 1 && <ScanAnimation fileName={file?.name} analysis={analysis} fieldLabels={labels} done={scanDone} />}

          {/* 2 — match columns */}
          {step === 2 && analysis && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-3 items-end">
                {session.sheets.length > 1 && (<label className="text-xs"><span className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">Sheet / table</span><AppSelect className={inputCls} value={analysis.sheetIndex} onChange={e => changeSheet(e.target.value)}>{session.sheets.map(s => <option key={s.index} value={s.index}>{s.name} ({s.rows} rows)</option>)}</AppSelect></label>)}
                {session.role === 'super_admin' && (<label className="text-xs"><span className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">Import into department</span><AppSelect className={inputCls} value={options.departmentId || ''} onChange={e => setOptions(o => ({ ...o, departmentId: e.target.value }))}><option value="">Choose…</option>{session.departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</AppSelect></label>)}
                <label className="text-xs"><span className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">Date order (e.g. 03/04/2026)</span><AppSelect className={inputCls} value={options.dayFirst === null ? 'auto' : String(options.dayFirst)} onChange={e => setOptions(o => ({ ...o, dayFirst: e.target.value === 'auto' ? null : e.target.value === 'true' }))}><option value="auto">Detect automatically</option><option value="true">Day / Month / Year</option><option value="false">Month / Day / Year</option></AppSelect></label>
                <label className="text-xs flex items-start gap-2 max-w-sm cursor-pointer"><input type="checkbox" className="mt-0.5" checked={options.smartFill} onChange={e => setOptions(o => ({ ...o, smartFill: e.target.checked }))} /><span><b className="text-slate-700 dark:text-slate-200">Fill blank email / phone / owner</b> from the same client's other records. Off by default; duplicates are never filled.</span></label>
                {analysis.bestEffort && <p className="text-[11px] text-amber-600 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> PDF text is read on a best-effort basis — please check the columns.</p>}
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-black/[0.04] dark:bg-white/5 text-left text-slate-500"><tr><th className="px-3 py-2">Column in your file</th><th className="px-3 py-2">Example data</th><th className="px-3 py-2 w-60">Goes into RMT field</th><th className="px-3 py-2 w-16">Match</th></tr></thead>
                  <tbody>
                    {analysis.columns.map(c => {
                      const f = mapping[c.index] || '';
                      return (
                        <tr key={c.index} className="border-t border-slate-100 dark:border-white/5">
                          <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-100">{c.header}</td>
                          <td className="px-3 py-2 text-slate-500 dark:text-slate-400 max-w-[260px] truncate">{c.sample.slice(0, 3).join(' · ')}</td>
                          <td className="px-3 py-2">
                            <AppSelect className={`${inputCls} w-full ${f ? '' : 'text-slate-400'}`} value={f} onChange={e => { const v = e.target.value; setMapping(m => { const n = { ...m }; Object.keys(n).forEach(k => { if (v && n[k] === v) delete n[k]; }); if (v) n[c.index] = v; else delete n[c.index]; return n; }); }}>
                              <option value="">— ignore this column —</option>
                              {session.fields.map(fl => <option key={fl.key} value={fl.key}>{fl.label}</option>)}
                            </AppSelect>
                          </td>
                          <td className="px-3 py-2">
                            {f && c.field === f ? (
                              <div className="flex items-center gap-1.5">
                                <span className={`font-bold ${c.confidence >= 85 ? 'text-emerald-600' : c.confidence >= 60 ? 'text-amber-600' : 'text-slate-400'}`}>{c.confidence}%</span>
                                {c.by === 'learned' && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 font-bold border border-purple-200 dark:border-purple-800" title="Learned from your previous import confirmations">
                                    🧠 Learned
                                  </span>
                                )}
                              </div>
                            ) : f ? <span className="text-slate-400">manual</span> : ''}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500">Matches are remembered: the next file with the same headings is mapped instantly.</p>
            </div>
          )}

          {/* 3 — review */}
          {step === 3 && preview && (
            <div className="space-y-4">
              {preview.needsDateOrder && (
                <div role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:bg-amber-400/15 dark:text-amber-200">
                  Some renewal dates could be read in two ways. Go back and select the date order before importing.
                </div>
              )}
              <div className="flex flex-wrap items-center gap-4">
                <QualityRing score={preview.quality} />
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1 min-w-[280px]">
                  <Tile label="Ready to import" value={t.ready} tone="green" onClick={() => { setTab('ready'); setPage(0); }} active={tab === 'ready'} />
                  <Tile label="Need details" value={t.incomplete + t.needsService} tone={t.incomplete + t.needsService ? 'rose' : 'slate'} onClick={() => { setTab('needs'); setPage(0); }} active={tab === 'needs'} />
                  <Tile label="Possible duplicates" value={t.duplicates} tone={t.duplicates ? 'amber' : 'slate'} onClick={() => { setTab('dups'); setPage(0); }} active={tab === 'dups'} />
                  <Tile label="Warnings / auto-fixes" value={preview.rows.filter(r => r.status === 'ready' && r.notes.length).length} tone="violet" onClick={() => { setTab('warn'); setPage(0); }} active={tab === 'warn'} />
                </div>
                {checking && <Loader2 className="w-4 h-4 animate-spin text-brand-500" />}
              </div>

              <div className="rounded-2xl border-2 border-brand-200/80 dark:border-brand-500/30 bg-gradient-to-br from-brand-500/10 via-brand-500/5 to-transparent dark:from-brand-950/40 dark:to-zinc-900/60 p-4 shadow-sm space-y-2">
                <p className="text-xs font-black text-brand-800 dark:text-brand-300 flex items-center gap-2">
                  <span className="p-1 rounded-md bg-[var(--accent-primary)] text-white inline-flex shrink-0">
                    <Sparkles className="w-3.5 h-3.5" />
                  </span>
                  What the AI Intelligence Layer Found
                </p>
                <ul className="space-y-1.5">
                  {preview.insights.length ? (
                    preview.insights.map((i, k) => (
                      <motion.li
                        key={k}
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: k * 0.08 }}
                        className="text-xs flex items-start gap-2 text-slate-700 dark:text-slate-200 font-medium"
                      >
                        {i.level === 'warn' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                        ) : i.level === 'good' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
                        ) : (
                          <ShieldCheck className="w-4 h-4 text-brand-500 mt-0.5 shrink-0" />
                        )}
                        <span>{i.text}</span>
                      </motion.li>
                    ))
                  ) : (
                    <li className="text-xs text-slate-500">Nothing unusual — your data looks completely clean.</li>
                  )}
                </ul>
              </div>

              {tab === 'dups' && t.duplicates > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs"><span className="font-semibold text-slate-600 dark:text-slate-300">For all duplicates:</span>
                  {[['skip', 'Skip them'], ['update', 'Update existing'], ['create', 'Keep both']].map(([k, l]) => (<button key={k} onClick={() => bulkDup(k)} className={`px-2.5 py-1 rounded-full border ${options.defaultDupAction === k ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:border-brand-400'}`}>{l}</button>))}</div>
              )}

              <div className="space-y-2">
                {pageRows.length === 0 && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.3 }}
                    className="py-10 px-4 text-center rounded-2xl border-2 border-dashed border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/[0.02] flex flex-col items-center justify-center space-y-2 my-2"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-xs">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      {tab === 'needs'
                        ? 'All Records Complete'
                        : tab === 'dups'
                        ? 'Zero Duplicate Records Found'
                        : tab === 'warn'
                        ? 'No Warnings or Auto-Fix Flags'
                        : 'No Records In This Category'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                      {tab === 'needs'
                        ? 'Every single row has full client name, service, and valid dates ready for intake.'
                        : tab === 'dups'
                        ? 'All incoming accounts are fresh and unique with no conflicts.'
                        : tab === 'warn'
                        ? 'No data format corrections were needed for this file.'
                        : 'Switch tabs above to view other records or proceed to import.'}
                    </p>
                  </motion.div>
                )}
                <AnimatePresence initial={false}>
                  {pageRows.map(r => (
                    <motion.div key={r.row} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/5 p-3 text-xs">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-500 font-mono text-[10px]">Row {r.row}</span>
                        <b className="text-slate-800 dark:text-slate-100">{r.rec.client_name || <i className="text-rose-500">no client name</i>}</b>
                        <span className="text-slate-500">{r.rec.service || r.rawService}</span>
                        {r.rec.renewal_date && <span className="text-slate-500">{r.rec.renewal_date}</span>}
                        {r.rec.value ? <span className="text-slate-500">₹{fmtINR(r.rec.value)}</span> : null}
                        {tab === 'needs' && <button onClick={() => skipRow(r.row)} className="ml-auto text-slate-400 hover:text-rose-500">Skip row</button>}
                      </div>
                      {tab === 'needs' && (
                        <div className="mt-2 grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {r.missing.map(m => (<motion.div key={m} initial={{ x: -6, opacity: 0 }} animate={{ x: 0, opacity: 1 }}><span className="block text-[10px] font-semibold text-rose-600 mb-0.5">{m === '__service_unresolved' ? 'Service not recognised' : `Missing: ${labels[m] || m}`}</span><FieldEditor row={r} field={m} /></motion.div>))}
                          {r.issues.map((i, k) => (<div key={k}><span className="block text-[10px] font-semibold text-amber-600 mb-0.5">{i.text}</span><FieldEditor row={r} field={i.field} /></div>))}
                        </div>
                      )}
                      {r.dup && (tab === 'dups' || tab === 'needs') && (
                        <div className="mt-2 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 p-2">
                          <p className="text-amber-800 dark:text-amber-300 font-semibold flex items-center gap-1"><Copy className="w-3.5 h-3.5" /> {r.dup.level === 'exact' ? 'Exact' : r.dup.level === 'likely' ? 'Likely' : 'Possible'} duplicate · {Math.round(r.dup.confidence * 100)}% — {r.dup.reason}</p>
                          <p className="text-slate-600 dark:text-slate-300 mt-0.5">Matches: {r.dup.matchLabel}</p>
                          {r.dup.differences.length > 0 && <p className="text-slate-500 mt-0.5">Differences: {r.dup.differences.map(d => `${d.label}: ${d.current || 'blank'} → ${d.incoming}`).join(' · ')}</p>}
                          <div className="flex gap-3 mt-1.5">
                            {[['skip', 'Skip'], ...(r.dup.canUpdate ? [['update', 'Update existing']] : []), ['create', 'Keep both']].map(([k, l]) => (<label key={k} className="flex items-center gap-1 cursor-pointer"><input type="radio" name={`d${r.row}`} checked={(options.dupDecisions[r.row] || options.defaultDupAction) === k} onChange={() => setDup(r.row, k)} />{l}</label>))}
                          </div>
                        </div>
                      )}
                      {tab === 'warn' && <ul className="mt-1.5 space-y-0.5">{r.notes.map((n, k) => <li key={k} className={n.type === 'fixed' ? 'text-emerald-600' : 'text-amber-600'}>{n.type === 'fixed' ? '✓ ' : '⚠ '}{n.text}</li>)}</ul>}
                      {tab === 'ready' && r.filled.length > 0 && <p className="mt-1 text-emerald-600">Auto-filled: {r.filled.map(f => `${labels[f.field] || f.field} (${f.how})`).join(', ')}</p>}
                    </motion.div>
                  ))}
                </AnimatePresence>
                {list.length > pageSize && (
                  <div className="flex items-center justify-center gap-3 text-xs pt-1">
                    <button disabled={page === 0} onClick={() => setPage(p => p - 1)} className="btn-secondary py-1 px-2.5 disabled:opacity-40">Previous</button>
                    <span className="text-slate-500">{page + 1} / {Math.ceil(list.length / pageSize)}</span>
                    <button disabled={(page + 1) * pageSize >= list.length} onClick={() => setPage(p => p + 1)} className="btn-secondary py-1 px-2.5 disabled:opacity-40">Next</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4 — importing / done */}
          {step === 4 && !result && (
            <div className="py-16 text-center space-y-4">
              <div className="flex justify-center gap-1.5">{[0, 1, 2, 3, 4].map(i => (<motion.span key={i} className="w-3 h-8 rounded-full bg-brand-500" animate={{ scaleY: [0.4, 1.3, 0.4] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.12 }} />))}</div>
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Adding renewals to RMT…</p>
            </div>
          )}
          {step === 4 && result && (
            <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="max-w-2xl mx-auto space-y-4 text-center">
              <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', delay: 0.1 }} className="w-16 h-16 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 flex items-center justify-center"><CheckCircle2 className="w-9 h-9" /></motion.div>
              <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">{result.undone ? 'Import undone' : `${result.imported} renewal${result.imported === 1 ? '' : 's'} added`}</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-left">
                <Tile label="Added" value={result.imported} tone="green" /><Tile label="Updated" value={result.updated} tone="violet" /><Tile label="Duplicates skipped" value={result.skippedDuplicates} tone="amber" /><Tile label="Held back" value={result.heldBack} tone={result.heldBack ? 'rose' : 'slate'} />
              </div>
              {result.servicesCreated > 0 && <p className="text-xs text-slate-500">{result.servicesCreated} new service{result.servicesCreated === 1 ? '' : 's'} created.</p>}
              {result.heldBack > 0 && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-500/25 bg-rose-50/60 dark:bg-rose-500/10 p-3 text-left text-xs">
                  <p className="font-bold text-rose-700 dark:text-rose-300 mb-1">{result.heldBack} row{result.heldBack === 1 ? ' was' : 's were'} not imported because details are still missing</p>
                  <ul className="max-h-28 overflow-y-auto space-y-0.5 text-slate-600 dark:text-slate-300">{result.heldBackRows.slice(0, 20).map(r => <li key={r.row}>Row {r.row} · <b>{r.client || 'no name'}</b> — {r.reasons.join('; ')}</li>)}</ul>
                  <button onClick={() => downloadHeld()} className="mt-2 text-brand-600 dark:text-brand-300 font-semibold flex items-center gap-1 hover:underline"><Download className="w-3.5 h-3.5" /> Download this list</button>
                </div>
              )}
              <div className="flex justify-center gap-2 pt-1">
                {isAdmin && !result.undone && result.imported > 0 && <button onClick={() => undo(result.batchId)} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1"><Undo2 className="w-3.5 h-3.5" /> Undo this import</button>}
                <button onClick={onClose} className="btn-primary text-xs py-1.5 px-4">View renewals</button>
              </div>
            </motion.div>
          )}
        </div>

        {/* footer */}
        {step >= 1 && step <= 3 && (
          <div className="px-4 sm:px-6 py-3.5 border-t border-black/5 dark:border-white/10 flex items-center gap-2 flex-shrink-0 bg-black/[0.025] dark:bg-white/[0.035]">
            {step > 1 && <button disabled={busy || checking} onClick={() => setStep(step - 1)} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1"><ArrowLeft className="w-3.5 h-3.5" /> Back</button>}
            {step === 3 && preview && (preview.colMissing.length > 0 || t.incomplete > 0) && <button onClick={() => setShowMissing(true)} className="text-xs text-amber-600 font-semibold flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Missing details</button>}
            <div className="ml-auto flex items-center gap-3">
              {step === 3 && preview && <span className="text-xs text-slate-500">{t.willImport} {remiDocument ? 'ready to add or update' : 'will be added'} · ₹{fmtINR(preview.value.total)} total value</span>}
              {step === 1 && (
                <button
                  disabled={!scanDone}
                  onClick={() => setStep(2)}
                  className={`btn-primary text-xs py-2.5 px-5 font-bold transition-[background-color,border-color,box-shadow,opacity,transform] flex items-center gap-2 ${
                    scanDone
                      ? 'shadow-lg shadow-brand-500/25 ring-1 ring-brand-400/60'
                      : 'disabled:opacity-50'
                  }`}
                >
                  <span>Review matches</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
              {step === 2 && <button disabled={busy} onClick={goReview} className="btn-primary text-xs py-1.5 px-4 flex items-center gap-1.5 disabled:opacity-60">{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Check my data</button>}
              {step === 3 && preview && <button disabled={busy || checking || t.willImport === 0 || (remiDocument && !preview.approval)} onClick={commit} className="btn-primary text-xs py-1.5 px-4 disabled:opacity-50">{busy && remiDocument ? 'Saving…' : `Import ${t.willImport} renewal${t.willImport === 1 ? '' : 's'}`}</button>}
            </div>
          </div>
        )}
      </div>
      {showMissing && preview && <MissingDetailsPopup preview={preview} categories={categories} defaults={options.defaults} categoryId={options.categoryId} onApply={applyDefaults} onFixRows={() => { setShowMissing(false); setTab('needs'); setPage(0); }} onClose={() => setShowMissing(false)} />}
    </div>,
    document.body
  );
}
