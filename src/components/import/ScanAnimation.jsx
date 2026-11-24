import React, { useEffect, useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Loader2, ScanLine, Sparkles, FileSpreadsheet, CheckCircle2, ArrowRight, Layers, Database, ShieldCheck, Activity, Zap } from 'lucide-react';

const STAGES = [
  { title: 'Opening the file', desc: 'Validating binary format & sheet structure' },
  { title: 'Finding the header row', desc: 'Auto-detecting column bounds & skipping notes' },
  { title: 'Reading every column', desc: 'Extracting cell types, numbers and formulas' },
  { title: 'Matching columns to RMT fields', desc: 'AI schema mapping against renewal fields' },
  { title: 'Checking dates, emails and amounts', desc: 'Sanitizing dates, GST currency and duplicates' },
];

const shortHeader = (h) => {
  const m = /^\(column (\d+), no heading\)$/.exec(h || '');
  return m ? `Column ${m[1]}` : h;
};

const confColor = (c) => (c >= 85 ? 'bg-emerald-500' : c >= 60 ? 'bg-amber-500' : 'bg-slate-400');
const confBadge = (c) => (c >= 85 ? 'text-emerald-700 bg-emerald-100 dark:bg-emerald-500/20 dark:text-emerald-300' : c >= 60 ? 'text-amber-700 bg-amber-100 dark:bg-amber-500/20 dark:text-amber-300' : 'text-slate-600 bg-slate-100 dark:bg-slate-800 dark:text-slate-300');

// Simulated high-tech data matrix rows while the file is reading
const MOCK_ROWS = [
  ['Acme Technologies', 'Sophos XDR Elite', '24/11/2026', '₹ 1,45,000', 'Active'],
  ['Delta Global Corp', 'Google Workspace Ent.', '15/12/2026', '₹ 85,000', 'Pending'],
  ['Apex Infra Systems', 'Veeam Cloud Backup', '08/01/2027', '₹ 2,20,000', 'Active'],
  ['Nexis Health Ltd', 'Microsoft 365 E5', '19/02/2027', '₹ 94,500', 'Active'],
  ['Zenith Laboratories', 'AWS Infrastructure', '30/03/2027', '₹ 3,10,000', 'Review'],
  ['Starlight Retail', 'Fortinet Security', '14/04/2027', '₹ 1,60,000', 'Active'],
  ['Omega Logistics', 'Cisco Meraki Suite', '28/05/2027', '₹ 2,75,000', 'Pending'],
];

export default function ScanAnimation({ fileName, analysis, fieldLabels, done }) {
  const [stage, setStage] = useState(0);
  const [revealed, setRevealed] = useState(0);

  useEffect(() => {
    if (done) {
      setStage(STAGES.length - 1);
      return;
    }
    const t = setInterval(() => {
      setStage((s) => Math.min(s + 1, STAGES.length - 1));
    }, 130);
    return () => clearInterval(t);
  }, [done]);

  const cols = analysis?.columns || [];
  useEffect(() => {
    if (!analysis) {
      setRevealed(0);
      return;
    }
    setRevealed(0);
    const t = setInterval(() => {
      setRevealed((r) => {
        if (r >= cols.length) {
          clearInterval(t);
          return r;
        }
        return r + 1;
      });
    }, 25);
    return () => clearInterval(t);
  }, [analysis, cols.length]);

  const table = analysis?.preview || null;
  const shown = table ? cols.slice(0, 6) : [];
  const recognised = cols.filter((c) => c.field).length;

  const progressPct = useMemo(() => {
    if (done) return 100;
    return Math.min(95, Math.round(((stage + 1) / STAGES.length) * 100));
  }, [stage, done]);

  return (
    <div className="grid md:grid-cols-[1.38fr_1fr] gap-6 items-start">
      {/* ── LEFT: HOLOGRAPHIC DATA SCANNER VIEWPORT ──────────────────────────── */}
      <div className="relative rounded-2xl border-2 border-slate-200/90 dark:border-white/10 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden p-4 min-h-[360px] flex flex-col justify-between group">
        {/* Subtle Cyber Grid Background */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(168,85,247,0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgba(168,85,247,0.06)_1px,transparent_1px)] bg-[size:18px_18px] pointer-events-none" />

        {/* Ambient Radial Glow */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 bg-brand-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Scanner HUD Header */}
        <div className="relative z-10 flex items-center justify-between pb-3 mb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-brand-500/30 shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate max-w-[210px] sm:max-w-xs">{fileName || 'Workbook.xlsx'}</p>
              <p className="text-[10px] text-slate-400 font-mono flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>AI Parsing Stream • 60 FPS</span>
              </p>
            </div>
          </div>

          {/* Real-time Frequency Waveform */}
          <div className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[10px] font-mono text-brand-300">
            <span className="hidden sm:inline text-slate-400 mr-1">NEURAL</span>
            {[0.4, 0.9, 0.6, 1.0, 0.5, 0.8].map((h, i) => (
              <motion.span
                key={i}
                className="w-1 rounded-full bg-gradient-to-t from-brand-400 to-cyan-300"
                animate={done ? { height: '4px' } : { height: ['4px', `${h * 16}px`, '4px'] }}
                transition={{ duration: 0.8, repeat: Infinity, delay: i * 0.12 }}
              />
            ))}
          </div>
        </div>

        {/* The Matrix Display */}
        <div className="relative z-10 flex-1 overflow-hidden font-mono text-[11px]">
          {/* Phase A: Simulated Spreadsheet with Holographic Decoding */}
          {!table && (
            <div className="space-y-2">
              {/* Fake Column Headers */}
              <div className="grid grid-cols-5 gap-2 pb-2 border-b border-white/10 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                <span>[A] Client</span>
                <span>[B] Service</span>
                <span>[C] Expiry</span>
                <span>[D] Value</span>
                <span className="text-right">[E] State</span>
              </div>

              {/* Data Rows with Ambient Shimmer */}
              {MOCK_ROWS.map((row, i) => (
                <motion.div
                  key={i}
                  className="grid grid-cols-5 gap-2 py-1.5 px-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.04] transition-all items-center"
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.06 }}
                >
                  <span className="truncate text-slate-200 font-sans font-medium">{row[0]}</span>
                  <span className="truncate text-brand-300">{row[1]}</span>
                  <span className="truncate text-slate-400">{row[2]}</span>
                  <span className="truncate text-emerald-400 font-bold">{row[3]}</span>
                  <span className="text-right">
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-white/10 text-cyan-300">
                      {row[4]}
                    </span>
                  </span>
                </motion.div>
              ))}
            </div>
          )}

          {/* Phase B: Real Parsed Table after Server Returns */}
          {table && (
            <div className="space-y-1.5">
              <div
                className="grid gap-2 mb-2 pb-2 border-b border-white/10"
                style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}
              >
                {shown.map((c, i) => (
                  <motion.div
                    key={c.index}
                    initial={{ opacity: 0, y: -8, scale: 0.95 }}
                    animate={{ opacity: i < revealed ? 1 : 0.3, y: 0, scale: 1 }}
                    className={`rounded-lg px-2 py-1 font-sans font-bold truncate text-[10px] border shadow-xs transition-all ${
                      i < revealed && c.field
                        ? 'border-emerald-400/80 bg-emerald-500/15 text-emerald-300 shadow-emerald-500/20'
                        : 'border-white/10 bg-white/5 text-slate-400'
                    }`}
                  >
                    <div className="truncate" title={c.field ? undefined : c.header}>{i < revealed && c.field ? fieldLabels[c.field] || c.field : shortHeader(c.header)}</div>
                    {i < revealed && c.field && (
                      <span className="text-[9px] text-emerald-400 font-mono block">✓ {c.confidence}% match</span>
                    )}
                  </motion.div>
                ))}
              </div>

              {table.slice(1, 7).map((r, ri) => (
                <div
                  key={ri}
                  className="grid gap-2 py-1 px-1.5 rounded border-b border-white/5 items-center hover:bg-white/5 transition-colors"
                  style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}
                >
                  {shown.map((c, ci) => (
                    <div
                      key={ci}
                      className={`truncate text-[11px] transition-colors duration-300 ${
                        ci < revealed && c.field ? 'text-slate-100 font-medium' : 'text-slate-500'
                      }`}
                      title={r[c.index] || undefined}
                    >
                      {r[c.index] || '—'}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── HIGH-ENERGY CYBER LASER BEAM ────────────────────────────────────── */}
        {!done && (
          <motion.div
            className="absolute left-0 right-0 pointer-events-none z-20"
            animate={{ top: ['0%', '88%', '0%'] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          >
            {/* Ambient Sweep Aura Cone */}
            <div className="h-28 -mt-28 bg-gradient-to-t from-fuchsia-500/25 via-brand-500/10 to-transparent pointer-events-none" />

            {/* Razor-sharp Neon Laser Line */}
            <div className="relative h-[2.5px] w-full bg-gradient-to-r from-transparent via-cyan-300 via-fuchsia-400 to-transparent shadow-[0_0_15px_#c026d3,0_0_30px_#a855f7]">
              {/* High-intensity Focal Particle */}
              <motion.span
                className="absolute left-1/2 -top-1 w-2.5 h-2.5 -translate-x-1/2 rounded-full bg-cyan-200 shadow-[0_0_14px_#38bdf8]"
                animate={{ scale: [1, 1.4, 1] }}
                transition={{ duration: 0.6, repeat: Infinity }}
              />
            </div>
          </motion.div>
        )}

        {/* Scan Complete Green Burst Banner */}
        {done && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative z-10 mt-3 pt-2 border-t border-emerald-500/30 flex items-center justify-between text-xs text-emerald-400 font-bold"
          >
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>File completely parsed & schema mapped</span>
            </span>
            <span className="text-[10px] font-mono text-emerald-300 bg-emerald-500/20 px-2 py-0.5 rounded-full border border-emerald-500/30">
              READY
            </span>
          </motion.div>
        )}
      </div>

      {/* ── RIGHT: INTELLIGENT STEP CHECKLIST & TELEMETRY ─────────────────── */}
      <div className="space-y-4">
        {/* Dynamic Progress Bar */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-brand-500 animate-pulse" />
              Smart Intake Pipeline
            </span>
            <span className="font-mono text-brand-600 dark:text-brand-300">{progressPct}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
            <motion.div
              className="h-full bg-gradient-to-r from-brand-500 via-indigo-500 to-emerald-400 rounded-full"
              initial={{ width: '10%' }}
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: 0.4, ease: 'easeOut' }}
            />
          </div>
        </div>

        {/* Step Cards Checklist */}
        <ul className="space-y-2">
          {STAGES.map((s, i) => {
            const isFinished = i < stage || done;
            const isCurrent = i === stage && !done;
            return (
              <motion.li
                key={s.title}
                className={`p-2.5 rounded-xl border transition-all flex items-start gap-3 ${
                  isFinished
                    ? 'border-emerald-500/30 bg-emerald-500/5 dark:bg-emerald-500/10 text-slate-800 dark:text-slate-100'
                    : isCurrent
                    ? 'border-brand-500/40 bg-brand-50/70 dark:bg-brand-500/15 shadow-sm shadow-brand-500/10 text-slate-900 dark:text-white'
                    : 'border-slate-200/60 dark:border-white/5 opacity-50 text-slate-400'
                }`}
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.05 }}
              >
                <div className="mt-0.5 shrink-0">
                  {isFinished ? (
                    <motion.div
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-xs"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </motion.div>
                  ) : isCurrent ? (
                    <div className="w-5 h-5 rounded-full bg-brand-500/20 border border-brand-500 flex items-center justify-center text-brand-600 dark:text-brand-300">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    </div>
                  ) : (
                    <div className="w-5 h-5 rounded-full border border-slate-300 dark:border-zinc-700 flex items-center justify-center text-[10px] font-mono">
                      {i + 1}
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className={`text-xs font-bold leading-tight ${isCurrent ? 'text-brand-700 dark:text-brand-300' : ''}`}>
                    {s.title}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{s.desc}</p>
                </div>
              </motion.li>
            );
          })}
        </ul>

        {/* Discovery Summary Card */}
        <AnimatePresence>
          {analysis && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              className="rounded-2xl border-2 border-emerald-500/40 bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-transparent dark:from-emerald-950/40 dark:to-zinc-900/60 p-3.5 shadow-md space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
                  {analysis.rowCount.toLocaleString('en-IN')} Records Discovered
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                  {recognised} of {cols.length} mapped
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Headers located on row {analysis.headerRow || 1}
                {analysis.remembered ? ' • Layout signature remembered from previous session' : ''}
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Schema Tag Cloud with Spring Stagger */}
        {analysis && recognised > 0 && (
          <div className="space-y-1.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
              Auto-Identified Columns ({cols.filter((c) => c.field).length})
            </span>
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
              {cols
                .filter((c) => c.field)
                .slice(0, revealed)
                .map((c) => (
                  <motion.span
                    key={c.index}
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 25 }}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold rounded-full pl-2 pr-2.5 py-1 bg-white dark:bg-zinc-800/80 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200 shadow-2xs hover:scale-105 transition-transform"
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${confColor(c.confidence)} shadow-xs`} />
                    <span className="text-slate-500 dark:text-slate-400">{c.header}</span>
                    <ArrowRight className="w-2.5 h-2.5 text-slate-400" />
                    <b className="text-brand-600 dark:text-brand-300">{fieldLabels[c.field] || c.field}</b>
                    {c.by === 'learned' && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 font-bold border border-purple-200 dark:border-purple-800">
                        🧠 Learned
                      </span>
                    )}
                  </motion.span>
                ))}
            </div>
          </div>
        )}
        {analysis && recognised === 0 && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 px-0.5">
            No columns matched a known RMT field automatically — you'll map them by hand in the next step.
          </p>
        )}
      </div>
    </div>
  );
}
