import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, FileWarning, Lightbulb, X } from 'lucide-react';
import GlassDatePicker from '../GlassDatePicker';
import AppSelect from '../AppSelect';

const inputCls = 'w-full text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-brand-400';

// Animated popup listing what the file is missing, with a one-click way to supply a value for every row.
export default function MissingDetailsPopup({ preview, categories, defaults, categoryId, onApply, onFixRows, onClose }) {
  const [vals, setVals] = useState({ ...defaults });
  const [cat, setCat] = useState(categoryId || '');
  const colMissing = preview.colMissing || [];
  const blanks = Object.entries(preview.fieldSummary || {}).filter(([, v]) => v.count > 0 && !v.columnMissing);
  const services = Object.entries(preview.unresolvedServices || {});
  const rows = preview.rows.filter(r => r.status === 'incomplete');
  const set = (k, v) => setVals(p => ({ ...p, [k]: v }));

  const control = (m) => {
    if (m.field === 'service') return (
      <AppSelect className="w-full" value={cat} onChange={e => setCat(e.target.value)}>
        <option value="">Choose a service for every row…</option>
        {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </AppSelect>
    );
    if (m.field === 'renewal_date') return <GlassDatePicker className="w-full" outputFormat="YYYY-MM-DD" value={vals.renewal_date || ''} onChange={(e, val) => set('renewal_date', val !== undefined ? val : e.target.value)} />;
    return <input className={inputCls} placeholder={m.field === 'client_email' ? 'e.g. accounts@company.com (used for every row)' : 'Value for every row'} value={vals[m.field] || ''} onChange={e => set(m.field, e.target.value)} />;
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 dark:bg-[#080611]/80 backdrop-blur-md">
      <motion.div initial={{ opacity: 0, scale: 0.94, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} className="modal-glass w-full max-w-2xl rounded-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="modal-header-glass px-5 py-4 flex items-start gap-3">
          <motion.div animate={{ rotate: [0, -8, 8, -6, 6, 0] }} transition={{ duration: 0.8, delay: 0.3 }} className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-500/15 text-amber-600 flex items-center justify-center flex-shrink-0">
            <FileWarning className="w-5 h-5" />
          </motion.div>
          <div className="flex-1">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Some details are missing from your file</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Everything else is ready. Complete these, or continue — incomplete rows are held back and can be downloaded.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-slate-400"><X className="w-4 h-4" /></button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {colMissing.map((m, i) => (
            <motion.div key={m.field} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.12 }} className="rounded-xl border border-amber-300/70 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-3">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300 mb-2">
                <AlertTriangle className="w-3.5 h-3.5" /> No “{m.label}” column found
                <motion.span animate={{ opacity: [1, 0.3, 1] }} transition={{ repeat: Infinity, duration: 1.4 }} className="ml-auto text-[10px] uppercase tracking-wide">required</motion.span>
              </div>
              {control(m)}
            </motion.div>
          ))}

          {services.length > 0 && (
            <motion.div initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 }} className="rounded-xl border border-slate-200 dark:border-white/10 p-3 text-xs">
              <p className="font-bold text-slate-700 dark:text-slate-200 mb-1">{services.length} service name{services.length === 1 ? '' : 's'} not in your list</p>
              <p className="text-slate-500 dark:text-slate-400">{services.slice(0, 6).map(([s, n]) => `${s} (${n})`).join(', ')}{services.length > 6 ? '…' : ''} — you can map or create them on the next screen.</p>
            </motion.div>
          )}

          {blanks.length > 0 && (
            <div className="space-y-2">
              {blanks.map(([f, v], i) => {
                const sample = preview.rows.filter(r => r.missing.includes(f)).slice(0, 4).map(r => r.rec.client_name || `Row ${r.row}`);
                return (
                  <motion.div key={f} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.35 + i * 0.1 }} className="flex items-start gap-2 text-xs rounded-xl border border-rose-200 dark:border-rose-500/25 bg-rose-50/60 dark:bg-rose-500/10 p-3">
                    <span className="w-6 h-6 rounded-full bg-rose-500 text-white font-bold text-[11px] flex items-center justify-center flex-shrink-0">{v.count}</span>
                    <div><p className="font-semibold text-rose-800 dark:text-rose-300">{v.count === 1 ? 'row has' : 'rows have'} a blank “{v.label}”</p><p className="text-rose-700/80 dark:text-rose-300/70 mt-0.5 truncate">e.g. {sample.join(', ')}{v.count > 4 ? '…' : ''}</p></div>
                  </motion.div>
                );
              })}
            </div>
          )}

          {rows.length > 0 && colMissing.length === 0 && blanks.length === 0 && (
            <p className="text-xs text-slate-500">{rows.length} row(s) have invalid values — you can correct them on the next screen.</p>
          )}

          {preview.recommendedMissing.length > 0 && (
            <div className="flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <Lightbulb className="w-3.5 h-3.5 mt-0.5 text-brand-500 flex-shrink-0" />
              <span>Not in the file (optional, can be added later): {preview.recommendedMissing.map(m => m.label).join(', ')}.</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-black/5 dark:border-white/10 flex flex-wrap gap-2 justify-end bg-black/[0.02] dark:bg-white/[0.03]">
          <button onClick={onClose} className="btn-secondary text-xs py-1.5 px-3">Continue anyway</button>
          {(blanks.length > 0 || rows.length > 0) && <button onClick={onFixRows} className="btn-secondary text-xs py-1.5 px-3">Fix rows one by one</button>}
          {colMissing.length > 0 && <button onClick={() => onApply(vals, cat)} className="btn-primary text-xs py-1.5 px-3">Apply to all rows & re-check</button>}
        </div>
      </motion.div>
    </div>
  );
}
