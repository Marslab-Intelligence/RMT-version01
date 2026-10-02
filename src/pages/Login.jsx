import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, ShieldCheck, TrendingUp, Building2, User, Sparkles, ArrowRight, CheckCircle2 } from 'lucide-react';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { BlackHoleHeroSection } from '@/components/ui/blackhole-hero-section';
import { useAuth } from '../context/AuthContext';

const DEMO_PERSONAS = [
  {
    role: 'super_admin',
    roleLabel: 'Master / Super Admin',
    name: 'Sameerul Rahman (Master)',
    email: 'sameerulrahman.f@marslab.work',
    password: 'admin123',
    icon: ShieldCheck,
    badgeBg: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
    accentColor: '#6366f1',
    description: 'Master managing user: full control of all departments, users, billing, renewals & platform governance'
  },
  {
    role: 'ceo',
    roleLabel: 'CEO / Executive',
    name: 'Executive Leadership',
    email: 'ceo.demo@marslab.work',
    password: 'admin123',
    icon: TrendingUp,
    badgeBg: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
    accentColor: '#06b6d4',
    description: 'Executive dashboard, Margin Guard, portfolio analytics & forecast KPIs'
  },
  {
    role: 'dept_admin',
    roleLabel: 'Dept Admin',
    name: 'Mustafa (Software)',
    email: 'mustafa@demo.com',
    password: 'admin123',
    icon: Building2,
    badgeBg: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    accentColor: '#f59e0b',
    description: 'Departmental renewals oversight, approval workflows & team management'
  },
  {
    role: 'user',
    roleLabel: 'Sales / User',
    name: 'Ranjith Kumar',
    email: 'ranjithkumar.v@marslab.work',
    password: 'sales123',
    icon: User,
    badgeBg: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    accentColor: '#10b981',
    description: 'Field renewals pipeline, client quotes, daily tasks & activity tracking'
  }
];

function useNarrow(query = '(max-width: 767px)') {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia(query);
    const sync = () => setNarrow(m.matches);
    sync();
    m.addEventListener('change', sync);
    return () => m.removeEventListener('change', sync);
  }, [query]);
  return narrow;
}

class BackgroundErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(err) {
    console.warn('[Login] Background render failed, falling back to plain background:', err);
  }
  render() {
    if (this.state.hasError) return <div className="absolute inset-0 bg-black" />;
    return this.props.children;
  }
}

export default function Login() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const narrow = useNarrow();
  const [searchParams, setSearchParams] = useSearchParams();
  const [errorMessage, setErrorMessage] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activePersonaEmail, setActivePersonaEmail] = useState('');

  useEffect(() => {
    const err = searchParams.get('error');
    if (err) {
      setErrorMessage(err);
      setSearchParams({});
    }
  }, [searchParams, setSearchParams]);

  const handleLoginSuccess = (data) => {
    login(data);
    if (data.user?.role === 'ceo') {
      navigate('/ceo/dashboard', { replace: true });
    } else {
      navigate('/', { replace: true });
    }
  };

  const executeLogin = async (targetEmail, targetPassword, personaLabel = null) => {
    setErrorMessage('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Login failed. Please try again.');
        return;
      }
      if (personaLabel) {
        toast.success(`Logged in as ${personaLabel}`);
      }
      handleLoginSuccess(data);
    } catch (err) {
      setErrorMessage('Could not reach the server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await executeLogin(email, password);
  };

  const handleQuickPersonaSelect = (persona) => {
    setEmail(persona.email);
    setPassword(persona.password);
    setActivePersonaEmail(persona.email);
  };

  const handleQuickPersonaLogin = async (persona) => {
    handleQuickPersonaSelect(persona);
    await executeLogin(persona.email, persona.password, `${persona.name} (${persona.roleLabel})`);
  };

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-black font-sans">
      {/* Full-bleed animated black-hole background */}
      <div className="absolute inset-0 z-0 pointer-events-none">
        <BackgroundErrorBoundary>
          <BlackHoleHeroSection
            focus={narrow ? [0.5, 0.78] : [0.82, 0.46]}
            scrim={narrow ? "top" : "left"}
            scrimStrength={narrow ? 0.85 : 0.90}
            distance={24}
            elevation={narrow ? -7 : -5.5}
            fov={narrow ? 56 : 42}
            glow={narrow ? 0.85 : 1}
            steps={narrow ? 200 : 300}
            resolution={narrow ? 0.6 : 0.75}
            className="w-full h-full"
          />
        </BackgroundErrorBoundary>
      </div>

      {/* Foreground content */}
      <div className="relative z-10 min-h-screen flex items-center py-10 px-4 sm:px-8 lg:px-12 xl:px-16">
        <div className="w-full max-w-6xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="flex flex-col lg:flex-row items-center lg:items-start justify-center gap-8 lg:gap-10"
          >
            {/* Primary Sign In Card */}
            <div className="w-full max-w-md flex flex-col items-center shrink-0">
              <div className="mb-6 flex flex-col items-center text-center">
                <img
                  src="/Marslab_RName_Alpha_BG-1.svg"
                  alt="MarsLab Logo"
                  className="h-12 sm:h-14 w-auto object-contain"
                />
                <p className="mt-2 text-xs sm:text-sm font-medium text-zinc-400 tracking-wide">
                  Enterprise Renewal Management System
                </p>
              </div>

              <div
                className="w-full py-7 px-6 sm:px-8 rounded-2xl shadow-2xl transition-all"
                style={{
                  background: 'rgba(9, 9, 11, 0.88)',
                  backdropFilter: 'blur(28px)',
                  WebkitBackdropFilter: 'blur(28px)',
                  border: '1px solid rgba(255, 255, 255, 0.09)',
                }}
              >
                <div className="text-center mb-5">
                  <h3 className="text-lg font-semibold text-white tracking-tight">Sign in</h3>
                  <p className="mt-1 text-xs text-zinc-400">Enter your credentials or choose a demo persona below.</p>
                </div>

                {errorMessage && (
                  <div className="mb-4 bg-red-950/40 border border-red-800/60 text-red-300 text-xs p-3 rounded-lg text-center animate-shake">
                    {errorMessage}
                  </div>
                )}

                {/* Quick Autofill Pills */}
                <div className="mb-5 pb-4 border-b border-zinc-800/80">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Sparkles className="w-3 h-3 text-amber-400" />
                      Quick Fill Role
                    </span>
                    <span className="text-[10px] text-zinc-500">Click to autofill</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {DEMO_PERSONAS.map((p) => {
                      const isSelected = activePersonaEmail === p.email;
                      const Icon = p.icon;
                      return (
                        <button
                          key={p.role}
                          type="button"
                          onClick={() => handleQuickPersonaSelect(p)}
                          className={`flex items-center gap-2 py-1.5 px-2.5 rounded-lg text-xs font-medium border text-left transition-all ${
                            isSelected
                              ? 'bg-zinc-800 border-white/30 text-white shadow-inner'
                              : 'bg-zinc-900/60 border-zinc-800 text-zinc-300 hover:bg-zinc-800/80 hover:text-white hover:border-zinc-700'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: p.accentColor }} />
                          <span className="truncate">{p.roleLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1">Email address</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setActivePersonaEmail(e.target.value);
                        }}
                        placeholder="you@marslab.work"
                        className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/20 focus:border-zinc-600 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-medium text-zinc-300">Password</label>
                      {password && (
                        <span className="text-[10px] text-zinc-500 font-mono">
                          {password === 'admin123' || password === 'sales123' ? '✓ demo key' : ''}
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-9 pr-9 py-2.5 rounded-lg border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/20 focus:border-zinc-600 transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 transition-colors"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex justify-center items-center py-2.5 px-4 rounded-lg shadow-sm bg-white text-sm font-semibold text-black hover:bg-zinc-200 transition-all duration-200 disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <span className="flex items-center gap-2">
                        <span className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
                        Signing in…
                      </span>
                    ) : (
                      'Sign in to MarsLab'
                    )}
                  </button>
                </form>

                <div className="mt-5 border-t border-zinc-800/80 pt-3">
                  <div className="text-[11px] text-center text-zinc-500">
                    Protected by Argon2id, AES-256-GCM and Row-Level Security
                  </div>
                </div>
              </div>
            </div>

            {/* Development Demo Logins Companion Panel */}
            <div className="w-full max-w-md lg:max-w-lg">
              <div
                className="w-full py-6 px-6 sm:px-7 rounded-2xl shadow-2xl"
                style={{
                  background: 'rgba(12, 12, 15, 0.85)',
                  backdropFilter: 'blur(28px)',
                  WebkitBackdropFilter: 'blur(28px)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                }}
              >
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <h4 className="text-sm font-semibold text-white tracking-tight">Demo Logins</h4>
                  </div>
                  <span className="text-[10px] font-semibold tracking-wider uppercase px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    Dev Testing Mode
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mb-4">
                  Choose a pre-configured role below to test permission scopes, dashboards, and role governance.
                </p>

                <div className="space-y-3">
                  {DEMO_PERSONAS.map((persona) => {
                    const Icon = persona.icon;
                    const isSelected = activePersonaEmail === persona.email;
                    return (
                      <div
                        key={persona.role}
                        className={`group relative p-3.5 rounded-xl border transition-all duration-200 cursor-pointer ${
                          isSelected
                            ? 'bg-zinc-800/80 border-zinc-600 shadow-md ring-1 ring-white/10'
                            : 'bg-zinc-900/40 border-zinc-800/80 hover:bg-zinc-800/50 hover:border-zinc-700'
                        }`}
                        onClick={() => handleQuickPersonaSelect(persona)}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div
                              className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border mt-0.5"
                              style={{
                                background: `${persona.accentColor}18`,
                                borderColor: `${persona.accentColor}33`,
                              }}
                            >
                              <Icon className="w-4 h-4" style={{ color: persona.accentColor }} />
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium text-white truncate group-hover:text-zinc-100">
                                  {persona.name}
                                </span>
                                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${persona.badgeBg}`}>
                                  {persona.roleLabel}
                                </span>
                              </div>
                              <p className="text-xs text-zinc-400 mt-0.5 font-mono truncate">
                                {persona.email}
                              </p>
                              <p className="text-[11px] text-zinc-400 mt-1 line-clamp-1">
                                {persona.description}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={submitting}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleQuickPersonaLogin(persona);
                            }}
                            className="shrink-0 flex items-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-semibold bg-zinc-800 text-white hover:bg-white hover:text-black border border-zinc-700 transition-all duration-200 group-hover:border-zinc-500 shadow-sm cursor-pointer"
                          >
                            <span>Sign in</span>
                            <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/60 flex items-center justify-between text-[11px] text-zinc-400">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-zinc-500" />
                    Default Passwords:
                  </span>
                  <span className="font-mono text-zinc-300">
                    <span className="text-zinc-400">Admin:</span> admin123 | <span className="text-zinc-400">Sales:</span> sales123
                  </span>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
