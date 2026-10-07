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
    <div key={s.id} className={`${s.wide ? 'md:col-span-2 ' : ''}p-5 rounded-2xl bg-surface-50/70 dark:bg-surface-800/40 border border-surface-200 dark:border-surface-700/60 space-y-3`}>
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
