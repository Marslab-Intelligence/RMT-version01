import React, { useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useNotifications } from '../../context/NotificationContext';
import { Bell, Clock, AlertTriangle, CheckCircle2, MapPin, Info } from 'lucide-react';
import { formatTimeAgo } from '../../utils/formatters';

export default function NotificationBell({ className = '', isFloating = false }) {
  const context = useNotifications();
  const navigate = useNavigate();
  const notificationsRef = useRef(null);
  const leaveTimeoutRef = useRef(null);

  const notifications = context?.notifications || [];
  const unreadCount = context?.unreadCount || 0;
  const showNotifications = context?.showNotifications || false;
  const setShowNotifications = context?.setShowNotifications;
  const handleMarkAsRead = context?.handleMarkAsRead;
  const registerPageBell = context?.registerPageBell;

  // If this is an inline page bell, register with context to suppress floating fallback bell
  useEffect(() => {
    if (!isFloating && registerPageBell) {
      return registerPageBell();
    }
  }, [isFloating, registerPageBell]);

  // Click outside to close dropdown
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target)) {
        if (setShowNotifications) setShowNotifications(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [setShowNotifications]);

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
      if (setShowNotifications) setShowNotifications(false);
    }, 450);
  };

  useEffect(() => {
    return () => {
      if (leaveTimeoutRef.current) {
        clearTimeout(leaveTimeoutRef.current);
      }
    };
  }, []);

  const getNotificationIcon = (type) => {
    switch (type) {
      case 'renewal_due':
        return <Clock className="w-4 h-4 text-amber-500 flex-shrink-0" />;
      case 'renewal_expired':
        return <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0" />;
      case 'renewal_renewed':
        return <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />;
      case 'visit_scheduled':
        return <MapPin className="w-4 h-4 text-indigo-500 flex-shrink-0" />;
      default:
        return <Info className="w-4 h-4 text-blue-500 flex-shrink-0" />;
    }
  };

  const onNotificationClick = async (notif) => {
    if (!notif.read && handleMarkAsRead) {
      await handleMarkAsRead(notif.id);
    }
    if (setShowNotifications) setShowNotifications(false);
    navigate(notif.link || '/notifications');
  };

  return (
    <div
      ref={notificationsRef}
      className={`relative inline-flex items-center shrink-0 ${className}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <button
        type="button"
        onClick={() => setShowNotifications && setShowNotifications(!showNotifications)}
        className="dropdown-btn-glass flex items-center justify-center relative h-9 w-9 !px-0 rounded-xl shadow-xs cursor-pointer hover:border-brand-500/40 transition-colors"
        title="Notifications"
        aria-label="Notifications"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 border-2 border-white dark:border-surface-900 rounded-full" />
        )}
      </button>

      {showNotifications && (
        <div className="absolute right-0 top-full mt-2 w-80 dropdown-menu-glass z-50 shadow-2xl animate-in fade-in zoom-in-95">
          <div className="px-4 py-3 flex justify-between items-center border-b border-black/[0.06] dark:border-white/[0.08]">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Notifications</h3>
            {unreadCount > 0 && (
              <span className="text-xs font-medium bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 px-2 py-0.5 rounded-full">
                {unreadCount} new
              </span>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="p-6 text-center text-sm text-gray-500 dark:text-gray-400">
                No notifications right now.
              </div>
            ) : (
              notifications.slice(0, 5).map((notif) => (
                <div
                  key={notif.id}
                  onClick={() => onNotificationClick(notif)}
                  className={`p-3.5 border-b border-black/[0.04] dark:border-white/[0.04] hover:bg-black/[0.04] dark:hover:bg-white/[0.04] cursor-pointer transition-colors ${
                    !notif.read ? 'bg-black/[0.02] dark:bg-white/[0.02]' : ''
                  }`}
                >
                  <div className="flex gap-3 items-start">
                    <div className="mt-0.5">{getNotificationIcon(notif.type)}</div>
                    <div className="flex-1 min-w-0">
                      <p className={`text-xs ${!notif.read ? 'font-semibold text-gray-900 dark:text-gray-100' : 'text-gray-600 dark:text-gray-400'}`}>
                        {notif.message}
                      </p>
                      <span className="text-[10px] text-gray-500 dark:text-gray-400 mt-1 block">
                        {formatTimeAgo(notif.created_at)}
                      </span>
                    </div>
                    {!notif.read && (
                      <span className="w-1.5 h-1.5 bg-red-500 rounded-full mt-1.5 flex-shrink-0" />
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="p-2 border-t border-black/[0.06] dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => {
                navigate('/notifications');
                if (setShowNotifications) setShowNotifications(false);
              }}
              className="w-full text-center text-xs font-medium text-red-500 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors cursor-pointer"
            >
              View all notifications
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
