import React, { useState } from 'react';
import { Bot, X, Cpu, Sparkles, ShieldCheck, RefreshCw, CheckCircle2, Clock, Activity, Zap } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function AgentDrawer() {
  const { user } = useAuth();
  const [isOpen, setIsOpen] = useState(false);

  // Hide AI Agent only if no user is authenticated
  if (!user) {
    return null;
  }

  return (
    <>
      {/* Floating Action Trigger Button (Exact match with UI Screenshot) */}
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 z-40 group flex items-center gap-2 px-4 py-2.5 rounded-full text-white font-bold text-xs shadow-xl transition-all transform hover:scale-105 active:scale-95 cursor-pointer select-none"
        style={{
          background: 'linear-gradient(135deg, #611c69 0%, #4b154c 100%)',
          boxShadow: '0 8px 24px rgba(97, 28, 105, 0.4)',
        }}
        title="Open AI Agent Assistant"
      >
        <Bot className="w-4 h-4 text-white" />
        <span className="tracking-wider uppercase font-black text-[11px]">AI AGENT</span>
      </button>

      {/* Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-[9989] bg-black/40 backdrop-blur-xs transition-opacity duration-300 animate-fade-in"
          onClick={() => setIsOpen(false)}
        />
      )}

      {/* Slide-out Drawer / Under Processing Console */}
      {isOpen && (
        <div
          className="fixed inset-y-0 right-0 z-[9990] w-full max-w-[420px] flex flex-col font-sans"
          style={{
            background: 'var(--sidebar-bg, #ffffff)',
            backdropFilter: 'blur(40px)',
            WebkitBackdropFilter: 'blur(40px)',
            borderLeft: '1px solid var(--sidebar-border, #e2e8f0)',
            boxShadow: '-20px 0 60px rgba(0, 0, 0, 0.15)',
            animation: 'slideInRight 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          {/* Header */}
          <div className="p-4 px-5 bg-gradient-to-r from-brand-700 to-purple-800 text-white flex items-center justify-between shadow-xs flex-shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center">
                <Bot className="w-5 h-5 text-white" />
              </div>
              <div>
                <h3 className="font-bold text-sm tracking-tight flex items-center gap-1.5">
                  <span>MarsLab AI Agent</span>
                </h3>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-200">
                    Under Processing
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body Content: Clean "Under Processing" View */}
          <div className="flex-1 p-6 overflow-y-auto space-y-5 flex flex-col items-center justify-between">
            
            {/* Top Interactive Processing Orb & Hero */}
            <div className="w-full flex flex-col items-center text-center pt-2">
              <div className="relative flex items-center justify-center my-4">
                <div className="w-24 h-24 rounded-full bg-brand-500/10 dark:bg-brand-500/20 animate-ping absolute" />
                <div
                  className="w-20 h-20 rounded-full border-2 border-dashed border-brand-500 animate-spin absolute"
                  style={{ animationDuration: '9s' }}
                />
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-brand-700 to-purple-600 flex items-center justify-center shadow-lg shadow-brand-600/35 relative">
                  <Cpu className="w-8 h-8 text-white animate-pulse" />
                </div>
              </div>

              <span className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[10px] font-bold uppercase tracking-wider border border-amber-200 dark:border-amber-800 flex items-center gap-1.5">
                <Clock className="w-3 h-3 text-amber-500" />
                System Under Active Processing
              </span>

              <h2 className="text-lg font-black text-slate-900 dark:text-white mt-3">
                AI Agent Under Processing
              </h2>
              <p className="text-xs text-slate-500 dark:text-surface-400 max-w-xs mt-1.5 leading-relaxed">
                The Autonomous AI Agent subsystem is actively compiling data pipelines, indexing contract telemetry, and preparing commercial predictive models.
              </p>
            </div>

            {/* Live Processing Pipeline Stages */}
            <div className="w-full space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider px-1">
                <span>Active Pipeline Engines</span>
                <span className="text-brand-600 dark:text-brand-400 font-mono">v2.4 Kernel</span>
              </div>

              {/* Module 1 */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-surface-800/80 border border-slate-200/90 dark:border-surface-700 flex items-start gap-3 text-xs">
                <div className="p-1.5 bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 rounded-lg shrink-0 mt-0.5">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                      Quotation & Deal Pitch Generator
                    </span>
                    <RefreshCw className="w-3 h-3 text-brand-600 animate-spin shrink-0" />
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-surface-400 mt-0.5">
                    Analyzing catalog line items & margin thresholds...
                  </p>
                </div>
              </div>

              {/* Module 2 */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-surface-800/80 border border-slate-200/90 dark:border-surface-700 flex items-start gap-3 text-xs">
                <div className="p-1.5 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-lg shrink-0 mt-0.5">
                  <Activity className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                      Contract Risk & Churn Predictor
                    </span>
                    <span className="text-[10px] font-bold text-emerald-600 font-mono">Indexing</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-surface-400 mt-0.5">
                    Syncing client renewal dates and SLA health factors...
                  </p>
                </div>
              </div>

              {/* Module 3 */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-surface-800/80 border border-slate-200/90 dark:border-surface-700 flex items-start gap-3 text-xs">
                <div className="p-1.5 bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 rounded-lg shrink-0 mt-0.5">
                  <Zap className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                      Autonomous Counter Negotiator
                    </span>
                    <span className="text-[10px] font-bold text-purple-600 font-mono">Standby</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-surface-400 mt-0.5">
                    Ready for client objections & automated concessions.
                  </p>
                </div>
              </div>
            </div>

            {/* Zero External API Key Security Assurance */}
            <div className="w-full p-3.5 bg-brand-50/60 dark:bg-brand-950/30 rounded-xl border border-brand-200/70 dark:border-brand-800/50 text-xs space-y-1">
              <div className="flex items-center gap-2 font-bold text-brand-900 dark:text-brand-200">
                <ShieldCheck className="w-4 h-4 text-brand-600 dark:text-brand-400" />
                <span>Zero External API Key Dependencies</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-surface-300 leading-relaxed">
                All external AI API keys and third-party network dependencies have been removed. The agent runs strictly in isolated on-premise deterministic mode with zero external data sharing.
              </p>
            </div>

            {/* Bottom Dismiss Button */}
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-full py-2.5 px-4 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-xs shadow-md shadow-brand-600/25 transition-all cursor-pointer"
            >
              Understood
            </button>
          </div>
        </div>
      )}
    </>
  );
}
