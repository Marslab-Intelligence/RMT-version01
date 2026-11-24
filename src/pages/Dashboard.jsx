import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { Navigate, Link } from 'react-router-dom';
import SuperAdminDashboard from './superadmin/SuperAdminDashboard';
import AdminDashboard from './admin/AdminDashboard';
import UserDashboard from './user/UserDashboard';
import CustomDashboardView from '../components/dashboard/CustomDashboardView';
import { LayoutGrid, Sparkles, Layers, Sliders } from 'lucide-react';

/**
 * Intelligent Role-Based Dashboard Dispatcher with Bespoke Custom Dashboard Engine.
 * Supports:
 * - Direct dispatch to standard role workspaces (CEO, Super Admin, Dept Admin, User)
 * - Dynamic Bespoke Custom Workspace with AI Intelligence Layer and persistent DB configuration
 * - Seamless 1-click header switcher between "Role Standard View" and "My Custom View (AI)"
 */
export default function Dashboard() {
  const { user, token, getValidToken, loading: authLoading } = useAuth();
  const [customConfig, setCustomConfig] = useState(null);
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [viewMode, setViewMode] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('view') === 'custom' ? 'custom' : 'standard';
    } catch {
      return 'standard';
    }
  });

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const loadConfig = async () => {
      if (!token) return;
      try {
        setLoadingConfig(true);
        const activeToken = (getValidToken ? await getValidToken() : null) || token;
        const r = await fetch('/api/dashboard/custom-config', {
          headers: { Authorization: `Bearer ${activeToken}` },
          signal: controller.signal,
        });
        if (r.ok) {
          const data = await r.json();
          if (isMounted && data?.config) {
            setCustomConfig(data.config);
          }
        }
      } catch {
        // fail silently for optional custom view
      } finally {
        if (isMounted) setLoadingConfig(false);
      }
    };

    loadConfig();

    return () => {
      isMounted = false;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [token]);

  if (authLoading) {
    return (
      <div className="min-h-[60vh] w-full flex items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-brand-500" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.role === 'ceo' && viewMode !== 'custom') {
    return <Navigate to="/ceo/dashboard" replace />;
  }

  return (
    <div className="w-full space-y-4">
      {/* ── TOP VIEW SWITCHER TOOLBAR ────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2.5 rounded-2xl bg-white/80 dark:bg-zinc-900/80 backdrop-blur-md border border-slate-200/80 dark:border-white/10 shadow-xs mb-2">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-zinc-800 text-xs font-bold w-fit">
          <button
            type="button"
            onClick={() => setViewMode('standard')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition cursor-pointer ${
              viewMode === 'standard'
                ? 'bg-white dark:bg-zinc-900 text-brand-600 dark:text-brand-400 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Role Standard View</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('custom')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition cursor-pointer ${
              viewMode === 'custom'
                ? 'bg-white dark:bg-zinc-900 text-brand-600 dark:text-brand-400 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-brand-500" />
            <span>My Custom View</span>
            <span className="px-1.5 py-0.2 text-[9px] font-black uppercase rounded bg-brand-500/15 text-brand-600 dark:text-brand-400">
              AI
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {customConfig?.isEnabled && viewMode === 'custom' && (
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Custom Active
            </span>
          )}

          <Link
            to="/settings?tab=custom_dashboard"
            className="text-xs px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 transition flex items-center gap-1.5 font-medium"
            title="Configure widgets, templates, and AI prompts in Settings"
          >
            <Sliders className="w-3.5 h-3.5 text-slate-400" />
            <span>Customize Dashboard</span>
          </Link>
        </div>
      </div>

      {/* ── ACTIVE VIEW RENDER ─────────────────────────────────────────────── */}
      {viewMode === 'custom' ? (
        loadingConfig && !customConfig ? (
          <div className="min-h-[50vh] w-full flex items-center justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-500" />
          </div>
        ) : (
          <CustomDashboardView
            customConfig={customConfig}
            onSwitchToStandard={() => setViewMode('standard')}
          />
        )
      ) : user.role === 'super_admin' ? (
        <SuperAdminDashboard />
      ) : user.role === 'dept_admin' ? (
        <AdminDashboard />
      ) : (
        <UserDashboard />
      )}
    </div>
  );
}
