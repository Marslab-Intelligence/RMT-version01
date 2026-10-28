import React, { useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Save, User, Shield, Settings as SettingsIcon, KeyRound, Zap, Camera, Trash2, Sun, Moon, Palette, PanelLeft, LogOut, LifeBuoy, Monitor, Check, LayoutGrid, Coins, Globe2, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import StatusBadge from '../components/common/StatusBadge';
import MfaSettingsCard from '../components/auth/MfaSettingsCard';
import MfaPolicyCard from '../components/auth/MfaPolicyCard';
import { useTheme } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import Support from './Support';
import CustomDashboardStudio from '../components/dashboard/CustomDashboardStudio';
import { ChangeEmailCard, OwnershipCard, DevicesCard } from '../components/auth/AccountSecurityCards';
import { useSearchParams } from 'react-router-dom';
import { confirmDialog } from '../components/ConfirmHost';
import { ThemeAccentPicker, ThemeSlider, ThemeChangerStudio } from '../components/themeChanger';

const ROLE_LABEL = { super_admin: 'Super Admin', dept_admin: 'Department Admin', user: 'Team User', ceo: 'CEO / Executive', infra_manager: 'Infra Manager' };

// Centre-crop to a square and shrink to 256px so the stored picture stays tiny (about 10–20 KB)
function fileToAvatar(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const size = Math.min(img.width, img.height);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 256, 256);
      ctx.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 256, 256);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture we can read.')); };
    img.src = url;
  });
}

export default function Settings() {
  const { user, token, setUser, logout } = useAuth();
  const { isDarkMode, setTheme, themeMode, setThemeMode } = useTheme();
  const { currency, setCurrency, availableCurrencies, currencyConfig } = useCurrency();
  const [params] = useSearchParams();
  const [activeTab, setActiveTab] = useState(['profile', 'appearance', 'custom_dashboard', 'security', 'support', 'system', 'theme_changer', 'sintonia'].includes(params.get('tab')) ? (params.get('tab') === 'sintonia' ? 'theme_changer' : params.get('tab')) : 'profile');
  const fileRef = useRef(null);
  const [nameDraft, setNameDraft] = useState(user?.fullName || '');
  const [savingName, setSavingName] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState(() => { try { return localStorage.getItem('sidebar_pinned') !== 'false'; } catch { return true; } });
  const [passData, setPassData] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [loading, setLoading] = useState(false);
  const [schedulerLoading, setSchedulerLoading] = useState(false);

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (passData.newPassword !== passData.confirmPassword) {
      return toast.error('New passwords do not match');
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ currentPassword: passData.currentPassword, newPassword: passData.newPassword })
      });
      if (res.ok) {
        toast.success('Password updated successfully');
        setPassData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      } else {
        const err = await res.json();
        toast.error(err.error || 'Failed to update password');
      }
    } catch (err) {
      toast.error('Network error');
    } finally {
      setLoading(false);
    }
  };

  const authFetch = async (path, method, body) => {
    const res = await fetch(`/api/auth${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  };

  const saveName = async (e) => {
    e.preventDefault();
    setSavingName(true);
    try {
      const data = await authFetch('/profile', 'PUT', { fullName: nameDraft });
      setUser((u) => ({ ...u, fullName: data.fullName }));
      toast.success('Your name was updated.');
    } catch (err) { toast.error(err.message); } finally { setSavingName(false); }
  };

  const onPickPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast.error('Please choose a PNG, JPG or WebP picture.');
    setPhotoBusy(true);
    try {
      const dataUrl = await fileToAvatar(file);
      const data = await authFetch('/profile/avatar', 'PUT', { dataUrl });
      setUser((u) => ({ ...u, avatarUrl: data.avatarUrl }));
      toast.success('Profile picture updated.');
    } catch (err) { toast.error(err.message); } finally { setPhotoBusy(false); }
  };

  const removePhoto = async () => {
    if (!(await confirmDialog({ title: 'Remove your profile picture?', message: 'Your initials will be shown instead.', confirmText: 'Remove', tone: 'danger' }))) return;
    setPhotoBusy(true);
    try { await authFetch('/profile/avatar', 'DELETE'); setUser((u) => ({ ...u, avatarUrl: null })); toast.success('Profile picture removed.'); }
    catch (err) { toast.error(err.message); } finally { setPhotoBusy(false); }
  };

  const setPinned = (v) => { setSidebarPinned(v); try { localStorage.setItem('sidebar_pinned', String(v)); } catch { /* ignore */ } toast.success(v ? 'The sidebar will stay open.' : 'The sidebar will collapse to icons.'); };

  const triggerScheduler = async () => {
    setSchedulerLoading(true);
    try {
      const res = await fetch('/api/dashboard/trigger-scheduler', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        toast.success('Scheduler triggered. Emails will process in background.');
      } else {
        toast.error('Failed to trigger scheduler');
      }
    } catch (err) {
      toast.error('Failed to trigger scheduler');
    } finally {
      setSchedulerLoading(false);
    }
  };

  const getInitials = (name) => {
    if (!name) return 'U';
    return name
      .split(' ')
      .map(n => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();
  };

  return (
    <div className="w-full space-y-8 animate-fade-in pb-16">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-brand-500/10 text-brand-600 dark:text-brand-400 rounded-xl border border-brand-500/20 shadow-sm">
              <SettingsIcon className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">Account & System Settings</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                Your own profile, appearance, sign-in security and support.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        {/* Navigation Sidebar Tabs */}
        <div className="md:col-span-1 space-y-2">
          <button
            onClick={() => setActiveTab('profile')}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl font-bold text-xs transition-all border text-left ${
              activeTab === 'profile'
                ? 'bg-white/80 dark:bg-slate-900/80 text-brand-600 dark:text-brand-400 border-brand-500/30 shadow-md backdrop-blur-xl'
                : 'bg-white/40 dark:bg-white/5 text-slate-600 dark:text-slate-400 border-transparent hover:bg-white/60 dark:hover:bg-white/10'
            }`}
          >
            <User className="w-4 h-4 flex-shrink-0" />
            <span>My Profile</span>
          </button>

          <button
            onClick={() => setActiveTab('appearance')}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl font-bold text-xs transition-all border text-left ${
              activeTab === 'appearance'
                ? 'bg-white/80 dark:bg-slate-900/80 text-brand-600 dark:text-brand-400 border-brand-500/30 shadow-md backdrop-blur-xl'
                : 'bg-white/40 dark:bg-white/5 text-slate-600 dark:text-slate-400 border-transparent hover:bg-white/60 dark:hover:bg-white/10'
            }`}
          >
            <Palette className="w-4 h-4 flex-shrink-0" />
            <span>Appearance</span>
          </button>

          <button
            onClick={() => setActiveTab('custom_dashboard')}
            className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl font-bold text-xs transition-all border text-left ${
              activeTab === 'custom_dashboard'
                ? 'bg-white/80 dark:bg-slate-900/80 text-brand-600 dark:text-brand-400 border-brand-500/30 shadow-md backdrop-blur-xl'
                : 'bg-white/40 dark:bg-white/5 text-slate-600 dark:text-slate-400 border-transparent hover:bg-white/60 dark:hover:bg-white/10'
            }`}
          >
            <div className="flex items-center gap-3">
              <LayoutGrid className="w-4 h-4 flex-shrink-0" />
              <span>Custom Dashboard</span>
            </div>
            <span className="px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider bg-brand-500/15 text-brand-600 dark:text-brand-400 rounded-md border border-brand-500/30">
              AI
            </span>
          </button>

          <button
            onClick={() => setActiveTab('theme_changer')}
            className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl font-bold text-xs transition-all border text-left ${
              activeTab === 'theme_changer' || activeTab === 'sintonia'
                ? 'bg-white/80 dark:bg-slate-900/80 text-brand-600 dark:text-brand-400 border-brand-500/30 shadow-md backdrop-blur-xl'
                : 'bg-white/40 dark:bg-white/5 text-slate-600 dark:text-slate-400 border-transparent hover:bg-white/60 dark:hover:bg-white/10'
            }`}
          >
            <div className="flex items-center gap-3">
              <Palette className="w-4 h-4 flex-shrink-0 text-brand-500" />
              <span>Theme Changer</span>
            </div>
            <span className="px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider bg-brand-500/15 text-brand-600 dark:text-brand-400 rounded-md border border-brand-500/30">
              NEW
            </span>
          </button>

          <button
            onClick={() => setActiveTab('security')}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl font-bold text-xs transition-all border text-left ${
              activeTab === 'security'
                ? 'bg-white/80 dark:bg-slate-900/80 text-brand-600 dark:text-brand-400 border-brand-500/30 shadow-md backdrop-blur-xl'
                : 'bg-white/40 dark:bg-white/5 text-slate-600 dark:text-slate-400 border-transparent hover:bg-white/60 dark:hover:bg-white/10'
            }`}
          >
            <Shield className="w-4 h-4 flex-shrink-0" />
            <span>Security & Sign-in</span>
          </button>

          <button
            onClick={() => setActiveTab('support')}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl font-bold text-xs transition-all border text-left ${
              activeTab === 'support'
                ? 'bg-white/80 dark:bg-slate-900/80 text-brand-600 dark:text-brand-400 border-brand-500/30 shadow-md backdrop-blur-xl'
                : 'bg-white/40 dark:bg-white/5 text-slate-600 dark:text-slate-400 border-transparent hover:bg-white/60 dark:hover:bg-white/10'
            }`}
          >
            <LifeBuoy className="w-4 h-4 flex-shrink-0" />
            <span>Support</span>
          </button>

          {user?.role === 'super_admin' && (
            <button
              onClick={() => setActiveTab('system')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl font-bold text-xs transition-all border text-left ${
                activeTab === 'system'
                  ? 'bg-white/80 dark:bg-slate-900/80 text-brand-600 dark:text-brand-400 border-brand-500/30 shadow-md backdrop-blur-xl'
                  : 'bg-white/40 dark:bg-white/5 text-slate-600 dark:text-slate-400 border-transparent hover:bg-white/60 dark:hover:bg-white/10'
              }`}
            >
              <Zap className="w-4 h-4 flex-shrink-0" />
              <span>Organisation (Super Admin)</span>
            </button>
          )}
        </div>

        {/* Content Area */}
        <div className="md:col-span-3 space-y-6">
          {activeTab === 'profile' && (
            <>
              <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl">
                <div className="flex items-center justify-between pb-4 mb-6 border-b border-slate-200/60 dark:border-white/10">
                  <div className="flex items-center gap-2">
                    <User className="w-5 h-5 text-brand-500" />
                    <div>
                      <h2 className="text-base font-black text-slate-900 dark:text-white">My Profile</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Your picture and name, shown across RMT.</p>
                    </div>
                  </div>
                  <StatusBadge status={user?.role || 'user'} size="xs" />
                </div>

                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
                  <div className="flex flex-col items-center gap-3">
                    <div
                      className="w-28 h-28 rounded-3xl overflow-hidden flex items-center justify-center text-white text-3xl font-black shadow-xl ring-4 ring-brand-500/20"
                      style={{ backgroundColor: user?.avatarColor || '#4f91a8' }}
                    >
                      {user?.avatarUrl ? <img src={user.avatarUrl} alt="Your profile" className="w-full h-full object-cover" /> : getInitials(user?.fullName)}
                    </div>
                    <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPickPhoto} />
                    <div className="flex gap-2">
                      <button type="button" disabled={photoBusy} onClick={() => fileRef.current?.click()} className="btn-primary !py-1.5 !px-3 text-xs flex items-center gap-1.5">
                        <Camera className="w-3.5 h-3.5" /> {user?.avatarUrl ? 'Change photo' : 'Add photo'}
                      </button>
                      {user?.avatarUrl && (
                        <button type="button" disabled={photoBusy} onClick={removePhoto} className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 text-rose-600">
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </button>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400 text-center max-w-[11rem]">PNG, JPG or WebP. It is cropped to a square automatically.</p>
                  </div>

                  <div className="flex-1 w-full space-y-4">
                    <form onSubmit={saveName} className="space-y-2">
                      <label className="label">Full name</label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} required minLength={2} maxLength={80} className="input-field flex-1" />
                        <button type="submit" disabled={savingName || nameDraft.trim() === (user?.fullName || '')} className="btn-primary whitespace-nowrap flex items-center gap-1.5 justify-center">
                          <Save className="w-4 h-4" /> {savingName ? 'Saving…' : 'Save name'}
                        </button>
                      </div>
                    </form>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {[['Email', user?.email], ['Username', user?.username], ['Role', ROLE_LABEL[user?.role] || user?.role], ['Department', user?.departmentName || user?.categoryName || 'All departments']].map(([k, v]) => (
                        <div key={k} className="p-3 rounded-xl bg-slate-50/70 dark:bg-slate-950/40 border border-slate-200/60 dark:border-white/5 min-w-0">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">{k}</span>
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate block" title={v || ''}>{v || '—'}</span>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-400">To change your sign-in email, open Security & Sign-in. Username and role are managed by your Super Admin.</p>
                  </div>
                </div>
              </div>
            </>
          )}

          {activeTab === 'appearance' && (
            <>
              <div className="card p-6 sm:p-7 border-slate-200/80 dark:border-white/10 shadow-xl bg-white dark:bg-slate-900/90 rounded-2xl">
                <div className="mb-6">
                  <h2 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">Appearance & Theme Preferences</h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                    Select how the RMT workspace renders on your device. Choose Light, Dark, or automatically match your operating system theme.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-5">
                  {/* Card 1: Light Mode */}
                  <button
                    type="button"
                    onClick={() => setThemeMode('light')}
                    className={`group relative text-left p-4 sm:p-5 rounded-2xl border-2 transition-all duration-200 cursor-pointer flex flex-col justify-between ${
                      themeMode === 'light'
                        ? 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-500/[0.02] shadow-sm'
                        : 'border-slate-200/90 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 bg-white dark:bg-slate-900/40'
                    }`}
                  >
                    {/* Light Preview Wireframe */}
                    <div className="w-full h-28 sm:h-32 rounded-xl bg-slate-100/90 border border-slate-200/90 p-3 sm:p-3.5 flex flex-col justify-between mb-4 overflow-hidden relative">
                      <div className="flex items-center justify-between">
                        <div className="w-9 h-2 rounded-full bg-[#0284c7]" />
                        <div className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 mt-auto">
                        <div className="flex-1 h-7 bg-white rounded-full border border-slate-200 px-3 flex items-center shadow-xs">
                          <div className="w-24 h-1.5 rounded-full bg-slate-300" />
                        </div>
                        <div className="w-7 h-7 rounded-full bg-slate-50 border border-slate-200 shrink-0" />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Sun className="w-4 h-4 text-amber-500 fill-amber-500/20" />
                          <span className="text-sm font-bold text-slate-900 dark:text-white">Light Mode</span>
                        </div>
                        {themeMode === 'light' && (
                          <div className="w-5 h-5 rounded-full bg-blue-500 flex items-center justify-center shrink-0 shadow-xs">
                            <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                          </div>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                        Crisp, high-contrast bright canvas ideal for well-lit workspaces.
                      </p>
                    </div>
                  </button>

                  {/* Card 2: Dark Mode */}
                  <button
                    type="button"
                    onClick={() => setThemeMode('dark')}
                    className={`group relative text-left p-4 sm:p-5 rounded-2xl border-2 transition-all duration-200 cursor-pointer flex flex-col justify-between ${
                      themeMode === 'dark'
                        ? 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-500/[0.02] shadow-sm'
                        : 'border-slate-200/90 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 bg-white dark:bg-slate-900/40'
                    }`}
                  >
                    {/* Dark Preview Wireframe */}
                    <div className="w-full h-28 sm:h-32 rounded-xl bg-[#090D16] border border-slate-800 p-3 sm:p-3.5 flex flex-col justify-between mb-4 overflow-hidden relative">
                      <div className="flex items-center justify-between">
                        <div className="w-9 h-2 rounded-full bg-[#38bdf8]" />
                        <div className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-700" />
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-700" />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 mt-auto">
                        <div className="flex-1 h-7 bg-[#131A29] rounded-full border border-slate-700/60 px-3 flex items-center shadow-xs">
                          <div className="w-24 h-1.5 rounded-full bg-slate-600" />
                        </div>
                        <div className="w-7 h-7 rounded-full bg-[#131A29] border border-slate-700/60 shrink-0" />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Moon className="w-4 h-4 text-sky-400 fill-sky-400/20" />
                          <span className="text-sm font-bold text-slate-900 dark:text-white">Dark Mode</span>
                        </div>
                        {themeMode === 'dark' && (
                          <div className="w-5 h-5 rounded-full bg-blue-500 flex items-center justify-center shrink-0 shadow-xs">
                            <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                          </div>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                        Sleek cosmic dark palette with reduced eye fatigue and deep contrast.
                      </p>
                    </div>
                  </button>

                  {/* Card 3: System Default */}
                  <button
                    type="button"
                    onClick={() => setThemeMode('system')}
                    className={`group relative text-left p-4 sm:p-5 rounded-2xl border-2 transition-all duration-200 cursor-pointer flex flex-col justify-between ${
                      themeMode === 'system'
                        ? 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-500/[0.02] shadow-sm'
                        : 'border-slate-200/90 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 bg-white dark:bg-slate-900/40'
                    }`}
                  >
                    {/* System Split Preview Wireframe */}
                    <div className="w-full h-28 sm:h-32 rounded-xl border border-slate-200/90 dark:border-slate-800 mb-4 overflow-hidden relative flex">
                      {/* Left half: Light */}
                      <div className="w-1/2 h-full bg-slate-100/90 p-3 sm:p-3.5 flex flex-col justify-between border-r border-slate-200/70">
                        <div className="w-8 h-2 rounded-full bg-[#0284c7]" />
                        <div className="w-14 h-1.5 rounded-full bg-slate-300/80 mt-auto mb-1.5" />
                      </div>
                      {/* Right half: Dark */}
                      <div className="w-1/2 h-full bg-[#090D16] p-3 sm:p-3.5 flex flex-col justify-between">
                        <div className="w-8 h-2 rounded-full bg-[#38bdf8] ml-auto" />
                        <div className="w-14 h-1.5 rounded-full bg-slate-700 mt-auto mb-1.5 ml-auto" />
                      </div>
                      {/* Auto Sync Center Badge */}
                      <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 px-2.5 py-0.5 rounded-md bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shadow-sm text-[10px] font-bold tracking-tight whitespace-nowrap">
                        Auto Sync
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Monitor className="w-4 h-4 text-purple-500" />
                          <span className="text-sm font-bold text-slate-900 dark:text-white">System Default</span>
                        </div>
                        {themeMode === 'system' && (
                          <div className="w-5 h-5 rounded-full bg-blue-500 flex items-center justify-center shrink-0 shadow-xs">
                            <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                          </div>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                        Automatically synchronizes with your device operating system theme.
                      </p>
                    </div>
                  </button>
                </div>

                {/* Status Bar */}
                <div className="mt-6 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5">
                    <span className="font-bold text-slate-800 dark:text-slate-200">Active theme configuration:</span>
                    <span className="inline-flex items-center px-3 py-1 rounded-md text-xs font-bold bg-[#0284c7] text-white shadow-xs">
                      {themeMode === 'system' ? 'System Default' : themeMode === 'dark' ? 'Dark Mode' : 'Light Mode'}
                    </span>
                  </div>
                  <span className="text-slate-400 dark:text-slate-500 text-[11px] sm:text-xs">
                    Preferences are stored in your browser and preserved across sessions.
                  </span>
                </div>
              </div>

              {/* Theme Changer: Dynamic Color Palette & Display Scaling */}
              <div className="card p-6 sm:p-7 border-slate-200/80 dark:border-white/10 shadow-xl space-y-6 bg-white dark:bg-slate-900/90 rounded-2xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-5 border-b border-slate-200/60 dark:border-white/10 gap-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 border border-brand-500/20 shadow-xs">
                      <Palette className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">Theme Changer</h2>
                        <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-brand-500/15 text-brand-600 dark:text-brand-400 font-bold border border-brand-500/30">
                          Active
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Customize dynamic workspace accent colors, contrast harmony, and font display scaling.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('theme_changer')}
                    className="text-xs font-bold text-brand-600 dark:text-brand-400 hover:text-brand-500 transition-all flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-500/10 hover:bg-brand-500/15 border border-brand-500/20 shadow-xs self-start sm:self-auto cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Open Full Theme Studio ➔</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
                  <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/70 dark:bg-slate-950/40 border border-slate-200/70 dark:border-white/5 space-y-2">
                    <ThemeAccentPicker label="Workspace Color Accent" />
                    <p className="text-[11px] text-slate-400 leading-normal">
                      Instant hardware-accelerated color morphing applied across buttons, indicators, and glow highlights.
                    </p>
                  </div>
                  <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/70 dark:bg-slate-950/40 border border-slate-200/70 dark:border-white/5 space-y-2">
                    <ThemeSlider label="Interface Text & Display Scaling" />
                    <p className="text-[11px] text-slate-400 leading-normal">
                      Scale typography and layout density smoothly using spring-animated harmonic interpolation.
                    </p>
                  </div>
                </div>
              </div>

              {/* Currency & Regional Preferences Card */}
              <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl">
                <div className="flex items-center gap-2 pb-4 mb-5 border-b border-slate-200/60 dark:border-white/10">
                  <Coins className="w-5 h-5 text-brand-500" />
                  <div>
                    <h2 className="text-base font-black text-slate-900 dark:text-white">Application Currency</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Choose your default currency for renewal values, financial summaries, quotations, and analytics.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {availableCurrencies.map((c) => {
                    const isSelected = c.code === currency;
                    return (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => {
                          setCurrency(c.code);
                          toast.success(`Currency switched to ${c.name} (${c.symbol})`);
                        }}
                        className={`group relative text-left p-4 rounded-2xl border-2 transition-all duration-200 cursor-pointer flex flex-col justify-between ${
                          isSelected
                            ? 'border-brand-500 ring-2 ring-brand-500/20 bg-brand-500/[0.04] dark:bg-brand-500/10 shadow-sm'
                            : 'border-slate-200/90 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 bg-white dark:bg-slate-900/40'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-2xl leading-none">{c.flag}</span>
                          {isSelected && (
                            <div className="w-5 h-5 rounded-full bg-brand-500 flex items-center justify-center shrink-0 shadow-xs">
                              <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                            </div>
                          )}
                        </div>

                        <div>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-sm font-black text-slate-900 dark:text-white font-mono">
                              {c.code}
                            </span>
                            <span className="text-xs text-brand-600 dark:text-brand-400 font-bold">
                              ({c.symbol})
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {c.name}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <Globe2 className="w-4 h-4 text-brand-500" />
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Active: <strong>{currencyConfig.name} ({currencyConfig.code} · {currencyConfig.symbol})</strong>
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    Saved in browser preferences
                  </span>
                </div>
              </div>

              <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl">
                <div className="flex items-center gap-2 pb-4 mb-5 border-b border-slate-200/60 dark:border-white/10">
                  <PanelLeft className="w-5 h-5 text-brand-500" />
                  <div>
                    <h2 className="text-base font-black text-slate-900 dark:text-white">Sidebar</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Applied the next time you open RMT.</p>
                  </div>
                </div>
                <label className="flex items-start gap-3 cursor-pointer">
                  <button type="button" role="switch" aria-checked={sidebarPinned} onClick={() => setPinned(!sidebarPinned)}
                    className={`mt-0.5 w-10 h-6 rounded-full transition-colors shrink-0 relative ${sidebarPinned ? 'bg-brand-500' : 'bg-slate-300 dark:bg-slate-700'}`}>
                    <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${sidebarPinned ? 'left-[18px]' : 'left-0.5'}`} />
                  </button>
                  <span><span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">Keep the sidebar open</span><span className="block text-xs text-slate-500 dark:text-slate-400">Turn off to collapse it to icons and gain more room for tables.</span></span>
                </label>
              </div>
            </>

          )}

          {activeTab === 'custom_dashboard' && (
            <CustomDashboardStudio />
          )}

          {activeTab === 'security' && (
            <>
              <ChangeEmailCard />
              <MfaSettingsCard token={token} />

              {/* Security Card */}
              <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl">
                <div className="flex items-center gap-2 pb-4 mb-6 border-b border-slate-200/60 dark:border-white/10">
                  <KeyRound className="w-5 h-5 text-brand-500" />
                  <div>
                    <h2 className="text-base font-black text-slate-900 dark:text-white">Change Password</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Update your login security credentials.</p>
                  </div>
                </div>

                <form onSubmit={handlePasswordChange} className="space-y-4 max-w-md">
                  <div>
                    <label className="label">Current Password</label>
                    <input 
                      type="password" 
                      required 
                      value={passData.currentPassword} 
                      onChange={e => setPassData({ ...passData, currentPassword: e.target.value })} 
                      className="input-field" 
                      placeholder="••••••••"
                    />
                  </div>
                  <div>
                    <label className="label">New Password</label>
                    <input 
                      type="password" 
                      required 
                      minLength="6" 
                      value={passData.newPassword} 
                      onChange={e => setPassData({ ...passData, newPassword: e.target.value })} 
                      className="input-field" 
                      placeholder="At least 6 characters"
                    />
                  </div>
                  <div>
                    <label className="label">Confirm New Password</label>
                    <input 
                      type="password" 
                      required 
                      minLength="6" 
                      value={passData.confirmPassword} 
                      onChange={e => setPassData({ ...passData, confirmPassword: e.target.value })} 
                      className="input-field" 
                      placeholder="Re-enter new password"
                    />
                  </div>
                  <div className="pt-2">
                    <button 
                      type="submit" 
                      disabled={loading} 
                      className="btn-primary w-full sm:w-auto"
                    >
                      <Save className="w-4 h-4" />
                      <span>{loading ? 'Updating Password...' : 'Save New Password'}</span>
                    </button>
                  </div>
                </form>
              </div>

              <DevicesCard />
              {user?.role === 'super_admin' && <OwnershipCard />}

              <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <LogOut className="w-5 h-5 text-brand-500" />
                  <div>
                    <h2 className="text-base font-black text-slate-900 dark:text-white">Sign out</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">End your session on this device.</p>
                  </div>
                </div>
                <button type="button" onClick={logout} className="btn-secondary text-rose-600 flex items-center gap-2 justify-center"><LogOut className="w-4 h-4" /> Sign out</button>
              </div>
            </>
          )}

          {(activeTab === 'theme_changer' || activeTab === 'sintonia') && (
            <div className="w-full">
              <ThemeChangerStudio />
            </div>
          )}

          {activeTab === 'support' && <Support embedded />}

          {activeTab === 'system' && user?.role === 'super_admin' && (
            <>
            <MfaPolicyCard token={token} />
            <div className="card p-6 border-amber-500/25 bg-amber-500/5 backdrop-blur-xl shadow-xl space-y-4">
              <div className="flex items-center gap-3 pb-3 border-b border-amber-500/20">
                <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900 dark:text-white">Admin System Tools & Overrides</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Manual operational triggers for system maintenance.</p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-white/60 dark:bg-slate-900/60 border border-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Trigger Email & AI Sweep Scheduler</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Instantly forces a background scan of due renewals and outbound email dispatches.
                  </p>
                </div>
                <button 
                  onClick={triggerScheduler} 
                  disabled={schedulerLoading}
                  className="btn-primary whitespace-nowrap bg-amber-600 hover:bg-amber-700 text-white shadow-amber-500/20"
                >
                  <Zap className={`w-4 h-4 ${schedulerLoading ? 'animate-spin' : ''}`} />
                  <span>{schedulerLoading ? 'Running...' : 'Force Run Scheduler'}</span>
                </button>
              </div>
            </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
