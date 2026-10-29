import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, Shield, AlertTriangle, CheckCircle2, ArrowLeft, KeyRound, Smartphone } from 'lucide-react';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import SupportRequestModal from '../components/auth/SupportRequestModal';
import { useAuth } from '../context/AuthContext';
import MfaStep from '../components/auth/MfaStep';
import CodeSignIn from '../components/auth/CodeSignIn';
import ResetWithCode from '../components/auth/ResetWithCode';

export default function Login() {
  const [showSupport, setShowSupport] = useState(false);
  const navigate = useNavigate();
  const { login } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [errorMessage, setErrorMessage] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Demo sandbox logins (served by /api/auth/demo-accounts when a live sandbox exists)
  const [demo, setDemo] = useState({ accounts: [] });
  useEffect(() => {
    fetch('/api/auth/demo-accounts')
      .then((r) => (r.ok ? r.json() : { accounts: [] }))
      .then(setDemo)
      .catch(() => {});
  }, []);

  // Second-factor (authenticator app) challenge returned by the server after a correct password
  const [mfaChallenge, setMfaChallenge] = useState(null);
  // 'password' (default) or 'code' = sign in with just the authenticator code
  const [signInMode, setSignInMode] = useState('password');
  // forgot-password method: emailed link or authenticator code
  const [resetMethod, setResetMethod] = useState('email');

  // Forgot password flow state
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [submittingForgot, setSubmittingForgot] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState(false);
  const [forgotError, setForgotError] = useState('');

  // First-login permanent password setup state
  const [firstLoginData, setFirstLoginData] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [submittingFirstLogin, setSubmittingFirstLogin] = useState(false);
  const [firstLoginError, setFirstLoginError] = useState('');

  useEffect(() => {
    const err = searchParams.get('error');
    if (err) {
      setErrorMessage(err);
      setSearchParams({});
    }
  }, [searchParams, setSearchParams]);

  // SSO error / ticket coming back from an OIDC or SAML provider
  const [ssoProviders, setSsoProviders] = useState([]);
  const [ssoRedeeming, setSsoRedeeming] = useState(false);
  const [ldapProvider, setLdapProvider] = useState(null);
  useEffect(() => {
    const err = searchParams.get('sso_error');
    if (err) { setErrorMessage(err); setSearchParams({}); }
    const ticket = searchParams.get('sso_ticket');
    if (ticket) {
      setSsoRedeeming(true);
      fetch('/api/auth/sso/ticket', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ ticket }) })
        .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); handleLoginSuccess(d); })
        .catch((e) => setErrorMessage(e.message || 'Sign-in failed.'))
        .finally(() => { setSsoRedeeming(false); setSearchParams({}); });
    }
  }, [searchParams, setSearchParams]);
  useEffect(() => {
    const domain = email.split('@')[1];
    if (!domain || !domain.includes('.')) { setSsoProviders([]); return; }
    const t = setTimeout(() => {
      fetch(`/api/auth/sso/options?email=${encodeURIComponent(email)}`).then((r) => r.json()).then((d) => setSsoProviders(d.providers || [])).catch(() => setSsoProviders([]));
    }, 350);
    return () => clearTimeout(t);
  }, [email]);

  const handleLoginSuccess = (data) => {
    login(data);
    if (data.mfa && data.mfa.required && !data.mfa.enrolled && data.mfa.graceUntil) {
      toast(`Set up your authenticator app in Settings before ${new Date(data.mfa.graceUntil).toLocaleDateString()}.`, { icon: '🔐', duration: 7000 });
    }
    if (data.user?.role === 'master_admin' || data.user?.role === 'master') {
      toast.success(`Welcome, ${data.user?.fullName || 'Master Administrator'}`);
      navigate('/master/dashboard', { replace: true });
    } else if (data.user?.role === 'ceo') {
      navigate('/ceo/dashboard', { replace: true });
    } else {
      toast.success(`Signed in as ${data.user?.fullName || data.user?.username || 'User'}`);
      navigate('/', { replace: true });
    }
  };

  const executeLogin = async (targetEmail, targetPassword) => {
    setErrorMessage('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(
          data.error ||
          (res.status >= 500
            ? 'Server is temporarily unavailable. Please verify the backend service is running.'
            : 'Login failed. Please check your credentials.')
        );
        return;
      }

      // Correct password, but a second step (enter or set up the authenticator code) is still needed
      if (data.requiresMfa && data.mfaToken) {
        setMfaChallenge(data);
        return;
      }

      // Check if user is logging in with temporary password and must set permanent password
      if (data.mustChangePassword) {
        setFirstLoginData(data);
        return;
      }

      handleLoginSuccess(data);
    } catch (err) {
      setErrorMessage(
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? 'Network disconnected. Please check your internet connection.'
          : 'Could not reach the server. Please ensure the backend server is running on port 3001.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await executeLogin(email, password);
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    setForgotError('');
    if (!forgotEmail.trim()) {
      setForgotError('Please enter your registered email address.');
      return;
    }
    setSubmittingForgot(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: forgotEmail.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setForgotError(data.error || 'Failed to request password reset.');
        return;
      }
      setForgotSuccess(true);
    } catch (err) {
      setForgotError(
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? 'Network disconnected. Please check your internet connection.'
          : 'Could not reach the server. Please ensure the backend server is running on port 3001.'
      );
    } finally {
      setSubmittingForgot(false);
    }
  };

  const handleFirstLoginSubmit = async (e) => {
    e.preventDefault();
    setFirstLoginError('');

    if (newPassword.length < 12) {
      setFirstLoginError('Password must be at least 12 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setFirstLoginError('Passwords do not match.');
      return;
    }

    setSubmittingFirstLogin(true);
    try {
      const res = await fetch('/api/auth/first-login-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${firstLoginData.token}`
        },
        body: JSON.stringify({
          currentPassword: password,
          newPassword
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFirstLoginError(data.error || 'Failed to update permanent password.');
        return;
      }

      toast.success('Permanent password established! Welcome.');
      handleLoginSuccess({
        ...firstLoginData,
        token: data.token,
        user: data.user,
        mustChangePassword: false,
      });
    } catch (err) {
      setFirstLoginError(
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? 'Network disconnected. Please check your internet connection.'
          : 'Could not reach the server. Please ensure the backend server is running on port 3001.'
      );
    } finally {
      setSubmittingFirstLogin(false);
    }
  };

  const isLockedError = errorMessage && errorMessage.toLowerCase().includes('locked');

  return (
    <div className="relative min-h-screen w-full bg-[#0a0a0f] font-sans flex items-center justify-center p-4">
      {/* Foreground content — Centered Single Card */}
      <div className="relative z-10 w-full max-w-md">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="flex flex-col items-center"
        >
          {/* Logo & Header */}
          <div className="mb-7 flex flex-col items-center text-center">
            <img
              src="/Marslab_RName_Alpha_BG-1.svg"
              alt="MarsLab Logo"
              className="h-12 sm:h-14 w-auto object-contain drop-shadow-[0_4px_24px_rgba(168,85,247,0.25)]"
            />
            <p className="mt-2 text-xs sm:text-sm font-medium text-zinc-400 tracking-wide">
              Enterprise Renewal Management System
            </p>
          </div>

          {/* 0. SECOND FACTOR: authenticator code / first-time QR setup */}
          {mfaChallenge ? (
            <MfaStep
              challenge={mfaChallenge}
              onSuccess={(data) => {
                setMfaChallenge(null);
                if (data.mustChangePassword) { setFirstLoginData(data); return; }
                handleLoginSuccess(data);
              }}
              onCancel={(msg) => {
                setMfaChallenge(null);
                setPassword('');
                if (msg) setErrorMessage(msg);
              }}
            />
          ) : /* 1. FIRST-TIME LOGIN / MANDATORY PASSWORD CHANGE CARD */ firstLoginData ? (
            <div className="w-full py-8 px-6 sm:px-8 rounded-2xl shadow-2xl bg-zinc-900/90 border border-purple-500/30">
              <div className="text-center mb-6">
                <div className="w-12 h-12 mx-auto rounded-full bg-purple-500/10 border border-purple-500/30 flex items-center justify-center mb-3">
                  <KeyRound className="w-6 h-6 text-purple-400" />
                </div>
                <h2 className="text-xl font-bold text-white tracking-tight">Set Permanent Password</h2>
                <p className="mt-1 text-xs text-zinc-400">
                  You logged in with a temporary password. You must set your permanent password to activate your account.
                </p>
              </div>

              <div className="p-3 mb-5 rounded-xl bg-purple-950/30 border border-purple-800/40 text-xs text-purple-200 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-white">{firstLoginData.user?.fullName || 'User'}</div>
                  <div className="text-[11px] text-zinc-400">{firstLoginData.user?.email}</div>
                </div>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-purple-900/60 text-purple-300 border border-purple-700/50">
                  First Login
                </span>
              </div>

              {firstLoginError && (
                <div className="mb-5 bg-red-950/50 border border-red-800/70 text-red-300 text-xs p-3.5 rounded-xl text-center leading-relaxed">
                  {firstLoginError}
                </div>
              )}

              <form onSubmit={handleFirstLoginSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">New Permanent Password</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 12 characters"
                      className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-500/60 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((s) => !s)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Confirm Permanent Password</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your new password"
                      className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-500/60 transition"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 text-[11px] text-zinc-400 space-y-1">
                  <div className="font-semibold text-zinc-300">Security Requirement:</div>
                  <div>• Minimum 12 characters with uppercase, lowercase, number & symbol</div>
                  <div>• Cannot be the temporary password provided by your admin</div>
                </div>

                <button
                  type="submit"
                  disabled={submittingFirstLogin}
                  className="w-full mt-2 flex justify-center items-center py-2.5 px-4 rounded-xl shadow-lg bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-600 hover:to-indigo-700 text-sm font-semibold text-white transition-all duration-200 disabled:opacity-60 cursor-pointer"
                >
                  {submittingFirstLogin ? (
                    <span className="flex items-center gap-2">
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Saving Password…
                    </span>
                  ) : (
                    'Activate Account & Enter RMT'
                  )}
                </button>

                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFirstLoginData(null);
                      setPassword('');
                      setNewPassword('');
                      setConfirmPassword('');
                    }}
                    className="text-xs text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1 transition"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to sign in</span>
                  </button>
                </div>
              </form>
            </div>
          ) : forgotPasswordOpen ? (
            /* 2. FORGOT PASSWORD CARD */
            <div className="w-full py-8 px-6 sm:px-8 rounded-2xl shadow-2xl bg-zinc-900/90 border border-zinc-800">
              <div className="text-center mb-6">
                <div className="w-12 h-12 mx-auto rounded-full bg-blue-500/10 border border-blue-500/30 flex items-center justify-center mb-3">
                  <Mail className="w-6 h-6 text-blue-400" />
                </div>
                <h2 className="text-xl font-bold text-white tracking-tight">Reset Password</h2>
                <p className="mt-1 text-xs text-zinc-400">
                  {resetMethod === 'code' ? 'Confirm it is you with the code from your authenticator app' : 'Enter your account email to receive a secure password reset link'}
                </p>
              </div>

              <div className="flex gap-1 p-1 mb-5 rounded-xl bg-black/40 border border-zinc-800 text-xs font-semibold">
                {[['email', 'Email me a link'], ['code', 'Use authenticator code']].map(([key, label]) => (
                  <button
                    key={key} type="button" onClick={() => setResetMethod(key)}
                    className={`flex-1 py-1.5 rounded-lg transition cursor-pointer ${resetMethod === key ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {resetMethod === 'code' ? (
                <>
                  <ResetWithCode
                    initialIdentifier={forgotEmail || email}
                    onDone={() => { setForgotPasswordOpen(false); setResetMethod('email'); }}
                  />
                  <div className="mt-5 text-center">
                    <button type="button" onClick={() => { setForgotPasswordOpen(false); setResetMethod('email'); }} className="text-[11px] text-zinc-400 hover:text-white flex items-center gap-1 mx-auto cursor-pointer">
                      <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
                    </button>
                  </div>
                </>
              ) : forgotSuccess ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-700/50 text-emerald-300 text-xs flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="leading-relaxed">
                      If an account with <strong className="text-white">{forgotEmail}</strong> exists, password reset instructions have been dispatched to your inbox. The reset link is valid for 15 minutes.
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setForgotPasswordOpen(false);
                      setForgotSuccess(false);
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-semibold text-white transition cursor-pointer"
                  >
                    Return to Sign In
                  </button>
                </div>
              ) : (
                <form onSubmit={handleForgotSubmit} className="space-y-4">
                  {forgotError && (
                    <div className="mb-4 bg-red-950/50 border border-red-800/70 text-red-300 text-xs p-3.5 rounded-xl text-center leading-relaxed">
                      {forgotError}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Registered Email</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                      <input
                        type="email"
                        required
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        placeholder="superadmin@company.com"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500/60 transition"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submittingForgot}
                    className="w-full mt-2 flex justify-center items-center py-2.5 px-4 rounded-xl shadow-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-sm font-semibold text-white transition-all duration-200 disabled:opacity-60 cursor-pointer"
                  >
                    {submittingForgot ? (
                      <span className="flex items-center gap-2">
                        <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Sending Reset Link…
                      </span>
                    ) : (
                      'Send Reset Link'
                    )}
                  </button>

                  <div className="text-center pt-2">
                    <button
                      type="button"
                      onClick={() => setForgotPasswordOpen(false)}
                      className="text-xs text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1 transition"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to sign in</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            /* 3. STANDARD SIGN IN CARD */
            <div className="w-full py-8 px-6 sm:px-8 rounded-2xl shadow-2xl bg-zinc-900/80 border border-zinc-800">
              <div className="text-center mb-6">
                <h2 className="text-xl font-bold text-white tracking-tight">Sign in</h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Enter your credentials to access your console or workspace
                </p>
              </div>

              {errorMessage && (
                <div
                  className={`mb-5 p-3.5 rounded-xl text-xs leading-relaxed flex items-start gap-2.5 ${
                    isLockedError
                      ? 'bg-red-950/80 border border-red-700 text-red-200 shadow-lg shadow-red-950/50'
                      : 'bg-red-950/50 border border-red-800/70 text-red-300'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <div className="text-left">{errorMessage}</div>
                </div>
              )}

              {signInMode === 'code' ? (
                <CodeSignIn
                  initialIdentifier={email}
                  onSuccess={(data) => {
                    if (data.mustChangePassword) { setFirstLoginData(data); return; }
                    handleLoginSuccess(data);
                  }}
                  onUsePassword={(id) => { if (id) setEmail(id); setErrorMessage(''); setSignInMode('password'); }}
                />
              ) : (
              <>
              {ssoProviders.length > 0 && (
                <div className="space-y-2 mb-4">
                  {ssoProviders.filter((p) => p.type !== 'ldap').map((p) => (
                    <a key={p.id} href={`/api/auth/sso/${p.type}/${p.id}/login`} className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900/60 text-sm text-white hover:border-purple-500/60 transition">
                      <Shield className="w-4 h-4 text-purple-400" /> Continue with {p.name}
                    </a>
                  ))}
                  {ssoProviders.find((p) => p.type === 'ldap') && (
                    <button type="button" onClick={() => setLdapProvider(ssoProviders.find((p) => p.type === 'ldap'))} className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900/60 text-sm text-white hover:border-purple-500/60 transition">
                      <Shield className="w-4 h-4 text-purple-400" /> Sign in with company directory
                    </button>
                  )}
                  <div className="flex items-center gap-2 text-[11px] text-zinc-600 py-1"><div className="flex-1 h-px bg-zinc-800" />or use your password<div className="flex-1 h-px bg-zinc-800" /></div>
                </div>
              )}
              {ssoRedeeming ? (
                <div className="py-10 text-center text-sm text-zinc-400">Completing sign-in…</div>
              ) : ldapProvider ? (
                <LdapSignIn provider={ldapProvider} onBack={() => setLdapProvider(null)} onSuccess={handleLoginSuccess} onError={setErrorMessage} />
              ) : (
              <>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Email or Username
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="master@marslab.in or username"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-500/60 transition"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-zinc-300">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotPasswordOpen(true);
                        setForgotEmail(email);
                        setErrorMessage('');
                      }}
                      className="text-[11px] text-purple-400 hover:text-purple-300 transition cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-500/60 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 transition-colors"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full mt-2 flex justify-center items-center py-2.5 px-4 rounded-xl shadow-lg bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-600 hover:to-indigo-700 text-sm font-semibold text-white transition-all duration-200 disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? (
                    <span className="flex items-center gap-2">
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Signing in…
                    </span>
                  ) : (
                    'Sign in'
                  )}
                </button>
              </form>

              <div className="my-5 flex items-center gap-3 text-[10px] uppercase tracking-wider text-zinc-600">
                <span className="flex-1 h-px bg-zinc-800" /> or <span className="flex-1 h-px bg-zinc-800" />
              </div>
              <button
                type="button"
                onClick={() => { setErrorMessage(''); setSignInMode('code'); }}
                className="w-full flex justify-center items-center gap-2 py-2.5 px-4 rounded-xl border border-purple-500/40 bg-purple-500/5 hover:bg-purple-500/10 text-sm font-semibold text-purple-200 transition cursor-pointer"
              >
                <Smartphone className="w-4 h-4" /> Sign in with authenticator code
              </button>
              <a href="/user-manual/" target="_blank" rel="noopener noreferrer" className="mt-4 block text-center text-xs text-zinc-500 hover:text-purple-300 transition">
                Need help? Open the user manual
              </a>
              <button type="button" onClick={() => setShowSupport(true)} className="mt-1.5 block w-full text-center text-xs text-zinc-500 hover:text-purple-300 transition cursor-pointer">
                Can't sign in? Contact support
              </button>
              </>
              )}
              </>
              )}

              {demo.accounts?.length > 0 && (
                <div className="mt-6 border-t border-zinc-800/80 pt-4">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-semibold text-white">Demo Sandbox Logins</h4>
                    <span className="text-[10px] text-amber-400">{demo.workspace}</span>
                  </div>
                  <div className="space-y-1.5">
                    {demo.accounts.map((a) => (
                      <div key={a.email} className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-black/40 px-3 py-2">
                        <button
                          type="button"
                          onClick={() => { setEmail(a.email); setPassword(a.password); setErrorMessage(''); }}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                          title="Fill the form with this login"
                        >
                          <div className="text-xs font-medium text-zinc-200 capitalize">{a.role.replace('_', ' ')}</div>
                          <div className="text-[10px] text-zinc-500 truncate">{a.email}</div>
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => { setEmail(a.email); setPassword(a.password); executeLogin(a.email, a.password); }}
                          className="text-[11px] px-2.5 py-1 rounded-md bg-purple-500/20 text-purple-300 hover:bg-purple-500/30 transition disabled:opacity-60 cursor-pointer"
                        >
                          Sign in
                        </button>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2 text-[10px] text-zinc-500">Sandbox data is fake, emails are disabled, and it expires automatically.</p>
                </div>
              )}

              <div className="mt-6 border-t border-zinc-800/80 pt-4 flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                <Shield className="w-3.5 h-3.5 text-zinc-500" />
                <span>Protected by Argon2id, AES-256-GCM and Row-Level Security</span>
              </div>
            </div>
          )}
        </motion.div>
      </div>
      {showSupport && <SupportRequestModal onClose={() => setShowSupport(false)} />}
    </div>
  );
}

function LdapSignIn({ provider, onBack, onSuccess, onError }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/auth/sso/ldap/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ providerId: provider.id, username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { onError(data.error || 'Sign-in failed.'); return; }
      onSuccess(data);
    } catch {
      onError('Could not reach the server. Please ensure the backend server is running on port 3001.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-xs text-zinc-400">Sign in with your {provider.name} directory username and password.</p>
      <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1.5">Username or email</label>
        <div className="relative">
          <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input type="text" required autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-500/60 transition" />
        </div>
      </div>
      <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1.5">Password</label>
        <div className="relative">
          <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-500/60 transition" />
        </div>
      </div>
      <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-sm font-semibold text-white transition disabled:opacity-60">
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <button type="button" onClick={onBack} className="w-full text-center text-xs text-zinc-500 hover:text-purple-300 transition">
        ← Back
      </button>
    </form>
  );
}
