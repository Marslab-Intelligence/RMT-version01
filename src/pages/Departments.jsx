import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { confirmDialog } from '../components/ConfirmHost';
import AppSelect from '../components/AppSelect';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import {
  Building2,
  Plus,
  X,
  Loader2,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Tag,
  Users as UsersIcon,
  Power,
  ShieldCheck,
  Trash2,
  FilePlus,
  Search,
  Filter,
  ArrowUpDown,
  MoreVertical,
  Edit2,
  AlertCircle,
  RefreshCw,
  Layers,
  CheckCircle2,
  Shield,
  FolderPlus,
  ArrowRight,
  UserCheck,
  LayoutGrid,
  Columns,
  List,
  Sparkles,
  TrendingUp,
  Activity,
  Mail,
  SlidersHorizontal,
  ExternalLink,
  Crown,
  Lock,
  UserPlus,
  Check,
  FolderKanban
} from 'lucide-react';
import StatusBadge from '../components/common/StatusBadge';
import EmptyState from '../components/common/EmptyState';
import RenewalForm from '../components/RenewalForm';
import GlassSelect from '../components/GlassSelect';
import NotificationBell from '../components/common/NotificationBell';
import RollingNumber from '../components/common/RollingNumber';
import '../components/memberSetup/memberSetup.css';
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

export default function Departments() {
  const { token, user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';

  // Data states
  const [departments, setDepartments] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Plan Quota state
  const [planQuota, setPlanQuota] = useState(null);
  const [planQuotaLoading, setPlanQuotaLoading] = useState(false);

  // View Mode: 'split' (Command Console) | 'grid' (Bento Matrix) | 'table' (Dense Roster)
  const [viewMode, setViewMode] = useState(() => {
    return localStorage.getItem('rmt_dept_view_mode') || 'split';
  });

  const handleSetViewMode = (mode) => {
    setViewMode(mode);
    localStorage.setItem('rmt_dept_view_mode', mode);
  };

  // Selected department for Split Console mode
  const [selectedDeptId, setSelectedDeptId] = useState(null);

  // Department active tab state
  const [deptTab, setDeptTab] = useState({}); // { [deptId]: 'services' | 'admins' | 'analytics' }
  const [services, setServices] = useState({}); // { [departmentId]: [service, ...] }
  const [servicesLoading, setServicesLoading] = useState({});

  // Toolbar & filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'inactive'
  const [sortBy, setSortBy] = useState('name-asc');
  const [serviceFilterQuery, setServiceFilterQuery] = useState('');

  // Context Menu state
  const [menuAnchor, setMenuAnchor] = useState(null);
  const menuRef = useRef(null);

  // ── Modals State ──
  // Create Department Form Modal
  const [addDeptOpen, setAddDeptOpen] = useState(false);
  const [submittingDept, setSubmittingDept] = useState(false);
  const [deptForm, setDeptForm] = useState({
    name: '',
    adminMode: 'new', // 'new' | 'existing'
    adminExistingUserId: '',
    adminName: '',
    adminEmail: '',
    adminPassword: '',
    optionalUsers: [] // [{ id, full_name, email, password }]
  });

  // Rename Department Modal
  const [editDept, setEditDept] = useState(null);
  const [editDeptName, setEditDeptName] = useState('');
  const [submittingEditDept, setSubmittingEditDept] = useState(false);

  // Add Service Modal
  const [addServiceFor, setAddServiceFor] = useState(null);
  const [serviceForm, setServiceForm] = useState({
    name: '',
    group_name: '',
    assigned_user_id: ''
  });
  const [submittingService, setSubmittingService] = useState(false);

  // Merge Services into Group Modal
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeGroupName, setMergeGroupName] = useState('');
  const [mergeSelectedServiceIds, setMergeSelectedServiceIds] = useState([]);
  const [mergeAssignedUserId, setMergeAssignedUserId] = useState('');
  const [submittingMerge, setSubmittingMerge] = useState(false);

  // Assign Admin Modal
  const [addAdminFor, setAddAdminFor] = useState(null);
  const [addUserFor, setAddUserFor] = useState(null);
  const [addRenewalFor, setAddRenewalFor] = useState(null);
  const [personForm, setPersonForm] = useState({ full_name: '', email: '', password: '' });
  const [submittingPerson, setSubmittingPerson] = useState(false);
  const [removingUserId, setRemovingUserId] = useState(null);

  // Close context menu on outside click or scroll
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        if (e.target.closest && e.target.closest('[data-actions-trigger]')) return;
        setMenuAnchor(null);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setMenuAnchor(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Fetch departments
  const fetchDepartments = useCallback(async () => {
    if (!token) return;
    try {
      setError(null);
      const res = await fetch('/api/departments', { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error('Failed to load departments');
      const data = await res.json();
      setDepartments(data);
    } catch (err) {
      setError(err.message || 'Failed to load departments');
      toast.error('Failed to load departments');
    } finally {
      setLoading(false);
    }
  }, [token]);

  // Fetch users
  const fetchUsers = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/users', { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        const data = await res.json();
        setAllUsers(data);
      }
    } catch {
      toast.error('Failed to load users');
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

  // Fetch services for a specific department
  const fetchServices = useCallback(async (departmentId) => {
    if (!departmentId) return;
    setServicesLoading(p => ({ ...p, [departmentId]: true }));
    try {
      const res = await fetch(`/api/departments/${departmentId}/services`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = res.ok ? await res.json() : [];
      setServices(p => ({ ...p, [departmentId]: data }));
    } catch {
      toast.error('Failed to load services');
    } finally {
      setServicesLoading(p => ({ ...p, [departmentId]: false }));
    }
  }, [token]);

  useEffect(() => {
    fetchDepartments();
    fetchUsers();
    fetchPlanQuota();
  }, [fetchDepartments, fetchUsers, fetchPlanQuota]);

  // Map dept admins by department_id
  const deptAdminsByDept = useMemo(() => {
    const map = {};
    for (const u of allUsers) {
      if (u.role !== 'dept_admin' || !u.department_id) continue;
      (map[u.department_id] ||= []).push(u);
    }
    return map;
  }, [allUsers]);

  // Map users by department_id
  const usersByDept = useMemo(() => {
    const map = {};
    for (const u of allUsers) {
      if (!u.department_id) continue;
      (map[u.department_id] ||= []).push(u);
    }
    return map;
  }, [allUsers]);

  // Eligible users who can be promoted to department admin
  const eligibleExistingUsers = useMemo(() => {
    return allUsers.filter(u => u.is_active && u.role !== 'super_admin');
  }, [allUsers]);

  // Filtering & Sorting
  const filteredDepartments = useMemo(() => {
    let result = [...departments];

    if (statusFilter === 'active') {
      result = result.filter(d => d.is_active);
    } else if (statusFilter === 'inactive') {
      result = result.filter(d => !d.is_active);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(d => {
        const nameMatch = d.name.toLowerCase().includes(q);
        const adminMatch = (deptAdminsByDept[d.id] || []).some(a =>
          a.full_name?.toLowerCase().includes(q) || a.email?.toLowerCase().includes(q)
        );
        const serviceMatch = (services[d.id] || []).some(s =>
          s.name?.toLowerCase().includes(q) || s.group_name?.toLowerCase().includes(q)
        );
        return nameMatch || adminMatch || serviceMatch;
      });
    }

    result.sort((a, b) => {
      switch (sortBy) {
        case 'name-asc':
          return a.name.localeCompare(b.name);
        case 'name-desc':
          return b.name.localeCompare(a.name);
        case 'services-desc':
          return (parseInt(b.service_count, 10) || 0) - (parseInt(a.service_count, 10) || 0);
        case 'users-desc':
          return (parseInt(b.user_count, 10) || 0) - (parseInt(a.user_count, 10) || 0);
        default:
          return 0;
      }
    });

    return result;
  }, [departments, statusFilter, searchQuery, sortBy, deptAdminsByDept, services]);

  // Selected department object
  const activeSelectedDept = useMemo(() => {
    if (filteredDepartments.length === 0) return null;
    if (selectedDeptId) {
      const found = filteredDepartments.find(d => d.id === selectedDeptId);
      if (found) return found;
    }
    return filteredDepartments[0];
  }, [filteredDepartments, selectedDeptId]);

  // Auto-fetch services when active department changes
  useEffect(() => {
    if (activeSelectedDept?.id && !services[activeSelectedDept.id]) {
      fetchServices(activeSelectedDept.id);
    }
  }, [activeSelectedDept?.id, fetchServices, services]);

  // Grouped services for active selected department
  const activeDepartmentServices = useMemo(() => {
    if (!activeSelectedDept) return [];
    return services[activeSelectedDept.id] || [];
  }, [activeSelectedDept, services]);

  const filteredActiveServices = useMemo(() => {
    if (!serviceFilterQuery.trim()) return activeDepartmentServices;
    const q = serviceFilterQuery.toLowerCase().trim();
    return activeDepartmentServices.filter(s =>
      s.name.toLowerCase().includes(q) ||
      (s.group_name && s.group_name.toLowerCase().includes(q))
    );
  }, [activeDepartmentServices, serviceFilterQuery]);

  const serviceGroups = useMemo(() => {
    const groups = {};
    const ungrouped = [];
    for (const s of filteredActiveServices) {
      if (s.group_name && s.group_name.trim()) {
        const gName = s.group_name.trim();
        (groups[gName] ||= []).push(s);
      } else {
        ungrouped.push(s);
      }
    }
    return { groups, ungrouped };
  }, [filteredActiveServices]);

  // Executive KPI summary stats
  const stats = useMemo(() => {
    const totalDepts = departments.length;
    const activeDepts = departments.filter(d => d.is_active).length;
    const totalServices = departments.reduce((acc, d) => acc + (parseInt(d.service_count, 10) || 0), 0);
    const assignedUsers = allUsers.filter(u => u.department_id != null);
    const totalUsers = assignedUsers.length;
    const healthPercent = totalDepts > 0 ? Math.round((activeDepts / totalDepts) * 100) : 100;
    return {
      totalDepts,
      activeDepts,
      totalServices,
      totalUsers,
      healthPercent
    };
  }, [departments, allUsers]);

  // ── Handlers ──

  // Add Department (Department Only)
  const handleAddDepartment = async (e) => {
    e.preventDefault();
    if (!deptForm.name.trim()) {
      toast.error('Department name is required');
      return;
    }

    // Check Plan Limits
    if (planQuota && !planQuota.canAddDepartment) {
      toast.error(
        `You have reached the department limit (${planQuota.plan.maxDepartments}) for your ${planQuota.plan.displayName} plan. Please upgrade to create more departments.`
      );
      return;
    }

    setSubmittingDept(true);
    try {
      const payload = {
        name: deptForm.name.trim()
      };

      const res = await fetch('/api/departments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 402) {
          toast.error(data.message || 'Plan limit reached. Please upgrade.');
        } else {
          toast.error(data.error || 'Failed to create department');
        }
        return;
      }

      toast.success(`Department "${data.name}" created successfully!`);
      setAddDeptOpen(false);
      setDeptForm({
        name: '',
        adminMode: 'new',
        adminExistingUserId: '',
        adminName: '',
        adminEmail: '',
        adminPassword: '',
        optionalUsers: []
      });
      fetchDepartments();
      fetchPlanQuota();
    } catch (err) {
      toast.error('Failed to create department');
    } finally {
      setSubmittingDept(false);
    }
  };

  // Add optional user row in department form
  const handleAddOptionalUserRow = () => {
    const currentSeatsNeeded = (deptForm.adminMode === 'new' ? 1 : 0) + deptForm.optionalUsers.length + 1;
    if (planQuota && !planQuota.isUnlimitedUsers && currentSeatsNeeded > planQuota.remaining.users) {
      toast.error(`Cannot add more users: seat quota (${planQuota.remaining.users} available) reached.`);
      return;
    }
    setDeptForm(prev => ({
      ...prev,
      optionalUsers: [...prev.optionalUsers, { id: Date.now(), full_name: '', email: '', password: '' }]
    }));
  };

  const handleRemoveOptionalUserRow = (id) => {
    setDeptForm(prev => ({
      ...prev,
      optionalUsers: prev.optionalUsers.filter(u => u.id !== id)
    }));
  };

  const handleUpdateOptionalUser = (id, field, value) => {
    setDeptForm(prev => ({
      ...prev,
      optionalUsers: prev.optionalUsers.map(u => (u.id === id ? { ...u, [field]: value } : u))
    }));
  };

  // Rename department
  const handleEditDepartment = async (e) => {
    e.preventDefault();
    if (!editDeptName.trim() || !editDept) return;
    setSubmittingEditDept(true);
    try {
      const res = await fetch(`/api/departments/${editDept.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: editDeptName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to update department');
        return;
      }
      toast.success(`Department renamed to "${data.name}"`);
      setEditDept(null);
      setEditDeptName('');
      fetchDepartments();
    } catch {
      toast.error('Network error');
    } finally {
      setSubmittingEditDept(false);
    }
  };

  // Toggle department active
  const handleToggleDeptActive = async (dept) => {
    try {
      const res = await fetch(`/api/departments/${dept.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ is_active: !dept.is_active }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to update department');
        return;
      }
      toast.success(`Department ${data.is_active ? 'activated' : 'deactivated'}`);
      setMenuAnchor(null);
      fetchDepartments();
    } catch {
      toast.error('Network error');
    }
  };

  // Add Service (Unlimited)
  const handleAddService = async (e) => {
    e.preventDefault();
    if (!serviceForm.name.trim() || !addServiceFor) return;
    setSubmittingService(true);
    try {
      const res = await fetch(`/api/departments/${addServiceFor}/services`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: serviceForm.name.trim(),
          group_name: serviceForm.group_name.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to create service');
        return;
      }
      toast.success(`Service "${data.name}" registered`);
      setAddServiceFor(null);
      setServiceForm({ name: '', group_name: '', assigned_user_id: '' });
      fetchServices(addServiceFor);
      fetchDepartments();
    } catch {
      toast.error('Network error');
    } finally {
      setSubmittingService(false);
    }
  };

  // Merge Services into Group & Assign Single User
  const handleMergeServices = async (e) => {
    e.preventDefault();
    if (!mergeGroupName.trim()) {
      toast.error('Group name is required');
      return;
    }
    if (mergeSelectedServiceIds.length === 0) {
      toast.error('Please select at least one service to merge');
      return;
    }
    if (!activeSelectedDept) return;

    setSubmittingMerge(true);
    try {
      const res = await fetch(`/api/departments/${activeSelectedDept.id}/service-groups/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          group_name: mergeGroupName.trim(),
          service_ids: mergeSelectedServiceIds,
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to merge services');
        return;
      }
      toast.success(data.message || `Services merged into group "${mergeGroupName.trim()}"`);
      setMergeModalOpen(false);
      setMergeGroupName('');
      setMergeSelectedServiceIds([]);
      setMergeAssignedUserId('');
      fetchServices(activeSelectedDept.id);
      fetchDepartments();
      fetchUsers();
    } catch {
      toast.error('Network error merging services');
    } finally {
      setSubmittingMerge(false);
    }
  };

  // Toggle service active
  const handleToggleServiceActive = async (departmentId, service) => {
    try {
      const res = await fetch(`/api/services/${service.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ is_active: !service.is_active }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to update service');
        return;
      }
      toast.success(`Service ${data.is_active ? 'activated' : 'deactivated'}`);
      fetchServices(departmentId);
    } catch {
      toast.error('Network error');
    }
  };

  // Assign Admin directly
  const handleAddAdmin = async (e) => {
    e.preventDefault();
    if (!personForm.full_name.trim() || !personForm.email.trim()) return;
    setSubmittingPerson(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          ...personForm,
          role: 'dept_admin',
          department_id: addAdminFor
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to add admin');
        return;
      }
      toast.success(`${data.full_name} designated as Department Admin`);
      setAddAdminFor(null);
      setPersonForm({ full_name: '', email: '', password: '' });
      fetchUsers();
      fetchDepartments();
      fetchPlanQuota();
    } catch {
      toast.error('Network error');
    } finally {
      setSubmittingPerson(false);
    }
  };

  // Add User directly to a service / department
  const handleAddUser = async (e) => {
    e.preventDefault();
    if (!personForm.full_name.trim() || !personForm.email.trim() || !addUserFor) return;
    setSubmittingPerson(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          ...personForm,
          role: 'user',
          department_id: addUserFor.departmentId,
          category_id: addUserFor.categoryId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to add user');
        return;
      }
      toast.success(`${data.full_name} added to ${addUserFor.categoryName}`);
      setAddUserFor(null);
      setPersonForm({ full_name: '', email: '', password: '' });
      fetchUsers();
      fetchDepartments();
      fetchPlanQuota();
    } catch {
      toast.error('Network error');
    } finally {
      setSubmittingPerson(false);
    }
  };

  // Remove member
  const handleRemovePerson = async (u) => {
    if (u.id === user?.id) return;
    if (!(await confirmDialog({ title: 'Remove from roster?', message: `Remove ${u.full_name} from the department roster?`, confirmText: 'Remove', tone: 'danger' }))) return;
    setRemovingUserId(u.id);
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to remove user');
        return;
      }
      toast.success(`${u.full_name} removed`);
      fetchUsers();
      fetchDepartments();
      fetchPlanQuota();
    } catch {
      toast.error('Network error');
    } finally {
      setRemovingUserId(null);
    }
  };

  return (
    <div className="ua">
      {/* ── 1. Top Executive Plan & Capacity Header Bar ── */}
      <section className="ua-hero">
        <div className="ua-top">
          <div>
            <p className="ua-kicker">
              <Crown />{planQuota?.plan?.displayName || 'Active'} Tier Fleet
              <span><ShieldCheck />Mandatory Admin Guard Active</span>
              <span><Sparkles />Unlimited Services</span>
            </p>

            <h1>Department &amp; Team Hub</h1>

            <p className="ua-sub">
              Orchestrate department divisions, service groups with dedicated single-owner leads, and team rosters tailored to your plan.
            </p>
          </div>

          {/* Action Toolbar & Plan Meter Pills */}
          <div className="ua-actions">
            {/* Real-time Plan Quota Status Pills */}
            {planQuota && (
              <div className="ua-seats">
                <Building2 />
                <span>Depts <b>{planQuota.usage.departments} / {planQuota.isUnlimitedDepartments ? '∞' : planQuota.plan.maxDepartments}</b></span>
                <UsersIcon />
                <span>Seats <b>{planQuota.usage.users} / {planQuota.isUnlimitedUsers ? '∞' : planQuota.plan.maxUsers}</b></span>
                {!planQuota.isUnlimitedUsers && (
                  <span className="ua-free">
                    {planQuota.remaining.users} free
                  </span>
                )}
                <Link to="/billing">
                  Manage Plan <ExternalLink />
                </Link>
              </div>
            )}

            {isSuperAdmin && (
              <button
                type="button"
                className="ua-go"
                disabled={planQuota && !planQuota.canAddDepartment}
                title={planQuota && !planQuota.canAddDepartment ? `Department limit of ${planQuota.plan.maxDepartments} reached` : 'Create Department'}
                onClick={() => {
                  if (planQuota && !planQuota.canAddDepartment) {
                    toast.error(`Department limit of ${planQuota.plan.maxDepartments} reached. Please upgrade your plan.`);
                    return;
                  }
                  setAddDeptOpen(true);
                }}
              >
                <Plus />
                <span>Create Department</span>
                <ArrowRight className="ua-arrow" />
              </button>
            )}

            <NotificationBell />
          </div>
        </div>

        {/* ── 2. Top Executive Bento Metric Cards ── */}
        <div className="ua-roles" role="region" aria-label="Fleet Metrics">
          {/* Total Fleet Units */}
          <div className="ua-role" style={{ '--ua-role': 'var(--brand-600)' }}>
            <span className="ms-ico"><Building2 /></span>
            <span className="ua-role-t">
              <b>Fleet Units</b>
              <small>{stats.activeDepts} active · {planQuota?.isUnlimitedDepartments ? 'Unlimited' : `${planQuota?.plan?.maxDepartments || stats.totalDepts} max`}</small>
            </span>
            <span className="ua-role-n"><RollingNumber value={stats.totalDepts} /></span>
          </div>

          {/* Service Offerings (Unlimited) */}
          <div className="ua-role" style={{ '--ua-role': '#059669' }}>
            <span className="ms-ico"><Tag /></span>
            <span className="ua-role-t">
              <b>Total Services</b>
              <small>Unlimited · Grouped &amp; single-lead</small>
            </span>
            <span className="ua-role-n"><RollingNumber value={stats.totalServices} /></span>
          </div>

          {/* Team Force / Seats */}
          <div className="ua-role" style={{ '--ua-role': 'var(--brand-500)' }}>
            <span className="ms-ico"><UsersIcon /></span>
            <span className="ua-role-t">
              <b>Team Force</b>
              <small>{planQuota?.remaining?.users ?? 0} seats free · / {planQuota?.isUnlimitedUsers ? '∞' : (planQuota?.plan?.maxUsers || stats.totalUsers)} max</small>
            </span>
            <span className="ua-role-n"><RollingNumber value={stats.totalUsers} /></span>
          </div>

          {/* Operational Health Index */}
          <div className="ua-role" style={{ '--ua-role': '#d97706' }}>
            <span className="ms-ico"><Activity /></span>
            <span className="ua-role-t">
              <b>Fleet Health</b>
              <small>{stats.activeDepts} of {stats.totalDepts} operational</small>
            </span>
            <span className="ua-role-n"><RollingNumber value={`${stats.healthPercent}%`} /></span>
          </div>
        </div>
      </section>

      {/* ── 3. Search, Filter & View Controls ── */}
      <div className="ua-bar">
        <label className="ua-search">
          <Search />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search by department name, admin lead, or service…"
            aria-label="Search departments"
          />
        </label>

        <div className="ua-right">
          {/* Status Filter Pills */}
          <div className="ua-seg" role="group" aria-label="Status filter">
            {['all', 'active', 'inactive'].map(st => (
              <button
                key={st}
                type="button"
                aria-pressed={statusFilter === st}
                onClick={() => setStatusFilter(st)}
                className="capitalize"
              >
                {st}
              </button>
            ))}
          </div>

          {/* Sort selector */}
          <AppSelect
            value={sortBy}
            onChange={e => setSortBy(e.target.value)}
            className="text-xs bg-[var(--ms-paper)] border border-[var(--ms-line)] rounded-xl px-3 py-1.5 font-semibold text-[var(--ms-ink)]"
          >
            <option value="name-asc">Name (A → Z)</option>
            <option value="name-desc">Name (Z → A)</option>
            <option value="services-desc">Most Services</option>
            <option value="users-desc">Most Team Members</option>
          </AppSelect>

          {/* View switcher */}
          <div className="ua-seg" role="group" aria-label="Layout">
            <button
              type="button"
              className="ua-icon"
              aria-pressed={viewMode === 'split'}
              onClick={() => handleSetViewMode('split')}
              title="Split Command Console"
            >
              <Columns />
            </button>
            <button
              type="button"
              className="ua-icon"
              aria-pressed={viewMode === 'grid'}
              onClick={() => handleSetViewMode('grid')}
              title="Bento Matrix View"
            >
              <LayoutGrid />
            </button>
          </div>
        </div>
      </div>

      {/* ── 4. Main Body: Split Console or Bento Matrix View ── */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-24 text-[var(--ms-soft)]">
          <Loader2 className="w-8 h-8 animate-spin text-brand-600 dark:text-brand-400 mb-3" />
          <p className="text-xs font-semibold">Loading Department Hub fleet...</p>
        </div>
      ) : filteredDepartments.length === 0 ? (
        <div className="bg-[var(--ms-paper)] rounded-3xl p-12 border border-[var(--ms-line)] text-center text-[var(--ms-ink)] shadow-md">
          <EmptyState
            icon={Building2}
            title="No departments found"
            description={searchQuery ? 'Try adjusting your search criteria.' : 'Create your first department with a mandatory admin to begin.'}
            action={
              isSuperAdmin && (
                <button
                  onClick={() => setAddDeptOpen(true)}
                  className="mt-4 px-4 py-2 bg-brand-600 text-white rounded-xl text-xs font-bold shadow-md shadow-brand-500/20 hover:bg-brand-500"
                >
                  Create Department
                </button>
              )
            }
          />
        </div>
      ) : viewMode === 'split' ? (
        /* ── SPLIT CONSOLE VIEW ── */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Department Roster List (4 cols) */}
          <div className="lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-black uppercase tracking-wider text-[var(--ms-soft)]">
                Fleet Units ({filteredDepartments.length})
              </span>
              <span className="text-[10px] text-[var(--ms-soft)]">Select to inspect</span>
            </div>

            <div className="space-y-2.5 max-h-[calc(100vh-280px)] overflow-y-auto pr-1">
              {filteredDepartments.map(dept => {
                const isSelected = activeSelectedDept?.id === dept.id;
                const adminList = deptAdminsByDept[dept.id] || [];
                const primaryAdmin = adminList[0];

                return (
                  <div
                    key={dept.id}
                    onClick={() => setSelectedDeptId(dept.id)}
                    className={`p-4 rounded-2xl border transition-all duration-200 cursor-pointer text-left relative group ${
                      isSelected
                        ? 'bg-[var(--ms-paper)] border-brand-500 shadow-md shadow-brand-500/15 ring-2 ring-brand-500/25'
                        : 'bg-[var(--ms-paper)] border-[var(--ms-line)] hover:border-[var(--ms-line-2)] hover:bg-[var(--ms-paper-2)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-10 h-10 rounded-xl font-black text-sm flex items-center justify-center border shadow-xs ${
                            isSelected
                              ? 'bg-brand-600 text-white border-brand-500 shadow-brand-500/20'
                              : 'bg-[var(--ms-paper-2)] text-[var(--ms-ink)] border-[var(--ms-line)]'
                          }`}
                        >
                          {getInitials(dept.name)}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-black text-[var(--ms-ink)] leading-tight">
                              {dept.name}
                            </h3>
                            <span
                              className={`w-2 h-2 rounded-full ${
                                dept.is_active ? 'bg-emerald-500' : 'bg-[var(--ms-soft)]'
                              }`}
                            />
                          </div>
                          <p className="text-[11px] text-[var(--ms-soft)] mt-0.5">
                            {dept.service_count} services • {dept.user_count} users
                          </p>
                        </div>
                      </div>

                      <ChevronRight
                        className={`w-4 h-4 transition-transform ${
                          isSelected ? 'text-brand-600 dark:text-brand-400 rotate-90 lg:rotate-0' : 'text-[var(--ms-soft)] group-hover:text-[var(--ms-ink)]'
                        }`}
                      />
                    </div>

                    {/* Department Admin Lead Chip */}
                    <div className="mt-3 pt-2.5 border-t border-[var(--ms-line)] flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-1.5 truncate">
                        <Shield className="w-3 h-3 text-brand-600 dark:text-brand-400 flex-shrink-0" />
                        <span className="text-[var(--ms-soft)]">Admin:</span>
                        <span className="font-semibold text-[var(--ms-ink)] truncate">
                          {primaryAdmin ? primaryAdmin.full_name : 'No Admin Assigned'}
                        </span>
                      </div>
                      <span className="text-[10px] text-[var(--ms-soft)] font-mono">#{dept.id}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Detailed Department Inspector Console (8 cols) */}
          <div className="lg:col-span-8 bg-[var(--ms-paper)] border border-[var(--ms-line)] rounded-3xl p-6 shadow-xl shadow-[rgba(var(--ms-shadow),0.06)] space-y-6 text-[var(--ms-ink)]">
            {activeSelectedDept ? (
              <>
                {/* Header of Active Department */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[var(--ms-line)]">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-brand-600 text-white font-black text-xl flex items-center justify-center shadow-lg shadow-brand-500/25">
                      {getInitials(activeSelectedDept.name)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h2 className="text-xl sm:text-2xl font-black text-[var(--ms-ink)]">
                          {activeSelectedDept.name}
                        </h2>
                        <span
                          className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                            activeSelectedDept.is_active
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                              : 'bg-[var(--ms-paper-2)] text-[var(--ms-soft)] border-[var(--ms-line)]'
                          }`}
                        >
                          {activeSelectedDept.is_active ? 'Active Fleet Unit' : 'Inactive'}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ms-soft)] mt-1">
                        Division ID #{activeSelectedDept.id} • Created{' '}
                        {new Date(activeSelectedDept.created_at).toLocaleDateString()}
                      </p>
                    </div>
                  </div>

                  {/* Actions for this department */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {/* Add Service (Unlimited) */}
                    <button
                      onClick={() => {
                        setServiceForm({ name: '', group_name: '', assigned_user_id: '' });
                        setAddServiceFor(activeSelectedDept.id);
                      }}
                      className="px-3 py-2 text-xs font-bold rounded-xl bg-brand-600 hover:bg-brand-500 text-white shadow-sm shadow-brand-500/20 flex items-center gap-1.5 transition-all"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Service</span>
                    </button>

                    {/* Merge Services into Group */}
                    <button
                      onClick={() => {
                        setMergeGroupName('');
                        setMergeSelectedServiceIds([]);
                        setMergeAssignedUserId('');
                        setMergeModalOpen(true);
                      }}
                      className="px-3 py-2 text-xs font-bold rounded-xl bg-brand-500/10 hover:bg-brand-500/20 text-brand-700 dark:text-brand-300 border border-brand-500/25 flex items-center gap-1.5 transition-all"
                    >
                      <FolderKanban className="w-3.5 h-3.5" />
                      <span>Merge into Group</span>
                    </button>

                    {/* Create Renewal Button */}
                    <button
                      onClick={() => setAddRenewalFor({ departmentId: activeSelectedDept.id })}
                      className="px-3 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm shadow-emerald-500/20 flex items-center gap-1.5 transition-all"
                    >
                      <FilePlus className="w-3.5 h-3.5" />
                      <span>Create Renewal</span>
                    </button>

                    {/* Context menu for edit/deactivate */}
                    {isSuperAdmin && (
                      <button
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setMenuAnchor({ top: rect.bottom + 6, right: window.innerWidth - rect.right, dept: activeSelectedDept });
                        }}
                        className="p-2 rounded-xl hover:bg-[var(--ms-paper-2)] text-[var(--ms-soft)] hover:text-[var(--ms-ink)]"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Sub-Navigation Tabs */}
                <div className="flex items-center justify-between border-b border-[var(--ms-line)] pb-2">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setDeptTab(p => ({ ...p, [activeSelectedDept.id]: 'services' }))}
                      className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 ${
                        (deptTab[activeSelectedDept.id] || 'services') === 'services'
                          ? 'bg-brand-500/15 text-brand-700 dark:text-brand-300 border border-brand-500/25'
                          : 'text-[var(--ms-soft)] hover:text-[var(--ms-ink)]'
                      }`}
                    >
                      <Tag className="w-3.5 h-3.5" />
                      <span>Services & Groups ({activeDepartmentServices.length})</span>
                    </button>

                    <button
                      onClick={() => setDeptTab(p => ({ ...p, [activeSelectedDept.id]: 'admins' }))}
                      className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 ${
                        deptTab[activeSelectedDept.id] === 'admins'
                          ? 'bg-brand-500/15 text-brand-700 dark:text-brand-300 border border-brand-500/25'
                          : 'text-[var(--ms-soft)] hover:text-[var(--ms-ink)]'
                      }`}
                    >
                      <UsersIcon className="w-3.5 h-3.5" />
                      <span>Team Roster ({usersByDept[activeSelectedDept.id]?.length || 0})</span>
                    </button>
                  </div>

                  {/* Filter services within department */}
                  {(deptTab[activeSelectedDept.id] || 'services') === 'services' && (
                    <div className="relative w-48 hidden sm:block">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ms-soft)]" />
                      <input
                        type="text"
                        value={serviceFilterQuery}
                        onChange={e => setServiceFilterQuery(e.target.value)}
                        placeholder="Filter services..."
                        className="w-full pl-8 pr-3 py-1 text-xs rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-[var(--ms-ink)] placeholder-[var(--ms-soft)] focus:outline-none focus:border-brand-500"
                      />
                    </div>
                  )}
                </div>

                {/* ── TAB 1: Services & Service Groups ── */}
                {(deptTab[activeSelectedDept.id] || 'services') === 'services' && (
                  <div className="space-y-6">
                    {servicesLoading[activeSelectedDept.id] ? (
                      <div className="flex flex-col items-center justify-center py-12 text-[var(--ms-soft)]">
                        <Loader2 className="w-6 h-6 animate-spin text-brand-600 dark:text-brand-400 mb-2" />
                        <p className="text-xs font-semibold">Loading services...</p>
                      </div>
                    ) : activeDepartmentServices.length === 0 ? (
                      <div className="py-12 text-center rounded-2xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] p-6">
                        <EmptyState
                          icon={Tag}
                          title="No services in this department"
                          description="Adding services is unlimited. Register services and group them with dedicated lead users."
                          compact
                          action={
                            <button
                              onClick={() => {
                                setServiceForm({ name: '', group_name: '', assigned_user_id: '' });
                                setAddServiceFor(activeSelectedDept.id);
                              }}
                              className="mt-3 px-4 py-2 bg-brand-600 text-white rounded-xl text-xs font-bold hover:bg-brand-500 shadow-sm shadow-brand-500/20"
                            >
                              Add First Service
                            </button>
                          }
                        />
                      </div>
                    ) : (
                      <>
                        {/* 1. Grouped Services Section */}
                        {Object.keys(serviceGroups.groups).length > 0 && (
                          <div className="space-y-4">
                            <h3 className="text-xs font-black uppercase tracking-wider text-[var(--ms-soft)] flex items-center gap-2">
                              <FolderKanban className="w-4 h-4 text-brand-600 dark:text-brand-400" />
                              <span>Merged Service Groups</span>
                            </h3>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {Object.entries(serviceGroups.groups).map(([groupName, groupServices]) => {
                                return (
                                  <div
                                    key={groupName}
                                    className="p-4 rounded-2xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] shadow-xs space-y-3"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div>
                                        <div className="flex items-center gap-2">
                                          <span className="p-1.5 rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-400">
                                            <FolderPlus className="w-4 h-4" />
                                          </span>
                                          <h4 className="text-sm font-black text-[var(--ms-ink)]">
                                            {groupName}
                                          </h4>
                                        </div>
                                        <span className="text-[11px] text-[var(--ms-soft)] mt-0.5 inline-block">
                                          {groupServices.length} merged services
                                        </span>
                                      </div>

                                    </div>

                                    {/* Services inside this group */}
                                    <div className="space-y-1.5 pt-1">
                                      {groupServices.map(s => (
                                        <div
                                          key={s.id}
                                          className="p-2.5 rounded-xl bg-[var(--ms-paper)] border border-[var(--ms-line)] flex items-center justify-between text-xs"
                                        >
                                          <div className="flex items-center gap-2">
                                            <span
                                              className={`w-2 h-2 rounded-full ${
                                                s.is_active ? 'bg-emerald-500' : 'bg-[var(--ms-soft)]'
                                              }`}
                                            />
                                            <span className="font-bold text-[var(--ms-ink)]">
                                              {s.name}
                                            </span>
                                          </div>

                                          <div className="flex items-center gap-2">
                                            <span className="text-[11px] text-[var(--ms-soft)] font-mono">
                                              {s.renewal_count || 0} renewals
                                            </span>
                                            <button
                                              onClick={() =>
                                                setAddRenewalFor({
                                                  departmentId: activeSelectedDept.id,
                                                  categoryId: s.id
                                                })
                                              }
                                              className="p-1 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                                              title="Create Renewal for this service"
                                            >
                                              <FilePlus className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* 2. Individual / Ungrouped Services */}
                        <div className="space-y-3">
                          <h3 className="text-xs font-black uppercase tracking-wider text-[var(--ms-soft)] flex items-center gap-2">
                            <Tag className="w-4 h-4 text-brand-600 dark:text-brand-400" />
                            <span>Individual Services ({serviceGroups.ungrouped.length})</span>
                          </h3>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            {serviceGroups.ungrouped.map(s => (
                              <div
                                key={s.id}
                                className="p-4 rounded-2xl bg-[var(--ms-paper)] border border-[var(--ms-line)] hover:border-brand-500/40 transition-all space-y-3 group shadow-xs"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-center gap-2.5">
                                    <div className="p-2 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 border border-brand-500/20">
                                      <Tag className="w-4 h-4" />
                                    </div>
                                    <div>
                                      <h4 className="text-sm font-black text-[var(--ms-ink)]">
                                        {s.name}
                                      </h4>
                                      <span className="text-[10px] font-mono text-[var(--ms-soft)]">
                                        {s.renewal_count || 0} renewals • {s.user_count || 0} users
                                      </span>
                                    </div>
                                  </div>

                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                      s.is_active
                                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                        : 'bg-[var(--ms-paper-2)] text-[var(--ms-soft)]'
                                    }`}
                                  >
                                    {s.is_active ? 'Active' : 'Inactive'}
                                  </span>
                                </div>

                                <div className="pt-2 border-t border-[var(--ms-line)] flex items-center justify-end text-[11px]">
                                  <div className="flex items-center gap-1">
                                    <button
                                      onClick={() =>
                                        setAddRenewalFor({
                                          departmentId: activeSelectedDept.id,
                                          categoryId: s.id
                                        })
                                      }
                                      className="px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 hover:bg-emerald-100"
                                      title="Create Renewal"
                                    >
                                      + Renewal
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* ── TAB 2: Leadership & Team Roster ── */}
                {deptTab[activeSelectedDept.id] === 'admins' && (
                  <div className="space-y-6">
                    {/* Primary Admin Showcase Card */}
                    <div className="p-5 rounded-2xl bg-amber-500/5 dark:bg-amber-500/10 border border-amber-500/20 space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="w-5 h-5 text-amber-500" />
                          <h3 className="text-sm font-black text-[var(--ms-ink)] uppercase tracking-wider">
                            Department Leadership (Mandatory Admin)
                          </h3>
                        </div>
                        <button
                          onClick={() => openAddAdmin(activeSelectedDept.id)}
                          className="px-3 py-1.5 text-xs font-bold rounded-xl bg-amber-600 hover:bg-amber-500 text-white shadow-xs transition-all"
                        >
                          Change / Assign Admin
                        </button>
                      </div>

                      {deptAdminsByDept[activeSelectedDept.id]?.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {deptAdminsByDept[activeSelectedDept.id].map(adm => (
                            <div
                              key={adm.id}
                              className="p-3.5 rounded-xl bg-[var(--ms-paper)] border border-[var(--ms-line)] flex items-center justify-between shadow-xs"
                            >
                              <div className="flex items-center gap-3">
                                <div
                                  className="w-10 h-10 rounded-full flex items-center justify-center font-black text-sm text-white shadow-xs"
                                  style={{ backgroundColor: adm.avatar_color || '#d97706' }}
                                >
                                  {getInitials(adm.full_name)}
                                </div>
                                <div>
                                  <h4 className="text-sm font-bold text-[var(--ms-ink)]">
                                    {adm.full_name}
                                  </h4>
                                  <p className="text-xs text-[var(--ms-soft)]">{adm.email}</p>
                                </div>
                              </div>
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                                Dept Admin
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="p-4 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-500/20 text-xs text-amber-700 dark:text-amber-300">
                          ⚠️ No department admin currently assigned. Department admin is mandatory for operational authorization.
                        </div>
                      )}
                    </div>

                    {/* Team Members List */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-black uppercase tracking-wider text-[var(--ms-soft)]">
                          Team Members Roster ({usersByDept[activeSelectedDept.id]?.length || 0})
                        </h4>
                        <span className="text-[11px] text-[var(--ms-soft)]">
                          Governed by plan seat quota
                        </span>
                      </div>

                      {(!usersByDept[activeSelectedDept.id] || usersByDept[activeSelectedDept.id].length === 0) ? (
                        <div className="p-8 rounded-2xl bg-[var(--ms-paper-2)] border border-dashed border-[var(--ms-line)] text-center text-xs text-[var(--ms-soft)]">
                          No team members registered yet in this department. Users can be added per service offering.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {usersByDept[activeSelectedDept.id].map(u => (
                            <div
                              key={u.id}
                              className="p-3.5 rounded-xl bg-[var(--ms-paper)] border border-[var(--ms-line)] flex items-center justify-between shadow-xs hover:border-[var(--ms-line-2)] transition-all"
                            >
                              <div className="flex items-center gap-3 truncate">
                                <div
                                  className="w-9 h-9 rounded-full flex items-center justify-center font-black text-xs text-white shadow-xs flex-shrink-0"
                                  style={{ backgroundColor: u.avatar_color || '#611c69' }}
                                >
                                  {getInitials(u.full_name)}
                                </div>
                                <div className="truncate">
                                  <h5 className="text-xs font-bold text-[var(--ms-ink)] truncate">
                                    {u.full_name}
                                  </h5>
                                  <p className="text-[11px] text-[var(--ms-soft)] truncate">{u.email}</p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 flex-shrink-0">
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[var(--ms-paper-2)] text-[var(--ms-ink-2)] border border-[var(--ms-line)]">
                                  {u.role}
                                </span>
                                {isSuperAdmin && u.id !== user?.id && (
                                  <button
                                    onClick={() => handleRemovePerson(u)}
                                    className="p-1 rounded-lg text-[var(--ms-soft)] hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                                    title="Remove user"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      ) : (
        /* ── BENTO MATRIX VIEW (Full Grid) ── */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredDepartments.map(dept => {
            const adminList = deptAdminsByDept[dept.id] || [];
            const primaryAdmin = adminList[0];

            return (
              <div
                key={dept.id}
                className="bg-[var(--ms-paper)] border border-[var(--ms-line)] rounded-3xl p-5 shadow-lg shadow-[rgba(var(--ms-shadow),0.05)] space-y-4 hover:shadow-xl hover:border-[var(--ms-line-2)] transition-all relative group text-[var(--ms-ink)]"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-brand-600 text-white font-black text-lg flex items-center justify-center shadow-md shadow-brand-500/25">
                      {getInitials(dept.name)}
                    </div>
                    <div>
                      <h3 className="text-base font-black text-[var(--ms-ink)] leading-tight">
                        {dept.name}
                      </h3>
                      <p className="text-[11px] text-[var(--ms-soft)] mt-0.5">Division ID #{dept.id}</p>
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                      dept.is_active
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                        : 'bg-[var(--ms-paper-2)] text-[var(--ms-soft)] border-[var(--ms-line)]'
                    }`}
                  >
                    {dept.is_active ? 'Active' : 'Inactive'}
                  </span>
                </div>

                {/* KPI metrics in Card */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--ms-line)]">
                  <div className="p-2.5 rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-center">
                    <span className="text-[10px] uppercase font-bold text-[var(--ms-soft)] block">Services</span>
                    <span className="text-base font-black text-[var(--ms-ink)]">
                      {dept.service_count}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-center">
                    <span className="text-[10px] uppercase font-bold text-[var(--ms-soft)] block">Users</span>
                    <span className="text-base font-black text-[var(--ms-ink)]">
                      {dept.user_count}
                    </span>
                  </div>
                </div>

                {/* Mandatory Admin Info */}
                <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/15 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 truncate">
                    <ShieldCheck className="w-4 h-4 text-amber-500 flex-shrink-0" />
                    <span className="text-[var(--ms-soft)]">Admin:</span>
                    <span className="font-bold text-[var(--ms-ink)] truncate">
                      {primaryAdmin ? primaryAdmin.full_name : 'Mandatory Admin Missing'}
                    </span>
                  </div>
                </div>

                {/* Card Actions */}
                <div className="pt-2 flex items-center gap-2">
                  <button
                    onClick={() => {
                      setSelectedDeptId(dept.id);
                      setViewMode('split');
                    }}
                    className="flex-1 py-2 text-xs font-bold rounded-xl bg-brand-500/10 text-brand-700 dark:text-brand-300 hover:bg-brand-500/20 border border-brand-500/20 text-center transition-all"
                  >
                    Open Console
                  </button>
                  <button
                    onClick={() => setAddRenewalFor({ departmentId: dept.id })}
                    className="px-3 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs transition-all"
                    title="Create Renewal"
                  >
                    <FilePlus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── 5. MODALS ── */}

      {/* CREATE DEPARTMENT MODAL (Mandatory Admin, Optional Users, Seat & Plan Quota Checked) */}
      {addDeptOpen && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setAddDeptOpen(false)} />
          <div className="relative w-full max-w-md bg-[var(--ms-paper)] text-[var(--ms-ink)] rounded-3xl shadow-2xl border border-[var(--ms-line)] overflow-hidden animate-in fade-in-50 zoom-in-95 flex flex-col text-left">
            <div className="flex items-center justify-between px-6 py-4.5 border-b border-[var(--ms-line)] flex-shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-brand-500/10 text-brand-600 dark:text-brand-400 border border-brand-500/20">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[var(--ms-ink)]">Create Department</h3>
                  <p className="text-xs text-[var(--ms-soft)] mt-0.5">
                    Plan Quota: {planQuota?.usage?.departments || 0} / {planQuota?.isUnlimitedDepartments ? '∞' : (planQuota?.plan?.maxDepartments || 1)} departments used
                  </p>
                </div>
              </div>
              <button onClick={() => setAddDeptOpen(false)} className="p-2 rounded-xl hover:bg-[var(--ms-paper-2)] text-[var(--ms-soft)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddDepartment} className="p-6 space-y-4 text-left">
              <div>
                <label className="text-xs font-bold text-[var(--ms-ink-2)] block mb-1">
                  Department Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={deptForm.name}
                  onChange={e => setDeptForm(p => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Cloud Infrastructure, Marketing, Sales"
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-[var(--ms-ink)] placeholder-[var(--ms-soft)] focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500 font-semibold"
                  autoFocus
                />
                <p className="text-[11px] text-[var(--ms-soft)] mt-1.5 leading-relaxed">
                  Creates an organizational department unit. Team members and department admins can be added and assigned under <strong>User Management</strong>.
                </p>
              </div>

              {/* Form Buttons */}
              <div className="flex gap-3 pt-3 border-t border-[var(--ms-line)]">
                <button
                  type="button"
                  onClick={() => setAddDeptOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-[var(--ms-line)] text-xs font-bold text-[var(--ms-ink-2)] hover:bg-[var(--ms-paper-2)] flex-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingDept}
                  className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold shadow-lg shadow-brand-500/25 flex-1 flex items-center justify-center gap-2"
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

      {/* MERGE SERVICES INTO GROUP MODAL */}
      {mergeModalOpen && activeSelectedDept && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setMergeModalOpen(false)} />
          <div className="relative w-full max-w-lg bg-[var(--ms-paper)] text-[var(--ms-ink)] rounded-3xl shadow-2xl border border-[var(--ms-line)] overflow-hidden animate-in fade-in-50 zoom-in-95 text-left">
            <div className="flex items-center justify-between px-6 py-4.5 border-b border-[var(--ms-line)]">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-brand-500/10 text-brand-600 dark:text-brand-400 border border-brand-500/20">
                  <FolderKanban className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[var(--ms-ink)]">Merge Services into Group</h3>
                  <p className="text-xs text-[var(--ms-soft)] mt-0.5">
                    Cluster multiple services together and assign a dedicated single user lead.
                  </p>
                </div>
              </div>
              <button onClick={() => setMergeModalOpen(false)} className="p-2 rounded-xl hover:bg-[var(--ms-paper-2)] text-[var(--ms-soft)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleMergeServices} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold text-[var(--ms-ink-2)] block mb-1">
                  Group Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={mergeGroupName}
                  onChange={e => setMergeGroupName(e.target.value)}
                  placeholder="e.g. Cloud Hosting & DevOps, SaaS Subscriptions"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-[var(--ms-ink)] placeholder-[var(--ms-soft)] font-medium"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[var(--ms-ink-2)] block mb-1">
                  Select Services to Merge <span className="text-red-500">*</span>
                </label>
                <div className="max-h-48 overflow-y-auto space-y-1.5 p-3 rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-[var(--ms-ink)]">
                  {activeDepartmentServices.length === 0 ? (
                    <p className="text-xs text-[var(--ms-soft)]">No services available in this department.</p>
                  ) : (
                    activeDepartmentServices.map(s => {
                      const isChecked = mergeSelectedServiceIds.includes(s.id);
                      return (
                        <label
                          key={s.id}
                          className="flex items-center gap-2.5 text-xs text-[var(--ms-ink)] p-1.5 rounded-lg hover:bg-[var(--ms-paper)] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              setMergeSelectedServiceIds(prev =>
                                isChecked ? prev.filter(id => id !== s.id) : [...prev, s.id]
                              );
                            }}
                            className="rounded border-[var(--ms-line)] text-brand-600 focus:ring-brand-500"
                          />
                          <span className="font-semibold">{s.name}</span>
                          {s.group_name && (
                            <span className="text-[10px] text-[var(--ms-soft)]">({s.group_name})</span>
                          )}
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex gap-3 pt-3 border-t border-[var(--ms-line)]">
                <button
                  type="button"
                  onClick={() => setMergeModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-[var(--ms-line)] text-xs font-bold text-[var(--ms-ink-2)] hover:bg-[var(--ms-paper-2)] flex-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingMerge}
                  className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold shadow-lg shadow-brand-500/25 flex-1 flex items-center justify-center gap-2"
                >
                  {submittingMerge && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{submittingMerge ? 'Merging…' : 'Merge into Group'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ADD SERVICE MODAL (Unlimited Services) */}
      {addServiceFor && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setAddServiceFor(null)} />
          <div className="relative w-full max-w-md bg-[var(--ms-paper)] text-[var(--ms-ink)] rounded-3xl shadow-2xl border border-[var(--ms-line)] overflow-hidden animate-in fade-in-50 zoom-in-95 text-left">
            <div className="flex items-center justify-between px-6 py-4.5 border-b border-[var(--ms-line)]">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-brand-500/10 text-brand-600 dark:text-brand-400 border border-brand-500/20">
                  <Tag className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[var(--ms-ink)]">Add Service Offering</h3>
                  <p className="text-xs text-[var(--ms-soft)] mt-0.5">
                    Adding services is unlimited across all subscription plans.
                  </p>
                </div>
              </div>
              <button onClick={() => setAddServiceFor(null)} className="p-2 rounded-xl hover:bg-[var(--ms-paper-2)] text-[var(--ms-soft)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddService} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold text-[var(--ms-ink-2)] block mb-1">
                  Service Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={serviceForm.name}
                  onChange={e => setServiceForm(p => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. AWS Cloud, Microsoft 365, Cisco Hardware"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-[var(--ms-ink)] placeholder-[var(--ms-soft)] font-semibold"
                  autoFocus
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[var(--ms-ink-2)] block mb-1">
                  Service Group (Optional)
                </label>
                <input
                  type="text"
                  value={serviceForm.group_name}
                  onChange={e => setServiceForm(p => ({ ...p, group_name: e.target.value }))}
                  placeholder="e.g. Cloud Infrastructure"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-[var(--ms-ink)] placeholder-[var(--ms-soft)] font-medium"
                />
              </div>

              <div className="flex gap-3 pt-3 border-t border-[var(--ms-line)]">
                <button
                  type="button"
                  onClick={() => setAddServiceFor(null)}
                  className="px-4 py-2.5 rounded-xl border border-[var(--ms-line)] text-xs font-bold text-[var(--ms-ink-2)] hover:bg-[var(--ms-paper-2)] flex-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingService}
                  className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold shadow-lg shadow-brand-500/25 flex-1 flex items-center justify-center gap-2"
                >
                  {submittingService && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{submittingService ? 'Registering…' : 'Add Service'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* RENAME DEPARTMENT MODAL */}
      {editDept && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setEditDept(null)} />
          <div className="relative w-full max-w-md bg-[var(--ms-paper)] text-[var(--ms-ink)] rounded-3xl shadow-2xl border border-[var(--ms-line)] overflow-hidden animate-in fade-in-50 zoom-in-95 text-left">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--ms-line)]">
              <h3 className="text-base font-black text-[var(--ms-ink)]">Rename Department</h3>
              <button onClick={() => setEditDept(null)} className="p-2 text-[var(--ms-soft)] hover:text-[var(--ms-ink)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleEditDepartment} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold text-[var(--ms-ink-2)] block mb-1">
                  Department Name
                </label>
                <input
                  type="text"
                  required
                  value={editDeptName}
                  onChange={e => setEditDeptName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-[var(--ms-ink)] font-semibold"
                  autoFocus
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditDept(null)}
                  className="px-4 py-2 text-xs font-bold rounded-xl border border-[var(--ms-line)] text-[var(--ms-ink-2)] hover:bg-[var(--ms-paper-2)] flex-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingEditDept}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-brand-600 hover:bg-brand-500 text-white flex-1"
                >
                  {submittingEditDept ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ASSIGN DEPARTMENT ADMIN MODAL */}
      {addAdminFor && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setAddAdminFor(null)} />
          <div className="relative w-full max-w-md bg-[var(--ms-paper)] text-[var(--ms-ink)] rounded-3xl shadow-2xl border border-[var(--ms-line)] overflow-hidden animate-in fade-in-50 zoom-in-95 text-left">
            <div className="flex items-center justify-between px-6 py-4.5 border-b border-[var(--ms-line)]">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-amber-500" />
                <h3 className="text-base font-black text-[var(--ms-ink)]">Designate Department Admin</h3>
              </div>
              <button onClick={() => setAddAdminFor(null)} className="p-2 text-[var(--ms-soft)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddAdmin} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold text-[var(--ms-ink-2)] block mb-1">
                  Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={personForm.full_name}
                  onChange={e => setPersonForm(p => ({ ...p, full_name: e.target.value }))}
                  placeholder="e.g. Aditi Sharma"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-[var(--ms-ink)]"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[var(--ms-ink-2)] block mb-1">
                  Email Address <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={personForm.email}
                  onChange={e => setPersonForm(p => ({ ...p, email: e.target.value }))}
                  placeholder="admin@company.com"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-[var(--ms-ink)]"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setAddAdminFor(null)}
                  className="px-4 py-2 text-xs font-bold rounded-xl border border-[var(--ms-line)] text-[var(--ms-ink-2)] hover:bg-[var(--ms-paper-2)] flex-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingPerson}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-amber-600 hover:bg-amber-500 text-white flex-1"
                >
                  {submittingPerson ? 'Assigning…' : 'Assign Admin'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ADD MEMBER TO SERVICE MODAL */}
      {addUserFor && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setAddUserFor(null)} />
          <div className="relative w-full max-w-md bg-[var(--ms-paper)] text-[var(--ms-ink)] rounded-3xl shadow-2xl border border-[var(--ms-line)] overflow-hidden animate-in fade-in-50 zoom-in-95 text-left">
            <div className="flex items-center justify-between px-6 py-4.5 border-b border-[var(--ms-line)]">
              <div className="flex items-center gap-2.5">
                <UserPlus className="w-5 h-5 text-brand-600 dark:text-brand-400" />
                <div>
                  <h3 className="text-base font-black text-[var(--ms-ink)]">Add Team Member</h3>
                  <p className="text-xs text-[var(--ms-soft)]">To {addUserFor.categoryName}</p>
                </div>
              </div>
              <button onClick={() => setAddUserFor(null)} className="p-2 text-[var(--ms-soft)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddUser} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold text-[var(--ms-ink-2)] block mb-1">
                  Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={personForm.full_name}
                  onChange={e => setPersonForm(p => ({ ...p, full_name: e.target.value }))}
                  placeholder="e.g. Rohan Mehta"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-[var(--ms-ink)]"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[var(--ms-ink-2)] block mb-1">
                  Email Address <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={personForm.email}
                  onChange={e => setPersonForm(p => ({ ...p, email: e.target.value }))}
                  placeholder="member@company.com"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[var(--ms-paper-2)] border border-[var(--ms-line)] text-[var(--ms-ink)]"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setAddUserFor(null)}
                  className="px-4 py-2 text-xs font-bold rounded-xl border border-[var(--ms-line)] text-[var(--ms-ink-2)] hover:bg-[var(--ms-paper-2)] flex-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingPerson}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-brand-600 hover:bg-brand-500 text-white flex-1"
                >
                  {submittingPerson ? 'Adding…' : 'Add Member'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* CONTEXT MENU PORTAL */}
      {menuAnchor && createPortal(
        <div
          ref={menuRef}
          style={{ position: 'fixed', top: `${menuAnchor.top}px`, right: `${menuAnchor.right}px`, zIndex: 99999 }}
          className="w-48 bg-[var(--ms-paper)] text-[var(--ms-ink)] rounded-2xl shadow-2xl border border-[var(--ms-line)] py-1.5 animate-in fade-in-50 zoom-in-95 text-left"
          onClick={e => e.stopPropagation()}
        >
          <button
            onClick={() => openEditDept(menuAnchor.dept)}
            className="w-full px-4 py-2 text-xs font-bold text-[var(--ms-ink)] hover:bg-[var(--ms-paper-2)] flex items-center gap-2"
          >
            <Edit2 className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />
            <span>Rename Department</span>
          </button>
          <button
            onClick={() => handleToggleDeptActive(menuAnchor.dept)}
            className="w-full px-4 py-2 text-xs font-bold text-[var(--ms-ink)] hover:bg-[var(--ms-paper-2)] flex items-center gap-2"
          >
            <Power className="w-3.5 h-3.5 text-amber-500" />
            <span>{menuAnchor.dept.is_active ? 'Deactivate' : 'Activate'}</span>
          </button>
        </div>,
        document.body
      )}

      {/* MASTER RENEWAL CREATE RENEWAL FORM */}
      {addRenewalFor && (
        <RenewalForm
          initialDepartmentId={addRenewalFor.departmentId}
          initialCategoryId={addRenewalFor.categoryId}
          onClose={() => setAddRenewalFor(null)}
          onSuccess={() => {
            setAddRenewalFor(null);
            fetchDepartments();
            if (activeSelectedDept?.id) {
              fetchServices(activeSelectedDept.id);
            }
          }}
        />
      )}
    </div>
  );
}
