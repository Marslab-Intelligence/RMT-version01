import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { 
  Calendar as CalendarIcon, 
  ChevronDown, 
  ChevronLeft, 
  ChevronRight, 
  Check, 
  X, 
  RotateCcw,
  Sparkles,
  Clock
} from 'lucide-react';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const WEEK_DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/**
 * Format a Date object to YYYY-MM-DD
 */
function toISODate(date) {
  if (!date || isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Format a Date object to human readable string (e.g. "28 Sep 2026")
 */
function toDisplayDate(date) {
  if (!date || isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

/**
 * Liquid Glass Calendar & Horizon Filter Dropdown
 * Replaces standard date select with an executive calendar dropdown offering
 * quick horizon presets and interactive month calendar date selection.
 */
export default function GlassCalendarFilterDropdown({
  value = 'all',
  onChange,
  id,
  className = '',
  size = 'sm',
  placeholder = 'All Dates (To Date)'
}) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0, width: 490, placement: 'bottom' });

  // Parse if current value is an ISO date string
  const selectedDateObj = useMemo(() => {
    if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split('-').map(Number);
      const parsed = new Date(y, m - 1, d);
      return isNaN(parsed.getTime()) ? null : parsed;
    }
    return null;
  }, [value]);

  // Calendar view year and month
  const today = useMemo(() => new Date(), []);
  const [viewYear, setViewYear] = useState(() => (selectedDateObj ? selectedDateObj.getFullYear() : today.getFullYear()));
  const [viewMonth, setViewMonth] = useState(() => (selectedDateObj ? selectedDateObj.getMonth() : today.getMonth()));

  // Sync view when selectedDateObj changes
  useEffect(() => {
    if (selectedDateObj) {
      setViewYear(selectedDateObj.getFullYear());
      setViewMonth(selectedDateObj.getMonth());
    }
  }, [selectedDateObj]);

  // Calculate Popover Position
  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popoverWidth = 490;
    const popoverHeight = 360;

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const placement = spaceBelow < popoverHeight && spaceAbove > spaceBelow ? 'top' : 'bottom';

    const top = placement === 'top' ? rect.top - popoverHeight - 8 : rect.bottom + 8;
    // Align with trigger left, but ensure it doesn't go off-screen
    let left = rect.left;
    if (left + popoverWidth > window.innerWidth - 16) {
      left = Math.max(16, window.innerWidth - popoverWidth - 16);
    }

    setPopoverPos({
      top: Math.max(10, top),
      left: Math.max(12, left),
      width: popoverWidth,
      placement
    });
  }, []);

  const handleToggle = () => {
    if (!isOpen) {
      updatePosition();
      if (selectedDateObj) {
        setViewYear(selectedDateObj.getFullYear());
        setViewMonth(selectedDateObj.getMonth());
      } else {
        setViewYear(today.getFullYear());
        setViewMonth(today.getMonth());
      }
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  };

  // Close on outside click, window resize, or escape key
  useEffect(() => {
    if (!isOpen) return;

    const handleOutsideClick = (e) => {
      if (
        triggerRef.current && !triggerRef.current.contains(e.target) &&
        popoverRef.current && !popoverRef.current.contains(e.target)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };

    const handleScrollOrResize = () => {
      if (isOpen) updatePosition();
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen, updatePosition]);

  // Presets definition
  const presets = [
    { key: 'all', label: 'All Dates (To Date)', icon: null },
    { key: 'today', label: "⚡ Today's Dispatches", subtitle: toDisplayDate(today).split(' ').slice(0, 2).join(' ') },
    { key: 'yesterday', label: 'Yesterday', icon: null },
    { key: '7days', label: 'Last 7 Days', icon: null },
    { key: 'this_month', label: 'This Month', icon: null },
  ];

  // Determine trigger display text
  const displayLabel = useMemo(() => {
    if (value === 'all' || !value) return placeholder;
    if (value === 'today') return "⚡ Today's Dispatches";
    if (value === 'yesterday') return 'Yesterday';
    if (value === '7days') return 'Last 7 Days';
    if (value === 'this_month') return 'This Month';
    if (selectedDateObj) return `📅 ${toDisplayDate(selectedDateObj)}`;
    return value;
  }, [value, selectedDateObj, placeholder]);

  // Calendar Day Navigation
  const prevMonth = (e) => {
    e.stopPropagation();
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(prev => prev - 1);
    } else {
      setViewMonth(prev => prev - 1);
    }
  };

  const nextMonth = (e) => {
    e.stopPropagation();
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(prev => prev + 1);
    } else {
      setViewMonth(prev => prev + 1);
    }
  };

  const jumpToToday = (e) => {
    e.stopPropagation();
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
  };

  // Generate calendar days grid
  const calendarDays = useMemo(() => {
    const firstDayIndex = new Date(viewYear, viewMonth, 1).getDay();
    const daysInCurrentMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const days = [];

    // Prev month padding
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      days.push({
        day: daysInPrevMonth - i,
        isCurrentMonth: false,
        dateObj: new Date(viewYear, viewMonth - 1, daysInPrevMonth - i),
      });
    }

    // Current month days
    for (let i = 1; i <= daysInCurrentMonth; i++) {
      days.push({
        day: i,
        isCurrentMonth: true,
        dateObj: new Date(viewYear, viewMonth, i),
      });
    }

    // Next month padding to fill complete grid (multiples of 7)
    const remaining = 7 - (days.length % 7);
    if (remaining < 7) {
      for (let i = 1; i <= remaining; i++) {
        days.push({
          day: i,
          isCurrentMonth: false,
          dateObj: new Date(viewYear, viewMonth + 1, i),
        });
      }
    }

    return days;
  }, [viewYear, viewMonth]);

  const handleSelectDay = (dateObj) => {
    const iso = toISODate(dateObj);
    onChange(iso);
    setIsOpen(false);
  };

  const handleSelectPreset = (presetKey) => {
    onChange(presetKey);
    setIsOpen(false);
  };

  const handleClear = (e) => {
    e.stopPropagation();
    onChange('all');
  };

  const isTodayDate = (dateObj) => {
    return (
      dateObj.getDate() === today.getDate() &&
      dateObj.getMonth() === today.getMonth() &&
      dateObj.getFullYear() === today.getFullYear()
    );
  };

  const isSelectedDate = (dateObj) => {
    if (!selectedDateObj) return false;
    return (
      dateObj.getDate() === selectedDateObj.getDate() &&
      dateObj.getMonth() === selectedDateObj.getMonth() &&
      dateObj.getFullYear() === selectedDateObj.getFullYear()
    );
  };

  return (
    <div className={`relative inline-block ${className.includes('w-full') ? 'w-full block' : ''}`} id={id}>
      {/* Trigger Button */}
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        className={`dropdown-btn-glass py-1.5 px-3 text-xs rounded-xl flex items-center justify-between gap-2 transition-all w-full ${
          isOpen ? 'ring-2 ring-purple-500/60 border-purple-400/80 dark:border-purple-500/50 bg-white/95 dark:bg-surface-800/95' : ''
        } ${value !== 'all' ? 'border-purple-300 dark:border-purple-700/60' : ''}`}
      >
        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden text-left flex-1">
          <CalendarIcon className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
          <span className={`truncate font-semibold ${value === 'all' ? 'text-surface-700 dark:text-surface-200' : 'text-purple-700 dark:text-purple-300'}`}>
            {displayLabel}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-1">
          {value !== 'all' && (
            <span
              onClick={handleClear}
              className="p-0.5 rounded-full text-surface-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
              title="Reset to All Dates"
            >
              <X className="w-3 h-3" />
            </span>
          )}
          <ChevronDown className={`w-3.5 h-3.5 text-surface-400 transition-transform duration-200 ${isOpen ? 'rotate-180 text-purple-600 dark:text-purple-400' : ''}`} />
        </div>
      </button>

      {/* Popover Portal */}
      {isOpen &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              top: `${popoverPos.top}px`,
              left: `${popoverPos.left}px`,
              width: `${popoverPos.width}px`,
              zIndex: 999999,
            }}
            className="dropdown-menu-glass animate-in fade-in zoom-in-95 duration-150 select-none shadow-2xl rounded-2xl border border-purple-500/20 dark:border-purple-500/30 overflow-hidden"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Popover Header */}
            <div className="px-3.5 py-2.5 bg-purple-50/50 dark:bg-purple-950/30 border-b border-purple-100 dark:border-purple-900/40 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarIcon className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <span className="text-xs font-bold text-surface-900 dark:text-white">
                  Filter Quotations by Date
                </span>
              </div>
              {selectedDateObj && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-300">
                  {toDisplayDate(selectedDateObj)}
                </span>
              )}
            </div>

            {/* Main Content: Left Presets + Right Calendar */}
            <div className="grid grid-cols-1 sm:grid-cols-12 divide-y sm:divide-y-0 sm:divide-x divide-purple-100 dark:divide-purple-900/30">
              
              {/* Left Column: Quick Horizons (5 cols) */}
              <div className="sm:col-span-5 p-2.5 flex flex-col justify-between bg-surface-50/40 dark:bg-surface-900/30">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-surface-400 dark:text-surface-500 px-2 py-1 mb-1">
                    Quick Horizons
                  </div>
                  <div className="space-y-1">
                    {presets.map((p) => {
                      const isSelected = value === p.key;
                      return (
                        <button
                          key={p.key}
                          type="button"
                          onClick={() => handleSelectPreset(p.key)}
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all text-left cursor-pointer ${
                            isSelected
                              ? 'bg-purple-600 text-white font-bold shadow-xs'
                              : 'text-surface-700 dark:text-surface-200 hover:bg-purple-50 dark:hover:bg-purple-950/40 hover:text-purple-600 dark:hover:text-purple-300'
                          }`}
                        >
                          <span className="truncate">{p.label}</span>
                          {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Reset to All Dates */}
                <div className="pt-2 mt-2 border-t border-purple-100 dark:border-purple-900/30">
                  <button
                    type="button"
                    onClick={() => handleSelectPreset('all')}
                    className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold text-surface-500 dark:text-surface-400 hover:text-purple-600 dark:hover:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-950/40 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset to All Dates</span>
                  </button>
                </div>
              </div>

              {/* Right Column: Interactive Month Calendar (7 cols) */}
              <div className="sm:col-span-7 p-3">
                {/* Month Navigator Header */}
                <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-purple-100/60 dark:border-purple-900/30">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={prevMonth}
                      className="p-1 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-300 transition-colors cursor-pointer"
                      title="Previous Month"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-bold text-surface-900 dark:text-white px-1">
                      {MONTH_NAMES[viewMonth]} {viewYear}
                    </span>
                    <button
                      type="button"
                      onClick={nextMonth}
                      className="p-1 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-300 transition-colors cursor-pointer"
                      title="Next Month"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={jumpToToday}
                    className="px-2 py-0.5 rounded-lg text-[10px] font-bold text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-950/40 transition-colors cursor-pointer"
                  >
                    Today
                  </button>
                </div>

                {/* Day of Week Row */}
                <div className="grid grid-cols-7 text-center mb-1 text-[10px] font-bold text-surface-400 dark:text-surface-500">
                  {WEEK_DAYS.map((w, idx) => (
                    <div key={idx} className="py-0.5">
                      {w}
                    </div>
                  ))}
                </div>

                {/* Calendar Days Grid */}
                <div className="grid grid-cols-7 gap-1 text-center">
                  {calendarDays.map((d, idx) => {
                    const isToday = isTodayDate(d.dateObj);
                    const isSelected = isSelectedDate(d.dateObj);

                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectDay(d.dateObj)}
                        className={`h-7 w-7 mx-auto rounded-lg text-xs flex items-center justify-center font-medium transition-all cursor-pointer relative ${
                          isSelected
                            ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-bold shadow-xs'
                            : d.isCurrentMonth
                            ? 'text-surface-800 dark:text-surface-100 hover:bg-purple-100/70 dark:hover:bg-purple-950/60 hover:text-purple-600 dark:hover:text-purple-300'
                            : 'text-surface-300 dark:text-surface-600 hover:bg-surface-100 dark:hover:bg-surface-800'
                        } ${
                          isToday && !isSelected
                            ? 'ring-1.5 ring-emerald-500/80 font-bold text-emerald-600 dark:text-emerald-400'
                            : ''
                        }`}
                        title={toDisplayDate(d.dateObj)}
                      >
                        <span>{d.day}</span>
                        {isToday && !isSelected && (
                          <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-emerald-500" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Helpful Instruction Tip */}
                <div className="mt-2 text-center text-[10px] text-surface-400 dark:text-surface-500">
                  Click any calendar date to filter quotations sent on that day
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
