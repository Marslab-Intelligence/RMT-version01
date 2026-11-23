import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { AuthProvider } from './context/AuthContext.jsx';
import { DomainProvider } from './context/DomainContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { CurrencyProvider } from './context/CurrencyContext.jsx';
import { Toaster } from 'react-hot-toast';
import ConfirmHost from './components/ConfirmHost';
import TaskTray from './components/TaskTray';
import { applySavedTheme } from './components/themeChanger/themeApply';

// Theme Changer: re-apply the saved accent colour and display scale before anything renders
applySavedTheme();

// Clear stale chunk reload markers on clean app mount
try {
  sessionStorage.removeItem('chunk_reload');
  sessionStorage.removeItem('chunk_reload_count');
} catch (e) {
  // Ignore storage errors
}

// Handle Vite dynamic import preload errors when new deployments land. At most one reload per 10 s: if the asset is
// broken rather than stale, reloading again cannot fix it, and an unguarded reload here loops forever.
window.addEventListener('vite:preloadError', (event) => {
  const lastReload = sessionStorage.getItem('chunk_last_reload');
  const now = Date.now();
  if (lastReload && now - parseInt(lastReload, 10) < 10000) {
    console.error('Vite preload error persists after a reload; not reloading again.', event.payload);
    return;
  }
  console.warn('Vite preload error detected. Auto-refreshing application bundle...');
  event.preventDefault();
  sessionStorage.setItem('chunk_last_reload', now.toString());
  window.location.reload();
});

// Auto-recover from stale deployment script/chunk load errors & suppress external beacon bugs
window.addEventListener('error', (event) => {
  const msg = event?.message || event?.error?.message || '';
  if (
    msg.includes('startTime') ||
    msg.includes('reportAllChanges') ||
    (event?.filename && event.filename.includes('cloudflareinsights'))
  ) {
    event.preventDefault();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    return true;
  }

  if (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Expected a JavaScript-or-Wasm module script') ||
    msg.includes('Loading chunk') ||
    msg.includes('Script error')
  ) {
    const lastReload = sessionStorage.getItem('chunk_last_reload');
    const now = Date.now();
    if (!lastReload || now - parseInt(lastReload, 10) > 10000) {
      sessionStorage.setItem('chunk_last_reload', now.toString());
      window.location.reload();
    }
  }
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = String(event?.reason || '');
  if (
    reason.includes('Failed to fetch dynamically imported module') ||
    reason.includes('Expected a JavaScript-or-Wasm module script') ||
    reason.includes('Loading chunk')
  ) {
    const lastReload = sessionStorage.getItem('chunk_last_reload');
    const now = Date.now();
    if (!lastReload || now - parseInt(lastReload, 10) > 10000) {
      sessionStorage.setItem('chunk_last_reload', now.toString());
      window.location.reload();
    }
  }
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <CurrencyProvider>
          <DomainProvider>
            <App />
            <Toaster
              position="top-right"
              toastOptions={{
                duration: 4000,
                className: 'app-toast',
                style: {
                  background: 'var(--glass-surface-1, rgba(255,255,255,0.92))',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--glass-border-tint-primary)',
                  borderLeft: '4px solid var(--accent-primary)',
                  borderRadius: '14px',
                  backdropFilter: 'blur(18px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(18px) saturate(180%)',
                  boxShadow: 'var(--shadow-glass)',
                  fontSize: '13px',
                  fontWeight: 600,
                  padding: '10px 14px',
                  maxWidth: '420px',
                },
                success: { iconTheme: { primary: 'var(--accent-success)', secondary: '#fff' }, style: { borderLeft: '4px solid var(--accent-success)' } },
                error: { iconTheme: { primary: 'var(--accent-danger)', secondary: '#fff' }, style: { borderLeft: '4px solid var(--accent-danger)' } },
                loading: { iconTheme: { primary: 'var(--accent-primary)', secondary: '#fff' } },
              }}
            />
            <ConfirmHost />
            <TaskTray />
          </DomainProvider>
        </CurrencyProvider>
      </AuthProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
