import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Bell, X, CheckCheck, Clock, AlertTriangle, AlertCircle,
  CheckCircle2, Info, ArrowRight, RefreshCw, Filter, ShieldAlert
} from 'lucide-react';
import toast from 'react-hot-toast';

export default function InfraNotificationDrawer({
  isOpen,
  onClose,
  token
}) {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'unread' | 'urgent'
  const [searchQuery, setSearchQuery] = useState('');

  const fetchNotifications = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/infra/notifications', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        setNotifications(data.notifications || []);
        setUnreadCount(data.unreadCount || 0);
      }
    } catch (err) {
      console.error('Failed to load notifications:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchNotifications();
    }
  }, [isOpen]);

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      document.addEventListener('keydown', handleEsc);
    }
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  const handleMarkAllRead = async () => {
    try {
      await fetch('/api/infra/notifications/read-all', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` }
      });
      setNotifications(prev => prev.map(n => ({ ...n, read: 1 })));
      setUnreadCount(0);
      toast.success('All notifications marked as read');
    } catch {
      toast.error('Failed to mark all as read');
    }
  };

  const handleNotificationClick = (notif) => {
    // Mark as locally read
    setNotifications(prev => prev.map(n => n.id === notif.id ? { ...n, read: 1 } : n));
    setUnreadCount(prev => Math.max(0, prev - 1));
    onClose();
    if (notif.link) {
      navigate(notif.link);
    }
  };

  if (!isOpen) return null;

  const filtered = notifications.filter((notif) => {
    if (activeTab === 'unread' && notif.read !== 0) return false;
    if (activeTab === 'urgent' && notif.type !== 'error' && notif.type !== 'warning') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        notif.title?.toLowerCase().includes(q) ||
        notif.message?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return createPortal(
    <div
      className="fixed inset-0 z-[220] flex justify-end bg-black/40 backdrop-blur-xs animate-in fade-in"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-md h-full bg-white dark:bg-surface-900 shadow-2xl flex flex-col border-l border-surface-200 dark:border-surface-700 animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Notification Center"
      >
        {/* Drawer Header */}
        <div className="p-5 border-b border-surface-200 dark:border-surface-700 bg-surface-50/70 dark:bg-surface-850">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-surface-900 dark:text-white flex items-center gap-2">
                  <span>Notification Center</span>
                  {unreadCount > 0 && (
                    <span className="px-2 py-0.5 text-[11px] font-black bg-rose-500 text-white rounded-full">
                      {unreadCount}
                    </span>
                  )}
                </h2>
                <p className="text-[11px] text-surface-500 dark:text-surface-400">Live operational &amp; renewal alerts</p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={fetchNotifications}
                title="Refresh notifications"
                className="p-1.5 rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Quick Actions & Tabs */}
          <div className="mt-4 flex items-center justify-between gap-2">
            <div className="flex bg-surface-200/60 dark:bg-surface-800 p-0.5 rounded-xl text-xs font-semibold">
              <button
                type="button"
                onClick={() => setActiveTab('all')}
                className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'all'
                    ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-white shadow-xs font-bold'
                    : 'text-surface-600 dark:text-surface-400 hover:text-surface-900'
                }`}
              >
                All ({notifications.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('unread')}
                className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'unread'
                    ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-white shadow-xs font-bold'
                    : 'text-surface-600 dark:text-surface-400 hover:text-surface-900'
                }`}
              >
                Unread ({unreadCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('urgent')}
                className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'urgent'
                    ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-white shadow-xs font-bold'
                    : 'text-surface-600 dark:text-surface-400 hover:text-surface-900'
                }`}
              >
                Urgent
              </button>
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
          </div>
        </div>

        {/* Notifications List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 custom-scrollbar">
          {loading && notifications.length === 0 ? (
            <div className="py-16 text-center text-xs text-surface-400 flex flex-col items-center gap-2">
              <RefreshCw className="w-6 h-6 animate-spin text-brand-500" />
              <span>Fetching notifications...</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center text-xs text-surface-400 space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-surface-100 dark:bg-surface-800 flex items-center justify-center mx-auto text-surface-400">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <p className="font-bold text-surface-700 dark:text-surface-300">No notifications found</p>
              <p className="text-[11px] text-surface-500">You are all caught up on operational alerts.</p>
            </div>
          ) : (
            filtered.map((notif) => {
              const isUnread = notif.read === 0;
              const isDanger = notif.type === 'error';
              const isWarning = notif.type === 'warning';

              return (
                <div
                  key={notif.id}
                  onClick={() => handleNotificationClick(notif)}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer relative group ${
                    isUnread
                      ? 'bg-brand-50/50 dark:bg-brand-950/20 border-brand-200 dark:border-brand-800 shadow-xs'
                      : 'bg-white dark:bg-surface-850 border-surface-200/80 dark:border-surface-750 hover:border-brand-300'
                  }`}
                >
                  {isUnread && (
                    <span className="absolute top-3.5 right-3.5 w-2 h-2 rounded-full bg-brand-600 dark:bg-brand-400" />
                  )}

                  <div className="flex items-start gap-3">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                      isDanger
                        ? 'bg-rose-500/10 text-rose-600'
                        : isWarning
                        ? 'bg-amber-500/10 text-amber-600'
                        : 'bg-sky-500/10 text-sky-600'
                    }`}>
                      {isDanger ? (
                        <AlertCircle className="w-4 h-4" />
                      ) : isWarning ? (
                        <Clock className="w-4 h-4" />
                      ) : (
                        <Info className="w-4 h-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 pr-3">
                      <p className={`text-xs ${isUnread ? 'font-bold text-surface-900 dark:text-white' : 'font-semibold text-surface-800 dark:text-surface-200'}`}>
                        {notif.title}
                      </p>
                      <p className="text-[11px] text-surface-600 dark:text-surface-400 mt-1 leading-relaxed">
                        {notif.message}
                      </p>
                      <div className="flex items-center gap-2 mt-2 text-[10px] text-surface-400">
                        <span>{new Date(notif.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</span>
                        <span>•</span>
                        <span className="font-semibold text-brand-600 dark:text-brand-400 flex items-center gap-0.5 group-hover:underline">
                          View Details <ArrowRight className="w-2.5 h-2.5" />
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-850 text-center text-[11px] text-surface-500 dark:text-surface-400">
          Showing notifications for your assigned departments
        </div>
      </aside>
    </div>,
    document.body
  );
}
