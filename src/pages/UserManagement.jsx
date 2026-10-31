import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { confirmDialog } from '../components/ConfirmHost';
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
  Edit2,
  Trash2,
  Power,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Sparkles,
  Lock,
  LayoutGrid,
  List,
  Loader2,
  X,
  KeyRound,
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
import MemberSetupDialog from '../components/memberSetup/MemberSetupDialog';
import '../components/memberSetup/userAccess.css';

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
  const pendingCredentials = React.useRef(null);
  const finishAddUser = () => {
    setAddUserOpen(false);
    setUserForm({ full_name: '', email: '', role: 'user', department_id: '', temp_password: '' });
    setInfraDepts([]);
    const c = pendingCredentials.current;
    pendingCredentials.current = null;
    if (c) setCredentialsModal({ open: true, user: { full_name: c.full_name, email: c.email }, tempPassword: c.tempPassword, isReset: false });
  };

  const handleAddUser = async (e) => {
    e?.preventDefault?.();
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
      fetchUsers();
      fetchPlanQuota();
      // the dialog plays its ✓ first; the credentials open when it closes (finishAddUser)
      pendingCredentials.current = data.tempPassword ? { full_name: data.full_name, email: data.email, tempPassword: data.tempPassword } : null;
      return true;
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
    e?.preventDefault?.();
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
      fetchUsers();
      return true;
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

  const ROLE_TONE = { super_admin: '#a855f7', ceo: '#6366f1', dept_admin: '#d97706', user: '#059669', infra_manager: '#0284c7' };
  const ROLE_CARDS = [
    { id: 'super_admin', label: 'Super Admin', note: 'Lead & owner · max 1' },
    { id: 'ceo', label: 'CEO / Executive', note: 'Executive suite · max 1' },
    { id: 'dept_admin', label: 'Department Admins', note: 'Divisional leadership' },
    { id: 'user', label: 'Team Users', note: 'Service line handlers' },
    { id: 'infra_manager', label: 'Infra Managers', note: 'Read-only observer · max 1' },
  ];
  const openEdit = (u) => {
    setEditUser(u);
    setEditForm({ full_name: u.full_name || '', role: u.role || 'user', department_id: u.department_id ? String(u.department_id) : '' });
  };
  const deptLabel = (u) => (u.role === 'infra_manager'
    ? (u.infra_department_ids?.length ? `${u.infra_department_ids.length} department${u.infra_department_ids.length === 1 ? '' : 's'}` : 'None chosen')
    : (u.department_name || (u.role === 'ceo' ? 'Whole organization' : 'Organization core')));
  const seatsUsed = planQuota ? Math.max(users.length, planQuota.usage.users) : 0;
  const seatsFull = planQuota && !planQuota.canAddUser;

  return (
    <div className="ua">
      {/* ── 1. Hero: title, seats and the add button, then the role cards (they filter the roster) ── */}
      <section className="ua-hero">
        <div className="ua-top">
          <div>
            <p className="ua-kicker">
              <Crown />{planQuota?.plan?.displayName || 'Active'} plan
              <span><ShieldCheck />Multi-role access control</span>
            </p>
            <h1>User &amp; Access Matrix</h1>
            <p className="ua-sub">Supervise members across every role, keep within your plan’s seats, and choose which departments each person works in.</p>
          </div>
          <div className="ua-actions">
            {planQuota && (
              <div className="ua-seats">
                <Users />
                <span>Seats <b>{seatsUsed} / {planQuota.isUnlimitedUsers ? '∞' : planQuota.plan.maxUsers}</b></span>
                {!planQuota.isUnlimitedUsers && <span className="ua-free">{Math.max(0, (planQuota.plan.maxUsers || 10) - seatsUsed)} free</span>}
                <Link to="/billing">Expand<ExternalLink /></Link>
              </div>
            )}
            {isSuperAdmin && (
              <button
                type="button"
                className="ua-go"
                disabled={seatsFull}
                title={seatsFull ? `Team seat limit (${planQuota.plan.maxUsers}) reached` : 'Add a team member'}
                onClick={() => {
                  if (seatsFull) { toast.error(`Team seat limit (${planQuota.plan.maxUsers}) reached. Please upgrade to add more users.`); return; }
                  setUserForm({ full_name: '', email: '', role: 'user', department_id: '' });
                  setAddUserOpen(true);
                }}
              >
                <UserPlus /><span>Add team member</span><ArrowRight className="ua-arrow" />
              </button>
            )}
            <NotificationBell />
          </div>
        </div>

        <div className="ua-roles" role="group" aria-label="Filter by role">
          {ROLE_CARDS.map(rc => {
            const Icon = (ROLE_METRICS[rc.id] || ROLE_METRICS.user).icon, on = roleFilter === rc.id;
            return (
              <button key={rc.id} type="button" className="ua-role" aria-pressed={on} style={{ '--ua-role': ROLE_TONE[rc.id] }} onClick={() => setRoleFilter(on ? 'all' : rc.id)}>
                <span className="ms-ico"><Icon /></span>
                <span className="ua-role-t"><b>{rc.label}</b><small>{rc.note}</small></span>
                <span className="ua-role-n"><RollingNumber value={roleCounts[rc.id]} /></span>
                <i className="ms-tick"><Check /></i>
              </button>
            );
          })}
        </div>
      </section>

      {/* ── 2. Notice when no departments exist ── */}
      {!loading && departments.length === 0 && (
        <div className="ua-notice">
          <div>
            <Building2 />
            <div>
              <h4>No departments yet</h4>
              <p>Team users and department admins belong to a department. Create your organization’s departments first.</p>
            </div>
          </div>
          <button type="button" className="ms-btn" style={{ padding: '0 14px' }} onClick={() => { setDeptName(''); setAddDeptOpen(true); }}>
            <Plus />Create department
          </button>
        </div>
      )}

      {/* ── 3. Search, role pills and view switch ── */}
      <div className="ua-bar">
        <label className="ua-search">
          <Search />
          <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search by name, email or department…" aria-label="Search members" />
        </label>
        <div className="ua-right">
          <div className="ua-seg" role="group" aria-label="Role">
            {[
              { id: 'all', label: `All (${roleCounts.all})` },
              { id: 'super_admin', label: `Super Admin (${roleCounts.super_admin})` },
              { id: 'ceo', label: `CEO (${roleCounts.ceo})` },
              { id: 'dept_admin', label: `Dept Admin (${roleCounts.dept_admin})` },
              { id: 'user', label: `User (${roleCounts.user})` },
              { id: 'infra_manager', label: `Infra Manager (${roleCounts.infra_manager})` },
            ].map(r => (
              <button key={r.id} type="button" aria-pressed={roleFilter === r.id} onClick={() => setRoleFilter(r.id)}>{r.label}</button>
            ))}
          </div>
          <div className="ua-seg" role="group" aria-label="Layout">
            <button type="button" className="ua-icon" aria-pressed={viewMode === 'cards'} onClick={() => setViewMode('cards')} title="Cards"><LayoutGrid /></button>
            <button type="button" className="ua-icon" aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')} title="Compact list"><List /></button>
          </div>
        </div>
      </div>

      {/* ── 4. The roster: cards or a compact table ── */}
      {loading ? (
        <ViewState kind="loading" title="Loading organization roster…" description="" />
      ) : filteredUsers.length === 0 ? (
        <div className="ua-empty">
          <EmptyState icon={Users} title="No users match your filter" description="Try adjusting your role or search parameters." />
        </div>
      ) : viewMode === 'cards' ? (
        <div className="ua-grid">
          {filteredUsers.map(u => {
            const roleMeta = ROLE_METRICS[u.role] || ROLE_METRICS.user;
            const RoleIcon = roleMeta.icon;
            const others = isSuperAdmin && u.id !== currentUser?.id;
            return (
              <article key={u.id} className={`ua-card ${u.is_active ? '' : 'is-off'}`} style={{ '--ua-role': ROLE_TONE[u.role] }}>
                <div className="ua-who">
                  <span className="ua-avatar" style={{ backgroundColor: u.avatar_color || '#611c69' }}>
                    {getInitials(u.full_name)}<i className={u.is_active ? '' : 'is-off'} title={u.is_active ? 'Active' : 'Inactive'} />
                  </span>
                  <div className="ua-name"><h3>{u.full_name}</h3><p>{u.email}</p><span className="ua-tag"><RoleIcon />{roleMeta.label}</span></div>
                </div>

                <div className="ua-facts">
                  <p><span><Building2 />Department</span><b>{deptLabel(u)}</b></p>
                  <p><span><Power />Status</span><b>{u.is_active ? 'Active' : 'Inactive'}</b></p>
                </div>

                {(u.is_locked || u.must_change_password || u.mfa_enrolled) && (
                  <div className="ua-flags">
                    {u.is_locked && <span className="ua-flag is-bad"><Lock />Locked</span>}
                    {u.must_change_password && !u.is_locked && <span className="ua-flag is-warn"><KeyRound />Temporary password</span>}
                    {u.mfa_enrolled && <span className="ua-flag" title="Authenticator app is set up"><ShieldCheck />2-step</span>}
                  </div>
                )}

                <div className="ua-foot">
                  <span className="ua-id">ID #{u.id}</span>
                  <div className="ua-tools">
                    {u.is_locked && <button type="button" className="ua-tool is-text" onClick={() => handleUnlockUser(u)} title="Unlock account"><ShieldCheck />Unlock</button>}
                    {isSuperAdmin && u.mfa_enrolled && u.id !== currentUser?.id && <button type="button" className="ua-tool" onClick={() => handleResetMfa(u)} title="Reset authenticator (lost phone)" aria-label={`Reset authenticator for ${u.full_name}`}><ShieldCheck /></button>}
                    {others && <button type="button" className="ua-tool" onClick={() => handleOpenResetPassword(u)} title="Reset / generate temporary password" aria-label={`Reset password for ${u.full_name}`}><KeyRound /></button>}
                    <button type="button" className="ua-tool" onClick={() => openEdit(u)} title="Edit profile" aria-label={`Edit ${u.full_name}`}><Edit2 /></button>
                    {others && (
                      <>
                        <button type="button" className="ua-tool" onClick={() => handleToggleActive(u)} title={u.is_active ? 'Deactivate user' : 'Reactivate user'} aria-label={`${u.is_active ? 'Deactivate' : 'Reactivate'} ${u.full_name}`}><Power /></button>
                        <button type="button" className="ua-tool is-danger" onClick={() => handleDeleteUser(u)} title="Delete user" aria-label={`Delete ${u.full_name}`}><Trash2 /></button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="ua-table-wrap">
          <table className="ua-table">
            <thead>
              <tr><th>Member</th><th>Role</th><th>Department</th><th>Status</th><th style={{ textAlign: 'right' }}>Actions</th></tr>
            </thead>
            <tbody>
              {filteredUsers.map(u => {
                const roleMeta = ROLE_METRICS[u.role] || ROLE_METRICS.user;
                const RoleIcon = roleMeta.icon;
                return (
                  <tr key={u.id} style={{ '--ua-role': ROLE_TONE[u.role] }}>
                    <td>
                      <div className="ua-who">
                        <span className="ua-avatar" style={{ backgroundColor: u.avatar_color || '#611c69' }}>{getInitials(u.full_name)}<i className={u.is_active ? '' : 'is-off'} /></span>
                        <div className="ua-name"><h3 style={{ fontSize: 13.5 }}>{u.full_name}</h3><p>{u.email}</p></div>
                      </div>
                    </td>
                    <td><span className="ua-tag"><RoleIcon />{roleMeta.label}</span></td>
                    <td style={{ fontWeight: 600, color: 'var(--ms-ink-2)' }}>
                      {u.role === 'infra_manager' ? (u.infra_department_ids || []).map(id => departments.find(d => d.id === id)?.name).filter(Boolean).join(', ') || 'None chosen' : deptLabel(u)}
                    </td>
                    <td>
                      <div className="ua-flags">
                        <span className="ua-status"><i className={u.is_active ? '' : 'is-off'} />{u.is_active ? 'Active' : 'Inactive'}</span>
                        {u.is_locked && <span className="ua-flag is-bad"><Lock />Locked</span>}
                        {u.must_change_password && !u.is_locked && <span className="ua-flag is-warn"><KeyRound />Temp</span>}
                        {u.mfa_enrolled && <span className="ua-flag"><ShieldCheck />2-step</span>}
                      </div>
                    </td>
                    <td>
                      <div className="ua-tools" style={{ justifyContent: 'flex-end' }}>
                        {u.is_locked && <button type="button" className="ua-tool is-text" onClick={() => handleUnlockUser(u)} title="Unlock account"><ShieldCheck />Unlock</button>}
                        {isSuperAdmin && u.id !== currentUser?.id && <button type="button" className="ua-tool" onClick={() => handleOpenResetPassword(u)} title="Reset / generate temporary password" aria-label={`Reset password for ${u.full_name}`}><KeyRound /></button>}
                        <button type="button" className="ua-tool" onClick={() => openEdit(u)} title="Edit profile" aria-label={`Edit ${u.full_name}`}><Edit2 /></button>
                        {isSuperAdmin && u.id !== currentUser?.id && <button type="button" className="ua-tool is-danger" onClick={() => handleDeleteUser(u)} title="Delete user" aria-label={`Delete ${u.full_name}`}><Trash2 /></button>}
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

      {/* ADD TEAM MEMBER: the form beside a live preview of the workspace they will get */}
      {addUserOpen && (
        <MemberSetupDialog
          mode="add"
          form={userForm}
          setForm={setUserForm}
          infraDepts={infraDepts}
          setInfraDepts={setInfraDepts}
          departments={departments}
          planName={planQuota?.plan?.displayName || ''}
          roleOptions={[
            { id: 'user' },
            { id: 'dept_admin' },
            { id: 'ceo', disabled: roleCounts.ceo > 0, note: roleCounts.ceo > 0 ? 'Already assigned · max 1' : undefined },
            ...(isSuperAdmin ? [{ id: 'infra_manager', disabled: roleCounts.infra_manager > 0, note: roleCounts.infra_manager > 0 ? 'Already assigned · max 1' : undefined }] : []),
          ]}
          submitting={submittingUser}
          onSubmit={handleAddUser}
          onDone={finishAddUser}
          onClose={() => setAddUserOpen(false)}
          onNewDepartment={() => { setDeptName(''); setAddDeptOpen(true); }}
        />
      )}

      {/* EDIT USER: same dialog, the preview follows role and department changes */}
      {editUser && (
        <MemberSetupDialog
          mode="edit"
          form={editForm}
          setForm={setEditForm}
          infraDepts={editInfraDepts}
          setInfraDepts={setEditInfraDepts}
          departments={departments}
          roleLocked={editUser.role === 'super_admin'}
          roleOptions={editUser.role === 'super_admin' ? [{ id: 'super_admin' }] : [
            { id: 'user' },
            { id: 'dept_admin' },
            { id: 'ceo', disabled: roleCounts.ceo > 0 && editUser.role !== 'ceo', note: roleCounts.ceo > 0 && editUser.role !== 'ceo' ? 'Already assigned · max 1' : undefined },
            ...(isSuperAdmin ? [{ id: 'infra_manager', disabled: roleCounts.infra_manager > 0 && editUser.role !== 'infra_manager', note: roleCounts.infra_manager > 0 && editUser.role !== 'infra_manager' ? 'Already assigned · max 1' : undefined }] : []),
          ]}
          submitting={submittingEdit}
          onSubmit={handleEditUser}
          onDone={() => setEditUser(null)}
          onClose={() => setEditUser(null)}
          onNewDepartment={() => { setDeptName(''); setAddDeptOpen(true); }}
        />
      )}

      {/* QUICK CREATE DEPARTMENT MODAL */}
      {addDeptOpen && createPortal(
        <div className="fixed inset-0 z-[130] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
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
