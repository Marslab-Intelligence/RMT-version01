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

// Suppress errors from the external analytics beacon.
window.addEventListener('error', (event) => {
  const msg = event?.message || event?.error?.message || '';
  if (msg.includes('startTime') || msg.includes('reportAllChanges') ||
      event?.filename?.includes('cloudflareinsights')) {
    event.preventDefault();
    event.stopImmediatePropagation();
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
