import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { BlackHoleHeroSection } from '@/components/ui/blackhole-hero-section';
import { useAuth } from '../context/AuthContext';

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

// Guards the login page against any unforeseen failure in the decorative
// background — it should degrade to a plain black backdrop, never take the
// whole page down with it.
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Login failed. Please try again.');
        return;
      }
      handleLoginSuccess(data);
    } catch (err) {
      setErrorMessage('Could not reach the server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-black">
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

      {/* Foreground content — anchored to the left, background visible on the right */}
      <div className="relative z-10 min-h-screen flex items-center py-12 px-6 sm:px-10 lg:px-16 xl:px-20">
        <div className="w-full max-w-5xl">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="flex flex-col md:flex-row items-start gap-8"
          >
            {/* Sign in column with logo centered above the card */}
            <div className="w-full max-w-md flex flex-col items-center shrink-0">
              <div className="mb-6 flex flex-col items-center text-center">
                <img
                  src="/Marslab_RName_Alpha_BG-1.svg"
                  alt="MarsLab Logo"
                  className="h-14 sm:h-16 w-auto object-contain"
                />
                <p className="mt-2 text-xs sm:text-sm font-medium text-zinc-400">
                  Enterprise Renewal Management System
                </p>
              </div>

              {/* Standard login form */}
              <div
                className="w-full py-8 px-6 rounded-2xl sm:px-10 shadow-2xl"
                style={{
                  background: 'rgba(8, 8, 10, 0.85)',
                  backdropFilter: 'blur(24px)',
                  WebkitBackdropFilter: 'blur(24px)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                }}
              >
                <div className="text-center mb-6">
                  <h3 className="text-lg font-semibold text-white">Sign in</h3>
                  <p className="mt-1 text-xs text-zinc-400">Use your email and password to access the portal.</p>
                </div>

                {errorMessage && (
                  <div className="mb-4 bg-red-950/40 border border-red-800/60 text-red-300 text-xs p-3 rounded-lg text-center">
                    {errorMessage}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1">Email</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@marslab.work"
                        className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/20 focus:border-zinc-600 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1">Password</label>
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
                    className="w-full flex justify-center items-center py-2.5 px-4 rounded-lg shadow-sm bg-white text-sm font-semibold text-black hover:bg-zinc-200 transition-all duration-200 disabled:opacity-60"
                  >
                    {submitting ? 'Signing in…' : 'Sign in'}
                  </button>
                </form>

                <div className="mt-6 border-t border-zinc-800/80 pt-4">
                  <div className="text-xs text-center text-zinc-400">
                    Only authorized employees can access this portal.<br />
                    If you don't have access, contact the administrator.
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
