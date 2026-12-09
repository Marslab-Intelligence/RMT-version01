import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, User, Shield, AlertTriangle, CheckCircle2, ArrowLeft, Smartphone, Sun, Moon } from 'lucide-react';
import toast from 'react-hot-toast';
import SupportRequestModal from '../components/auth/SupportRequestModal';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { readBrowserLocation, setSessionLocationSharing } from '../lib/browserLocation';
import MfaStep from '../components/auth/MfaStep';
import CodeSignIn from '../components/auth/CodeSignIn';
import ResetWithCode from '../components/auth/ResetWithCode';
import '../components/signup/signup.css';
import '../components/signup/authSwitch.css';
import AcidSquares from './AcidSquares';

export default function Login({ initialMode = 'signin', isDemo = false }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { login } = useAuth();
  const { isDarkMode, toggleTheme } = useTheme();

  const isDemoMode = isDemo || location.pathname.includes('/demo') || searchParams.get('demo') === '1';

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
  const [locationSession, setLocationSession] = useState(null);
  const [sharingLocation, setSharingLocation] = useState(false);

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
  const [submittingSignup, setSubmittingSignup] = useState(false);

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

  const enterWorkspace = (data) => {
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

  const handleLoginSuccess = (data) => {
    setSessionLocationSharing(null);
    if (data.sessionLocationLogId && window.isSecureContext && navigator.geolocation &&
      ['user', 'dept_admin', 'super_admin'].includes(data.user?.role)) {
      setLocationSession(data);
    } else {
      enterWorkspace(data);
    }
  };

  const shareSessionLocation = async () => {
    if (sharingLocation) return;
    setSharingLocation(true);
    const location = await readBrowserLocation();
    try {
      const response = await fetch(`/api/auth/session-location/${locationSession.sessionLocationLogId}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${locationSession.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(location),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error('Session location was not saved.');
      if (location.status === 'browser') setSessionLocationSharing(locationSession.user.id);
      if (location.status === 'denied') toast('Location permission was denied. You’re signed in.');
      else if (location.status !== 'browser') toast('Your browser could not get a location. You’re signed in.');
    } catch {
      toast.error('Your sign-in location could not be saved.');
    } finally {
      enterWorkspace(locationSession);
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
  };

  const isLockedError = errorMessage && errorMessage.toLowerCase().includes('locked');

  const ThemeToggle = (
    <button
      type="button"
      className="sm-theme-toggle"
      onClick={toggleTheme}
      title={`Switch to ${isDarkMode ? 'light' : 'dark'} mode`}
      aria-label="Toggle theme"
    >
      {isDarkMode ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-slate-700" />}
    </button>
  );

  if (locationSession) {
    return (
      <main className="sm-escena">
        <section className="sm-lado">
          <div className="sm-top-nav">{ThemeToggle}</div>
          <div className="sm-vistas">
            <div className="sm-vista">
              <h1>Share your browser location?</h1>
              <p className="sm-sub">
                Your workspace administrators can see your device location for this sign-in and when you sign
                out from this tab. You can continue without sharing.
              </p>
              <div className="sm-form mt-4">
                <button type="button" className="sm-enviar" onClick={shareSessionLocation} disabled={sharingLocation}>
                  {sharingLocation ? 'Getting your location…' : 'Share location and continue'}
                </button>
                <button type="button" className="as-link" onClick={() => enterWorkspace(locationSession)} disabled={sharingLocation}>
                  Continue without sharing
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>
    );
  }

  // ============================================================
  // Full-width step screens: second factor, mandatory password
  // change, and the forgot-password flow. These don't fit inside
  // the small sliding card, so they keep the earlier centered layout.
  // ============================================================
  if (mfaChallenge || firstLoginData || forgotPasswordOpen) {
    return (
      <main className="sm-escena">
        <section className="sm-lado">
          <div className="sm-top-nav">{ThemeToggle}</div>

          <div className="sm-vistas">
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
            ) : firstLoginData ? (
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
            ) : (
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
            )}
          </div>
        </section>

        {showSupport && <SupportRequestModal onClose={() => setShowSupport(false)} />}
      </main>
    );
  }

  // ============================================================
  // Sliding Sign In / Create Account card
  // ============================================================
  return (
    <main className="as-scene">
      <div className="as-bg">
        <AcidSquares
          color={isDarkMode ? '#120f17' : '#faf7fb'}
          accentColor="#ff4fb8"
          secondaryColor="#3b6bff"
          tileSize={1}
          gap={0.12}
          roundness={0.25}
          rotation={35}
          waves={1}
          pulse={1}
          lighting="split"
          tilt={0.7}
          grain={0.12}
          intro={true}
          mouseInteraction={true}
          lightMode={!isDarkMode}
        />
      </div>
      <div className="as-brand">
        <img src="/marslab_logo.svg" alt="MarsLab Logo" className="as-brand-logo" />
      </div>
      <div className="as-top-nav">{ThemeToggle}</div>

      <div className={`as-card ${mode === 'signup' ? 'is-signup-mode' : ''}`}>
        <div className="as-forms">
          <div className="as-stack">
            {/* ── Sign in ── */}
            <form className="as-form is-signin" onSubmit={handleSigninSubmit} inert={mode === 'signup' ? '' : undefined}>
              <h2 className="as-title">Sign in</h2>
              <p className="as-sub">Access your console or workspace.</p>

              {errorMessage && (
                <div className={`sm-alert-error ${isLockedError ? 'border-red-600' : ''}`} style={{ width: '100%' }}>
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>{errorMessage}</div>
                </div>
              )}

              {signInMode === 'code' ? (
                <div style={{ width: '100%' }}>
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
                    <div className="space-y-2" style={{ width: '100%' }}>
                      {ssoProviders.map((p) => (
                        <a
                          key={p.id}
                          href={`/api/auth/sso/login?providerId=${p.id}&email=${encodeURIComponent(email)}`}
                          className="sm-alt-btn"
                        >
                          <Shield className="w-4 h-4 text-brand-500" /> Continue with {p.name}
                        </a>
                      ))}
                    </div>
                  )}

                  <div className="as-field">
                    <Mail />
                    <input
                      type="text"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email or username"
                      autoComplete="username"
                    />
                  </div>

                  <div className="as-field">
                    <Lock />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      className="as-field-toggle"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((p) => !p)}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <div className="as-row">
                    <span />
                    <button
                      type="button"
                      className="as-link"
                      onClick={() => {
                        setForgotEmail(email);
                        setForgotPasswordOpen(true);
                        setForgotError('');
                      }}
                    >
                      Forgot password?
                    </button>
                  </div>

                  <button type="submit" disabled={submitting} className="as-btn">
                    {submitting ? 'Signing in…' : 'Sign in'}
                  </button>

                  <div className="sm-divider" style={{ width: '100%' }}>or</div>

                  <button
                    type="button"
                    onClick={() => { setErrorMessage(''); setSignInMode('code'); }}
                    className="sm-alt-btn"
                  >
                    <Smartphone className="w-4 h-4 text-brand-500" /> Sign in with authenticator code
                  </button>

                  <div className="mt-2 text-center space-y-1" style={{ width: '100%' }}>
                    <a
                      href="/user-manual/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block text-xs text-slate-500 hover:text-brand-600 dark:hover:text-brand-400 transition"
                    >
                      Need help? Open the user manual
                    </a>
                    <button
                      type="button"
                      onClick={() => setShowSupport(true)}
                      className="block w-full text-xs text-slate-500 hover:text-brand-600 dark:hover:text-brand-400 transition cursor-pointer"
                    >
                      Can't sign in? Contact support
                    </button>
                  </div>
                </>
              )}
            </form>

            {/* ── Create account ── */}
            <form className="as-form is-signup" onSubmit={handleSignupSubmit} noValidate inert={mode === 'signin' ? '' : undefined}>
              {signupSuccess ? (
                <>
                  <span className="sm-visto" aria-hidden="true">
                    <svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" /><path d="M14.5 25l6.5 6.5L33.5 18" /></svg>
                  </span>
                  <h2 className="as-title" tabIndex={-1}>Account created</h2>
                  <p className="as-sub">
                    Your account for <b>{signupEmail}</b> is ready. Sign in to continue.
                  </p>
                  <button
                    type="button"
                    className="as-btn"
                    onClick={() => {
                      setEmail(signupEmail);
                      setMode('signin');
                      setSignupSuccess(false);
                    }}
                  >
                    Sign In Now
                  </button>
                  <button type="button" className="as-link mt-2" onClick={handleSignupReset}>
                    Start over
                  </button>
                </>
              ) : (
                <>
                  <h2 className="as-title">Create account</h2>
                  <p className="as-sub">Set up your workspace in a minute.</p>

                  <div className={`as-field ${shakingField === 'name' ? 'is-shake' : ''}`}>
                    <User />
                    <input
                      ref={nameInputRef}
                      type="text"
                      placeholder="Organization name"
                      autoComplete="organization"
                      value={signupName}
                      onChange={(e) => setSignupName(e.target.value)}
                      onBlur={() => setSignupTouched((p) => ({ ...p, name: true }))}
                    />
                  </div>
                  {signupTouched.name && !validSignupName && (
                    <p className="as-error">Please enter at least 3 characters.</p>
                  )}

                  <div className={`as-field ${shakingField === 'email' ? 'is-shake' : ''}`}>
                    <Mail />
                    <input
                      ref={signupEmailInputRef}
                      type="email"
                      placeholder="Work email"
                      autoComplete="email"
                      value={signupEmail}
                      onChange={(e) => setSignupEmail(e.target.value)}
                      onBlur={() => setSignupTouched((p) => ({ ...p, email: true }))}
                    />
                  </div>
                  {signupTouched.email && !validSignupEmail && (
                    <p className="as-error">Please enter a valid work email.</p>
                  )}

                  <div className={`as-field ${shakingField === 'password' ? 'is-shake' : ''}`}>
                    <Lock />
                    <input
                      ref={signupPasswordInputRef}
                      type={signupShowPassword ? 'text' : 'password'}
                      placeholder="Password"
                      autoComplete="new-password"
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      onBlur={() => setSignupTouched((p) => ({ ...p, password: true }))}
                    />
                    <button
                      type="button"
                      className="as-field-toggle"
                      aria-label={signupShowPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setSignupShowPassword((p) => !p)}
                    >
                      {signupShowPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {signupPassword && (
                    <div className="sm-fuerza" style={{ width: '100%' }}>
                      <i className={passwordStrength >= 1 ? 'is-on' : ''} />
                      <i className={passwordStrength >= 2 ? 'is-on' : ''} />
                      <i className={passwordStrength >= 3 ? 'is-on' : ''} />
                      <i className={passwordStrength >= 4 ? 'is-on' : ''} />
                      <span>{passwordStrengthLabel}</span>
                    </div>
                  )}
                  {signupTouched.password && !validSignupPassword && (
                    <p className="as-error">Use 8+ characters with numbers and letters.</p>
                  )}

                  <label className={`as-terms ${shakingField === 'terms' ? 'is-shake' : ''}`}>
                    <input
                      ref={termsInputRef}
                      type="checkbox"
                      checked={signupTerms}
                      onChange={(e) => {
                        setSignupTerms(e.target.checked);
                        setSignupTouched((p) => ({ ...p, terms: true }));
                      }}
                    />
                    <span>I agree to the terms of service and privacy policy.</span>
                  </label>

                  <button type="submit" disabled={submittingSignup} className="as-btn">
                    {submittingSignup ? 'Creating account…' : 'Create account'}
                  </button>
                </>
              )}
            </form>
          </div>
        </div>

        <div className="as-panels">
          <div className="as-panel is-left" inert={mode === 'signup' ? '' : undefined}>
            <div className="as-panel-content">
              {isDemoMode && demo.accounts?.length > 0 ? (
                <>
                  <h3>Demo Accounts</h3>
                  <p>Pick a role to explore RMT instantly{demo.workspace ? ` — ${demo.workspace}` : ''}.</p>
                  <div className="as-demo-box">
                    {demo.accounts.map((a) => (
                      <button
                        key={a.email}
                        type="button"
                        className="as-demo-item"
                        onClick={() => {
                          setEmail(a.email);
                          setPassword(a.password);
                          setErrorMessage('');
                        }}
                      >
                        <span className="as-demo-item-main">
                          <span className="as-demo-role">{a.name || a.roleName || (a.role ? a.role.replace('_', ' ') : 'User')}</span>
                          <span className="as-demo-email">{a.email}</span>
                        </span>
                        <span className="as-demo-select" aria-hidden="true">Select →</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <h3>New here?</h3>
                  <p>Create your workspace account and start automating renewals in minutes.</p>
                  <button
                    type="button"
                    className="as-btn-ghost"
                    onClick={() => { setMode('signup'); setErrorMessage(''); }}
                  >
                    Sign up
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="as-panel is-right" inert={mode === 'signin' ? '' : undefined}>
            <div className="as-panel-content">
              <h3>One of us?</h3>
              <p>Sign in to pick up right where you left off.</p>
              <button
                type="button"
                className="as-btn-ghost"
                onClick={() => { setMode('signin'); setErrorMessage(''); }}
              >
                Sign in
              </button>
            </div>
          </div>
        </div>
      </div>

      {showSupport && <SupportRequestModal onClose={() => setShowSupport(false)} />}
    </main>
  );
}
