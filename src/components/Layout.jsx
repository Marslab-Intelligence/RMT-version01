import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useDomain } from '../context/DomainContext';
import { useTheme } from '../context/ThemeContext';
import toast from 'react-hot-toast';
import { formatTimeAgo } from '../utils/formatters';
import { NotificationContext } from '../context/NotificationContext';
import NotificationBell from './common/NotificationBell';
import VersionNotifier from './VersionNotifier';
import AgentDrawer from './AgentDrawer';
import ErrorBoundary from './common/ErrorBoundary';
import InfraMailboxDrawer from './infra/InfraMailboxDrawer';
import ChatGptSidebar from './common/ChatGptSidebar';
import { APP_VERSION } from '../version';
import {
  LayoutDashboard,
  FileText,
  BarChart3,
  Bell,
  Menu,
  ShieldAlert,
  History,
  Trash2,
  AlertTriangle,
  Clock,
  ChevronDown,
  MapPin,
  Users,
  Mail,
  Tag,
  CheckCircle2,
  Info,
  TrendingUp,
  FileSpreadsheet,
  CreditCard,
  Building2,
  MessageSquare,
  Radar,
  Settings2,
  ListChecks,
  Plug,
  Coins,
  MessagesSquare,
  ShieldCheck
} from 'lucide-react';

const getRoleLabel = (role) => {
  if (role === 'super_admin') return 'Super Admin';
  if (role === 'dept_admin') return 'Dept Admin';
  if (role === 'user') return 'User';
  return '';
};

const getNotificationIcon = (type) => {
  switch (type) {
    case 'success': return <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />;
    case 'warning': return <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0" />;
    case 'error': return <ShieldAlert className="w-4 h-4 text-rose-500 flex-shrink-0" />;
    default: return <Info className="w-4 h-4 text-blue-500 flex-shrink-0" />;
  }
};


export default function Layout({ children }) {
  const { user, logout, token, getValidToken } = useAuth();
  const { terms } = useDomain();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSidebarPinned, setIsSidebarPinned] = useState(() => localStorage.getItem('sidebar_pinned') === 'true');
  const { isDarkMode, toggleTheme } = useTheme();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);

  // Client mailbox: every profile except the CEO (the Infra profile has its own in InfraLayout)
  const hasMailbox = !!user?.role && user.role !== 'ceo';
  const [mailbox, setMailbox] = useState({ open: false, recipient: null, subject: '', message: '' });
  const openMailbox = useCallback((draft = {}) => {
    setMailbox({ open: true, recipient: draft.recipient || null, subject: draft.subject || '', message: draft.message || '' });
  }, []);
  useEffect(() => {
    if (!hasMailbox) return undefined;
    const onOpen = (e) => openMailbox(e.detail || {});
    window.addEventListener('open-mailbox', onOpen);
    return () => window.removeEventListener('open-mailbox', onOpen);
  }, [hasMailbox, openMailbox]);
  const sidebarRef = useRef(null);
  const notificationsRef = useRef(null);
  const leaveTimeoutRef = useRef(null);
  const toastedIdsRef = useRef(new Set());
  const location = useLocation();
  const navigate = useNavigate();

  const [expiredNoReason, setExpiredNoReason] = useState([]);
  const [isWidgetOpen, setIsWidgetOpen] = useState(false);
  const [expiryReasons, setExpiryReasons] = useState({});
  const [submittingExpiry, setSubmittingExpiry] = useState({});
  const remindLaterUntilRef = useRef(null);

  const [automationStatus, setAutomationStatus] = useState('start');
  const [isAutomationModalOpen, setIsAutomationModalOpen] = useState(false);
  const [automationAction, setAutomationAction] = useState(null);
  const [automationNote, setAutomationNote] = useState('');
  const [automationSubmitting, setAutomationSubmitting] = useState(false);

  const fetchAutomationStatus = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/automation/status', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setAutomationStatus(data.status);
      }
    } catch (err) {
      console.error('Failed to fetch automation status in layout:', err);
    }
  }, [token]);

  const handleToggleAutomation = async (e) => {
    e.preventDefault();
    if (!automationNote.trim()) {
      toast.error('A note explaining the reason is required.');
      return;
    }
    setAutomationSubmitting(true);
    try {
      const res = await fetch('/api/automation/toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: automationAction, note: automationNote })
      });
      if (res.ok) {
        const data = await res.json();
        setAutomationStatus(data.status);
        toast.success(`Email automation successfully ${automationAction === 'start' ? 'started' : 'stopped'}`);
        setIsAutomationModalOpen(false);
        window.dispatchEvent(new CustomEvent('rmt_automation_toggled', { detail: data }));
      } else {
        const err = await res.json();
        toast.error(err.error || 'Failed to update email automation status');
      }
    } catch (err) {
      console.error(err);
      toast.error('Network error');
    } finally {
      setAutomationSubmitting(false);
    }
  };

  const fetchExpiredNoReason = useCallback(async () => {
    if (!token || user?.role !== 'user') return;
    // If snoozed, don't auto-open but still fetch
    try {
      const res = await fetch('/api/renewals/expired-no-reason', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        const prev = expiredNoReason.length;
        setExpiredNoReason(data);
        if (data.length === 0) {
          setIsWidgetOpen(false);
        } else if (data.length > 0) {
          // Auto-open only if not snoozed
          const snoozedUntil = remindLaterUntilRef.current;
          if (!snoozedUntil || Date.now() >= snoozedUntil) {
            remindLaterUntilRef.current = null;
            setIsWidgetOpen(true);
          }
        }
      }
    } catch (err) {
      console.error('Failed to fetch expired renewals requiring reason:', err);
    }
  }, [token, user]);

  useEffect(() => {
    fetchExpiredNoReason();
    const interval = setInterval(fetchExpiredNoReason, 60000); // poll every 60s
    return () => clearInterval(interval);
  }, [fetchExpiredNoReason]);

  useEffect(() => {
    fetchAutomationStatus();
    const interval = setInterval(fetchAutomationStatus, 15000); // poll every 15s to keep it in sync
    return () => clearInterval(interval);
  }, [fetchAutomationStatus]);

  // 1-hour snooze re-trigger
  useEffect(() => {
    if (!remindLaterUntilRef.current) return;
    const delay = remindLaterUntilRef.current - Date.now();
    if (delay <= 0) return;
    const t = setTimeout(() => {
      if (expiredNoReason.length > 0) setIsWidgetOpen(true);
    }, delay);
    return () => clearTimeout(t);
  }, [remindLaterUntilRef.current]);

  const handleRemindLater = () => {
    remindLaterUntilRef.current = Date.now() + 60 * 60 * 1000; // 1 hour
    setIsWidgetOpen(false);
    toast('⏰ We\'ll remind you in 1 hour.', { duration: 3000 });
    // schedule re-open
    setTimeout(() => {
      if (expiredNoReason.length > 0) setIsWidgetOpen(true);
    }, 60 * 60 * 1000);
  };


  // Click outside to close dropdowns
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target)) {
        setShowNotifications(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleMouseEnter = () => {
    if (leaveTimeoutRef.current) {
      clearTimeout(leaveTimeoutRef.current);
      leaveTimeoutRef.current = null;
    }
  };

  const handleMouseLeave = () => {
    if (leaveTimeoutRef.current) {
      clearTimeout(leaveTimeoutRef.current);
    }
    leaveTimeoutRef.current = setTimeout(() => {
      setShowNotifications(false);
    }, 450);
  };

  useEffect(() => {
    return () => {
      if (leaveTimeoutRef.current) {
        clearTimeout(leaveTimeoutRef.current);
      }
    };
  }, []);

  const isFirstLoadRef = useRef(true);

  // Fetch notifications
  const fetchNotifications = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/dashboard/notifications', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications);
        setUnreadCount(data.unread);

        // If the user is admin or sales, show toast popups for new unread notifications
        if ((user?.role === 'super_admin' || user?.role === 'dept_admin') || user?.role === 'user') {
          data.notifications.forEach(notif => {
            if (notif.read === 0 && !toastedIdsRef.current.has(notif.id)) {
              // If it's not the first load, trigger the toast popup!
              if (!isFirstLoadRef.current) {
                toast.custom((t) => {
                  const isDark = document.documentElement.classList.contains('dark');
                  return (
                    <div
                      className={`${
                        t.visible ? 'animate-enter' : 'animate-leave'
                      } max-w-md w-full shadow-2xl rounded-xl pointer-events-auto flex border transition-all duration-200`}
                      style={{
                        background: isDark ? '#27272a' : '#ffffff',
                        borderColor: isDark ? '#3f3f46' : '#e4e4e7',
                      }}
                    >
                      <div className="flex-1 w-0 p-4">
                        <div className="flex items-start">
                          <div className="flex-shrink-0 pt-0.5">
                            <Bell className="h-5 w-5 text-brand-500 animate-bounce" />
                          </div>
                          <div className="ml-3 flex-1">
                            <p className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-white' : 'text-surface-900'}`}>
                              {notif.title}
                            </p>
                            <p className={`mt-1 text-xs ${isDark ? 'text-surface-300' : 'text-surface-500'}`}>
                              {notif.message}
                            </p>
                          </div>
                        </div>
                      </div>
                      <div className={`flex border-l ${isDark ? 'border-surface-700' : 'border-surface-200'}`}>
                        <button
                          onClick={() => toast.dismiss(t.id)}
                          className={`w-full border border-transparent rounded-none rounded-r-xl px-4 py-2 flex items-center justify-center text-xs font-semibold transition-colors focus:outline-none ${
                            isDark ? 'text-brand-400 hover:bg-surface-900/50' : 'text-brand-600 hover:bg-surface-50'
                          }`}
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  );
                }, { duration: 6000, id: `notif-${notif.id}` });
              }
              // Mark as seen in toastedIds set
              toastedIdsRef.current.add(notif.id);
            }
          });
        }

        if (isFirstLoadRef.current) {
          isFirstLoadRef.current = false;
        }
      }
    } catch (err) {
      console.error(err);
    }
  }, [token, user]);

  useEffect(() => {
    isFirstLoadRef.current = true;
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 30000); // 30s background poll (realtime updates handled by SSE)
    return () => clearInterval(interval);
  }, [fetchNotifications]);

  const fetchNotificationsRef = useRef(fetchNotifications);
  const fetchExpiredNoReasonRef = useRef(fetchExpiredNoReason);
  const getValidTokenRef = useRef(getValidToken);

  useEffect(() => {
    fetchNotificationsRef.current = fetchNotifications;
    fetchExpiredNoReasonRef.current = fetchExpiredNoReason;
    getValidTokenRef.current = getValidToken;
  }, [fetchNotifications, fetchExpiredNoReason, getValidToken]);

  // Real-Time Event Stream Connection (SSE) with robust reconnection and token refresh
  useEffect(() => {
    let eventSource = null;
    let reconnectTimeout = null;
    let active = true;

    const connectSSE = async () => {
      if (!active) return;

      try {
        // Get a valid/fresh token
        const currentToken = token || (getValidTokenRef.current ? await getValidTokenRef.current() : null);
        if (!currentToken || !active) return;

        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }

        let sseUrl = `/api/renewals/events?token=${encodeURIComponent(currentToken)}`;
        try {
          const ticketRes = await fetch('/api/renewals/events/ticket', {
            method: 'POST',
            headers: { Authorization: `Bearer ${currentToken}` },
          });
          if (ticketRes.ok) {
            const ticketData = await ticketRes.json();
            if (ticketData?.ticket) {
              sseUrl = `/api/renewals/events?ticket=${encodeURIComponent(ticketData.ticket)}`;
            }
          }
        } catch (tErr) {
          console.warn('📡 SSE: Could not obtain ticket, falling back to token:', tErr);
        }

        console.log('📡 SSE: Connecting to real-time events...');
        eventSource = new EventSource(sseUrl);

        eventSource.onopen = () => {
          console.log('📡 SSE: Connected successfully.');
        };

        eventSource.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data);
            if (payload.type === 'connected') {
              // Connected acknowledgment
            } else if (payload.type === 'renewals_updated') {
              console.log('📡 SSE: Real-time update received: renewals_updated');
              window.dispatchEvent(new CustomEvent('rmt_renewals_updated', { detail: payload.data }));
              if (fetchNotificationsRef.current) fetchNotificationsRef.current();
              if (fetchExpiredNoReasonRef.current) fetchExpiredNoReasonRef.current();
            } else if (['visit_started', 'visit_checked_in', 'visit_completed', 'location_updated'].includes(payload.type)) {
              console.log(`📡 SSE: Real-time visit update received: ${payload.type}`);
              window.dispatchEvent(new CustomEvent('rmt_visit_event', { detail: payload }));
            }
          } catch (err) {
            // Suppress errors for keep-alive pings
          }
        };

        eventSource.onerror = (err) => {
          // Only force re-creation if EventSource is completely closed
          if (eventSource && eventSource.readyState === EventSource.CLOSED) {
            console.log('📡 SSE: Connection closed, reconnecting in 5s...');
            eventSource.close();
            eventSource = null;
            if (active) {
              clearTimeout(reconnectTimeout);
              reconnectTimeout = setTimeout(connectSSE, 5000);
            }
          }
        };
      } catch (err) {
        if (active) {
          clearTimeout(reconnectTimeout);
          reconnectTimeout = setTimeout(connectSSE, 5000);
        }
      }
    };

    connectSSE();

    return () => {
      active = false;
      clearTimeout(reconnectTimeout);
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
    };
  }, [token]);

  const handleMarkAsRead = async (id) => {
    try {
      const res = await fetch(`/api/dashboard/notifications/${id}/read`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: 1 } : n));
        setUnreadCount(prev => Math.max(0, prev - 1));
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      const res = await fetch('/api/dashboard/notifications/read-all', {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        setNotifications(prev => prev.map(n => ({ ...n, read: true })));
        setUnreadCount(0);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const extractClientFromNotification = (notif) => {
    if (notif.link) return notif.link;

    const msg = notif.message;
    if (!msg) return null;

    // 1. Edit Access Requested: "CST team requested edit access for [client]"
    if (msg.includes('CST team requested edit access for ')) {
      return '/renewals?search=' + encodeURIComponent(msg.split('CST team requested edit access for ')[1].trim());
    }
    
    // 2. Edit Approved: "Edit approved for [client]"
    if (msg.includes('Edit approved for ')) {
      return '/renewals?search=' + encodeURIComponent(msg.split('Edit approved for ')[1].trim());
    }

    // 3. New renewal created: "New renewal created for [client] ([service])..."
    if (msg.includes('New renewal created for ')) {
      const after = msg.split('New renewal created for ')[1];
      const client = after.split(' (')[0];
      return '/renewals?search=' + encodeURIComponent(client.trim());
    }

    // 4. Follow-Up Required: "Please meet [client] regarding [service]..."
    if (msg.includes('Please meet ')) {
      const after = msg.split('Please meet ')[1];
      const client = after.split(' regarding')[0];
      return '/renewals?search=' + encodeURIComponent(client.trim());
    }

    // 5. Email Sent: "[N]-day reminder sent for [client] ([service])."
    if (msg.includes(' reminder sent for ')) {
      const after = msg.split(' reminder sent for ')[1];
      const client = after.split(' (')[0];
      return '/renewals?search=' + encodeURIComponent(client.trim());
    }

    // 6. Renewal Expired: "[client]'s [service] renewal has expired."
    if (msg.includes("'s ") && msg.includes(" renewal has expired")) {
      const client = msg.split("'s ")[0];
      return '/renewals?search=' + encodeURIComponent(client.trim());
    }

    // 7. Client Renewed: "Renewal processed for [client]."
    if (msg.includes('Renewal processed for ')) {
      const after = msg.split('Renewal processed for ')[1];
      const client = after.split('.')[0];
      return '/renewals?search=' + encodeURIComponent(client.trim());
    }

    return null;
  };

  const handleNotificationClick = async (notif) => {
    if (!notif.read) {
      await handleMarkAsRead(notif.id);
    }
    const path = extractClientFromNotification(notif);
    if (path) {
      navigate(path);
      setShowNotifications(false);
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const navSections = React.useMemo(() => {
    if (user?.role === 'super_admin') {
      return [
        {
          label: 'Platform Control',
          items: [
            { name: 'Command Center', path: '/', icon: LayoutDashboard },
            { name: terms.renewals, path: '/renewals', icon: FileText },
            { name: terms.clients, path: '/clients', icon: Building2 },
            { name: 'Quotations', path: '/quotations', icon: FileSpreadsheet },
            { name: 'Vendor Pricing', path: '/pricing', icon: Tag },
            { name: 'Renewal Intelligence', path: '/intelligence', icon: Radar },
            { name: 'Ask RMT', path: '/ask', icon: MessagesSquare },
          ],
        },
        {
          label: 'Governance & Security',
          items: [
            { name: 'Subscriptions & Billing', path: '/billing', icon: CreditCard },
            { name: 'Users & Access', path: '/admin/users', icon: Users },
            { name: 'Departments', path: '/admin/departments', icon: Building2 },
            { name: 'Setup Guide', path: '/onboarding', icon: ListChecks },
            { name: 'Business Setup', path: '/setup', icon: Settings2 },
            { name: 'Enterprise Sign-in', path: '/sso', icon: ShieldCheck },
            { name: 'Audit & Compliance', path: '/activity-logs', icon: History },
            { name: 'Recovery Center', path: '/trash', icon: Trash2 },
          ],
        },
        {
          label: 'Operations & Alerts',
          items: [
            { name: 'Email Center', path: '/automation', icon: Mail },
            { name: 'Channel Integrations', path: '/channels', icon: MessageSquare },
            { name: 'Integration Hub', path: '/integrations', icon: Plug },
            { name: 'Notifications', path: '/notifications', icon: Bell },
          ],
        },
        {
          label: 'Insights',
          items: [
            { name: 'Analytics', path: '/reports', icon: BarChart3 },
            { name: 'Financial Intelligence', path: '/finance-intel', icon: Coins },
            { name: 'Team Performance', path: '/analytics', icon: TrendingUp },
            { name: 'Field Operations', path: '/visits', icon: MapPin },
          ],
        },
      ];
    }

    if (user?.role === 'dept_admin') {
      return [
        {
          label: 'Operations',
          items: [
            { name: 'Operations Hub', path: '/', icon: LayoutDashboard },
            { name: `${terms.renewal} Queue`, path: '/renewals', icon: FileText },
            { name: terms.clients, path: '/clients', icon: Building2 },
            { name: 'Quotations', path: '/quotations', icon: FileSpreadsheet },
            { name: 'Vendor Pricing', path: '/pricing', icon: Tag },
            { name: 'Renewal Intelligence', path: '/intelligence', icon: Radar },
            { name: 'Ask RMT', path: '/ask', icon: MessagesSquare },
          ],
        },
        {
          label: 'Management & Review',
          items: [
            { name: 'Team Management', path: '/admin/users', icon: Users },
            { name: 'Service Management', path: '/admin/departments', icon: Building2 },
            { name: 'Performance', path: '/analytics', icon: TrendingUp },
            { name: 'Field Visits', path: '/visits', icon: MapPin },
          ],
        },
        {
          label: 'Reporting & Alerts',
          items: [
            { name: 'Department Insights', path: '/reports', icon: BarChart3 },
            { name: 'Financial Intelligence', path: '/finance-intel', icon: Coins },
            { name: 'Email Center', path: '/automation', icon: Mail },
            { name: 'Alerts & Notifications', path: '/notifications', icon: Bell },
          ],
        },
      ];
    }

    // Default 'user' (Specialist)
    return [
      {
        label: 'My Workspace',
        items: [
          { name: 'My Dashboard', path: '/', icon: LayoutDashboard },
          { name: `My ${terms.renewals}`, path: '/renewals', icon: FileText },
          { name: `My ${terms.clients}`, path: '/clients', icon: Building2 },
          { name: 'Quotations', path: '/quotations', icon: FileSpreadsheet },
          { name: 'Vendor Pricing', path: '/pricing', icon: Tag },
          { name: 'Renewal Intelligence', path: '/intelligence', icon: Radar },
          { name: 'Ask RMT', path: '/ask', icon: MessagesSquare },
        ],
      },
      {
        label: 'Field & Alerts',
        items: [
          { name: 'Field Visits', path: '/visits', icon: MapPin },
          { name: 'Notifications', path: '/notifications', icon: Bell },
        ],
      },
    ];
  }, [user?.role, terms]);

  const [pageBellCount, setPageBellCount] = useState(0);

  const registerPageBell = useCallback(() => {
    setPageBellCount((c) => c + 1);
    return () => {
      setPageBellCount((c) => Math.max(0, c - 1));
    };
  }, []);

  const isPageBellMounted = pageBellCount > 0;

  const notificationContextValue = React.useMemo(() => ({
    notifications,
    unreadCount,
    showNotifications,
    setShowNotifications,
    handleMarkAsRead,
    handleMarkAllAsRead,
    handleNotificationClick,
    registerPageBell,
    openMailbox: hasMailbox ? openMailbox : null,
  }), [notifications, unreadCount, showNotifications, handleMarkAsRead, handleNotificationClick, registerPageBell, hasMailbox, openMailbox]);

  /* Hover detection zone on the left edge of the viewport (for desktop only) */
  return (
    <NotificationContext.Provider value={notificationContextValue}>
      <div className="flex h-screen relative overflow-hidden selection:bg-brand-500/30">
        {/* Dynamic Version Update Notification Banner */}
        <VersionNotifier />
        {/* Floating AI Agent Assistant (Hidden for standard 'user' / sales role) */}
        {user?.role && user.role !== 'user' && user.role !== 'sales' && (
          <ErrorBoundary>
            <AgentDrawer />
          </ErrorBoundary>
        )}
        {hasMailbox && (
          <InfraMailboxDrawer
            isOpen={mailbox.open}
            onClose={() => setMailbox(m => ({ ...m, open: false, recipient: null }))}
            token={token}
            user={user}
            apiBase="/api/mailbox"
            title="Client Mailbox"
            initialRecipient={mailbox.recipient}
            initialSubject={mailbox.subject}
            initialMessage={mailbox.message}
          />
        )}

      {/* Seamless Single Background Layer — Elegant Dark / Minimal Light */}
      <div 
        className="fixed inset-0 pointer-events-none transition-colors duration-300 ease-in-out z-0" 
        style={{ 
          backgroundColor: 'var(--app-bg)', 
          backgroundImage: 'var(--app-bg-image)', 
          backgroundAttachment: 'fixed' 
        }} 
      />

      {/* Decorative blobs — brand/aubergine ambient glow (no blue/cyan tints) */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-brand-300/30 dark:bg-brand-700/15 blur-3xl transition-colors duration-300 ease-in-out" />
        <div className="absolute top-1/2 right-0 w-80 h-80 rounded-full bg-purple-300/20 dark:bg-purple-900/10 blur-3xl transition-colors duration-300 ease-in-out" />
        <div className="absolute -bottom-20 left-1/3 w-72 h-72 rounded-full bg-brand-200/25 dark:bg-brand-900/10 blur-3xl transition-colors duration-300 ease-in-out" />
        <div className="absolute top-1/4 left-1/2 w-64 h-64 rounded-full bg-brand-200/20 dark:bg-brand-900/10 blur-3xl transition-colors duration-300 ease-in-out" />
      </div>

      {/* ChatGPT-style Universal Sidebar for Super Admin, Dept Admin, and User */}
      <ChatGptSidebar
        sections={navSections}
        user={user}
        roleBadge={getRoleLabel(user?.role)}
        appTitle="RMT"
        homePath="/"
        isPinned={isSidebarPinned}
        onTogglePin={(pinned) => {
          setIsSidebarPinned(pinned);
          localStorage.setItem('sidebar_pinned', String(pinned));
        }}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        onLogout={handleLogout}
        isDarkMode={isDarkMode}
        onToggleDarkMode={toggleTheme}
        settingsPath="/settings"
        automationStatus={automationStatus}
        onToggleAutomationAction={(action) => {
          setAutomationAction(action);
          setAutomationNote('');
          setIsAutomationModalOpen(true);
        }}
      />

      {/* ── Main Layout Column ── */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding-left] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          isSidebarPinned ? 'lg:pl-[284px]' : 'lg:pl-[80px]'
        }`}
      >
        {/* Floating Top-Right Controls: Notification Bell */}
        <div className="fixed top-3.5 right-4 sm:right-6 z-40 flex items-center gap-2">
          {!isPageBellMounted && <NotificationBell isFloating />}
        </div>

        {/* Mobile Menu Toggle Button */}
        <button
          onClick={() => setIsMobileMenuOpen(true)}
          className="lg:hidden fixed top-3.5 left-4 z-40 p-2 rounded-xl text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 dropdown-btn-glass flex items-center justify-center h-9 w-9 shadow-xs"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <main className={`flex-1 overflow-y-auto p-4 custom-scrollbar relative ${
          isPageBellMounted
            ? 'sm:p-6'
            : `pt-14 sm:p-6 ${hasMailbox ? 'pr-28 sm:pr-32' : 'pr-16 sm:pr-20'}`
        }`}>
          <div className="w-full h-full min-h-full">
            {children}
          </div>
        </main>
      </div>

      {/* ── Watermark credit (fixed, every page) ── */}
      <div className={`fixed bottom-2.5 z-10 pointer-events-none select-none text-[11px] text-stone-400/70 dark:text-stone-500/50 tracking-wide transition-[left] duration-300 ${
        isSidebarPinned ? 'left-[284px]' : 'left-[80px]'
      }`}>
        Built by @marslab
      </div>

      {/* ── Floating Expiry Reason Widget (Sales/CST only) ── */}
      {user?.role === 'user' && expiredNoReason.length > 0 && createPortal(
        <div
          id="expiry-widget"
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 200,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: '8px',
          }}
        >
          {/* Expanded Panel */}
          {isWidgetOpen && (
            <div
              className="bg-[rgba(255,252,252,0.96)] dark:bg-[rgba(24,20,20,0.92)]"
              style={{
                width: '360px',
                maxHeight: '520px',
                display: 'flex',
                flexDirection: 'column',
                borderRadius: '16px',
                overflow: 'hidden',
                boxShadow: '0 25px 60px rgba(0,0,0,0.35)',
                border: '1px solid rgba(239,68,68,0.30)',
                backdropFilter: 'blur(20px)',
                WebkitBackdropFilter: 'blur(20px)',
                animation: 'slideUpFade 0.25s ease-out',
              }}
            >
              {/* Header */}
              <div
                className="border-b border-[rgba(239,68,68,0.15)] dark:border-[rgba(239,68,68,0.2)] bg-[rgba(255,241,241,0.8)] dark:bg-[rgba(239,68,68,0.12)]"
                style={{
                  padding: '14px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ position: 'relative', display: 'inline-flex' }}>
                    <span style={{
                      position: 'absolute', display: 'inline-flex', height: '100%', width: '100%',
                      borderRadius: '50%', background: '#f87171', opacity: 0.6,
                      animation: 'ping 1s cubic-bezier(0,0,0.2,1) infinite'
                    }} />
                    <span style={{ position: 'relative', display: 'inline-flex', borderRadius: '50%', height: '10px', width: '10px', background: '#ef4444' }} />
                  </span>
                  <div>
                    <p className="text-[#dc2626] dark:text-[#fca5a5]" style={{ fontSize: '12px', fontWeight: 700, margin: 0 }}>
                      Action Required
                    </p>
                    <p className="text-[#71717a] dark:text-[#a1a1aa]" style={{ fontSize: '10px', margin: 0 }}>
                      {expiredNoReason.length} expired renewal{expiredNoReason.length > 1 ? 's' : ''} need a reason
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsWidgetOpen(false)}
                  title="Minimise"
                  aria-label="Minimise expiry reminder widget"
                  className="text-[#9f9f9f] dark:text-[#a1a1aa]"
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer', padding: '4px',
                    borderRadius: '6px',
                    display: 'flex', alignItems: 'center',
                  }}
                >
                  <ChevronDown size={16} />
                </button>
              </div>

              {/* Renewals List */}
              <div style={{ overflowY: 'auto', flex: 1, padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {expiredNoReason.map((renewal) => (
                  <div
                    key={renewal.id}
                    className="bg-[rgba(0,0,0,0.02)] dark:bg-[rgba(255,255,255,0.04)] border border-[rgba(0,0,0,0.07)] dark:border-[rgba(255,255,255,0.08)]"
                    style={{
                      borderRadius: '10px',
                      padding: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                      <div>
                        <button
                          onClick={() => navigate(`/renewals?search=${encodeURIComponent(renewal.unique_id)}`)}
                          title="View record details"
                          className="text-[#2563eb] hover:text-[#1d4ed8] dark:text-[#93c5fd] dark:hover:text-[#bfdbfe]"
                          style={{
                            background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                            fontSize: '13px', fontWeight: 600, margin: 0,
                            textDecoration: 'underline', textUnderlineOffset: '3px',
                            textDecorationStyle: 'dashed',
                            fontFamily: 'inherit',
                          }}
                        >
                          {renewal.client_name}
                        </button>
                        <p className="text-[#a1a1aa] dark:text-[#71717a]" style={{ fontSize: '11px', margin: '2px 0 0 0' }}>
                          {renewal.service} · <span style={{ fontFamily: 'monospace' }}>{renewal.unique_id}</span>
                        </p>
                      </div>
                      <span
                        className="bg-[rgba(239,68,68,0.08)] dark:bg-[rgba(239,68,68,0.15)]"
                        style={{
                          fontSize: '10px', fontWeight: 700, color: '#ef4444',
                          border: '1px solid rgba(239,68,68,0.3)',
                          padding: '2px 8px', borderRadius: '99px',
                        }}>
                        Expired {new Date(renewal.renewal_date).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                      </span>
                    </div>

                    <textarea
                      rows={2}
                      placeholder="Reason: budget issue / migration / client request…"
                      value={expiryReasons[renewal.id] || ''}
                      onChange={(e) => setExpiryReasons(prev => ({ ...prev, [renewal.id]: e.target.value }))}
                      className="border-[rgba(239,68,68,0.25)] dark:border-[rgba(239,68,68,0.3)] bg-white dark:bg-[rgba(0,0,0,0.3)] text-[#18181b] dark:text-[#f4f4f5]"
                      style={{
                        width: '100%', boxSizing: 'border-box',
                        fontSize: '12px', padding: '8px 10px',
                        borderRadius: '8px', resize: 'vertical',
                        outline: 'none',
                        borderWidth: '1px',
                        borderStyle: 'solid',
                        fontFamily: 'inherit',
                        lineHeight: 1.5,
                      }}
                    />

                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
                      <button
                        disabled={submittingExpiry[renewal.id] || !(expiryReasons[renewal.id] || '').trim()}
                        onClick={async () => {
                          const reason = expiryReasons[renewal.id];
                          if (!reason?.trim()) return;
                          setSubmittingExpiry(prev => ({ ...prev, [renewal.id]: true }));
                          try {
                            const response = await fetch(`/api/renewals/${renewal.id}/expiry-reason`, {
                              method: 'PUT',
                              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                              body: JSON.stringify({ expiry_reason: reason })
                            });
                            if (response.ok) {
                              toast.success(`Reason saved for ${renewal.client_name}`);
                              setExpiredNoReason(prev => {
                                const updated = prev.filter(r => r.id !== renewal.id);
                                if (updated.length === 0) setIsWidgetOpen(false);
                                return updated;
                              });
                              setExpiryReasons(prev => { const c = { ...prev }; delete c[renewal.id]; return c; });
                            } else {
                              const err = await response.json();
                              toast.error(err.error || 'Failed to save reason');
                            }
                          } catch { toast.error('Network error'); }
                          finally { setSubmittingExpiry(prev => ({ ...prev, [renewal.id]: false })); }
                        }}
                        className={
                          (submittingExpiry[renewal.id] || !(expiryReasons[renewal.id] || '').trim())
                            ? 'bg-[#e4e4e7] dark:bg-[#3f3f46] text-[#a1a1aa] dark:text-[#71717a]'
                            : 'bg-[#ef4444] text-white'
                        }
                        style={{
                          padding: '6px 14px', fontSize: '12px', fontWeight: 600,
                          borderRadius: '7px', border: 'none', cursor: 'pointer',
                          transition: 'all 0.15s',
                          display: 'flex', alignItems: 'center', gap: '6px',
                        }}
                      >
                        {submittingExpiry[renewal.id]
                          ? <><span style={{ display:'inline-block', width:10, height:10, border:'2px solid #fff', borderTopColor:'transparent', borderRadius:'50%', animation:'spin 0.6s linear infinite' }} /> Saving…</>
                          : 'Submit Reason'
                        }
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Footer */}
              <div
                className="border-t border-[rgba(0,0,0,0.07)] dark:border-[rgba(255,255,255,0.07)] bg-[rgba(0,0,0,0.02)] dark:bg-[rgba(0,0,0,0.15)]"
                style={{
                  padding: '10px 16px',
                  display: 'flex', justifyContent: 'flex-end',
                }}>
                <button
                  onClick={handleRemindLater}
                  className="border border-[rgba(0,0,0,0.12)] dark:border-[rgba(255,255,255,0.12)] text-[#71717a] dark:text-[#a1a1aa]"
                  style={{
                    padding: '6px 14px', fontSize: '11px', fontWeight: 600,
                    borderRadius: '7px', cursor: 'pointer',
                    background: 'transparent',
                    display: 'flex', alignItems: 'center', gap: '5px',
                    transition: 'all 0.15s',
                  }}
                >
                  <Clock size={12} /> Remind Me in 1 Hour
                </button>
              </div>
            </div>
          )}

          {/* Minimised FAB */}
          <button
            id="expiry-widget-fab"
            onClick={() => setIsWidgetOpen(v => !v)}
            title={isWidgetOpen ? 'Minimise' : 'Expired renewals need attention'}
            aria-label={isWidgetOpen ? 'Minimise expiry reminder widget' : 'Expired renewals need attention — open widget'}
            style={{
              width: '48px', height: '48px', borderRadius: '50%',
              background: 'linear-gradient(135deg, #ef4444, #dc2626)',
              border: 'none', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 4px 20px rgba(239,68,68,0.55)',
              position: 'relative',
              transition: 'transform 0.15s',
            }}
            onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.1)'}
            onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'}
          >
            {/* Ping ring */}
            {!isWidgetOpen && (
              <span style={{
                position:'absolute', inset:0, borderRadius:'50%',
                border: '2px solid rgba(239,68,68,0.7)',
                animation: 'ping 1.2s cubic-bezier(0,0,0.2,1) infinite',
              }} />
            )}
            <AlertTriangle size={20} color="#fff" />
            {/* Badge */}
            <span style={{
              position:'absolute', top:-4, right:-4,
              background:'#18181b', color:'#ef4444',
              fontSize:'10px', fontWeight:700,
              borderRadius:'99px', padding:'1px 5px',
              border:'1.5px solid #ef4444',
              minWidth:'16px', textAlign:'center',
            }}>
              {expiredNoReason.length}
            </span>
          </button>

          {/* CSS animations injected once */}
          <style>{`
            @keyframes slideUpFade {
              from { opacity:0; transform:translateY(16px) scale(0.97); }
              to   { opacity:1; transform:translateY(0) scale(1); }
            }
            @keyframes ping {
              75%, 100% { transform: scale(2); opacity: 0; }
            }
            @keyframes spin {
              to { transform: rotate(360deg); }
            }
          `}</style>
        </div>,
        document.body
      )}

      {/* ── Email Automation Controller Modal ── */}
      {isAutomationModalOpen && createPortal(
        <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-white dark:bg-stone-900 rounded-3xl shadow-2xl border border-surface-200/80 dark:border-surface-800 overflow-hidden transform scale-100 transition-all duration-300">
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3 text-brand-600 dark:text-brand-400">
                <AlertTriangle className="w-6 h-6" />
                <h3 className="text-lg font-bold text-surface-900 dark:text-white">
                  Confirm Automation Update
                </h3>
              </div>
              <p className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                Are you sure you want to <strong className={automationAction === 'start' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                  {automationAction === 'start' ? 'START / RESUME' : 'STOP / PAUSE'}
                </strong> the outbound email scheduler?
              </p>
              
              <form onSubmit={handleToggleAutomation} className="space-y-4 mt-2">
                <div>
                  <label className="block text-xs font-semibold text-surface-500 mb-1.5 uppercase tracking-wider">
                    Reason / Note for this action
                  </label>
                  <textarea
                    required
                    rows="3"
                    value={automationNote}
                    onChange={(e) => setAutomationNote(e.target.value)}
                    placeholder="e.g. Starting automatic reminders after staging, pausing for server maintenance..."
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-800/40 text-surface-900 dark:text-white placeholder-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                  />
                </div>
                
                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsAutomationModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-surface-500 hover:text-surface-700 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={automationSubmitting}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold text-white transition-all shadow-md ${
                      automationAction === 'start'
                        ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/10'
                        : 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/10'
                    }`}
                  >
                    {automationSubmitting ? 'Updating...' : 'Submit & Acknowledge'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>,
        document.body
      )}
      </div>
    </NotificationContext.Provider>
  );
}
