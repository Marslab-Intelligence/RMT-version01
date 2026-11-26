import React, { useEffect, useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Loader2, Sparkles, FileSpreadsheet, CheckCircle2, ArrowRight, Cpu } from 'lucide-react';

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

// Simulated data matrix rows while the file is being read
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
    }, 35);
    return () => clearInterval(t);
  }, [analysis, cols.length]);

  const table = analysis?.preview || null;
  const shown = table ? cols.slice(0, 6) : [];
  const recognised = cols.filter((c) => c.field).length;

  const progressPct = useMemo(() => {
    if (done) return 100;
    return Math.min(95, Math.round(((stage + 1) / STAGES.length) * 100));
  }, [stage, done]);

  const avgConfidence = useMemo(() => {
    const matched = cols.filter((c) => c.field && typeof c.confidence === 'number');
    if (!matched.length) return null;
    return Math.round(matched.reduce((sum, c) => sum + c.confidence, 0) / matched.length);
  }, [cols]);

  return (
    <div className="grid lg:grid-cols-[minmax(0,1.42fr)_minmax(330px,0.95fr)] gap-5 xl:gap-6 items-stretch w-full">
      {/* ── LEFT: THEME-ADAPTIVE PRECISION DATA SCANNER VIEWPORT ────────────────── */}
      <div className="relative rounded-2xl border border-slate-200/90 dark:border-white/10 bg-gradient-to-b from-slate-50/95 via-white to-slate-50/90 dark:from-[#0f111a] dark:via-[#0b0d14] dark:to-[#0d0f18] text-slate-900 dark:text-slate-100 shadow-lg dark:shadow-2xl overflow-hidden p-4 sm:p-5 min-h-[390px] lg:min-h-[430px] flex flex-col justify-between">
        {/* Adaptive Precision Grid Background */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(100,116,139,0.07)_1px,transparent_1px),linear-gradient(to_bottom,rgba(100,116,139,0.07)_1px,transparent_1px)] dark:bg-[linear-gradient(to_right,rgba(168,85,247,0.07)_1px,transparent_1px),linear-gradient(to_bottom,rgba(168,85,247,0.07)_1px,transparent_1px)] bg-[size:20px_20px] pointer-events-none" />

        {/* Ambient Radial Glow */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 bg-brand-500/[0.06] dark:bg-brand-500/12 rounded-full blur-3xl pointer-events-none" />

        {/* Corner Precision Reticle Brackets */}
        <div className={`pointer-events-none absolute top-2.5 left-2.5 w-3 h-3 border-t-2 border-l-2 rounded-tl-sm transition-colors duration-500 ${done ? 'border-emerald-500/70' : 'border-brand-500/45 dark:border-brand-400/50'}`} />
        <div className={`pointer-events-none absolute top-2.5 right-2.5 w-3 h-3 border-t-2 border-r-2 rounded-tr-sm transition-colors duration-500 ${done ? 'border-emerald-500/70' : 'border-brand-500/45 dark:border-brand-400/50'}`} />
        <div className={`pointer-events-none absolute bottom-2.5 left-2.5 w-3 h-3 border-b-2 border-l-2 rounded-bl-sm transition-colors duration-500 ${done ? 'border-emerald-500/70' : 'border-brand-500/45 dark:border-brand-400/50'}`} />
        <div className={`pointer-events-none absolute bottom-2.5 right-2.5 w-3 h-3 border-b-2 border-r-2 rounded-br-sm transition-colors duration-500 ${done ? 'border-emerald-500/70' : 'border-brand-500/45 dark:border-brand-400/50'}`} />

        {/* Scanner HUD Header */}
        <div className="relative z-10 flex items-center justify-between pb-3.5 mb-3.5 border-b border-slate-200/80 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative w-8 h-8 rounded-xl bg-gradient-to-br from-brand-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-brand-500/25 shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
              {!done && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-cyan-400 ring-2 ring-white dark:ring-[#0f111a] animate-ping" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-slate-900 dark:text-white truncate max-w-[200px] sm:max-w-sm">
                {fileName || 'Workbook.xlsx'}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1.5 mt-0.5">
                <span className={`w-1.5 h-1.5 rounded-full ${done ? 'bg-emerald-500' : 'bg-emerald-500 animate-pulse'}`} />
                <span>{done ? 'Schema Verified' : 'AI Parsing Stream'}</span>
                <span className="text-slate-300 dark:text-slate-600">•</span>
                <span className="font-mono text-[9.5px] text-slate-500 dark:text-slate-400">
                  {analysis ? `${analysis.rowCount.toLocaleString('en-IN')} rows` : 'Scanning buffer'}
                </span>
                {avgConfidence !== null && (
                  <>
                    <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">•</span>
                    <span className="font-mono text-[9.5px] text-emerald-600 dark:text-emerald-400 hidden sm:inline">
                      {avgConfidence}% avg conf
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Real-time Frequency Waveform */}
          <div className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100/90 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/10 text-[10px] font-mono text-brand-600 dark:text-brand-300">
            <span className="hidden sm:inline text-slate-500 dark:text-slate-400 mr-1 tracking-wider text-[9px] font-bold">
              {done ? 'LOCKED' : 'NEURAL'}
            </span>
            {[0.4, 0.9, 0.6, 1.0, 0.5, 0.8].map((h, i) => (
              <motion.span
                key={i}
                className={`w-1 rounded-full ${
                  done
                    ? 'bg-emerald-500 dark:bg-emerald-400'
                    : 'bg-gradient-to-t from-brand-500 to-cyan-400 dark:from-brand-400 dark:to-cyan-300'
                }`}
                animate={done ? { height: '5px' } : { height: ['4px', `${h * 15}px`, '4px'] }}
                transition={{ duration: 0.75, repeat: Infinity, delay: i * 0.11, ease: 'easeInOut' }}
              />
            ))}
          </div>
        </div>

        {/* The Matrix Display */}
        <div className="relative z-10 flex-1 overflow-hidden font-mono text-xs">
          {/* Phase A: Simulated Spreadsheet with Precision Decoding */}
          {!table && (
            <div className="space-y-2">
              <div className="grid grid-cols-5 gap-2 pb-2 border-b border-slate-200/80 dark:border-white/10 text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <span>[A] Client</span>
                <span>[B] Service</span>
                <span>[C] Expiry</span>
                <span>[D] Value</span>
                <span className="text-right">[E] State</span>
              </div>

              {MOCK_ROWS.map((row, i) => (
                <motion.div
                  key={i}
                  className="grid grid-cols-5 gap-2 py-1.5 px-2 rounded-lg bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/[0.05] items-center"
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.055, ease: 'easeOut' }}
                >
                  <span className="truncate text-slate-800 dark:text-slate-200 font-sans font-medium">{row[0]}</span>
                  <span className="truncate text-brand-600 dark:text-brand-300">{row[1]}</span>
                  <span className="truncate text-slate-500 dark:text-slate-400">{row[2]}</span>
                  <span className="truncate text-emerald-600 dark:text-emerald-400 font-bold">{row[3]}</span>
                  <span className="text-right">
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-cyan-300">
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
                className="grid gap-2 mb-2.5 pb-2.5 border-b border-slate-200/80 dark:border-white/10"
                style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}
              >
                {shown.map((c, i) => {
                  const isMatched = i < revealed && c.field;
                  const isRevealed = i < revealed;
                  return (
                    <motion.div
                      key={c.index}
                      initial={{ opacity: 0, y: -8, scale: 0.94 }}
                      animate={{ opacity: isRevealed ? 1 : 0.35, y: 0, scale: 1 }}
                      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                      className={`relative overflow-hidden rounded-xl px-2.5 py-2 font-sans font-bold text-[11px] border shadow-2xs transition-[color,background-color,border-color,opacity] ${
                        isMatched
                          ? 'border-emerald-500/50 dark:border-emerald-400/60 bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                          : 'border-slate-200/90 dark:border-white/10 bg-slate-100/80 dark:bg-white/[0.04] text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <div className="truncate" title={c.field ? undefined : c.header}>
                        {isMatched ? fieldLabels[c.field] || c.field : shortHeader(c.header)}
                      </div>
                      {isMatched ? (
                        <span className="text-[9px] text-emerald-600 dark:text-emerald-400 font-mono block mt-0.5">
                          ✓ {c.confidence}% match
                        </span>
                      ) : (
                        <span className="text-[9px] text-slate-400 dark:text-slate-500 font-mono block mt-0.5">
                          unmapped
                        </span>
                      )}
                      {isMatched && (
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.min(100, c.confidence || 0)}%` }}
                          transition={{ duration: 0.5, ease: 'easeOut' }}
                          className="absolute bottom-0 left-0 h-[2px] bg-emerald-500/80 dark:bg-emerald-400/80"
                        />
                      )}
                    </motion.div>
                  );
                })}
              </div>

              {table.slice(1, 7).map((r, ri) => (
                <motion.div
                  key={ri}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: ri * 0.04, duration: 0.25 }}
                  className="grid gap-2 py-1.5 px-2 rounded-lg border-b border-slate-100 dark:border-white/[0.05] items-center hover:bg-slate-100/70 dark:hover:bg-white/[0.04] transition-colors"
                  style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}
                >
                  {shown.map((c, ci) => (
                    <div
                      key={ci}
                      className={`truncate text-xs leading-5 transition-colors duration-300 ${
                        ci < revealed && c.field
                          ? 'text-slate-800 dark:text-slate-100 font-medium'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                      title={r[c.index] || undefined}
                    >
                      {r[c.index] || '—'}
                    </div>
                  ))}
                </motion.div>
              ))}
            </div>
          )}
        </div>

        {/* ── PRECISION DUAL-LAYER LASER SCANNER BEAM ─────────────────────────── */}
        {!done && (
          <motion.div
            className="absolute left-0 right-0 pointer-events-none z-20"
            animate={{ top: ['10%', '86%', '10%'] }}
            transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
          >
            {/* Soft Directional Scan Aura */}
            <div className="h-20 -mt-20 bg-gradient-to-t from-brand-500/15 via-indigo-500/5 to-transparent dark:from-fuchsia-500/20 dark:via-brand-500/10 pointer-events-none" />

            {/* Razor-Sharp Laser Beam */}
            <div className="relative h-[2px] w-full bg-gradient-to-r from-transparent via-brand-500 via-cyan-400 to-transparent shadow-[0_0_12px_rgba(99,102,241,0.55)] dark:shadow-[0_0_18px_#c026d3,0_0_32px_#a855f7]">
              {/* Traveling Focal Glint */}
              <motion.span
                className="absolute -top-1 w-2.5 h-2.5 -translate-x-1/2 rounded-full bg-cyan-400 dark:bg-cyan-200 shadow-[0_0_12px_#38bdf8] ring-2 ring-white/70 dark:ring-cyan-300/40"
                animate={{ left: ['12%', '88%', '12%'], scale: [0.9, 1.25, 0.9] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
              />
            </div>

            {/* Subtle Lower Reflection */}
            <div className="h-6 bg-gradient-to-b from-brand-500/10 to-transparent dark:from-cyan-400/10 pointer-events-none" />
          </motion.div>
        )}

        {/* Scan Complete Status Bar */}
        {done && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="relative z-10 mt-4 pt-3 border-t border-emerald-500/25 dark:border-emerald-500/30 flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-400 font-bold"
          >
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>File completely parsed & schema mapped</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 dark:bg-emerald-500/20 px-2.5 py-0.5 rounded-full border border-emerald-500/30">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              READY
            </span>
          </motion.div>
        )}
      </div>

      {/* ── RIGHT: INTELLIGENT STEP CHECKLIST & TELEMETRY ─────────────────── */}
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Dynamic Progress Bar */}
        <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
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
        <ul className="grid sm:grid-cols-2 lg:grid-cols-1 gap-2">
          {STAGES.map((s, i) => {
            const isFinished = i < stage || done;
            const isCurrent = i === stage && !done;
            return (
              <motion.li
                key={s.title}
                className={`p-3 rounded-xl border transition-[color,background-color,border-color,box-shadow,opacity] flex items-start gap-3 min-h-[58px] ${
                  isFinished
                    ? 'border-emerald-500/30 bg-emerald-500/[0.06] dark:bg-emerald-500/10 text-slate-800 dark:text-slate-100'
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
                  <p className={`text-[12px] font-bold leading-tight ${isCurrent ? 'text-brand-700 dark:text-brand-300' : ''}`}>
                    {s.title}
                  </p>
                  <p className="text-[11px] leading-4 text-slate-500 dark:text-slate-400 mt-0.5">{s.desc}</p>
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
              className="rounded-2xl border border-emerald-500/45 bg-emerald-500/[0.07] dark:bg-emerald-500/10 p-4 shadow-sm space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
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
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              Auto-Identified Columns ({cols.filter((c) => c.field).length})
            </span>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
              {cols
                .filter((c) => c.field)
                .slice(0, revealed)
                .map((c) => (
                  <motion.span
                    key={c.index}
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 25 }}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold rounded-full pl-2 pr-2.5 py-1.5 bg-white dark:bg-zinc-800/80 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200 shadow-2xs"
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${confColor(c.confidence)} shadow-xs`} />
                    <span className="text-slate-500 dark:text-slate-400">{c.header}</span>
                    <ArrowRight className="w-2.5 h-2.5 text-slate-400" />
                    <b className="text-brand-600 dark:text-brand-300">{fieldLabels[c.field] || c.field}</b>
                    {c.by === 'learned' && (
                      <span className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 font-bold border border-purple-200 dark:border-purple-800">
                        <Cpu className="w-2.5 h-2.5" />
                        Learned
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
