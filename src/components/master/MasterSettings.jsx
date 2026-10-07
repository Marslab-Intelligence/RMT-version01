import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useMasterTheme } from '../../context/MasterThemeContext';
import toast from 'react-hot-toast';
import {
  User,
  Shield,
  Key,
  Lock,
  Camera,
  Upload,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Smartphone,
  Laptop,
  Globe,
  RefreshCw,
  Copy,
  Download,
  Check,
  Eye,
  EyeOff,
  Save,
  Clock,
  LogOut,
  Mail,
  Phone,
  ShieldAlert,
} from 'lucide-react';

export default function MasterSettings({ onClose }) {
  const { user, setUser } = useAuth();
  const { theme, isDarkMode } = useMasterTheme();

  // Navigation tab inside settings
  const [currentSection, setCurrentSection] = useState('profile'); // 'profile' | 'security' | 'mfa' | 'sessions'

  // Loading & data states
  const [loading, setLoading] = useState(true);
  const [adminData, setAdminData] = useState(null);
  const [sessions, setSessions] = useState([]);

  // Profile Form State
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarPreview, setAvatarPreview] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Password Form State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // MFA State
  const [mfaData, setMfaData] = useState(null); // { qrCodeUrl, manualKey, issuer }
  const [mfaCode, setMfaCode] = useState('');
  const [enrollingMfa, setEnrollingMfa] = useState(false);
  const [verifyingMfa, setVerifyingMfa] = useState(false);
  const [backupCodes, setBackupCodes] = useState([]);
  const [disablePassword, setDisablePassword] = useState('');
  const [showDisableModal, setShowDisableModal] = useState(false);
  const [disablingMfa, setDisablingMfa] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  // Sessions State
  const [revokingSessions, setRevokingSessions] = useState(false);

  const getHeaders = () => {
    const token = sessionStorage.getItem('master_token') || '';
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/platform/auth/settings', {
        headers: getHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        setAdminData(data.admin || {});
        setSessions(data.sessions || []);
        setFullName(data.admin?.fullName || user?.fullName || '');
        setPhone(data.admin?.phone || '');
        setAvatarUrl(data.admin?.avatarUrl || user?.avatarUrl || '');
        setAvatarPreview(data.admin?.avatarUrl || user?.avatarUrl || '');
      } else {
        // Fallback to current user if endpoint returns non-200
        setFullName(user?.fullName || 'Sameerul Rahman');
        setAvatarUrl(user?.avatarUrl || '');
        setAvatarPreview(user?.avatarUrl || '');
      }
    } catch (err) {
      console.warn('Failed to fetch master settings:', err.message);
      setFullName(user?.fullName || 'Sameerul Rahman');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  // Handle Photo File Upload (Convert to compact Data URL)
  const handlePhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Please upload an image file (PNG, JPG, WebP).');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image must be under 5MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        // Create canvas to resize avatar to max 400x400 for high quality yet fast load
        const canvas = document.createElement('canvas');
        const maxSize = 400;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxSize) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          }
        } else {
          if (height > maxSize) {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.88);
        setAvatarUrl(compressedDataUrl);
        setAvatarPreview(compressedDataUrl);
        toast.success('Photo preview ready. Click "Save Profile" to apply.');
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePhoto = () => {
    setAvatarUrl('');
    setAvatarPreview('');
    toast('Photo removed. Click "Save Profile" to update.', { icon: '🗑️' });
  };

  // Submit Profile Changes
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!fullName.trim()) {
      toast.error('Please provide a full name.');
      return;
    }

    setSavingProfile(true);
    try {
      const res = await fetch('/api/platform/auth/profile', {
        method: 'PUT',
        headers: getHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          avatarUrl: avatarUrl,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to update master profile.');
        return;
      }

      toast.success('Profile details saved successfully!');
      setAdminData(prev => ({ ...prev, ...data.admin }));

      // Update in-memory Auth context & storage
      if (setUser) {
        setUser(prev => ({
          ...prev,
          fullName: data.admin.fullName,
          avatarUrl: data.admin.avatarUrl,
          phone: data.admin.phone,
        }));
      }

      try {
        const stored = sessionStorage.getItem('master_user');
        if (stored) {
          const parsed = JSON.parse(stored);
          parsed.fullName = data.admin.fullName;
          parsed.avatarUrl = data.admin.avatarUrl;
          sessionStorage.setItem('master_user', JSON.stringify(parsed));
        }
      } catch (_) {}
    } catch (err) {
      toast.error('Network error while saving profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  // Submit Password Change
  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.error('Please enter your current password.');
      return;
    }
    if (newPassword.length < 12) {
      toast.error('New password must be at least 12 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await fetch('/api/platform/auth/change-password', {
        method: 'POST',
        headers: getHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to change password.');
        return;
      }

      toast.success('Master password successfully updated! Other sessions terminated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      fetchSettings();
    } catch (err) {
      toast.error('Network error changing password.');
    } finally {
      setSavingPassword(false);
    }
  };

  // Start MFA Enrollment
  const handleStartMfa = async () => {
    setEnrollingMfa(true);
    try {
      const res = await fetch('/api/platform/auth/mfa/setup', {
        method: 'POST',
        headers: getHeaders(),
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to start MFA setup.');
        return;
      }
      setMfaData(data);
    } catch (err) {
      toast.error('Network error starting MFA.');
    } finally {
      setEnrollingMfa(false);
    }
  };

  // Confirm MFA Code
  const handleConfirmMfa = async (e) => {
    e.preventDefault();
    if (!mfaCode.trim()) {
      toast.error('Please enter the 6-digit authenticator code.');
      return;
    }

    setVerifyingMfa(true);
    try {
      const res = await fetch('/api/platform/auth/mfa/confirm', {
        method: 'POST',
        headers: getHeaders(),
        credentials: 'include',
        body: JSON.stringify({ code: mfaCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Verification failed. Check the code and try again.');
        return;
      }

      toast.success('Two-Factor Authentication is now enabled!');
      setBackupCodes(data.backupCodes || []);
      setAdminData(prev => ({ ...prev, totpEnabled: true }));
      setMfaData(null);
      setMfaCode('');
    } catch (err) {
      toast.error('Network error verifying code.');
    } finally {
      setVerifyingMfa(false);
    }
  };

  // Disable MFA
  const handleDisableMfa = async (e) => {
    e.preventDefault();
    if (!disablePassword) {
      toast.error('Enter your password to disable 2FA.');
      return;
    }

    setDisablingMfa(true);
    try {
      const res = await fetch('/api/platform/auth/mfa/disable', {
        method: 'POST',
        headers: getHeaders(),
        credentials: 'include',
        body: JSON.stringify({ password: disablePassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to disable 2FA.');
        return;
      }

      toast.success('Two-Factor Authentication has been disabled.');
      setAdminData(prev => ({ ...prev, totpEnabled: false }));
      setShowDisableModal(false);
      setDisablePassword('');
      setBackupCodes([]);
    } catch (err) {
      toast.error('Network error disabling 2FA.');
    } finally {
      setDisablingMfa(false);
    }
  };

  // Revoke other active sessions
  const handleRevokeOtherSessions = async () => {
    setRevokingSessions(true);
    try {
      const res = await fetch('/api/platform/auth/sessions/revoke-others', {
        method: 'POST',
        headers: getHeaders(),
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to revoke sessions.');
        return;
      }

      toast.success('All other active sessions have been signed out.');
      fetchSettings();
    } catch (err) {
      toast.error('Network error revoking sessions.');
    } finally {
      setRevokingSessions(false);
    }
  };

  // Copy helpers
  const handleCopy = (text, type) => {
    navigator.clipboard.writeText(text);
    if (type === 'key') {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } else {
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 2000);
    }
    toast.success('Copied to clipboard!');
  };

  // Password strength calculation
  const getPasswordStrength = (pwd) => {
    if (!pwd) return { score: 0, text: 'None', color: 'bg-zinc-200 dark:bg-zinc-800' };
    let score = 0;
    if (pwd.length >= 12) score += 1;
    if (pwd.length >= 16) score += 1;
    if (/[A-Z]/.test(pwd)) score += 1;
    if (/[a-z]/.test(pwd)) score += 1;
    if (/[0-9]/.test(pwd)) score += 1;
    if (/[^A-Za-z0-9]/.test(pwd)) score += 1;

    if (score <= 2) return { score: 1, text: 'Weak', color: 'bg-red-500' };
    if (score <= 4) return { score: 2, text: 'Medium', color: 'bg-amber-500' };
    if (score <= 5) return { score: 3, text: 'Strong', color: 'bg-emerald-500' };
    return { score: 4, text: 'Very Strong', color: 'bg-emerald-600' };
  };

  const strength = getPasswordStrength(newPassword);

  return (
    <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800/80 rounded-3xl shadow-xl overflow-hidden transition-colors duration-200">
      {/* Settings Top Executive Header */}
      <div className="relative p-6 sm:p-8 bg-gradient-to-r from-red-600/10 via-zinc-100 to-transparent dark:from-red-950/40 dark:via-zinc-900/40 dark:to-zinc-950 border-b border-zinc-200 dark:border-zinc-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex items-center gap-4 sm:gap-5">
          {/* Avatar with Camera Overlay */}
          <div className="relative group">
            <div className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-red-600 to-rose-700 text-white flex items-center justify-center font-black text-2xl shadow-lg ring-2 ring-red-500/40 overflow-hidden">
              {avatarPreview ? (
                <img src={avatarPreview} alt={fullName} className="w-full h-full object-cover" />
              ) : (
                fullName?.charAt(0) || 'M'
              )}
            </div>
            <label
              htmlFor="master-photo-upload"
              className="absolute inset-0 bg-black/60 rounded-2xl flex flex-col items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer text-[10px] font-semibold gap-1 backdrop-blur-2xs"
              title="Upload new profile photo"
            >
              <Camera className="w-4 h-4" />
              <span>Change</span>
            </label>
            <input
              id="master-photo-upload"
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handlePhotoUpload}
            />
          </div>

          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-xl sm:text-2xl font-extrabold text-zinc-900 dark:text-white tracking-tight">
                {fullName || 'Master Administrator'}
              </h2>
              <span className="text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
                MASTER
              </span>
            </div>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 font-mono mt-0.5">
              {adminData?.email || user?.email || 'master@marslab.in'}
            </p>
            <div className="flex items-center gap-3 mt-2 text-[11px] text-zinc-500 dark:text-zinc-400">
              <span className="flex items-center gap-1">
                <Shield className="w-3 h-3 text-red-500" />
                Root Authority
              </span>
              <span>•</span>
              <span className="flex items-center gap-1 font-mono">
                <Clock className="w-3 h-3" />
                Last active: {adminData?.lastLoginAt ? new Date(adminData.lastLoginAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Now'}
              </span>
            </div>
          </div>
        </div>

        {/* Action button if embedded modal */}
        {onClose && (
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-semibold rounded-xl bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 transition cursor-pointer"
          >
            Done
          </button>
        )}
      </div>

      {/* Internal Navigation Sub-Tabs */}
      <div className="flex items-center gap-1 p-2 sm:px-6 bg-zinc-50/80 dark:bg-zinc-900/50 border-b border-zinc-200/80 dark:border-zinc-800/80 overflow-x-auto">
        {[
          { id: 'profile', label: 'Profile Details', icon: User },
          { id: 'security', label: 'Password & Security', icon: Key },
          { id: 'mfa', label: 'Two-Factor Authentication', icon: ShieldAlert },
          { id: 'sessions', label: 'Active Sessions & Devices', icon: Laptop },
        ].map(section => {
          const Icon = section.icon;
          const isActive = currentSection === section.id;
          return (
            <button
              key={section.id}
              onClick={() => setCurrentSection(section.id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                isActive
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{section.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Tab Content */}
      <div className="p-6 sm:p-8">
        {/* ── SECTION 1: PROFILE DETAILS ── */}
        {currentSection === 'profile' && (
          <form onSubmit={handleSaveProfile} className="max-w-2xl space-y-6">
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-white flex items-center gap-2">
                <User className="w-4 h-4 text-red-600 dark:text-red-400" />
                Master Administrator Information
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Manage your executive identity, avatar, and contact details across the MarsLab platform.
              </p>
            </div>

            {/* Avatar Uploader Field */}
            <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/90 dark:border-zinc-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-red-600 to-rose-700 text-white flex items-center justify-center font-bold text-lg shadow-sm overflow-hidden shrink-0">
                  {avatarPreview ? (
                    <img src={avatarPreview} alt={fullName} className="w-full h-full object-cover" />
                  ) : (
                    fullName?.charAt(0) || 'M'
                  )}
                </div>
                <div>
                  <h4 className="text-xs font-bold text-zinc-900 dark:text-white">Profile Picture</h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Recommended: Square JPG, PNG or WebP under 5MB.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <label
                  htmlFor="master-photo-btn"
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-200 border border-zinc-300 dark:border-zinc-700 shadow-2xs transition cursor-pointer flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload</span>
                </label>
                <input
                  id="master-photo-btn"
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handlePhotoUpload}
                />

                {avatarPreview && (
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    className="p-1.5 rounded-xl text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition cursor-pointer"
                    title="Remove Photo"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Full Name */}
              <div className="sm:col-span-2 space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Sameerul Rahman"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500 transition"
                />
              </div>

              {/* Email (Read-Only) */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-zinc-400" />
                  System Email
                </label>
                <input
                  type="email"
                  value={adminData?.email || user?.email || 'master@marslab.in'}
                  disabled
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-zinc-100 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 cursor-not-allowed font-mono"
                />
              </div>

              {/* Phone */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-zinc-400" />
                  Mobile / Contact Number
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +91 98765 43210"
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500 transition"
                />
              </div>
            </div>

            {/* Save Button */}
            <div className="pt-2 flex items-center justify-end gap-3 border-t border-zinc-100 dark:border-zinc-800">
              <button
                type="submit"
                disabled={savingProfile}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white shadow-md shadow-red-600/20 transition cursor-pointer active:scale-95 disabled:opacity-50"
              >
                {savingProfile ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Profile Changes</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* ── SECTION 2: PASSWORD & SECURITY ── */}
        {currentSection === 'security' && (
          <form onSubmit={handleChangePassword} className="max-w-2xl space-y-6">
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-red-600 dark:text-red-400" />
                Change Master Console Password
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Passwords are encrypted using Argon2id. Updating your password automatically revokes all other active sessions.
              </p>
            </div>

            <div className="space-y-4">
              {/* Current Password */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  Current Password <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showCurrentPassword ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    placeholder="Enter existing password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl text-sm bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                  >
                    {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* New Password */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  New Password <span className="text-red-500">*</span> (min 12 characters)
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    placeholder="Enter strong new password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl text-sm bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Password Strength Meter */}
                {newPassword && (
                  <div className="mt-2 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500">Strength:</span>
                      <span className="font-bold text-zinc-900 dark:text-white">{strength.text}</span>
                    </div>
                    <div className="h-1.5 w-full bg-zinc-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${strength.color} transition-all duration-300`}
                        style={{ width: `${(strength.score / 4) * 100}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Confirm New Password */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  Confirm New Password <span className="text-red-500">*</span>
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  placeholder="Re-enter new password"
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500 transition"
                />
                {confirmPassword && newPassword !== confirmPassword && (
                  <p className="text-[11px] text-red-500 font-medium">Passwords do not match.</p>
                )}
              </div>
            </div>

            {/* Security Notice */}
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3 text-amber-700 dark:text-amber-400 text-xs">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                For executive security, updating your password will automatically sign out all other devices logged into this Master Console.
              </span>
            </div>

            {/* Submit Password */}
            <div className="pt-2 flex items-center justify-end gap-3 border-t border-zinc-100 dark:border-zinc-800">
              <button
                type="submit"
                disabled={savingPassword || (newPassword && newPassword !== confirmPassword)}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white shadow-md shadow-red-600/20 transition cursor-pointer active:scale-95 disabled:opacity-50"
              >
                {savingPassword ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Updating Password...</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>Change Master Password</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* ── SECTION 3: TWO-FACTOR AUTHENTICATION (MFA) ── */}
        {currentSection === 'mfa' && (
          <div className="max-w-2xl space-y-6">
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-white flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-red-600 dark:text-red-400" />
                Two-Factor Authentication (TOTP)
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Secure your Master Console account using Google Authenticator, Microsoft Authenticator, or 1Password.
              </p>
            </div>

            {/* Current Status Box */}
            <div className={`p-4 rounded-2xl border flex items-center justify-between gap-4 ${
              adminData?.totpEnabled
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                : 'bg-zinc-50 dark:bg-zinc-900/70 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
            }`}>
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold shrink-0 ${
                  adminData?.totpEnabled
                    ? 'bg-emerald-500 text-white shadow-xs'
                    : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500'
                }`}>
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold">
                    {adminData?.totpEnabled ? 'Two-Factor Authentication is Active' : 'Two-Factor Authentication is Disabled'}
                  </h4>
                  <p className="text-[11px] opacity-80 mt-0.5">
                    {adminData?.totpEnabled
                      ? 'Your account requires an authenticator code on every sign-in.'
                      : 'Add an extra layer of security to prevent unauthorized access.'}
                  </p>
                </div>
              </div>

              <div>
                {adminData?.totpEnabled ? (
                  <button
                    type="button"
                    onClick={() => setShowDisableModal(true)}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/50 transition cursor-pointer"
                  >
                    Disable 2FA
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartMfa}
                    disabled={enrollingMfa || mfaData !== null}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white shadow-sm transition cursor-pointer disabled:opacity-50"
                  >
                    {enrollingMfa ? 'Generating...' : 'Set Up 2FA'}
                  </button>
                )}
              </div>
            </div>

            {/* Enrollment Wizard */}
            {mfaData && !adminData?.totpEnabled && (
              <div className="p-6 rounded-2xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-5 animate-in fade-in duration-300">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-zinc-900 dark:text-white">
                    Step 1: Scan QR Code with Authenticator App
                  </h4>
                  <button
                    onClick={() => setMfaData(null)}
                    className="text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                  >
                    Cancel
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-6 p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                  <div className="p-2 bg-white rounded-xl shadow-xs border border-zinc-200 shrink-0">
                    <img src={mfaData.qrCodeUrl} alt="2FA QR Code" className="w-40 h-40" />
                  </div>
                  <div className="space-y-3 text-left">
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">
                      Open your authenticator app (Google Authenticator, Microsoft Authenticator, 1Password) and scan the code.
                    </p>
                    <div className="space-y-1">
                      <span className="text-[10px] uppercase font-bold text-zinc-400">Manual Entry Key:</span>
                      <div className="flex items-center gap-2">
                        <code className="text-xs font-mono font-bold bg-zinc-100 dark:bg-zinc-900 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-800 select-all">
                          {mfaData.manualKey}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopy(mfaData.manualKey, 'key')}
                          className="p-1 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                          title="Copy Key"
                        >
                          {copiedKey ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleConfirmMfa} className="space-y-3">
                  <h4 className="text-sm font-bold text-zinc-900 dark:text-white">
                    Step 2: Enter 6-Digit Code from App
                  </h4>
                  <div className="flex items-center gap-3">
                    <input
                      type="text"
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className="w-36 px-4 py-2 text-center text-lg font-mono font-bold tracking-widest bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                    <button
                      type="submit"
                      disabled={verifyingMfa || mfaCode.length !== 6}
                      className="px-5 py-2.5 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-500 text-white shadow-xs transition cursor-pointer disabled:opacity-50"
                    >
                      {verifyingMfa ? 'Verifying...' : 'Verify & Activate'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Display Backup Codes upon activation */}
            {backupCodes.length > 0 && (
              <div className="p-6 rounded-2xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-500/30 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                    <h4 className="text-sm font-bold">Save Your Emergency Backup Codes</h4>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(backupCodes.join('\n'), 'codes')}
                      className="px-3 py-1 text-xs font-semibold rounded-lg bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5"
                    >
                      {copiedCodes ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>Copy</span>
                    </button>
                  </div>
                </div>
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  Each backup code can be used once if you ever lose access to your authenticator device. Store them securely.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-xs font-bold text-zinc-900 dark:text-white bg-white dark:bg-zinc-950 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/40">
                  {backupCodes.map((code, idx) => (
                    <span key={idx} className="p-1 text-center bg-zinc-50 dark:bg-zinc-900 rounded">
                      {code}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Disable MFA Modal */}
            {showDisableModal && (
              <div className="p-5 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-500/30 space-y-3">
                <h4 className="text-xs font-bold text-red-700 dark:text-red-300">Confirm Disabling 2FA</h4>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  Please confirm your current Master Console password to deactivate Two-Factor Authentication.
                </p>
                <form onSubmit={handleDisableMfa} className="flex items-center gap-3">
                  <input
                    type="password"
                    placeholder="Enter Master Password"
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    required
                    className="flex-1 px-3 py-2 text-sm bg-white dark:bg-zinc-900 border border-red-300 dark:border-red-800 rounded-xl focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={disablingMfa}
                    className="px-4 py-2 text-xs font-bold bg-red-600 text-white rounded-xl hover:bg-red-500 cursor-pointer"
                  >
                    {disablingMfa ? 'Confirming...' : 'Confirm Disable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDisableModal(false)}
                    className="px-3 py-2 text-xs font-semibold text-zinc-600 dark:text-zinc-400"
                  >
                    Cancel
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {/* ── SECTION 4: ACTIVE SESSIONS & DEVICES ── */}
        {currentSection === 'sessions' && (
          <div className="max-w-2xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-zinc-900 dark:text-white flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-red-600 dark:text-red-400" />
                  Active Master Sessions
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Track authenticated sessions. Master Console sessions automatically expire after 4 hours.
                </p>
              </div>

              {sessions.length > 1 && (
                <button
                  type="button"
                  onClick={handleRevokeOtherSessions}
                  disabled={revokingSessions}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/50 transition cursor-pointer self-start sm:self-auto"
                >
                  {revokingSessions ? 'Revoking...' : 'Sign Out Other Sessions'}
                </button>
              )}
            </div>

            <div className="space-y-3">
              {sessions.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-500 rounded-2xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                  Current session active. No other sessions recorded.
                </div>
              ) : (
                sessions.map((s, idx) => (
                  <div
                    key={s.id || idx}
                    className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-700 dark:text-zinc-300">
                        <Laptop className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-zinc-900 dark:text-white">
                            {s.userAgent ? s.userAgent.slice(0, 45) + '...' : 'Browser Session'}
                          </span>
                          {s.isCurrent && (
                            <span className="text-[10px] font-bold px-2 py-0.2 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                              Current Device
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-zinc-500 font-mono mt-0.5">
                          <span>IP: {s.ip || 'Local / Loopback'}</span>
                          <span>•</span>
                          <span>Last active: {s.lastUsedAt ? new Date(s.lastUsedAt).toLocaleTimeString() : 'Active'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right text-[11px] text-zinc-400 font-mono hidden sm:block">
                      Expires: {s.expiresAt ? new Date(s.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '4h'}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
