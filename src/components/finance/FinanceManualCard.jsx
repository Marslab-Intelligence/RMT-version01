import React from 'react';
import { ExternalLink } from 'lucide-react';
import { FINANCE_MANUAL } from './financeManual';

const inline = (text) => text.split(/(\*\*.+?\*\*|`.+?`|\*.+?\*)/g).filter(Boolean).map((p, i) => {
  if (p.startsWith('**')) return <strong key={i}>{p.slice(2, -2)}</strong>;
  if (p.startsWith('`')) return <code key={i}>{p.slice(1, -1)}</code>;
  if (p.startsWith('*')) return <em key={i}>{p.slice(1, -1)}</em>;
  return p;
});

/** Finance guide cards, styled exactly like the Teams / Cliq / WhatsApp cards (rendered inside the same grid). */
export default function FinanceManualCards() {
  return FINANCE_MANUAL.map((s) => (
    <div key={s.id} className={`${s.wide ? 'md:col-span-2 ' : ''}p-5 rounded-2xl bg-white/40 dark:bg-surface-800/30 border border-surface-200/60 dark:border-surface-700/50 space-y-3 backdrop-blur-xl`} style={{borderTop: '1px solid rgba(255,255,255,0.65)', borderLeft: '1px solid rgba(255,255,255,0.50)', boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.4), 0 8px 24px -4px rgba(61,18,64,0.08), 0 3px 10px -3px rgba(0,0,0,0.04)'}}>
      <div className="flex items-center justify-between">
        <span className="font-bold text-sm text-slate-900 dark:text-surface-100 flex items-center gap-2">
          <span className={`w-6 h-6 rounded-lg ${s.color} text-white font-bold flex items-center justify-center text-xs`}>{s.badge}</span>
          {s.title}
        </span>
        {s.docs && (
          <a href={s.docs} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1">
            <span>{s.docsLabel || 'Docs'}</span><ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>
      <ol className="text-xs text-slate-700 dark:text-surface-300 space-y-2 list-decimal list-inside leading-relaxed">
        {s.steps.map((x, i) => <li key={i}>{inline(x)}</li>)}
      </ol>
    </div>
  ));
}
