import React, { useRef, useState } from 'react';
import CountUp from '../components/common/CountUp';
import {
  DollarSign,
  Users,
  Percent,
  TrendingUp,
  Activity,
  Battery,
  Play,
  RefreshCw,
  Layout,
} from 'lucide-react';

const VARIANTS = [
  { id: 'linear', label: 'Linear', icon: Activity },
  { id: 'ease-in', label: 'Ease In', icon: TrendingUp },
  { id: 'ease-out', label: 'Ease Out', icon: TrendingUp },
  { id: 'ease-in-out', label: 'Ease In-Out', icon: Activity },
  { id: 'bounce', label: 'Bounce', icon: Battery },
  { id: 'elastic', label: 'Elastic', icon: Users },
  { id: 'spring', label: 'Spring', icon: Percent },
  { id: 'step', label: 'Step (instant)', icon: Layout },
];

const DEMO_TARGETS = {
  linear: 12450,
  'ease-in': 8920,
  'ease-out': 45300,
  'ease-in-out': 21800,
  bounce: 33100,
  elastic: 17400,
  spring: 99900,
  step: 7777,
};

export default function CountUpDemo() {
  const [activeId, setActiveId] = useState('ease-out');
  const [controlsOpen, setControlsOpen] = useState(false);
  const countRef = useRef(null);

  const variant = VARIANTS.find((v) => v.id === activeId);
  const Icon = variant?.icon || DollarSign;
  const target = DEMO_TARGETS[activeId] || 0;

  return (
    <div className="min-h-screen bg-surface-50 dark:bg-[var(--app-bg)] text-surface-900 dark:text-surface-100">
      <header className="border-b border-white/10 dark:border-white/5 bg-surface-50/60 dark:bg-surface-900/60 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <h1 className="text-2xl font-black text-brand-600 dark:text-brand-400 tracking-tight">
            CountUp <span className="text-surface-500">— animated number counter</span>
          </h1>
          <p className="text-[13px] text-surface-500 mt-1">
            Pick an animation type, adjust the target, and watch the number count up.
          </p>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
        {/* Variant picker */}
        <section className="rounded-2xl border border-white/20 dark:border-white/5 bg-white/50 dark:bg-white/5 p-4 backdrop-blur">
          <div className="flex flex-wrap gap-2">
            {VARIANTS.map((v) => {
              const active = activeId === v.id;
              return (
                <button
                  key={v.id}
                  onClick={() => setActiveId(v.id)}
                  className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-all ${
                    active
                      ? 'bg-brand-600 text-white shadow-lg shadow-brand-600/20'
                      : 'text-surface-500 hover:bg-surface-100 dark:hover:bg-white/10 hover:text-surface-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 mr-1.5" /> {v.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Live preview */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          <div className="rounded-3xl border border-white/20 dark:border-white/5 bg-white/60 dark:bg-surface-900 p-8 shadow-xl shadow-black/10">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-xl bg-brand-100 dark:bg-brand-500/20 flex items-center justify-center text-brand-600 dark:text-brand-400">
                <Icon className="w-5 h-5" />
              </div>
              <span className="text-sm font-bold text-surface-700 dark:text-surface-200 uppercase tracking-wider">
                {variant?.label}
              </span>
            </div>
            <div className="relative h-24 flex items-end justify-center">
              <CountUp
                ref={countRef}
                target={target}
                prefix="₹"
                decimals={0}
                separator=","
                duration={1.4}
                type={activeId}
                className="text-6xl sm:text-8xl font-black text-brand-600 dark:text-brand-400 leading-none"
              />
            </div>
            <p className="mt-4 text-[12px] text-surface-500 text-center">
              Target: {target.toLocaleString()} &nbsp;·&nbsp; Duration: 1.4s
            </p>
            <div className="mt-6 flex gap-2">
              <button
                onClick={() => countRef.current?.start()}
                className="flex-1 px-4 py-2 rounded-lg border border-white/30 bg-white/40 dark:bg-white/5 text-surface-700 dark:text-surface-200 text-sm font-semibold hover:bg-white/60 dark:hover:bg-white/10 transition-colors"
              >
                <Play className="w-4 h-4 mr-2" /> Restart
              </button>
              <button
                onClick={() => setControlsOpen(!controlsOpen)}
                className="px-3 py-2 rounded-lg border border-white/30 bg-white/40 dark:bg-white/5 text-surface-700 dark:text-surface-200 text-sm font-semibold hover:bg-white/60 dark:hover:bg-white/10 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Controls */}
          <div className="space-y-4">
            <div className="rounded-xl border border-white/20 dark:border-white/5 bg-white/60 dark:bg-surface-900 p-5 shadow-sm">
              <p className="text-[12px] font-bold text-surface-600 dark:text-surface-300 mb-3 uppercase tracking-wider">Controls</p>
              <label className="flex items-center justify-between py-2 text-sm text-surface-700 dark:text-surface-200 border-b border-white/10 dark:border-white/5 last:border-0">
                <span>Target value</span>
                <input
                  type="number"
                  defaultValue={target}
                  className="w-20 px-2 py-1 rounded border border-white/30 bg-white/80 dark:bg-surface-800 text-surface-900 dark:text-white text-sm outline-none focus:ring-1 focus:ring-brand-500"
                />
              </label>
              <label className="flex items-center justify-between py-2 text-sm text-surface-700 dark:text-surface-200">
                <span>Auto-play</span>
                <input
                  type="checkbox"
                  defaultChecked
                  className="w-4 h-4 rounded border-brand-500 text-brand-500 focus:ring-brand-500 bg-surface-50 dark:bg-surface-800"
                />
              </label>
            </div>

            {controlsOpen && (
              <div className="rounded-xl border border-brand-500/30 bg-brand-50/40 dark:bg-brand-500/10 p-4 shadow-sm">
                <p className="text-[11px] font-bold text-brand-600 dark:text-brand-400 mb-3 uppercase tracking-wider">Variant: {variant?.label}</p>
                <p className="text-sm text-surface-600 dark:text-surface-300 leading-relaxed">
                  Each type uses a different easing curve or physics config.{" "}
                  <strong>Spring</strong> is stiffness/damping based; <strong>bounce</strong> and{" "}
                  <strong>elastic</strong> overshoot before settling; <strong>step</strong> jumps instantly.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Variant catalog */}
        <section>
          <h2 className="text-[13px] font-bold text-surface-500 uppercase tracking-wider mb-4">All animation types</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {VARIANTS.map((v) => {
              const tgt = DEMO_TARGETS[v.id];
              return (
                <div key={v.id} className="rounded-xl border border-white/20 dark:border-white/5 bg-white/60 dark:bg-surface-900 p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[11px] font-bold text-surface-500 uppercase tracking-wider">
                      {v.label}
                    </span>
                    <div className="w-6 h-6 rounded-full bg-brand-100 dark:bg-brand-500/20 flex items-center justify-center text-brand-500">
                      <v.icon className="w-3 h-3" />
                    </div>
                  </div>
                  <div className="flex items-end gap-1">
                    <CountUp
                      target={tgt}
                      type={v.id}
                      duration={1.2}
                      decimals={0}
                      separator=","
                      className="text-2xl font-black text-brand-600 dark:text-brand-400 leading-none"
                    />
                    <span className="text-[10px] text-surface-400 font-medium">₹</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Usage notes */}
        <section className="rounded-xl border border-white/20 dark:border-white/5 bg-white/50 dark:bg-white/5 p-6 backdrop-blur">
          <h3 className="text-sm font-bold text-surface-700 dark:text-surface-200 mb-3">Usage</h3>
          <pre className="text-[11px] text-surface-500 bg-surface-100 dark:bg-surface-800 rounded-lg p-3 overflow-x-auto font-mono leading-relaxed">{`<CountUp
  target={12500}
  prefix="₹"
  suffix=" /yr"
  decimals={0}
  separator=","
  duration={1.2}
  type="ease-out"
  auto={true}
/>`}</pre>
          <div className="mt-4 space-y-2 text-[12px] text-surface-500">
            <p>• <strong>type:</strong> linear · ease-in · ease-out · ease-in-out · bounce · elastic · spring · step</p>
            <p>• <strong>auto:</strong> starts on mount; set <code>auto={false}</code> and call <code>ref.current.start()</code></p>
            <p>• Respects <code>prefers-reduced-motion</code> (snaps to target instantly)</p>
          </div>
        </section>
      </div>
    </div>
  );
}
