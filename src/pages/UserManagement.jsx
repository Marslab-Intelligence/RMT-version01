import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { confirmDialog } from '../components/ConfirmHost';
import { paletteAt } from '../components/infra/infraColors';
import AppSelect from '../components/AppSelect';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import {
  Users,
  UserPlus,
  ShieldCheck,
  Eye,
  Building2,
  User,
  Crown,
  Search,
  Filter,
  MoreVertical,
  Edit2,
  Trash2,
  Power,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Sparkles,
  Lock,
  Mail,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  X,
  RefreshCw,
  KeyRound,
  Shield,
  Briefcase,
  ArrowRight,
  Plus,
  Copy,
  Check
} from 'lucide-react';
import NotificationBell from '../components/common/NotificationBell';
import EmptyState from '../components/common/EmptyState';
import ViewState from '../components/common/ViewState';
import RollingNumber from '../components/common/RollingNumber';

function getInitials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .map(n => n[0])
    .join('')
    .toUpperCase()
    .substring(0, 2) || '?';
}

const ROLE_METRICS = {
  super_admin: {
    label: 'Super Admin',
    badgeClass: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/30',
    icon: Crown,
    desc: 'Full administrative control, billing, platform security, and operational settings.'
  },
  ceo: {
    label: 'CEO / Executive',
    badgeClass: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
    icon: Briefcase,
    desc: 'Executive overview across all departments, portfolios, profit margins, and forecast pipelines.'
  },
  dept_admin: {
    label: 'Dept Admin',
    badgeClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
    icon: Building2,
    desc: 'Divisional management, service line coordination, and team member supervision.'
  },
  user: {
    label: 'Team User',
    badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    icon: User,
    desc: 'Operational service handling, client renewal execution, and quotation tracking.'
  },
  infra_manager: {
    label: 'Infra Manager',
    badgeClass: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
    icon: Eye,
    desc: 'Read-only view of renewal facts (no commercials) for the departments you choose.'
  }
};

/** Checkbox list of departments, coloured exactly as the Infra Manager will see them. */
function InfraDeptPicker({ departments, value, onChange }) {
  const sorted = [...departments].filter((d) => d.is_active !== false).sort((a, b) => a.id - b.id);
  const toggle = (id) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <div className="p-3 rounded-xl bg-sky-500/5 border border-sky-500/25">
      <div className="flex items-center justify-between mb-2">
        <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Departments the Infra Manager can see <span className="text-red-500">*</span></label>
        <button type="button" onClick={() => onChange(value.length === sorted.length ? [] : sorted.map((d) => d.id))} className="text-[11px] font-semibold text-sky-600 hover:underline cursor-pointer">
          {value.length === sorted.length ? 'Clear all' : 'Select all'}
        </button>
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        {sorted.map((d, i) => {
          const c = paletteAt(i);
          const on = value.includes(d.id);
          return (
            <label key={d.id} className="flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer transition" style={on ? { background: c.soft, borderColor: c.border } : { borderColor: 'rgba(148,163,184,0.35)' }}>
              <input type="checkbox" className="w-4 h-4" style={{ accentColor: c.solid }} checked={on} onChange={() => toggle(d.id)} />
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: c.solid }} />
              <span className="text-slate-800 dark:text-slate-200 truncate">{d.name}</span>
            </label>
          );
        })}
      </div>
      <p className="text-[10px] text-slate-500 mt-2">Read-only. They see RMT-ID, client, renewal date, quantity, service, vendor and status — never values, profit or pricing. One Infra Manager per organization.</p>
    </div>
  );
}

export default function UserManagement() {
  const navigate = useNavigate();
  const { token, user: currentUser } = useAuth();
  const isSuperAdmin = currentUser?.role === 'super_admin';

  // Infra Manager: departments ticked in the add / edit forms
  const [infraDepts, setInfraDepts] = useState([]);
  const [editInfraDepts, setEditInfraDepts] = useState([]);

  // Users data
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [departments, setDepartments] = useState([]);

  // Plan Quota
  const [planQuota, setPlanQuota] = useState(null);
  const [planQuotaLoading, setPlanQuotaLoading] = useState(false);

  // Filters & Views
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all'); // 'all' | 'super_admin' | 'dept_admin' | 'user'
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'inactive'
  const [viewMode, setViewMode] = useState('cards'); // 'cards' | 'table'

  // Modals state
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [submittingUser, setSubmittingUser] = useState(false);
  const [userForm, setUserForm] = useState({
    full_name: '',
    email: '',
    role: 'user',
    department_id: '',
    temp_password: '',
  });

  // Credentials dialog for generated temporary password
  const [credentialsModal, setCredentialsModal] = useState({
    open: false,
    user: null,
    tempPassword: '',
    isReset: false,
  });
  const [copied, setCopied] = useState(false);

  // Reset temporary password modal
  const [resetModal, setResetModal] = useState({
    open: false,
    user: null,
    tempPassword: '',
    submitting: false,
  });

  const [editUser, setEditUser] = useState(null);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    full_name: '',
    role: 'user',
    department_id: '',
  });

  const [activeMenuId, setActiveMenuId] = useState(null);

  // Quick Department Creation Modal State
  const [addDeptOpen, setAddDeptOpen] = useState(false);
  const [deptName, setDeptName] = useState('');
  const [submittingDept, setSubmittingDept] = useState(false);

  // Fetch all users
  const fetchUsers = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/users', { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        const data = await res.json();
        setUsers(data);
      }
    } catch {
      toast.error('Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [token]);

  // Fetch departments
  const fetchMetadata = useCallback(async () => {
    if (!token) return;
    try {
      const deptRes = await fetch('/api/departments', { headers: { Authorization: `Bearer ${token}` } });
      if (deptRes.ok) setDepartments(await deptRes.json());
    } catch (err) {
      console.error('Metadata load error:', err);
    }
  }, [token]);

  // Fetch plan quota
  const fetchPlanQuota = useCallback(async () => {
    if (!token) return;
    setPlanQuotaLoading(true);
    try {
      const res = await fetch('/api/departments/plan-quota', { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        const data = await res.json();
        setPlanQuota(data);
      }
    } catch (err) {
      console.error('Failed to load plan quota:', err);
    } finally {
      setPlanQuotaLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchUsers();
    fetchMetadata();
    fetchPlanQuota();
  }, [fetchUsers, fetchMetadata, fetchPlanQuota]);

  // Role counts
  const roleCounts = useMemo(() => {
    return {
      all: users.length,
      super_admin: users.filter(u => u.role === 'super_admin').length,
      ceo: users.filter(u => u.role === 'ceo').length,
      dept_admin: users.filter(u => u.role === 'dept_admin').length,
      user: users.filter(u => u.role === 'user').length,
      infra_manager: users.filter(u => u.role === 'infra_manager').length,
      active: users.filter(u => u.is_active).length,
      inactive: users.filter(u => !u.is_active).length,
    };
  }, [users]);

  useEffect(() => { setEditInfraDepts(editUser?.infra_department_ids || []); }, [editUser]);
  useEffect(() => { if (!addUserOpen) setInfraDepts([]); }, [addUserOpen]);

  // Filtered users
  const filteredUsers = useMemo(() => {
    let result = [...users];

    if (roleFilter !== 'all') {
      result = result.filter(u => u.role === roleFilter);
    }

    if (statusFilter === 'active') {
      result = result.filter(u => u.is_active);
    } else if (statusFilter === 'inactive') {
      result = result.filter(u => !u.is_active);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(u =>
        u.full_name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.username?.toLowerCase().includes(q) ||
        u.department_name?.toLowerCase().includes(q)
      );
    }

    return result;
  }, [users, roleFilter, statusFilter, searchQuery]);

  // Add user handler
  const handleAddUser = async (e) => {
    e.preventDefault();
    if (!userForm.full_name.trim() || !userForm.email.trim()) {
      toast.error('Name and email are required');
      return;
    }

    if (userForm.role === 'super_admin') {
      toast.error('Only one Super Admin is permitted per organization.');
      return;
    }

    if (userForm.role === 'ceo' && roleCounts.ceo >= 1) {
      toast.error('A CEO is already assigned. Only one CEO is allowed.');
      return;
    }

    if (userForm.role !== 'infra_manager' && planQuota && !planQuota.canAddUser) {
      toast.error(`Team seat limit of ${planQuota.plan.maxUsers} reached for your plan. Please upgrade.`);
      return;
    }

    if (userForm.role === 'infra_manager' && infraDepts.length === 0) {
      toast.error('Tick at least one department the Infra Manager may see.');
      return;
    }

    if (userForm.role !== 'ceo' && userForm.role !== 'super_admin' && userForm.role !== 'infra_manager' && !userForm.department_id) {
      toast.error('A department is required for this role. Please create or select a department first.');
      return;
    }

    setSubmittingUser(true);
    try {
      const isExecutive = userForm.role === 'ceo' || userForm.role === 'super_admin' || userForm.role === 'infra_manager';
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          full_name: userForm.full_name.trim(),
          email: userForm.email.trim(),
          role: userForm.role,
          department_id: isExecutive ? null : (userForm.department_id || null),
          infra_department_ids: userForm.role === 'infra_manager' ? infraDepts : undefined,
          temp_password: userForm.temp_password?.trim() || undefined,
        })
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 402) {
          toast.error(data.message || 'Seat limit reached for plan');
        } else {
          toast.error(data.error || 'Failed to create user');
        }
        return;
      }

      toast.success(`User "${data.full_name}" registered successfully`);
      setAddUserOpen(false);
      setUserForm({ full_name: '', email: '', role: 'user', department_id: '', temp_password: '' });
      fetchUsers();
      fetchPlanQuota();

      if (data.tempPassword) {
        setCredentialsModal({
          open: true,
          user: { full_name: data.full_name, email: data.email },
          tempPassword: data.tempPassword,
          isReset: false,
        });
      }
    } catch {
      toast.error('Network error creating user');
    } finally {
      setSubmittingUser(false);
    }
  };

  // Reset temporary password handler
  const handleOpenResetPassword = (u) => {
    const rand = 'Temp@' + Math.random().toString(36).substring(2, 8).toUpperCase() + '!';
    setResetModal({
      open: true,
      user: u,
      tempPassword: rand,
      submitting: false,
    });
  };

  const handleExecuteResetPassword = async (e) => {
    e.preventDefault();
    if (!resetModal.user) return;
    setResetModal(p => ({ ...p, submitting: true }));
    try {
      const res = await fetch(`/api/admin/users/${resetModal.user.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ temp_password: resetModal.tempPassword.trim() || undefined })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to reset password');
        return;
      }
      toast.success(`Temporary password generated for ${resetModal.user.full_name}`);
      const targetUser = resetModal.user;
      setResetModal({ open: false, user: null, tempPassword: '', submitting: false });
      setCredentialsModal({
        open: true,
        user: { full_name: targetUser.full_name, email: targetUser.email },
        tempPassword: data.tempPassword,
        isReset: true,
      });
      fetchUsers();
    } catch {
      toast.error('Network error resetting password');
    } finally {
      setResetModal(p => ({ ...p, submitting: false }));
    }
  };

  // Reset a user's authenticator (lost phone): they scan a new QR code at their next sign-in
  const handleResetMfa = async (u) => {
    if (!(await confirmDialog({ title: 'Reset authenticator?', message: `${u.full_name} will be asked to set up their authenticator app again at their next sign-in. Remembered devices are forgotten.`, confirmText: 'Reset', tone: 'danger' }))) return;
    try {
      const res = await fetch(`/api/admin/users/${u.id}/reset-mfa`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Failed to reset MFA'); return; }
      toast.success(data.message || 'Authenticator reset.');
      fetchUsers();
    } catch {
      toast.error('Network error resetting MFA');
    }
  };

  // Unlock user handler
  const handleUnlockUser = async (u) => {
    try {
      const res = await fetch(`/api/admin/users/${u.id}/unlock`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to unlock user');
        return;
      }
      toast.success(data.message || `Account for "${u.full_name}" unlocked successfully`);
      fetchUsers();
    } catch {
      toast.error('Network error unlocking user');
    }
  };

  // Quick department creation handler
  const handleCreateDepartment = async (e) => {
    e.preventDefault();
    if (!deptName.trim()) {
      toast.error('Department name is required');
      return;
    }

    if (planQuota && !planQuota.canAddDepartment) {
      toast.error(`Department limit (${planQuota.plan.maxDepartments}) reached for your plan. Please upgrade.`);
      return;
    }

    setSubmittingDept(true);
    try {
      const res = await fetch('/api/departments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: deptName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 402) {
          toast.error(data.message || 'Department limit reached for plan');
        } else {
          toast.error(data.error || 'Failed to create department');
        }
        return;
      }

      toast.success(`Department "${data.name}" created successfully`);
      setDeptName('');
      setAddDeptOpen(false);

      // Refresh metadata and quota
      await Promise.all([fetchMetadata(), fetchPlanQuota()]);

      // If user modal was open, auto-select this newly created department
      if (addUserOpen) {
        setUserForm(p => ({ ...p, department_id: String(data.id) }));
      }
    } catch {
      toast.error('Network error creating department');
    } finally {
      setSubmittingDept(false);
    }
  };

  // Edit user handler
  const handleEditUser = async (e) => {
    e.preventDefault();
    if (!editUser) return;
    setSubmittingEdit(true);
    try {
      const isExecutive = editForm.role === 'ceo' || editForm.role === 'super_admin' || editForm.role === 'infra_manager';
      const res = await fetch(`/api/admin/users/${editUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          full_name: editForm.full_name.trim(),
          role: editForm.role,
          department_id: isExecutive ? null : (editForm.department_id || null),
          infra_department_ids: editForm.role === 'infra_manager' ? editInfraDepts : undefined,
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to update user');
        return;
      }
      toast.success(`User updated successfully`);
      setEditUser(null);
      fetchUsers();
    } catch {
      toast.error('Network error updating user');
    } finally {
      setSubmittingEdit(false);
    }
  };

  // Toggle user active status
  const handleToggleActive = async (u) => {
    if (u.id === currentUser?.id) {
      toast.error('You cannot deactivate your own account');
      return;
    }
    const endpoint = u.is_active ? `/api/admin/users/${u.id}/deactivate` : `/api/admin/users/${u.id}/reactivate`;
    try {
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Action failed');
        return;
      }
      toast.success(data.message || `User status updated`);
      setActiveMenuId(null);
      fetchUsers();
      fetchPlanQuota();
    } catch {
      toast.error('Network error');
    }
  };

  // Delete user handler
  const handleDeleteUser = async (u) => {
    if (u.id === currentUser?.id) {
      toast.error('You cannot delete your own account');
      return;
    }
    if (!(await confirmDialog({ title: 'Remove user?', message: `Permanently remove ${u.full_name} (${u.email}) from the organization? This cannot be undone.`, confirmText: 'Remove', tone: 'danger' }))) {
      return;
    }
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to delete user');
        return;
      }
      toast.success('User permanently deleted');
      setActiveMenuId(null);
      fetchUsers();
      fetchPlanQuota();
    } catch {
      toast.error('Network error deleting user');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-4 sm:p-6 lg:p-8 space-y-6 text-left">
      {/* ── 1. Top Executive Plan & Seat Capacity Banner ── */}
      <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200/80 dark:border-white/10 rounded-3xl p-6 shadow-xl space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                <Crown className="w-3 h-3 text-indigo-500" />
                {planQuota?.plan?.displayName || 'Active'} Tier Organization
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /> Multi-Role Access Control
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-slate-950 dark:text-white tracking-tight leading-tight flex items-center gap-3">
              User & Access Matrix
            </h1>

            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Supervise credentialed members across all operational roles, enforce plan-governed seat limits, and delegate departmental authorizations.
            </p>
          </div>

          {/* Action Toolbar & Plan Meter */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Live Seat Quota Meter */}
            {planQuota && (
              <div className="flex items-center gap-2 bg-slate-100/80 dark:bg-slate-800/60 p-2 rounded-2xl border border-slate-200/70 dark:border-white/10 text-xs">
                <div className="px-3 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-white/10 flex items-center gap-2 shadow-xs">
                  <Users className="w-4 h-4 text-indigo-500" />
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Team Users:</span>
                  <span className="font-black text-slate-900 dark:text-white">
                    {Math.max(users.length, planQuota.usage.users)} / {planQuota.isUnlimitedUsers ? '∞' : planQuota.plan.maxUsers}
                  </span>
                  {!planQuota.isUnlimitedUsers && (
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded-md">
                      {Math.max(0, (planQuota.plan.maxUsers || 10) - Math.max(users.length, planQuota.usage.users))} free
                    </span>
                  )}
                </div>

                <Link
                  to="/billing"
                  className="px-2.5 py-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 flex items-center gap-1 hover:underline"
                >
                  <span>Expand Seats</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </div>
            )}

            {isSuperAdmin && (
              <>
                <button
                  onClick={() => {
                    if (planQuota && !planQuota.canAddUser) {
                      toast.error(`Team seat limit (${planQuota.plan.maxUsers}) reached. Please upgrade to add more users.`);
                      return;
                    }
                    setUserForm({ full_name: '', email: '', role: 'user', department_id: '' });
                    setAddUserOpen(true);
                  }}
                  className={`h-10 flex items-center gap-2 px-5 text-xs font-bold rounded-2xl shadow-lg transition-all ${
                    planQuota && !planQuota.canAddUser
                      ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                      : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-500/25 hover:shadow-indigo-500/35 hover:scale-[1.02] active:scale-[0.98]'
                  }`}
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Add Team Member</span>
                </button>
              </>
            )}

            <NotificationBell />
          </div>
        </div>

        {/* ── 2. Role Architecture Matrix Cards ── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4 pt-5 border-t border-slate-200/60 dark:border-white/10">
          {/* Super Admin Tier */}
          <div
            onClick={() => setRoleFilter(roleFilter === 'super_admin' ? 'all' : 'super_admin')}
            className={`p-4 rounded-2xl border transition-all cursor-pointer ${
              roleFilter === 'super_admin'
                ? 'bg-purple-500/10 border-purple-500/50 shadow-md ring-2 ring-purple-500/30'
                : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/70 dark:border-white/10 hover:border-purple-500/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-purple-700 dark:text-purple-300">
                Super Admin
              </span>
              <div className="p-2 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                <Crown className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                <RollingNumber value={roleCounts.super_admin} />
              </span>
              <span className="text-[11px] text-slate-400 font-medium">Lead & Owner (Max 1)</span>
            </div>
          </div>

          {/* CEO / Executive Tier */}
          <div
            onClick={() => setRoleFilter(roleFilter === 'ceo' ? 'all' : 'ceo')}
            className={`p-4 rounded-2xl border transition-all cursor-pointer ${
              roleFilter === 'ceo'
                ? 'bg-indigo-500/10 border-indigo-500/50 shadow-md ring-2 ring-indigo-500/30'
                : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/70 dark:border-white/10 hover:border-indigo-500/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                CEO / Executive
              </span>
              <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                <Briefcase className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                <RollingNumber value={roleCounts.ceo} />
              </span>
              <span className="text-[11px] text-slate-400 font-medium">Executive Suite (Max 1)</span>
            </div>
          </div>

          {/* Department Admin Tier */}
          <div
            onClick={() => setRoleFilter(roleFilter === 'dept_admin' ? 'all' : 'dept_admin')}
            className={`p-4 rounded-2xl border transition-all cursor-pointer ${
              roleFilter === 'dept_admin'
                ? 'bg-amber-500/10 border-amber-500/50 shadow-md ring-2 ring-amber-500/30'
                : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/70 dark:border-white/10 hover:border-amber-500/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-300">
                Department Admins
              </span>
              <div className="p-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                <Building2 className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                <RollingNumber value={roleCounts.dept_admin} />
              </span>
              <span className="text-[11px] text-slate-400">Divisional Leadership</span>
            </div>
          </div>

          {/* Team User Tier */}
          <div
            onClick={() => setRoleFilter(roleFilter === 'user' ? 'all' : 'user')}
            className={`p-4 rounded-2xl border transition-all cursor-pointer ${
              roleFilter === 'user'
                ? 'bg-emerald-500/10 border-emerald-500/50 shadow-md ring-2 ring-emerald-500/30'
                : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/70 dark:border-white/10 hover:border-emerald-500/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                Team Users / Specialists
              </span>
              <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                <User className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                <RollingNumber value={roleCounts.user} />
              </span>
              <span className="text-[11px] text-slate-400">Service Line Handlers</span>
            </div>
          </div>

          {/* Infrastructure Manager Tier */}
          <div
            onClick={() => setRoleFilter(roleFilter === 'infra_manager' ? 'all' : 'infra_manager')}
            className={`p-4 rounded-2xl border transition-all cursor-pointer ${
              roleFilter === 'infra_manager'
                ? 'bg-sky-500/10 border-sky-500/50 shadow-md ring-2 ring-sky-500/30'
                : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/70 dark:border-white/10 hover:border-sky-500/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-sky-700 dark:text-sky-300">
                Infra Managers
              </span>
              <div className="p-2 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20">
                <Eye className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                <RollingNumber value={roleCounts.infra_manager} />
              </span>
              <span className="text-[11px] text-slate-400">Technical Observer (Max 1)</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── 2.5 Setup Notice when No Departments Exist ── */}
      {!loading && departments.length === 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-center gap-3.5">
            <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span>Organization Setup: No Departments Created Yet</span>
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                Team Users and Department Admins must be assigned to an operational department. Please create your organization's departments first.
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              setDeptName('');
              setAddDeptOpen(true);
            }}
            className="shrink-0 flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold rounded-xl bg-amber-500 hover:bg-amber-600 text-white shadow-md shadow-amber-500/20 transition cursor-pointer"
          >
            <Building2 className="w-4 h-4" />
            <span>Create Department</span>
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ── 3. Search & Control Bar ── */}
      <div className="bg-white/70 dark:bg-slate-900/70 backdrop-blur-xl border border-slate-200/80 dark:border-white/10 rounded-2xl p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search by user name, email, department..."
            className="w-full pl-10 pr-4 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/10 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Role Filter Pills */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/70 dark:border-white/5 text-xs">
            {[
              { id: 'all', label: `All (${roleCounts.all})` },
              { id: 'super_admin', label: `Super Admin (${roleCounts.super_admin})` },
              { id: 'ceo', label: `CEO (${roleCounts.ceo})` },
              { id: 'dept_admin', label: `Dept Admin (${roleCounts.dept_admin})` },
              { id: 'user', label: `User (${roleCounts.user})` },
              { id: 'infra_manager', label: `Infra Manager (${roleCounts.infra_manager})` },
            ].map(r => (
              <button
                key={r.id}
                onClick={() => setRoleFilter(r.id)}
                className={`px-3 py-1 rounded-lg font-bold transition-all ${
                  roleFilter === r.id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          {/* View switcher */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/70 dark:border-white/5">
            <button
              onClick={() => setViewMode('cards')}
              className={`p-1.5 rounded-lg transition-all ${
                viewMode === 'cards'
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-400 hover:text-slate-600'
              }`}
              title="Profile Cards Grid"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-lg transition-all ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-400 hover:text-slate-600'
              }`}
              title="Compact Roster Table"
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* ── 4. Main Body: Profile Cards or Compact Roster ── */}
      {loading ? (
        <ViewState kind="loading" title="Loading organization roster…" description="" />
      ) : filteredUsers.length === 0 ? (
        <div className="bg-white/80 dark:bg-slate-900/80 rounded-3xl p-12 border border-slate-200/80 dark:border-white/10 text-center">
          <EmptyState
            icon={Users}
            title="No users match your filter"
            description="Try adjusting your role or search parameters."
          />
        </div>
      ) : viewMode === 'cards' ? (
        /* ── PROFILE CARDS GRID ── */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredUsers.map(u => {
            const roleMeta = ROLE_METRICS[u.role] || ROLE_METRICS.user;
            const RoleIcon = roleMeta.icon;

            return (
              <div
                key={u.id}
                className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200/80 dark:border-white/10 rounded-3xl p-5 shadow-lg hover:shadow-xl transition-all space-y-4 relative group"
              >
                {/* Header: Avatar, Name, Email, Role */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 truncate">
                    <div
                      className="w-12 h-12 rounded-2xl flex items-center justify-center font-black text-base text-white shadow-md flex-shrink-0"
                      style={{ backgroundColor: u.avatar_color || '#6366f1' }}
                    >
                      {getInitials(u.full_name)}
                    </div>
                    <div className="truncate">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">
                          {u.full_name}
                        </h3>
                        <span
                          className={`w-2 h-2 rounded-full ${
                            u.is_active ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{u.email}</p>
                        {u.is_locked && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-red-500/15 text-red-500 border border-red-500/30 flex items-center gap-0.5">
                            <Lock className="w-2.5 h-2.5" /> Locked
                          </span>
                        )}
                        {u.must_change_password && !u.is_locked && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30 flex items-center gap-0.5">
                            <KeyRound className="w-2.5 h-2.5" /> Temp Pwd
                          </span>
                        )}
                        {u.mfa_enrolled && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-500/15 text-emerald-600 border border-emerald-500/30 flex items-center gap-0.5" title="Authenticator app is set up">
                            <ShieldCheck className="w-2.5 h-2.5" /> 2-step
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border flex items-center gap-1 flex-shrink-0 ${roleMeta.badgeClass}`}
                  >
                    <RoleIcon className="w-3 h-3" />
                    <span>{roleMeta.label}</span>
                  </span>
                </div>

                {/* Assignment tags */}
                <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-white/5 text-xs">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Department:</span>
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {u.role === 'infra_manager' ? (u.infra_department_ids?.length ? `${u.infra_department_ids.length} department${u.infra_department_ids.length === 1 ? '' : 's'}` : 'None chosen') : (u.department_name || 'Organization Core')}
                    </span>
                  </div>

                </div>

                {/* Card footer with actions */}
                <div className="pt-2 border-t border-slate-100 dark:border-white/5 flex items-center justify-between">
                  <span className="text-[10px] font-mono text-slate-400">ID #{u.id}</span>

                  <div className="flex items-center gap-1">
                    {u.is_locked && (
                      <button
                        onClick={() => handleUnlockUser(u)}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30 flex items-center gap-1 cursor-pointer transition"
                        title="Unlock Locked Account"
                      >
                        <ShieldCheck className="w-3 h-3 text-red-500" />
                        <span>Unlock</span>
                      </button>
                    )}

                    {isSuperAdmin && u.mfa_enrolled && u.id !== currentUser?.id && (
                      <button
                        onClick={() => handleResetMfa(u)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer transition"
                        title="Reset authenticator (lost phone)"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {isSuperAdmin && u.id !== currentUser?.id && (
                      <button
                        onClick={() => handleOpenResetPassword(u)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/30 cursor-pointer transition"
                        title="Reset / Generate Temporary Password"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      onClick={() => {
                        setEditUser(u);
                        setEditForm({
                          full_name: u.full_name || '',
                          role: u.role || 'user',
                          department_id: u.department_id ? String(u.department_id) : '',
                        });
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
                      title="Edit Profile"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>

                    {isSuperAdmin && u.id !== currentUser?.id && (
                      <>
                        <button
                          onClick={() => handleToggleActive(u)}
                          className={`p-1.5 rounded-lg ${
                            u.is_active
                              ? 'text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                              : 'text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                          }`}
                          title={u.is_active ? 'Deactivate User' : 'Reactivate User'}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteUser(u)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                          title="Delete User"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* ── COMPACT ROSTER TABLE ── */
        <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200/80 dark:border-white/10 rounded-3xl overflow-hidden shadow-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-white/10 text-slate-500 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-5 py-3 font-bold">User Identity</th>
                <th className="px-5 py-3 font-bold">Role</th>
                <th className="px-5 py-3 font-bold">Department</th>
                <th className="px-5 py-3 font-bold">Status</th>
                <th className="px-5 py-3 font-bold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {filteredUsers.map(u => {
                const roleMeta = ROLE_METRICS[u.role] || ROLE_METRICS.user;
                return (
                  <tr key={u.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs text-white"
                          style={{ backgroundColor: u.avatar_color || '#6366f1' }}
                        >
                          {getInitials(u.full_name)}
                        </div>
                        <div>
                          <span className="font-bold text-slate-900 dark:text-white block">{u.full_name}</span>
                          <span className="text-[11px] text-slate-400 font-mono">{u.email}</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${roleMeta.badgeClass}`}>
                        {roleMeta.label}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-slate-700 dark:text-slate-300">
                      {u.role === 'infra_manager' ? (u.infra_department_ids || []).map(id => departments.find(d => d.id === id)?.name).filter(Boolean).join(', ') || 'None chosen' : (u.department_name || (u.role === 'ceo' ? 'Executive Suite' : 'Core Operations'))}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-col gap-1 items-start">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            u.is_active
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : 'bg-slate-500/10 text-slate-400'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${u.is_active ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                          {u.is_active ? 'Active' : 'Inactive'}
                        </span>
                        {u.is_locked && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-red-500/15 text-red-500 border border-red-500/30">
                            <Lock className="w-2.5 h-2.5" /> Locked
                          </span>
                        )}
                        {u.must_change_password && !u.is_locked && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30">
                            <KeyRound className="w-2.5 h-2.5" /> Temp Pwd
                          </span>
                        )}
                        {u.mfa_enrolled && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/15 text-emerald-600 border border-emerald-500/30" title="Authenticator app is set up">
                            <ShieldCheck className="w-2.5 h-2.5" /> 2-step
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {u.is_locked && (
                          <button
                            onClick={() => handleUnlockUser(u)}
                            className="px-2 py-1 rounded-lg text-[10px] font-bold bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30 flex items-center gap-1 cursor-pointer transition"
                            title="Unlock Locked Account"
                          >
                            <ShieldCheck className="w-3 h-3 text-red-500" />
                            <span className="hidden sm:inline">Unlock</span>
                          </button>
                        )}
                        {isSuperAdmin && u.id !== currentUser?.id && (
                          <button
                            onClick={() => handleOpenResetPassword(u)}
                            className="p-1 rounded-lg text-slate-400 hover:text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/30 cursor-pointer"
                            title="Reset / Generate Temporary Password"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setEditUser(u);
                            setEditForm({
                              full_name: u.full_name || '',
                              role: u.role || 'user',
                              department_id: u.department_id ? String(u.department_id) : '',
                            });
                          }}
                          className="p-1 rounded-lg text-slate-400 hover:text-indigo-600"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        {isSuperAdmin && u.id !== currentUser?.id && (
                          <button
                            onClick={() => handleDeleteUser(u)}
                            className="p-1 rounded-lg text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── 5. MODALS ── */}

      {/* ADD TEAM MEMBER MODAL */}
      {addUserOpen && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setAddUserOpen(false)} />
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200/80 dark:border-white/15 overflow-hidden animate-in fade-in-50 zoom-in-95 text-left">
            <div className="flex items-center justify-between px-6 py-4.5 border-b border-slate-200/60 dark:border-white/10">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">Register Team Member</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Consumes 1 seat on your {planQuota?.plan?.displayName || ''} plan.
                  </p>
                </div>
              </div>
              <button onClick={() => setAddUserOpen(false)} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddUser} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={userForm.full_name}
                  onChange={e => setUserForm(p => ({ ...p, full_name: e.target.value }))}
                  placeholder="e.g. Maya Patel"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-white/10 font-semibold"
                  autoFocus
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Email Address <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={userForm.email}
                  onChange={e => setUserForm(p => ({ ...p, email: e.target.value }))}
                  placeholder="member@company.com"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-white/10 font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Organizational Role <span className="text-red-500">*</span>
                </label>
                <AppSelect
                  value={userForm.role}
                  onChange={e => setUserForm(p => ({
                    ...p,
                    role: e.target.value,
                    department_id: (e.target.value === 'ceo' || e.target.value === 'super_admin' || e.target.value === 'infra_manager') ? '' : p.department_id,
                  }))}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-white/10 font-semibold"
                >
                  <option value="user">Team User (Service Line Specialist)</option>
                  <option value="dept_admin">Department Admin (Divisional Leader)</option>
                  {roleCounts.ceo === 0 ? (
                    <option value="ceo">CEO / Executive (Max 1)</option>
                  ) : (
                    <option value="ceo" disabled>CEO (Already Assigned — Max 1)</option>
                  )}
                  {isSuperAdmin && (roleCounts.infra_manager === 0 ? (
                    <option value="infra_manager">Infra Manager (Read-only, Max 1)</option>
                  ) : (
                    <option value="infra_manager" disabled>Infra Manager (Already Assigned — Max 1)</option>
                  ))}
                </AppSelect>
                <span className="text-[10px] text-slate-400 mt-1 block">
                  * Super Admin is strictly 1 person (organization owner). CEO is strictly 1 person.
                </span>
              </div>

              {userForm.role === 'ceo' && (
                <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-indigo-700 dark:text-indigo-300 flex items-center gap-2">
                  <Briefcase className="w-4 h-4 shrink-0" />
                  <span>The CEO has organization-wide executive access across all departments, portfolios, and reports. No department assignment is required.</span>
                </div>
              )}

              {userForm.role === 'infra_manager' && (
                departments.length === 0
                  ? <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300">Create a department first, then choose which ones the Infra Manager may see.</div>
                  : <InfraDeptPicker departments={departments} value={infraDepts} onChange={setInfraDepts} />
              )}

              {userForm.role !== 'super_admin' && userForm.role !== 'ceo' && userForm.role !== 'infra_manager' && (
                departments.length === 0 ? (
                  <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col gap-3">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          Department Required
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                          {userForm.role === 'dept_admin' ? 'A Department Admin' : 'A Team User'} must be assigned to an operational department. Your organization has no departments created yet.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDeptName('');
                        setAddDeptOpen(true);
                      }}
                      className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-bold rounded-xl bg-amber-500 hover:bg-amber-600 text-white shadow-md shadow-amber-500/20 transition cursor-pointer"
                    >
                      <Building2 className="w-4 h-4" />
                      <span>Create Department Now</span>
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        Department Assignment <span className="text-red-500">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setDeptName('');
                          setAddDeptOpen(true);
                        }}
                        className="text-[11px] font-semibold text-indigo-500 hover:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>New Department</span>
                      </button>
                    </div>
                    <AppSelect
                      value={userForm.department_id}
                      required
                      onChange={e => setUserForm(p => ({ ...p, department_id: e.target.value }))}
                      className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-white/10 font-semibold"
                    >
                      <option value="">-- Choose Department --</option>
                      {departments.map(d => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </AppSelect>
                  </div>
                )
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Temporary Password (Optional)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const rand = 'Temp@' + Math.random().toString(36).substring(2, 8).toUpperCase() + '!';
                      setUserForm(p => ({ ...p, temp_password: rand }));
                    }}
                    className="text-[11px] font-semibold text-indigo-500 hover:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Auto-Generate</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={userForm.temp_password || ''}
                  onChange={e => setUserForm(p => ({ ...p, temp_password: e.target.value }))}
                  placeholder="Leave empty to auto-generate (e.g. Temp@9K2X1!)"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-white/10 font-mono text-sm"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  The user will be required to create a new permanent password on their first login.
                </span>
              </div>

              <div className="flex gap-3 pt-3 border-t border-slate-200/60 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setAddUserOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 flex-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingUser || (departments.length === 0 && userForm.role !== 'ceo')}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-lg shadow-indigo-500/25 flex-1 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submittingUser && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {submittingUser
                      ? 'Adding…'
                      : (departments.length === 0 && userForm.role !== 'ceo'
                        ? 'Department Required First'
                        : 'Add Member')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* EDIT USER MODAL */}
      {editUser && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setEditUser(null)} />
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200/80 dark:border-white/15 overflow-hidden animate-in fade-in-50 zoom-in-95 text-left">
            <div className="flex items-center justify-between px-6 py-4.5 border-b border-slate-200/60 dark:border-white/10">
              <h3 className="text-base font-black text-slate-900 dark:text-white">Edit User Profile</h3>
              <button onClick={() => setEditUser(null)} className="p-2 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleEditUser} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={editForm.full_name}
                  onChange={e => setEditForm(p => ({ ...p, full_name: e.target.value }))}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-white/10 font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Role
                </label>
                <AppSelect
                  value={editForm.role}
                  disabled={editUser?.role === 'super_admin'}
                  onChange={e => setEditForm(p => ({
                    ...p,
                    role: e.target.value,
                    department_id: (e.target.value === 'ceo' || e.target.value === 'super_admin' || e.target.value === 'infra_manager') ? '' : p.department_id,
                  }))}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-white/10 font-semibold"
                >
                  {editUser?.role === 'super_admin' ? (
                    <option value="super_admin">Super Admin (Organization Lead)</option>
                  ) : (
                    <>
                      <option value="user">Team User</option>
                      <option value="dept_admin">Dept Admin</option>
                      {(roleCounts.ceo === 0 || editUser?.role === 'ceo') && (
                        <option value="ceo">CEO / Executive (Max 1)</option>
                      )}
                      {isSuperAdmin && (roleCounts.infra_manager === 0 || editUser?.role === 'infra_manager') && (
                        <option value="infra_manager">Infra Manager (Read-only, Max 1)</option>
                      )}
                    </>
                  )}
                </AppSelect>
                {editUser?.role === 'super_admin' && (
                  <span className="text-[10px] text-slate-400 mt-1 block">Super Admin role is permanent (strictly 1 organization lead).</span>
                )}
              </div>

              {editForm.role === 'infra_manager' && (
                <InfraDeptPicker departments={departments} value={editInfraDepts} onChange={setEditInfraDepts} />
              )}

              {editForm.role !== 'super_admin' && editForm.role !== 'ceo' && editForm.role !== 'infra_manager' && (
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Department
                  </label>
                  <AppSelect
                    value={editForm.department_id}
                    onChange={e => setEditForm(p => ({ ...p, department_id: e.target.value }))}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-white/10 font-semibold"
                  >
                    <option value="">-- Choose Department --</option>
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </AppSelect>
                </div>
              )}

              <div className="flex gap-3 pt-3 border-t border-slate-200/60 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setEditUser(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 flex-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingEdit}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-lg shadow-indigo-500/25 flex-1 flex items-center justify-center gap-2"
                >
                  {submittingEdit && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{submittingEdit ? 'Saving…' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* QUICK CREATE DEPARTMENT MODAL */}
      {addDeptOpen && createPortal(
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl shadow-2xl p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200/60 dark:border-white/10">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Create New Department
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Add an operational department to organize teams and services
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAddDeptOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateDepartment} className="mt-5 space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Department Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={deptName}
                  onChange={e => setDeptName(e.target.value)}
                  placeholder="e.g. IT Operations, Sales, Engineering"
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-white/10 font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              {planQuota && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-white/10 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">Plan Department Limit:</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {planQuota.usage.departments} / {planQuota.isUnlimitedDepartments ? '∞' : planQuota.plan.maxDepartments} used
                  </span>
                </div>
              )}

              <div className="flex gap-3 pt-3 border-t border-slate-200/60 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setAddDeptOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex-1 cursor-pointer transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingDept}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-lg shadow-amber-500/25 flex-1 flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50"
                >
                  {submittingDept && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{submittingDept ? 'Creating…' : 'Create Department'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* CREDENTIALS DIALOG (AFTER CREATE OR RESET) */}
      {credentialsModal.open && createPortal(
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setCredentialsModal(p => ({ ...p, open: false }))} />
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200/80 dark:border-white/15 overflow-hidden animate-in fade-in-50 zoom-in-95 text-left p-6 space-y-5">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {credentialsModal.isReset ? 'Password Reset Successfully' : 'Team Member Created'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {credentialsModal.isReset
                    ? 'A new temporary password has been generated for this user.'
                    : 'The user profile has been created with temporary credentials.'}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-white/10 space-y-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Member</span>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  {credentialsModal.user?.full_name} ({credentialsModal.user?.email})
                </div>
              </div>

              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Temporary Password</span>
                <div className="flex items-center gap-2">
                  <div className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-black/60 border border-slate-200 dark:border-white/10 font-mono text-sm text-indigo-600 dark:text-indigo-400 font-bold select-all">
                    {credentialsModal.tempPassword}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(credentialsModal.tempPassword);
                      setCopied(true);
                      toast.success('Password copied to clipboard');
                      setTimeout(() => setCopied(false), 2000);
                    }}
                    className="p-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-md shadow-indigo-600/20"
                    title="Copy to Clipboard"
                  >
                    {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Mandatory First-Login Setup:</strong> When the user signs in with this temporary password, the system will immediately require them to create their own secure permanent password before accessing the system.
              </span>
            </div>

            <button
              type="button"
              onClick={() => setCredentialsModal(p => ({ ...p, open: false }))}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 font-bold text-xs transition cursor-pointer"
            >
              Done & Close
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* RESET TEMPORARY PASSWORD MODAL */}
      {resetModal.open && createPortal(
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setResetModal({ open: false, user: null, tempPassword: '', submitting: false })} />
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200/80 dark:border-white/15 overflow-hidden animate-in fade-in-50 zoom-in-95 text-left p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200/60 dark:border-white/10 pb-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Reset User Password</h3>
                  <p className="text-xs text-slate-500">{resetModal.user?.full_name} ({resetModal.user?.email})</p>
                </div>
              </div>
              <button
                onClick={() => setResetModal({ open: false, user: null, tempPassword: '', submitting: false })}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleExecuteResetPassword} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    New Temporary Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const rand = 'Temp@' + Math.random().toString(36).substring(2, 8).toUpperCase() + '!';
                      setResetModal(p => ({ ...p, tempPassword: rand }));
                    }}
                    className="text-[11px] font-semibold text-purple-600 dark:text-purple-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Generate New</span>
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={resetModal.tempPassword}
                  onChange={e => setResetModal(p => ({ ...p, tempPassword: e.target.value }))}
                  placeholder="Temp@123456!"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-white/10 font-mono text-sm"
                />
              </div>

              <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/20 text-xs text-purple-700 dark:text-purple-300 space-y-1">
                <div>• Resets failed attempts and immediately unlocks user profile if locked.</div>
                <div>• Revokes all previous active sessions and refresh tokens.</div>
                <div>• The user will be required to choose a new permanent password on next login.</div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setResetModal({ open: false, user: null, tempPassword: '', submitting: false })}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 flex-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetModal.submitting}
                  className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold shadow-lg shadow-purple-500/25 flex-1 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {resetModal.submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{resetModal.submitting ? 'Resetting…' : 'Reset Password'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
