import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, Shield, AlertTriangle, CheckCircle2, ArrowLeft, Smartphone, Sun, Moon } from 'lucide-react';
import toast from 'react-hot-toast';
import SupportRequestModal from '../components/auth/SupportRequestModal';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import MfaStep from '../components/auth/MfaStep';
import CodeSignIn from '../components/auth/CodeSignIn';
import ResetWithCode from '../components/auth/ResetWithCode';
import '../components/signup/signup.css';
import '../components/signup/authSwitch.css';
import AcidSquares from './AcidSquares';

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
            <form className="as-form is-signin" onSubmit={handleSigninSubmit}>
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

            {/* ── Demo Accounts (replaces self-service signup) ── */}
            <div className="as-form is-signup">
              <h2 className="as-title">Demo Accounts</h2>
              <p className="as-sub">
                Pick a role to explore RMT instantly{demo.workspace ? ` — ${demo.workspace}` : ''}.
              </p>

              {demo.accounts?.length > 0 ? (
                <div className="sm-demo-box" style={{ width: '100%', maxHeight: 320, overflowY: 'auto' }}>
                  <div className="space-y-1">
                    {demo.accounts.map((a) => (
                      <div
                        key={a.email}
                        className="sm-demo-item"
                        onClick={() => {
                          setEmail(a.email);
                          setPassword(a.password);
                          setErrorMessage('');
                          setMode('signin');
                        }}
                      >
                        <div>
                          <div className="font-semibold text-slate-800 dark:text-slate-100">{a.roleName || a.role}</div>
                          <div className="text-[10px] text-slate-500">{a.email}</div>
                        </div>
                        <span className="text-[10px] font-semibold text-brand-600 dark:text-brand-400">Select →</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="as-sub">No demo accounts are configured for this workspace.</p>
              )}

              <button
                type="button"
                className="as-link mt-2"
                onClick={() => { setMode('signin'); setErrorMessage(''); }}
              >
                Back to sign in
              </button>
            </div>
          </div>
        </div>

        <div className="as-panels">
          <div className="as-panel is-left">
            <div className="as-panel-content">
              {demo.accounts?.length > 0 ? (
                <>
                  <h3>Demo Accounts</h3>
                  <p>Pick a role to explore RMT instantly{demo.workspace ? ` — ${demo.workspace}` : ''}.</p>
                  <div className="as-demo-box">
                    {demo.accounts.map((a) => (
                      <div
                        key={a.email}
                        className="as-demo-item"
                        onClick={() => {
                          setEmail(a.email);
                          setPassword(a.password);
                          setErrorMessage('');
                        }}
                      >
                        <div className="as-demo-item-main">
                          <div className="as-demo-role">{a.roleName || a.role}</div>
                          <div className="as-demo-email">{a.email}</div>
                        </div>
                        <span className="as-demo-select">Select →</span>
                      </div>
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
          <div className="as-panel is-right">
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
