import React, { useRef, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useNotifications } from '../../context/NotificationContext';
import { Bell, Mail } from 'lucide-react';
import { formatTimeAgo } from '../../utils/formatters';
import NoticeStack from '../notify/NoticeStack';
import RollingFigure from '../orbit/RollingFigure';

// notification type → stack icon and tone
const NOTICE_LOOK = {
  renewal_due: { icon: 'calendar', tone: 'warn' },
  renewal_expired: { icon: 'alert', tone: 'error' },
  renewal_renewed: { icon: 'ok', tone: 'ok' },
  visit_scheduled: { icon: 'pin' },
};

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
  const handleMarkAllAsRead = context?.handleMarkAllAsRead;
  const [stackCount, setStackCount] = useState(null);

  // the stack shows what is still unread; closing a card marks it read
  const unread = useMemo(() => notifications.filter(n => !n.read).slice(0, 20), [notifications]);
  const stackItems = useMemo(() => unread.map(n => ({
    id: n.id,
    title: n.title || 'Notification',
    text: n.message,
    when: formatTimeAgo(n.created_at),
    ...(NOTICE_LOOK[n.type] || { icon: 'message' }),
  })), [unread]);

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
      {/* The client mailbox sits beside the bell wherever the bell appears (Layout passes it to every profile except the CEO) */}
      {context?.openMailbox && (
        <button
          type="button"
          onClick={() => context.openMailbox()}
          className="dropdown-btn-glass flex items-center justify-center relative h-9 w-9 !px-0 rounded-xl shadow-xs cursor-pointer hover:border-brand-500/40 transition-colors mr-2"
          title="Client mailbox"
          aria-label="Open client mailbox"
        >
          <Mail className="w-4 h-4" />
        </button>
      )}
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
        <div className="ns-panel absolute right-0 top-full mt-2 z-50 animate-in fade-in zoom-in-95" role="dialog" aria-label="Notifications">
          <div className="ns-panel-head">
            <h3>Notifications</h3>
            {(stackCount ?? unread.length) > 0 && <span className="ns-count"><RollingFigure value={String(stackCount ?? unread.length)} /></span>}
            {unread.length > 0 && handleMarkAllAsRead && (
              <button type="button" className="ns-panel-link" onClick={() => handleMarkAllAsRead()}>Mark all read</button>
            )}
          </div>
          {/* unread notices stack like a deck; swipe, × or Delete marks one read; click opens it */}
          <NoticeStack
            items={stackItems}
            visible={4}
            onCount={setStackCount}
            onDismiss={(id) => handleMarkAsRead && handleMarkAsRead(id)}
            onOpen={(id) => { const n = notifications.find(x => x.id === id); if (n) onNotificationClick(n); }}
          />
          {(stackCount ?? unread.length) === 0 && (
            <div className="ns-empty">
              <span className="ns-empty-icon"><Bell className="w-5 h-5" /></span>
              <p>You’re all caught up</p>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              navigate('/notifications');
              if (setShowNotifications) setShowNotifications(false);
            }}
            className="ns-panel-all"
          >
            View all notifications
          </button>
        </div>
      )}
    </div>
  );
}
