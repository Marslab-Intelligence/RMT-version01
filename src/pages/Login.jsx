import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, Shield, AlertTriangle, CheckCircle2, ArrowLeft, KeyRound, Smartphone, Sun, Moon } from 'lucide-react';
import toast from 'react-hot-toast';
import SupportRequestModal from '../components/auth/SupportRequestModal';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import MfaStep from '../components/auth/MfaStep';
import CodeSignIn from '../components/auth/CodeSignIn';
import ResetWithCode from '../components/auth/ResetWithCode';
import { createReticulaEngine } from '../components/signup/reticulaEngine';
import '../components/signup/signup.css';

const SIGNUP_CAPTIONS = [
  'Each field you complete refines the image.',
  'One step in and the halftone begins to sharpen.',
  'The landscape is coming into focus.',
  'Almost there: one final step.',
  'The image is resolved. Ready to create your account.',
];

const SIGNIN_CAPTIONS = [
  'Enterprise Renewal Management System',
  'Continuous monitoring & proactive contract defense',
  'Automated quote drafting & email timelines',
  'Zero-leak margin protection & ARR analytics',
];

export default function Login({ initialMode = 'signin' }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { login } = useAuth();
  const { isDarkMode, toggleTheme } = useTheme();

  // Mode: 'signin' | 'signup'
  const [mode, setMode] = useState(() => {
    return searchParams.get('mode') === 'signup' || initialMode === 'signup' ? 'signup' : 'signin';
  });

  const [showSupport, setShowSupport] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Sign-in state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Demo accounts
  const [demo, setDemo] = useState({ accounts: [] });
  useEffect(() => {
    fetch('/api/auth/demo-accounts')
      .then((r) => (r.ok ? r.json() : { accounts: [] }))
      .then(setDemo)
      .catch(() => {});
  }, []);

  // MFA and special modes
  const [mfaChallenge, setMfaChallenge] = useState(null);
  const [signInMode, setSignInMode] = useState('password'); // 'password' | 'code'
  const [resetMethod, setResetMethod] = useState('email');
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [submittingForgot, setSubmittingForgot] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState(false);
  const [forgotError, setForgotError] = useState('');

  // First-login password change
  const [firstLoginData, setFirstLoginData] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [submittingFirstLogin, setSubmittingFirstLogin] = useState(false);
  const [firstLoginError, setFirstLoginError] = useState('');

  // SSO state
  const [ssoProviders, setSsoProviders] = useState([]);
  const [ssoRedeeming, setSsoRedeeming] = useState(false);
  const [ldapProvider, setLdapProvider] = useState(null);

  // Sign-up form state
  const [signupName, setSignupName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupTerms, setSignupTerms] = useState(false);
  const [signupShowPassword, setSignupShowPassword] = useState(false);
  const [signupTouched, setSignupTouched] = useState({ name: false, email: false, password: false, terms: false });
  const [shakingField, setShakingField] = useState(null);
  const [signupSuccess, setSignupSuccess] = useState(false);
  const [signupFlash, setSignupFlash] = useState(false);
  const [submittingSignup, setSubmittingSignup] = useState(false);

  // Halftone canvas refs
  const panelRef = useRef(null);
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const nameInputRef = useRef(null);
  const signupEmailInputRef = useRef(null);
  const signupPasswordInputRef = useRef(null);
  const termsInputRef = useRef(null);

  // Sign-up validations
  const validSignupName = useMemo(() => signupName.trim().length >= 3, [signupName]);
  const validSignupEmail = useMemo(() => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(signupEmail.trim()), [signupEmail]);
  const validSignupPassword = useMemo(() => signupPassword.length >= 8 && /[0-9]/.test(signupPassword) && /[A-Za-z]/.test(signupPassword), [signupPassword]);
  const validSignupTerms = Boolean(signupTerms);

  const completedSteps = useMemo(() => {
    let count = 0;
    if (validSignupName) count++;
    if (validSignupEmail) count++;
    if (validSignupPassword) count++;
    if (validSignupTerms) count++;
    return count;
  }, [validSignupName, validSignupEmail, validSignupPassword, validSignupTerms]);

  // Password strength (0 - 4)
  const passwordStrength = useMemo(() => {
    if (!signupPassword) return 0;
    let score = 0;
    if (signupPassword.length >= 8) score++;
    if (/[0-9]/.test(signupPassword) && /[A-Za-z]/.test(signupPassword)) score++;
    if ((/[A-Z]/.test(signupPassword) && /[a-z]/.test(signupPassword)) || /[^A-Za-z0-9]/.test(signupPassword)) score++;
    if (signupPassword.length >= 12) score++;
    return score;
  }, [signupPassword]);

  const passwordStrengthLabel = useMemo(() => {
    if (!signupPassword) return '';
    return ['Weak', 'Fair', 'Good', 'Strong', 'Very strong'][passwordStrength] || '';
  }, [signupPassword, passwordStrength]);

  // Initialize Halftone Canvas Engine
  useEffect(() => {
    if (!panelRef.current || !canvasRef.current) return;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const engine = createReticulaEngine({
      canvas: canvasRef.current,
      panel: panelRef.current,
      isDark: isDarkMode,
      reducedMotion: reduced,
    });
    engineRef.current = engine;

    return () => {
      engine?.destroy();
    };
  }, []);

  // Adapt engine on theme changes
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setTheme(isDarkMode);
    }
  }, [isDarkMode]);

  // Update canvas resolution: in signup mode, follows completedSteps; in signin mode, displays high resolution (step 3/4)
  useEffect(() => {
    if (engineRef.current) {
      if (mode === 'signup' && !signupSuccess) {
        engineRef.current.setStep(completedSteps);
      } else {
        engineRef.current.setStep(3);
      }
    }
  }, [mode, completedSteps, signupSuccess]);

  // URL query error handling
  useEffect(() => {
    const err = searchParams.get('error');
    if (err) {
      setErrorMessage(err);
      setSearchParams({});
    }
    const ssoErr = searchParams.get('sso_error');
    if (ssoErr) {
      setErrorMessage(ssoErr);
      setSearchParams({});
    }
    const ticket = searchParams.get('sso_ticket');
    if (ticket) {
      setSsoRedeeming(true);
      fetch('/api/auth/sso/ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ticket }),
      })
        .then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw new Error(d.error);
          handleLoginSuccess(d);
        })
        .catch((e) => setErrorMessage(e.message || 'Sign-in failed.'))
        .finally(() => {
          setSsoRedeeming(false);
          setSearchParams({});
        });
    }
  }, [searchParams, setSearchParams]);

  // SSO domain discovery
  useEffect(() => {
    const domain = email.split('@')[1];
    if (!domain || !domain.includes('.')) {
      setSsoProviders([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/auth/sso/options?email=${encodeURIComponent(email)}`)
        .then((r) => r.json())
        .then((d) => setSsoProviders(d.providers || []))
        .catch(() => setSsoProviders([]));
    }, 350);
    return () => clearTimeout(t);
  }, [email]);

  const handleLoginSuccess = (data) => {
    login(data);
    if (data.mfa && data.mfa.required && !data.mfa.enrolled && data.mfa.graceUntil) {
      toast(`Set up your authenticator app in Settings before ${new Date(data.mfa.graceUntil).toLocaleDateString()}.`, {
        icon: '🔐',
        duration: 7000,
      });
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

      if (data.requiresMfa && data.mfaToken) {
        setMfaChallenge(data);
        return;
      }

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

  const handleSigninSubmit = async (e) => {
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
      setFirstLoginError('Password must be at least 12 characters.');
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
          Authorization: `Bearer ${firstLoginData.token}`,
        },
        body: JSON.stringify({
          currentPassword: password,
          newPassword,
        }),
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

  const shakeSignupField = useCallback((fieldKey) => {
    setShakingField(fieldKey);
    setTimeout(() => setShakingField(null), 520);
  }, []);

  const handleSignupSubmit = async (e) => {
    e.preventDefault();
    if (submittingSignup || signupSuccess) return;

    const missing = [];
    if (!validSignupName) missing.push('name');
    if (!validSignupEmail) missing.push('email');
    if (!validSignupPassword) missing.push('password');
    if (!validSignupTerms) missing.push('terms');

    if (missing.length > 0) {
      const first = missing[0];
      setSignupTouched({ name: true, email: true, password: true, terms: true });
      shakeSignupField(first);
      if (first === 'name') nameInputRef.current?.focus();
      else if (first === 'email') signupEmailInputRef.current?.focus();
      else if (first === 'password') signupPasswordInputRef.current?.focus();
      else if (first === 'terms') termsInputRef.current?.focus();
      return;
    }

    setSubmittingSignup(true);
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: signupName.trim(),
          email: signupEmail.trim().toLowerCase(),
          password: signupPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create account.');
      }

      setSignupFlash(true);
      engineRef.current?.triggerFlash();

      setTimeout(() => {
        setSubmittingSignup(false);
        setSignupSuccess(true);
        toast.success('Account created successfully!');
      }, 550);
    } catch (err) {
      setSubmittingSignup(false);
      toast.error(err.message || 'Signup failed.');
      setSignupTouched((prev) => ({ ...prev, email: true }));
      shakeSignupField('email');
      signupEmailInputRef.current?.focus();
    }
  };

  const handleSignupReset = () => {
    setSignupName('');
    setSignupEmail('');
    setSignupPassword('');
    setSignupTerms(false);
    setSignupTouched({ name: false, email: false, password: false, terms: false });
    setSignupSuccess(false);
    setSubmittingSignup(false);
    setSignupFlash(false);
    engineRef.current?.reset();
  };

  const isLockedError = errorMessage && errorMessage.toLowerCase().includes('locked');

  return (
    <main className="sm-escena">
      {/* ── LEFT: Progressive Halftone Landscape Panel ── */}
      <aside
        ref={panelRef}
        className={`sm-panel ${signupSuccess ? 'is-exito' : ''}`}
        aria-hidden="true"
      >
        <canvas ref={canvasRef} className="sm-trama" />
        <i className="sm-brillo" />
        <i className={`sm-destello ${signupFlash ? 'is-vivo' : ''}`} />

        <div className="sm-panel-cab">
          <span className="sm-logo">
            <img src="/Marslab_RLogo_Alpha_BG.svg" alt="MarsLab Logo" className="w-5 h-5 object-contain" />
          </span>
          <b>MarsLab RMT</b>
        </div>

        {/* Animated Seal on Success */}
        <div className="sm-sello">
          <svg viewBox="0 0 96 96">
            <circle cx="48" cy="48" r="40" />
            <path d="M30 49l12.5 12.5L67 36" />
          </svg>
        </div>

        {/* Halftone Footnote Banner */}
        <p className="sm-panel-pie">
          <span>
            {mode === 'signup'
              ? signupSuccess
                ? 'All set. Welcome aboard.'
                : SIGNUP_CAPTIONS[completedSteps]
              : SIGNIN_CAPTIONS[0]}
          </span>
        </p>
      </aside>

      {/* ── RIGHT: Authentication Form Area ── */}
      <section className="sm-lado">
        <div className="sm-top-nav">
          {/* Mode Switcher: Sign In / Create Account */}
          <div className="sm-mode-switch">
            <button
              type="button"
              className={`sm-mode-btn ${mode === 'signin' ? 'is-active' : ''}`}
              onClick={() => {
                setMode('signin');
                setErrorMessage('');
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`sm-mode-btn ${mode === 'signup' ? 'is-active' : ''}`}
              onClick={() => {
                setMode('signup');
                setErrorMessage('');
              }}
            >
              Create Account
            </button>
          </div>

          {/* Theme Adaptive Toggle */}
          <button
            type="button"
            className="sm-theme-toggle"
            onClick={toggleTheme}
            title={`Switch to ${isDarkMode ? 'light' : 'dark'} mode`}
            aria-label="Toggle theme"
          >
            {isDarkMode ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-slate-700" />}
          </button>
        </div>

        <div className="sm-vistas">
          {/* ============================================================== */}
          {/* 1. SECOND FACTOR: authenticator code / first-time QR setup    */}
          {/* ============================================================== */}
          {mfaChallenge ? (
            <div className="sm-vista">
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
            </div>
          ) : /* 2. FIRST-TIME LOGIN / MANDATORY PASSWORD CHANGE */ firstLoginData ? (
            <div className="sm-vista">
              <h1>Set Permanent Password</h1>
              <p className="sm-sub">You signed in with a temporary password. Choose a permanent password to activate your account.</p>

              {firstLoginError && (
                <div className="sm-alert-error mt-4">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>{firstLoginError}</div>
                </div>
              )}

              <form onSubmit={handleFirstLoginSubmit} className="sm-form mt-4">
                <div className="sm-campo">
                  <label>New Permanent Password</label>
                  <div className="sm-entrada">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 12 characters"
                    />
                    <button
                      type="button"
                      className="sm-ver"
                      onClick={() => setShowNewPassword((s) => !s)}
                      aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="sm-campo">
                  <label>Confirm Permanent Password</label>
                  <div className="sm-entrada">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your new password"
                    />
                  </div>
                </div>

                <button type="submit" disabled={submittingFirstLogin} className="sm-enviar">
                  <span className="sm-enviar-t">
                    {submittingFirstLogin ? 'Saving Password…' : 'Activate Account & Enter RMT'}
                  </span>
                  {submittingFirstLogin && <i className="sm-giro" />}
                </button>
              </form>
            </div>
          ) : /* 3. FORGOT PASSWORD FLOW */ forgotPasswordOpen ? (
            <div className="sm-vista">
              <h1>Reset Password</h1>
              <p className="sm-sub">
                {resetMethod === 'code'
                  ? 'Confirm your identity with the code from your authenticator app.'
                  : 'Enter your registered work email to receive a password reset link.'}
              </p>

              <div className="sm-mode-switch mt-4 mb-2">
                <button
                  type="button"
                  className={`sm-mode-btn ${resetMethod === 'email' ? 'is-active' : ''}`}
                  onClick={() => setResetMethod('email')}
                >
                  Email Link
                </button>
                <button
                  type="button"
                  className={`sm-mode-btn ${resetMethod === 'code' ? 'is-active' : ''}`}
                  onClick={() => setResetMethod('code')}
                >
                  Authenticator Code
                </button>
              </div>

              {resetMethod === 'code' ? (
                <>
                  <ResetWithCode
                    initialIdentifier={forgotEmail || email}
                    onDone={() => { setForgotPasswordOpen(false); setResetMethod('email'); }}
                  />
                  <div className="mt-4 text-center">
                    <button
                      type="button"
                      onClick={() => { setForgotPasswordOpen(false); setResetMethod('email'); }}
                      className="text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
                    </button>
                  </div>
                </>
              ) : forgotSuccess ? (
                <div className="mt-4 space-y-4">
                  <div className="sm-alert-success">
                    <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                    <div>
                      If an account with <strong>{forgotEmail}</strong> exists, password reset instructions have been dispatched. Link valid for 15 minutes.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setForgotPasswordOpen(false); setForgotSuccess(false); }}
                    className="sm-alt-btn"
                  >
                    Return to Sign In
                  </button>
                </div>
              ) : (
                <form onSubmit={handleForgotSubmit} className="sm-form mt-4">
                  {forgotError && (
                    <div className="sm-alert-error">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>{forgotError}</div>
                    </div>
                  )}

                  <div className="sm-campo">
                    <label>Registered Email</label>
                    <div className="sm-entrada">
                      <input
                        type="email"
                        required
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        placeholder="you@company.com"
                      />
                    </div>
                  </div>

                  <button type="submit" disabled={submittingForgot} className="sm-enviar">
                    <span className="sm-enviar-t">
                      {submittingForgot ? 'Sending Reset Link…' : 'Send Reset Link'}
                    </span>
                    {submittingForgot && <i className="sm-giro" />}
                  </button>

                  <div className="text-center pt-2">
                    <button
                      type="button"
                      onClick={() => setForgotPasswordOpen(false)}
                      className="text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : /* 4. SIGN UP MODE (Progressive Halftone) */ mode === 'signup' ? (
            signupSuccess ? (
              <div className="sm-vista">
                <span className="sm-visto" aria-hidden="true">
                  <svg viewBox="0 0 48 48">
                    <circle cx="24" cy="24" r="21" />
                    <path d="M14.5 25l6.5 6.5L33.5 18" />
                  </svg>
                </span>
                <h1 tabIndex={-1}>Account created</h1>
                <p className="sm-sub">
                  We sent a confirmation email to <b>{signupEmail}</b> to verify your workspace access.
                </p>
                <div className="sm-acciones">
                  <button
                    className="sm-enviar sm-sin-envio"
                    type="button"
                    onClick={() => {
                      setEmail(signupEmail);
                      setMode('signin');
                      setSignupSuccess(false);
                    }}
                  >
                    <span className="sm-enviar-t">Sign In Now</span>
                  </button>
                  <button className="sm-reiniciar" type="button" onClick={handleSignupReset}>
                    Start over
                  </button>
                </div>
              </div>
            ) : (
              <div className="sm-vista">
                <h1>Create your account</h1>
                <p className="sm-sub">Four steps and the picture resolves into focus.</p>

                {/* Step Segments Indicator */}
                <div className="sm-pasos" aria-hidden="true">
                  <span className="sm-segs">
                    <i className={completedSteps >= 1 ? 'is-on' : ''} />
                    <i className={completedSteps >= 2 ? 'is-on' : ''} />
                    <i className={completedSteps >= 3 ? 'is-on' : ''} />
                    <i className={completedSteps >= 4 ? 'is-on' : ''} />
                  </span>
                  <span className="sm-n">
                    <b key={completedSteps} className="is-pop">
                      {completedSteps}
                    </b>{' '}
                    of 4
                  </span>
                </div>

                <form className="sm-form" onSubmit={handleSignupSubmit} noValidate>
                  {/* Field 1: Account name */}
                  <div
                    className={`sm-campo ${validSignupName ? 'is-hecho' : ''} ${
                      signupTouched.name && !validSignupName ? 'is-malo' : ''
                    } ${shakingField === 'name' ? 'is-sacude' : ''}`}
                  >
                    <label htmlFor="su-name">Account / Organization Name</label>
                    <div className="sm-entrada">
                      <input
                        ref={nameInputRef}
                        id="su-name"
                        type="text"
                        placeholder="e.g. Acme Studio"
                        autoComplete="organization"
                        value={signupName}
                        onChange={(e) => setSignupName(e.target.value)}
                        onBlur={() => setSignupTouched((p) => ({ ...p, name: true }))}
                      />
                      <i className="sm-ok" aria-hidden="true">
                        <svg viewBox="0 0 24 24"><path d="M6.5 12.5l3.6 3.6 7.4-8" /></svg>
                      </i>
                    </div>
                    <p className="sm-error">
                      {signupTouched.name && !validSignupName ? 'Please enter at least 3 characters.' : ''}
                    </p>
                  </div>

                  {/* Field 2: Email */}
                  <div
                    className={`sm-campo ${validSignupEmail ? 'is-hecho' : ''} ${
                      signupTouched.email && !validSignupEmail ? 'is-malo' : ''
                    } ${shakingField === 'email' ? 'is-sacude' : ''}`}
                  >
                    <label htmlFor="su-email">Work Email</label>
                    <div className="sm-entrada">
                      <input
                        ref={signupEmailInputRef}
                        id="su-email"
                        type="email"
                        placeholder="you@company.com"
                        autoComplete="email"
                        value={signupEmail}
                        onChange={(e) => setSignupEmail(e.target.value)}
                        onBlur={() => setSignupTouched((p) => ({ ...p, email: true }))}
                      />
                      <i className="sm-ok" aria-hidden="true">
                        <svg viewBox="0 0 24 24"><path d="M6.5 12.5l3.6 3.6 7.4-8" /></svg>
                      </i>
                    </div>
                    <p className="sm-error">
                      {signupTouched.email && !validSignupEmail ? 'Please enter a valid work email.' : ''}
                    </p>
                  </div>

                  {/* Field 3: Password */}
                  <div
                    className={`sm-campo sm-campo-clave ${validSignupPassword ? 'is-hecho' : ''} ${
                      signupTouched.password && !validSignupPassword ? 'is-malo' : ''
                    } ${shakingField === 'password' ? 'is-sacude' : ''}`}
                  >
                    <label htmlFor="su-pass">Password</label>
                    <div className="sm-entrada">
                      <input
                        ref={signupPasswordInputRef}
                        id="su-pass"
                        type={signupShowPassword ? 'text' : 'password'}
                        placeholder="Min. 8 characters with a number"
                        autoComplete="new-password"
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        onBlur={() => setSignupTouched((p) => ({ ...p, password: true }))}
                      />
                      <button
                        className="sm-ver"
                        type="button"
                        aria-label={signupShowPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setSignupShowPassword((p) => !p)}
                      >
                        <svg viewBox="0 0 24 24">
                          <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
                          <circle cx="12" cy="12" r="2.8" />
                          <path className="sm-ver-raya" d="M4 4l16 16" />
                        </svg>
                      </button>
                      <i className="sm-ok" aria-hidden="true">
                        <svg viewBox="0 0 24 24"><path d="M6.5 12.5l3.6 3.6 7.4-8" /></svg>
                      </i>
                    </div>

                    <div className="sm-fuerza" aria-hidden="true">
                      <i className={passwordStrength >= 1 ? 'is-on' : ''} />
                      <i className={passwordStrength >= 2 ? 'is-on' : ''} />
                      <i className={passwordStrength >= 3 ? 'is-on' : ''} />
                      <i className={passwordStrength >= 4 ? 'is-on' : ''} />
                      <span>{passwordStrengthLabel}</span>
                    </div>

                    <p className="sm-error">
                      {signupTouched.password && !validSignupPassword ? 'Use 8+ characters with numbers and letters.' : ''}
                    </p>
                  </div>

                  {/* Field 4: Terms checkbox */}
                  <label
                    className={`sm-acepto ${signupTouched.terms && !validSignupTerms ? 'is-malo' : ''} ${
                      shakingField === 'terms' ? 'is-sacude' : ''
                    }`}
                  >
                    <input
                      ref={termsInputRef}
                      type="checkbox"
                      checked={signupTerms}
                      onChange={(e) => {
                        setSignupTerms(e.target.checked);
                        setSignupTouched((p) => ({ ...p, terms: true }));
                      }}
                    />
                    <span className="sm-caja" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9" /></svg>
                    </span>
                    <span>I agree to the terms of service and privacy policy.</span>
                  </label>

                  {/* Submit Button */}
                  <button
                    className={`sm-enviar ${completedSteps === 4 ? 'is-listo' : ''} ${
                      submittingSignup ? 'is-carga' : ''
                    }`}
                    type="submit"
                    aria-disabled={completedSteps < 4}
                  >
                    <span className="sm-enviar-t">Create Account</span>
                    <i className="sm-giro" aria-hidden="true" />
                  </button>
                </form>
              </div>
            )
          ) : (
            /* ============================================================== */
            /* 5. STANDARD SIGN IN MODE                                       */
            /* ============================================================== */
            <div className="sm-vista">
              <h1>Sign in</h1>
              <p className="sm-sub">Enter your credentials to access your console or workspace.</p>

              {errorMessage && (
                <div className={`sm-alert-error mt-4 ${isLockedError ? 'border-red-600' : ''}`}>
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>{errorMessage}</div>
                </div>
              )}

              {signInMode === 'code' ? (
                <div className="mt-4">
                  <CodeSignIn
                    initialIdentifier={email}
                    onSuccess={(data) => {
                      if (data.mustChangePassword) { setFirstLoginData(data); return; }
                      handleLoginSuccess(data);
                    }}
                    onUsePassword={(id) => {
                      if (id) setEmail(id);
                      setErrorMessage('');
                      setSignInMode('password');
                    }}
                  />
                </div>
              ) : (
                <>
                  {ssoProviders.length > 0 && (
                    <div className="space-y-2 mt-4 mb-3">
                      {ssoProviders.map((p) => (
                        <a
                          key={p.id}
                          href={`/api/auth/sso/login?providerId=${p.id}&email=${encodeURIComponent(email)}`}
                          className="sm-alt-btn"
                        >
                          <Shield className="w-4 h-4 text-purple-500" /> Continue with {p.name}
                        </a>
                      ))}
                    </div>
                  )}

                  <form onSubmit={handleSigninSubmit} className="sm-form mt-4">
                    <div className="sm-campo">
                      <label htmlFor="si-email">Email or Username</label>
                      <div className="sm-entrada">
                        <input
                          id="si-email"
                          type="text"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="master@marslab.in or username"
                          autoComplete="username"
                        />
                      </div>
                    </div>

                    <div className="sm-campo sm-campo-clave">
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="si-pass">Password</label>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotEmail(email);
                            setForgotPasswordOpen(true);
                            setForgotError('');
                          }}
                          className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="sm-entrada">
                        <input
                          id="si-pass"
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          autoComplete="current-password"
                        />
                        <button
                          type="button"
                          className="sm-ver"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword((p) => !p)}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button type="submit" disabled={submitting} className="sm-enviar is-listo">
                      <span className="sm-enviar-t">
                        {submitting ? 'Signing in…' : 'Sign in'}
                      </span>
                      {submitting && <i className="sm-giro" />}
                    </button>
                  </form>

                  <div className="sm-divider">or</div>

                  <button
                    type="button"
                    onClick={() => { setErrorMessage(''); setSignInMode('code'); }}
                    className="sm-alt-btn"
                  >
                    <Smartphone className="w-4 h-4 text-purple-500" /> Sign in with authenticator code
                  </button>

                  {/* Demo Sandbox Quick-Logins */}
                  {demo.accounts?.length > 0 && (
                    <div className="sm-demo-box mt-5 p-3.5 rounded-xl border border-purple-500/30 bg-purple-950/20 dark:bg-purple-950/30">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                          Demo Profiles
                        </span>
                        <span className="text-[10px] text-amber-400 font-medium px-2 py-0.5 rounded bg-amber-400/10 border border-amber-400/20">
                          {demo.workspace}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {demo.accounts.map((a) => (
                          <div
                            key={a.email}
                            className="flex items-center justify-between gap-2 p-2 rounded-lg border border-zinc-800/80 bg-zinc-900/60 hover:border-purple-500/50 hover:bg-purple-950/20 transition-all duration-150 group"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setEmail(a.email);
                                setPassword(a.password);
                                setErrorMessage('');
                              }}
                              className="text-left min-w-0 flex-1 cursor-pointer"
                              title="Fill login form with this profile"
                            >
                              <div className="text-xs font-bold text-zinc-100 group-hover:text-purple-300 transition-colors">
                                {a.name || a.roleName || (a.role ? a.role.replace('_', ' ').toUpperCase() : 'User')}
                              </div>
                              <div className="text-[10px] text-zinc-400 truncate">{a.email}</div>
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => {
                                setEmail(a.email);
                                setPassword(a.password);
                                executeLogin(a.email, a.password);
                              }}
                              className="text-[11px] font-bold px-2.5 py-1 rounded-md bg-purple-600/30 hover:bg-purple-600 text-purple-200 hover:text-white border border-purple-500/40 hover:border-purple-400 transition-all disabled:opacity-50 cursor-pointer shadow-sm"
                            >
                              Sign in →
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="mt-5 text-center space-y-1">
                    <a
                      href="/user-manual/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block text-xs text-slate-500 hover:text-blue-500 dark:hover:text-blue-400 transition"
                    >
                      Need help? Open the user manual
                    </a>
                    <button
                      type="button"
                      onClick={() => setShowSupport(true)}
                      className="block w-full text-xs text-slate-500 hover:text-blue-500 dark:hover:text-blue-400 transition cursor-pointer"
                    >
                      Can't sign in? Contact support
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Support Request Modal */}
      {showSupport && <SupportRequestModal onClose={() => setShowSupport(false)} />}
    </main>
  );
}
