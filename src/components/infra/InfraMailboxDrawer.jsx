import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Mail, Send, Inbox, Star, Edit3, X, Archive, Clock,
  Search, RefreshCw, Paperclip, Check,
  Sun, Sunrise, CalendarDays, Reply, ArrowLeft, ArrowUp, ExternalLink, Plus, Settings
} from 'lucide-react';
import toast from 'react-hot-toast';
import { springEasing } from '../../lib/useTableMotion';

/*
 * The client mailbox: the Infra Operations Mailbox in the Infra profile, and the same drawer (on /api/mailbox)
 * for every other profile except the CEO.
 *
 *  · Folders have a thumb that slides between them on a spring, and their counters roll up or down.
 *  · Rows are grouped Today / Yesterday / Earlier and rise in one after another when a folder opens.
 *    Hovering (or focusing) a row shows quick actions: archive, snooze, star.
 *  · The mailbox is one full-page window, the same size wherever it opens. Opening a row slides the reading
 *    pane in on the right while the list makes room on a spring;
 *    the pane has a quick-reply bar that sends through the system SMTP.
 *  · Archiving sends the row off to the side and the rows below slide up into its place (FLIP).
 *    Snoozing opens a popover with three times; the email flies in an arc to "Snoozed", whose
 *    counter pings. Snoozed emails come back to the inbox when their time arrives.
 *  · Shortcuts: J / K move, Enter opens, E archives, P snoozes (then 1, 2 or 3), S stars, Esc closes.
 *  · An empty inbox shows a paper plane landing on a cloud: "All caught up".
 *  · Every action is announced in an aria-live region; with reduced motion nothing travels.
 * Archive and snooze live in this browser session: the inbox itself is not stored on the server yet.
 */

const SPRING = springEasing(190, 21);       // rows sliding into place, counters rolling
const PANE = springEasing(170, 19);         // the reading pane, the drawer width, the folder thumb
const FOLDERS = [
  { key: 'inbox', label: 'Inbox', icon: Inbox },
  { key: 'sent', label: 'Sent', icon: Send },
  { key: 'starred', label: 'Starred', icon: Star },
  { key: 'snoozed', label: 'Snoozed', icon: Clock },
];
const EMPTY_TEXT = {
  sent: 'Emails you send to clients will appear here.',
  starred: 'Star an email with S to keep it here.',
  snoozed: 'Snoozed emails wait here until it’s time.',
};
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const fmtTime = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function dayGroup(iso) {
  const d = new Date(iso), today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : 'Earlier';
}
function rowTime(email) {
  if (email.snoozeLabel) return email.snoozeLabel;
  const d = new Date(email.date);
  return dayGroup(email.date) === 'Today' ? fmtTime(d) : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}
function snoozeOptions(now = new Date()) {
  const later = new Date(now);
  if (now.getHours() < 16) later.setHours(16, 0, 0, 0); else later.setTime(now.getTime() + 3 * 3600 * 1000);
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1); tomorrow.setHours(9, 0, 0, 0);
  const monday = new Date(now); monday.setDate(now.getDate() + (((8 - now.getDay()) % 7) || 7)); monday.setHours(9, 0, 0, 0);
  return [
    { key: 'later', label: now.getHours() < 16 ? 'This afternoon' : 'Later today', hint: fmtTime(later), at: later, icon: Sun },
    { key: 'tomorrow', label: 'Tomorrow', hint: fmtTime(tomorrow), at: tomorrow, icon: Sunrise },
    { key: 'week', label: 'Next week', hint: `Mon ${fmtTime(monday)}`, at: monday, icon: CalendarDays },
  ];
}
const replyAddress = (email) => (email.from?.includes('<') ? email.from.match(/<([^>]+)>/)?.[1] || email.from : email.from || email.to);
const initial = (email, folder) => ((folder === 'sent' ? email.to : email.fromName || email.from) || 'C').charAt(0).toUpperCase();

/* A count that rolls up or down out of its slot when it changes */
function RollingCount({ value }) {
  const [items, setItems] = useState([{ v: value, k: 0 }]);
  const prev = useRef(value);
  useEffect(() => {
    if (prev.current === value) return undefined;
    const dir = Number(value) >= Number(prev.current) ? 'up' : 'down';
    prev.current = value;
    setItems(list => {
      const last = list[list.length - 1];
      return [{ ...last, out: dir }, { v: value, k: last.k + 1, in: dir }];
    });
    const t = setTimeout(() => setItems(list => list.filter(i => !i.out)), 320);
    return () => clearTimeout(t);
  }, [value]);
  return (
    <span className="mbx-n">
      {items.map(i => <i key={i.k} data-in={i.in} data-out={i.out}>{i.v}</i>)}
    </span>
  );
}

export default function InfraMailboxDrawer({
  isOpen,
  onClose,
  token,
  user,
  initialRecipient = null,
  initialSubject = '',
  initialMessage = '',
  apiBase = '/api/infra',               // '/api/mailbox' for everyone outside the Infra profile
  title = 'Infra Operations Mailbox',
  inline = false,                       // render embedded in page flow instead of a modal overlay
}) {
  const navigate = useNavigate();
  const [folder, setFolder] = useState('inbox'); // 'inbox' | 'sent' | 'starred' | 'snoozed'
  const [openId, setOpenId] = useState(null);     // the email in the reading pane
  const [selId, setSelId] = useState(null);       // the highlighted row (J / K)
  const [isComposing, setIsComposing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);

  // Email collections
  const [sentEmails, setSentEmails] = useState([]);
  const [inboxEmails, setInboxEmails] = useState([]);
  const [clientsDirectory, setClientsDirectory] = useState([]);

  // Composer fields
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeClientName, setComposeClientName] = useState('');
  const [sending, setSending] = useState(false);
  const [showClientSuggestions, setShowClientSuggestions] = useState(false);

  // Motion and quick actions
  const [arriving, setArriving] = useState(true);
  const [inFlight, setInFlight] = useState(() => new Set());
  const [starPop, setStarPop] = useState(null);
  const [snoozePop, setSnoozePop] = useState(null);   // { id, x, y, ox, options }
  const [reply, setReply] = useState('');
  const [replyState, setReplyState] = useState('idle'); // 'idle' | 'sending' | 'sent'
  const [announcement, setAnnouncement] = useState('');

  const asideRef = useRef(null), listRef = useRef(null), popRef = useRef(null), popAnchor = useRef(null);
  const folderRefs = useRef({});
  const flipBefore = useRef(null);
  const timers = useRef([]);
  const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.current.push(id); return id; };
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const say = (text) => { setAnnouncement(''); setTimeout(() => setAnnouncement(text), 30); };

  // Pre-seed realistic inbox messages based on clients
  const generateMockInbox = (clients) => {
    if (!clients || clients.length === 0) return [];
    return [
      {
        id: 'inbox_1',
        from: `${clients[0]?.contact_person || 'Priya Nair'} <${clients[0]?.client_email || 'client@demo.rmt.local'}>`,
        fromName: clients[0]?.contact_person || 'Priya Nair',
        company: clients[0]?.client_name || 'Echo Solutions',
        to: user?.email || 'infra-ops@rmt.local',
        subject: `Re: Upcoming Contract Renewal - ${clients[0]?.service || 'Cloud Services'}`,
        snippet: 'Thank you for the notification. We have reviewed the renewal schedule and would like to confirm the scope...',
        body: `Dear Team,\n\nThank you for reaching out regarding our upcoming renewal for ${clients[0]?.service || 'Cloud Services'}.\n\nOur IT committee has reviewed the license count and we would like to proceed with the renewal under the same terms. Could you please share the formal proforma invoice or statement of work?\n\nLooking forward to your prompt response.\n\nBest regards,\n${clients[0]?.contact_person || 'Priya Nair'}\n${clients[0]?.client_name || 'Echo Solutions'}`,
        date: new Date(Date.now() - 3600 * 1000 * 2).toISOString(),
        read: false,
        starred: true,
        folder: 'inbox'
      },
      {
        id: 'inbox_2',
        from: `${clients[1]?.contact_person || 'Rajesh Sharma'} <${clients[1]?.client_email || 'finance@client.local'}>`,
        fromName: clients[1]?.contact_person || 'Rajesh Sharma',
        company: clients[1]?.client_name || 'Mozilla Technologies',
        to: user?.email || 'infra-ops@rmt.local',
        subject: `Inquiry regarding Service Plan Extension (${clients[1]?.unique_id || 'DEMO-0174'})`,
        snippet: 'We would like to explore adding 5 additional user licenses as part of our upcoming annual renewal...',
        body: `Hello Operations Team,\n\nWe received the automatic reminder for our renewal reference ${clients[1]?.unique_id || 'DEMO-0174'}.\n\nWe are looking to scale our deployment and would appreciate it if you could include an option for 5 additional seats in the quotation.\n\nRegards,\n${clients[1]?.contact_person || 'Rajesh Sharma'}\n${clients[1]?.client_name || 'Mozilla Technologies'}`,
        date: new Date(Date.now() - 3600 * 1000 * 18).toISOString(),
        read: true,
        starred: false,
        folder: 'inbox'
      },
      {
        id: 'inbox_3',
        from: 'System Automation Desk <automated-alerts@rmt.local>',
        fromName: 'System Monitor',
        company: 'RMT Alert Engine',
        to: user?.email || 'infra-ops@rmt.local',
        subject: 'Weekly Infrastructure & Service Contract SLA Summary',
        snippet: 'Here is your weekly summary of services expiring within 30 days across your assigned departments...',
        body: `Hello ${user?.fullName || 'there'},\n\nHere is your automated status digest:\n- 12 service contracts due within 30 days\n- 2 contracts pending client confirmation\n- All department provisioning SLAs are on track (99.9% compliance).\n\nPlease check the Renewals table to follow up with clients directly.\n\nRegards,\nRMT Automation Hub`,
        date: new Date(Date.now() - 3600 * 1000 * 42).toISOString(),
        read: true,
        starred: false,
        folder: 'inbox'
      }
    ];
  };

  const fetchMailbox = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/emails`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        setSentEmails(data.sent || []);
        setClientsDirectory(data.clients || []);
        if (inboxEmails.length === 0) {
          setInboxEmails(generateMockInbox(data.clients || []));
        }
      }
    } catch (err) {
      console.error('Failed to load emails:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchMailbox();
      setArriving(true);
      later(() => setArriving(false), 1400);
    }
  }, [isOpen]);

  // Handle passed initial recipient
  useEffect(() => {
    if (initialRecipient) {
      setComposeTo(initialRecipient);
      setComposeSubject(initialSubject || '');
      setComposeBody(initialMessage || '');
      setIsComposing(true);
    }
  }, [initialRecipient, initialSubject, initialMessage]);

  // Snoozed emails come back to the inbox when their time arrives
  useEffect(() => {
    if (!isOpen) return undefined;
    const wake = () => {
      const now = Date.now();
      setInboxEmails(prev => prev.some(m => m.snoozedUntil && new Date(m.snoozedUntil) <= now)
        ? prev.map(m => (m.snoozedUntil && new Date(m.snoozedUntil) <= now ? { ...m, snoozedUntil: null, snoozeLabel: null, read: false } : m))
        : prev);
    };
    wake();
    const id = setInterval(wake, 60 * 1000);
    return () => clearInterval(id);
  }, [isOpen]);

  /* ── what each folder shows ── */
  const emailById = useCallback((id) => inboxEmails.find(m => m.id === id) || sentEmails.find(m => m.id === id), [inboxEmails, sentEmails]);
  const isInbox = (email) => inboxEmails.some(m => m.id === email?.id);
  const folderLists = useMemo(() => {
    const live = inboxEmails.filter(m => !m.archived);
    return {
      inbox: live.filter(m => !m.snoozedUntil),
      sent: sentEmails,
      starred: [...live, ...sentEmails].filter(m => m.starred && !inFlight.has(m.id)),
      snoozed: live.filter(m => m.snoozedUntil && !inFlight.has(m.id)),
    };
  }, [inboxEmails, sentEmails, inFlight]);

  const currentEmails = useMemo(() => {
    const list = folderLists[folder] || [];
    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase();
    return list.filter(e =>
      e.subject?.toLowerCase().includes(q) ||
      e.from?.toLowerCase().includes(q) ||
      e.to?.toLowerCase().includes(q) ||
      e.snippet?.toLowerCase().includes(q) ||
      e.body?.toLowerCase().includes(q) ||
      e.client_name?.toLowerCase().includes(q)
    );
  }, [folder, folderLists, searchQuery]);

  const groups = useMemo(() => {
    if (folder === 'snoozed') return currentEmails.length ? [['Back in your inbox', currentEmails]] : [];
    const by = { Today: [], Yesterday: [], Earlier: [] };
    currentEmails.forEach(e => by[dayGroup(e.date)].push(e));
    return Object.entries(by).filter(([, list]) => list.length);
  }, [currentEmails, folder]);
  const orderedIds = useMemo(() => groups.flatMap(([, list]) => list.map(e => e.id)), [groups]);

  const unreadInboxCount = useMemo(() => folderLists.inbox.filter(e => !e.read).length, [folderLists]);
  const openEmail = openId ? emailById(openId) : null;

  /* ── FLIP: rows below a departed row slide up into its place ── */
  const captureFlip = () => {
    const list = listRef.current;
    if (!list || reduced()) return;
    flipBefore.current = new Map(Array.from(list.querySelectorAll('[data-flip]')).map(el => [el.dataset.flip, el.getBoundingClientRect().top]));
  };
  useLayoutEffect(() => {
    const before = flipBefore.current;
    if (!before || !listRef.current) return;
    flipBefore.current = null;
    listRef.current.querySelectorAll('[data-flip]').forEach(el => {
      const top = before.get(el.dataset.flip);
      if (top == null) return;
      const dy = top - el.getBoundingClientRect().top;
      if (Math.abs(dy) < 0.5) return;
      el.animate([{ transform: `translateY(${dy.toFixed(1)}px)` }, { transform: 'none' }], { duration: 760, easing: SPRING });
    });
  });

  const rowEl = (id) => listRef.current?.querySelector(`[data-row="${CSS.escape(id)}"]`);
  const focusRow = (id) => { const b = rowEl(id)?.querySelector('.mbx-row-btn'); if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest' }); } };
  const neighbour = (id) => { const i = orderedIds.indexOf(id); return orderedIds[i + 1] || orderedIds[i - 1] || null; };

  const markRead = (id) => setInboxEmails(prev => prev.map(m => (m.id === id && m.read === false ? { ...m, read: true } : m)));
  const updateEmail = (id, patch) => {
    setInboxEmails(prev => prev.map(m => (m.id === id ? { ...m, ...patch } : m)));
    setSentEmails(prev => prev.map(m => (m.id === id ? { ...m, ...patch } : m)));
  };

  const open = (id) => {
    if (!id) return;
    setSelId(id);
    if (openId !== id) { setReply(''); setReplyState('idle'); }
    setOpenId(id);
    markRead(id);
  };
  const closeReading = (returnFocus) => {
    setOpenId(null);
    if (returnFocus && selId) setTimeout(() => focusRow(selId), 30);
  };

  // the row leaves to the side, then the rows below close the gap; the selection (and the pane) move on
  const leave = (id, kind, change) => {
    const next = neighbour(id);
    const hadFocus = listRef.current?.contains(document.activeElement) || !!openId || !!snoozePop;
    const done = () => {
      captureFlip();
      change();
      if (selId === id || !selId) setSelId(next);
      if (openId === id) { if (next) open(next); else setOpenId(null); }
      if (hadFocus && next) setTimeout(() => focusRow(next), 30);
    };
    const row = rowEl(id);
    if (!row || reduced()) { done(); return; }
    row.style.pointerEvents = 'none';
    const out = kind === 'snooze' ? 'translateX(-40px) scale(.94)' : 'translateX(80px) scale(.96)';
    row.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: out }], { duration: 260, easing: 'cubic-bezier(.5, 0, .9, .5)', fill: 'forwards' }).onfinish = done;
  };

  const ping = (key) => {
    const el = folderRefs.current[key];
    if (!el || reduced()) return;
    el.classList.remove('is-ping'); void el.offsetWidth; el.classList.add('is-ping');
    later(() => el.classList.remove('is-ping'), 900);
  };

  /* ── archive, star, snooze ── */
  const archive = (id) => {
    const email = emailById(id);
    if (!email || !isInbox(email) || email.archived) return;
    leave(id, 'archive', () => updateEmail(id, { archived: true }));
    say(`Archived: ${email.subject}.`);
  };

  const toggleStar = (id) => {
    const email = emailById(id);
    if (!email) return;
    const on = !email.starred;
    if (!on && folder === 'starred') leave(id, 'archive', () => updateEmail(id, { starred: false }));
    else {
      updateEmail(id, { starred: on });
      if (on) { setStarPop(id); later(() => setStarPop(p => (p === id ? null : p)), 650); }
    }
    say(`${on ? 'Starred' : 'No longer starred'}: ${email.subject}.`);
  };

  const openSnooze = (id, anchor) => {
    const email = emailById(id);
    if (!email || !isInbox(email) || !asideRef.current) return;
    popAnchor.current = anchor || rowEl(id)?.querySelector('.mbx-row-btn');
    const a = popAnchor.current.getBoundingClientRect(), box = asideRef.current.getBoundingClientRect();
    const w = 248, h = 214, fromRow = popAnchor.current.classList.contains('mbx-row-btn');
    let x = a.right - box.left - w + (fromRow ? -24 : 6), y = fromRow ? a.top - box.top + 44 : a.bottom - box.top + 8;
    x = Math.max(10, Math.min(box.width - w - 10, x)); y = Math.max(10, Math.min(box.height - h - 10, y));
    const ox = Math.max(0, Math.min(100, ((a.right - box.left - x - 16) / w) * 100));
    setSelId(id);
    setSnoozePop({ id, x, y, ox, options: snoozeOptions() });
  };
  const closeSnooze = (returnFocus) => {
    setSnoozePop(null);
    if (returnFocus && popAnchor.current?.isConnected) popAnchor.current.focus({ preventScroll: true });
  };
  useEffect(() => { if (snoozePop) popRef.current?.querySelector('.mbx-pop-opt')?.focus({ preventScroll: true }); }, [snoozePop]);

  const snooze = (id, option) => {
    const email = emailById(id);
    if (!email) return;
    const from = rowEl(id)?.querySelector('.mbx-av')?.getBoundingClientRect() || null;
    const label = `${option.label === 'Next week' ? option.hint : `${option.label} ${option.hint}`}`;
    setSnoozePop(null);
    setInFlight(prev => new Set(prev).add(id));
    leave(id, 'snooze', () => updateEmail(id, { snoozedUntil: option.at.toISOString(), snoozeLabel: label }));
    fly(email, from, label, () => {
      setInFlight(prev => { const n = new Set(prev); n.delete(id); return n; });
      ping('snoozed');
    });
    say(`Snoozed until ${label.toLowerCase()}: ${email.subject}.`);
  };

  // the email flies in an arc to "Snoozed"
  const fly = (email, from, label, landed) => {
    const target = folderRefs.current.snoozed?.querySelector('svg')?.getBoundingClientRect();
    if (reduced() || !from || !target) { landed(); return; }
    const el = document.createElement('div');
    el.className = 'mbx-flight';
    el.setAttribute('aria-hidden', 'true');
    const av = document.createElement('span');
    av.className = 'mbx-av';
    av.textContent = initial(email, 'inbox');
    el.append(av, document.createTextNode(label));
    document.body.appendChild(el);
    const x0 = from.left + from.width / 2 - 20, y0 = from.top + from.height / 2 - 20;
    const x1 = target.left + target.width / 2 - 20, y1 = target.top + target.height / 2 - 20;
    const mx = (x0 + x1) / 2 + 40, my = Math.min(y0, y1) - 70;
    const anim = el.animate([
      { transform: `translate(${x0}px, ${y0}px) scale(1)`, opacity: 1, easing: 'cubic-bezier(.3, .6, .4, 1)' },
      { transform: `translate(${mx}px, ${my}px) scale(1.06)`, opacity: 1, offset: 0.42, easing: 'cubic-bezier(.6, 0, .8, .6)' },
      { transform: `translate(${x1}px, ${y1}px) scale(.3)`, opacity: 0.95, offset: 0.94 },
      { transform: `translate(${x1}px, ${y1}px) scale(.2)`, opacity: 0 },
    ], { duration: 900, fill: 'forwards' });
    let finished = false;
    anim.onfinish = anim.oncancel = () => { if (finished) return; finished = true; el.remove(); landed(); };
  };

  /* ── folders ── */
  const changeFolder = (key) => {
    setSnoozePop(null);
    setOpenId(null);
    setSelId(null);
    if (key === folder) return;
    setFolder(key);
    if (listRef.current) listRef.current.scrollTop = 0;
    if (!reduced()) { setArriving(true); later(() => setArriving(false), 1400); }
  };

  /* ── keyboard: J / K, Enter, E, P (1–3), S, Esc ── */
  const moveSel = (step) => {
    if (!orderedIds.length) return;
    const i = orderedIds.indexOf(selId);
    const id = orderedIds[i < 0 ? (step > 0 ? 0 : orderedIds.length - 1) : Math.max(0, Math.min(orderedIds.length - 1, i + step))];
    setSelId(id);
    focusRow(id);
    if (openId) open(id);
  };
  const onKey = useRef(null);
  onKey.current = (e) => {
    const typing = e.target.closest?.('input, textarea, select');
    if (e.key === 'Escape') {
      if (snoozePop) { closeSnooze(true); return; }
      if (isComposing) { setIsComposing(false); return; }
      if (typing && e.target.value) { if (e.target.classList.contains('mbx-reply-field')) setReply(''); e.target.blur(); return; }
      if (openId) { closeReading(true); return; }
      if (!inline) onClose();
      return;
    }
    if (isComposing || snoozePop || typing || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === 'j') moveSel(1);
    else if (k === 'k') moveSel(-1);
    else if (k === 'e' && selId) archive(selId);
    else if (k === 's' && selId) toggleStar(selId);
    else if (k === 'p' && selId) { e.preventDefault(); openSnooze(selId, openId === selId ? asideRef.current?.querySelector('.mbx-reading [data-act="snooze"]') : null); }
    else if (k === 'Enter' && selId && !openId && !e.target.closest?.('button, a')) open(selId);
    else return;
  };
  useEffect(() => {
    if (!isOpen) return undefined;
    const handler = (e) => onKey.current(e);
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [isOpen]);

  const onPopKey = (e) => {
    const opts = Array.from(popRef.current?.querySelectorAll('.mbx-pop-opt') || []);
    const i = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) { e.preventDefault(); opts[(i + 1) % opts.length]?.focus(); }
    else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) { e.preventDefault(); opts[(i - 1 + opts.length) % opts.length]?.focus(); }
    else if (['1', '2', '3'].includes(e.key)) { e.preventDefault(); snooze(snoozePop.id, snoozePop.options[Number(e.key) - 1]); }
  };
  useEffect(() => {
    if (!snoozePop) return undefined;
    const outside = (e) => { if (!popRef.current?.contains(e.target)) setSnoozePop(null); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [snoozePop]);

  // Send Email Handler
  const handleSendEmail = async (e) => {
    e.preventDefault();
    if (!composeTo.trim()) {
      toast.error('Please specify a recipient email address');
      return;
    }
    if (!composeSubject.trim()) {
      toast.error('Please enter an email subject');
      return;
    }
    if (!composeBody.trim()) {
      toast.error('Email message body cannot be empty');
      return;
    }

    setSending(true);
    try {
      const res = await fetch(`${apiBase}/send-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          to: composeTo.trim(),
          subject: composeSubject.trim(),
          message: composeBody.trim()
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to dispatch email');

      toast.success(`Email sent to ${composeTo.trim()}`);

      // Add to sent list locally
      const newSent = {
        id: data.email?.id || `sent_${Date.now()}`,
        to: composeTo.trim(),
        from: `${user?.fullName || 'Infra Ops'} <${user?.email || 'infra-ops@rmt.local'}>`,
        subject: composeSubject.trim(),
        body: composeBody.trim(),
        date: new Date().toISOString(),
        status: 'sent',
        folder: 'sent',
        client_name: composeClientName || ''
      };
      setSentEmails(prev => [newSent, ...prev]);

      // Reset composer
      setComposeTo('');
      setComposeSubject('');
      setComposeBody('');
      setComposeClientName('');
      setIsComposing(false);
      changeFolder('sent');
    } catch (err) {
      toast.error(err.message || 'Error sending email');
    } finally {
      setSending(false);
    }
  };

  // Quick reply from the reading pane: sends through the same SMTP endpoint and lands in Sent
  const sendReply = async (e) => {
    e.preventDefault();
    const text = reply.trim(), email = openEmail;
    if (!text || !email || replyState === 'sending') return;
    const to = replyAddress(email), subject = email.subject?.startsWith('Re:') ? email.subject : `Re: ${email.subject}`;
    setReplyState('sending');
    try {
      const res = await fetch(`${apiBase}/send-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ to, subject, message: text })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to dispatch email');
      setSentEmails(prev => [{
        id: data.email?.id || `sent_${Date.now()}`, to, subject, body: text, snippet: text,
        from: `${user?.fullName || 'Infra Ops'} <${user?.email || 'infra-ops@rmt.local'}>`,
        date: new Date().toISOString(), status: 'sent', folder: 'sent', client_name: email.company || ''
      }, ...prev]);
      setReply('');
      setReplyState('sent');
      later(() => setReplyState(s => (s === 'sent' ? 'idle' : s)), 1600);
      ping('sent');
      say(`Reply sent to ${email.fromName || to}.`);
    } catch (err) {
      setReplyState('idle');
      toast.error(err.message || 'Error sending email');
    }
  };

  // Quick Template Injector
  const applyTemplate = (type) => {
    if (type === 'renewal_reminder') {
      setComposeSubject(`Reminder: Service Renewal Schedule - ${composeClientName || 'Client'}`);
      setComposeBody(
        `Dear Team,\n\nWe are writing to remind you that your service subscription is scheduled for renewal in the coming days.\n\nTo ensure uninterrupted continuity of service, kindly review your requirements and confirm if you would like to proceed with the existing license count.\n\nPlease feel free to reach out if you have any questions or require an updated quotation.\n\nBest regards,\nInfra Operations Team`
      );
    } else if (type === 'sla_notice') {
      setComposeSubject(`Service Provisioning & SLA Confirmation - ${composeClientName || 'Client'}`);
      setComposeBody(
        `Dear Team,\n\nThis is an official confirmation from our Operations Desk regarding your active service infrastructure.\n\nAll provisions are monitored under our 99.9% availability SLA. Should you require any technical assistance or capacity expansion, our engineering team is available 24/7.\n\nBest regards,\nInfrastructure Management Team`
      );
    } else if (type === 'quotation_ready') {
      setComposeSubject(`Quotation Prepared for Your Service Renewal - ${composeClientName || 'Client'}`);
      setComposeBody(
        `Dear Partner,\n\nYour renewal commercial estimate has been prepared and verified by our commercial desk.\n\nPlease let us know if you would like us to issue the formal proforma invoice or if any amendments to your scope are needed.\n\nThank you for choosing us.\n\nSincerely,\nOperations & Billing Desk`
      );
    }
  };

  const handleSelectClientSuggestion = (c) => {
    setComposeTo(c.client_email);
    setComposeClientName(c.client_name);
    setComposeSubject(`Regarding ${c.service || 'Service'} Renewal - ${c.client_name} (${c.unique_id})`);
    setComposeBody(
      `Dear ${c.contact_person || c.client_name},\n\nWe are following up regarding your upcoming renewal for ${c.service || 'services'} (Reference ID: ${c.unique_id}).\n\nPlease let us know if you need any assistance or have any updates regarding the renewal schedule.\n\nBest regards,\nOperations Team`
    );
    setShowClientSuggestions(false);
  };

  if (!isOpen) return null;

  const folderIndex = FOLDERS.findIndex(f => f.key === folder);
  const folderLabel = FOLDERS[folderIndex]?.label || 'Inbox';
  const uniqueClients = React.useMemo(() => {
    const seen = new Map();
    for (const c of clientsDirectory) {
      const key = (c.client_name || c.client_email || '').trim().toLowerCase();
      if (key && !seen.has(key)) seen.set(key, c);
    }
    return Array.from(seen.values());
  }, [clientsDirectory]);
  const counts = { inbox: unreadInboxCount, sent: sentEmails.length, starred: folderLists.starred.length, snoozed: folderLists.snoozed.length };
  const listSummary = folder === 'sent'
    ? `${currentEmails.length} email${currentEmails.length === 1 ? '' : 's'}`
    : currentEmails.length === 0 ? 'All caught up'
    : `${currentEmails.length} email${currentEmails.length === 1 ? '' : 's'}${currentEmails.some(e => e.read === false) ? ` · ${currentEmails.filter(e => e.read === false).length} unread` : ''}`;
  const inboxZero = folder === 'inbox' && !searchQuery.trim() && currentEmails.length === 0 && !loading && inboxEmails.length > 0;
  let rowIndex = 0;

  const drawer = (
      <aside
        ref={asideRef}
        className={`mbx-drawer relative bg-white dark:bg-[#13141c] flex flex-col border border-slate-200/90 dark:border-white/10 ${inline ? 'w-full h-full rounded-[28px] overflow-hidden' : 'mbx-window'}`}
        style={{ '--mbx-spring': SPRING, '--mbx-pane': PANE }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Email Inbox"
      >
        {/* Top Header */}
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-primary)] text-white flex items-center justify-center shadow-sm">
              <Mail className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 tracking-tight">
                <span>{title}</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-[var(--glass-tint-primary)] text-[var(--accent-primary)] dark:text-white border border-[var(--glass-border-tint-primary)]">
                  Real Webmail
                </span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Connected to system SMTP • Outbound client communications
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {apiBase === '/api/mailbox' && (user?.role === 'super_admin' || user?.role === 'dept_admin') && (
              <button
                type="button"
                onClick={() => {
                  if (inline) {
                    document.getElementById('automation-settings')?.scrollIntoView({ behavior: 'smooth' });
                    return;
                  }
                  onClose();
                  navigate('/automation?settings=1');
                }}
                title="Email Automation Settings"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] border border-slate-200/70 dark:border-white/10 cursor-pointer transition-colors"
              >
                <Settings className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Automation Settings</span>
              </button>
            )}
            <button
              type="button"
              onClick={fetchMailbox}
              title="Refresh mailbox"
              className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {!inline && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close mailbox"
                className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            )}
          </div>
        </div>

        {/* Folders · list · reading pane */}
        <div className={`mbx-body flex-1 min-h-0 ${openId ? 'is-reading' : ''}`}>
          {/* Left Folder Rail */}
          <div className="border-r border-slate-200/80 dark:border-white/10 p-3.5 flex flex-col gap-1 min-w-0 bg-slate-50/60 dark:bg-white/[0.02]">
            {/* Big Compose Button */}
            <button
              type="button"
              onClick={() => {
                setOpenId(null);
                setIsComposing(true);
              }}
              className="w-full flex items-center justify-center gap-2 text-xs py-2.5 px-4 font-bold rounded-xl mb-3 bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white shadow-sm transition-all active:scale-[0.98] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Compose</span>
            </button>

            <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider px-2 mb-1">
              Folders
            </span>

            {/* Folder Links, with a thumb that slides to the current one */}
            <nav className="mbx-folders" aria-label="Folders" style={{ '--mbx-i': folderIndex }}>
              <i className="mbx-thumb" aria-hidden="true" />
              {FOLDERS.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  ref={el => { folderRefs.current[key] = el; }}
                  type="button"
                  onClick={() => changeFolder(key)}
                  aria-current={folder === key ? 'page' : undefined}
                  className="mbx-folder"
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`w-4 h-4 ${key === 'starred' ? 'text-amber-500' : ''}`} />
                    <span>{label}</span>
                  </span>
                  {key === 'inbox'
                    ? counts.inbox > 0 && <span className="mbx-badge"><RollingCount value={counts.inbox} /></span>
                    : counts[key] > 0 && <span className="mbx-count"><RollingCount value={counts[key]} /></span>}
                </button>
              ))}
            </nav>

            {/* Client Directory Quick Picker */}
            <div className="mt-4 pt-3.5 border-t border-slate-200/80 dark:border-white/10 flex-1 min-h-0 flex flex-col">
              <div className="flex items-center justify-between px-2 mb-2">
                <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                  Client Directory
                </span>
                {uniqueClients.length > 0 && (
                  <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                    {uniqueClients.length}
                  </span>
                )}
              </div>
              <div className="space-y-0.5 overflow-y-auto custom-scrollbar pr-0.5 flex-1">
                {uniqueClients.slice(0, 12).map((c, idx) => {
                  const initials = (c.client_name || 'CL').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
                  return (
                    <button
                      key={c.client_name || idx}
                      type="button"
                      onClick={() => { handleSelectClientSuggestion(c); setIsComposing(true); }}
                      className="group w-full flex items-center gap-2.5 text-left px-2 py-1.5 rounded-xl text-slate-700 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                      title={`Compose email to ${c.client_name}${c.client_email ? ` (${c.client_email})` : ''}`}
                    >
                      <span className="w-6 h-6 rounded-lg bg-[var(--glass-tint-primary)] text-[var(--accent-primary)] dark:text-white border border-[var(--glass-border-tint-primary)] text-[10px] font-bold flex items-center justify-center shrink-0">
                        {initials}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11.5px] font-semibold truncate">{c.client_name}</span>
                        {c.client_email && (
                          <span className="block text-[10px] text-slate-400 dark:text-slate-500 truncate">{c.client_email}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Email List */}
          <div className="relative flex flex-col min-w-0 min-h-0 bg-white dark:bg-[#13141c]">
            {/* Search & Toolbar Bar */}
            <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-white/10 bg-slate-50/40 dark:bg-white/[0.02] flex items-center gap-3">
              <span className="text-xs font-extrabold text-slate-800 dark:text-white tracking-tight hidden sm:inline shrink-0">
                {folderLabel}
              </span>
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${folder}...`}
                  aria-label={`Search ${folder}`}
                  className="w-full pl-9 pr-8 py-1.5 rounded-xl bg-white dark:bg-white/[0.05] border border-slate-200/90 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/30 focus:border-[var(--accent-primary)]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-white/[0.06] px-2.5 py-1 rounded-full whitespace-nowrap hidden sm:inline">
                {listSummary}
              </span>
            </div>

            {/* List Items */}
            <div ref={listRef} className={`mbx-list flex-1 overflow-y-auto custom-scrollbar ${arriving ? 'is-arriving' : ''}`}>
              {groups.map(([name, list]) => (
                <section key={name}>
                  <h3 className="mbx-group" data-flip={`g:${name}`} style={{ '--k': rowIndex++ }}>{name}</h3>
                  <ul>
                    {list.map((email) => {
                      const isUnread = email.read === false;
                      const inbox = isInbox(email);
                      return (
                        <li
                          key={email.id}
                          data-row={email.id}
                          data-flip={email.id}
                          style={{ '--k': rowIndex++ }}
                          className={`mbx-row ${isUnread ? '' : 'is-read'} ${openId === email.id || selId === email.id ? 'is-active' : ''}`}
                        >
                          <button
                            type="button"
                            className="mbx-row-btn"
                            onClick={() => open(email.id)}
                            onFocus={() => setSelId(email.id)}
                            aria-label={`${isUnread ? 'Unread. ' : ''}${folder === 'sent' ? `To ${email.to}` : email.fromName || email.from}: ${email.subject}. ${rowTime(email)}`}
                          >
                            <i className="mbx-unread" aria-hidden="true" />
                            <span className="mbx-av" aria-hidden="true">{initial(email, folder)}</span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-2">
                                <span className={`text-xs truncate ${isUnread ? 'font-black text-surface-900 dark:text-white' : 'font-semibold text-surface-700 dark:text-surface-300'}`}>
                                  {folder === 'sent' || !inbox ? `To: ${email.to}` : (email.fromName || email.from)}
                                </span>
                                <time className={`mbx-time text-[10px] shrink-0 ${email.snoozeLabel ? 'text-brand-600 dark:text-purple-300 font-bold' : isUnread ? 'text-brand-600 dark:text-purple-300 font-bold' : 'text-surface-400'}`}>
                                  {rowTime(email)}
                                </time>
                              </span>
                              <span className={`block text-xs mt-0.5 truncate ${isUnread ? 'font-bold text-surface-900 dark:text-surface-100' : 'text-surface-800 dark:text-surface-200'}`}>
                                {email.subject}
                              </span>
                              <span className="flex items-center gap-2 mt-0.5 min-w-0">
                                <span className="flex-1 min-w-0 text-[11px] text-surface-500 dark:text-surface-400 truncate">{email.snippet || email.body}</span>
                                {email.starred && <Star className={`mbx-star w-3.5 h-3.5 shrink-0 ${starPop === email.id ? 'is-pop' : ''}`} aria-hidden="true" />}
                                {(email.company || email.client_name) && <span className="mbx-chip">{email.company || email.client_name}</span>}
                              </span>
                            </span>
                          </button>
                          <div className="mbx-quick" role="group" aria-label="Quick actions">
                            {inbox && (
                              <>
                                <button type="button" className="mbx-ib" onClick={() => { setSelId(email.id); archive(email.id); }} aria-label="Archive (E)" title="Archive · E"><Archive /></button>
                                <button type="button" className="mbx-ib" onClick={(e) => openSnooze(email.id, e.currentTarget)} aria-label="Snooze (P)" title="Snooze · P"><Clock /></button>
                              </>
                            )}
                            <button type="button" className="mbx-ib" onClick={() => { setSelId(email.id); toggleStar(email.id); }} aria-pressed={!!email.starred} aria-label="Star (S)" title="Star · S"><Star /></button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>

            {/* Inbox zero: a paper plane lands on a cloud */}
            {inboxZero && (
              <div className="mbx-zero">
                <svg className="mbx-zero-art" viewBox="0 0 320 220" role="img" aria-label="A paper plane landing on a cloud">
                  <defs>
                    <linearGradient id="mbx-g-ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e7d1ea" /><stop offset="1" stopColor="#faf5fb" /></linearGradient>
                    <linearGradient id="mbx-g-cloud" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#f3e8f4" /></linearGradient>
                    <linearGradient id="mbx-g-plane" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#c07cc0" /><stop offset="1" stopColor="#611c69" /></linearGradient>
                  </defs>
                  <ellipse className="mbx-z-ground" cx="160" cy="200" rx="128" ry="14" fill="url(#mbx-g-ground)" />
                  <path className="mbx-z-trail" d="M26 150C58 92 112 70 150 92s34 52 74 34 44-58 66-66" fill="none" stroke="#d4add9" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 9" />
                  <g className="mbx-z-cloud">
                    <path d="M92 182a30 30 0 0 1 6-59 42 42 0 0 1 80-12 34 34 0 0 1 52 28 22 22 0 0 1-4 43z" fill="url(#mbx-g-cloud)" stroke="#e7d1ea" strokeWidth="2" />
                    <g className="mbx-z-check">
                      <circle cx="160" cy="150" r="20" fill="#10b981" />
                      <path d="m151 150.5 6.5 6.5 12-13" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
                    </g>
                  </g>
                  <g className="mbx-z-plane">
                    <path d="M290 60 238 74l18 9z" fill="url(#mbx-g-plane)" />
                    <path d="M290 60 256 83l3 16z" fill="#4b154c" />
                    <path d="M290 60 256 83l22 7z" fill="#a559a5" />
                  </g>
                  <g className="mbx-z-sparks" fill="#c07cc0">
                    <path d="M58 64l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
                    <path d="M252 132l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" />
                    <path d="M110 30l2 4.5 4.5 2-4.5 2-2 4.5-2-4.5-4.5-2 4.5-2z" />
                    <path d="M214 30l2 4.5 4.5 2-4.5 2-2 4.5-2-4.5-4.5-2 4.5-2z" />
                  </g>
                </svg>
                <h3 className="mbx-zero-title">All caught up</h3>
                <p className="mbx-zero-text">No client emails are waiting for you.</p>
                <button
                  type="button"
                  className="mbx-zero-btn btn-primary text-xs py-2 px-4 font-bold rounded-xl cursor-pointer"
                  onClick={() => (counts.snoozed ? changeFolder('snoozed') : setIsComposing(true))}
                >
                  {counts.snoozed ? `View snoozed (${counts.snoozed})` : 'Compose an email'}
                </button>
              </div>
            )}

            {currentEmails.length === 0 && !inboxZero && (
              <div className="mbx-empty">
                <span className="mbx-empty-icon">
                  {folder === 'snoozed' ? <Clock /> : folder === 'starred' ? <Star /> : <Mail />}
                </span>
                <p className="font-bold text-surface-700 dark:text-surface-200">
                  {searchQuery.trim() ? `Nothing in ${folder} matches “${searchQuery.trim()}”` : `No emails in ${folder}`}
                </p>
                <p className="text-[11px] text-surface-500 dark:text-surface-400">
                  {searchQuery.trim() ? 'Try another word.' : EMPTY_TEXT[folder] || 'Click "+ Compose" to send an email to a client.'}
                </p>
              </div>
            )}
          </div>

          {/* Reading Pane: slides in on the right while the drawer widens */}
          <article className="mbx-reading" aria-label="Email" aria-hidden={!openEmail} inert={!openEmail ? '' : undefined}>
            {openEmail && (
              <div key={openEmail.id} className="mbx-reading-in custom-scrollbar">
                <div className="flex items-center gap-1 -mx-1.5" style={{ '--k': 0 }}>
                  <button type="button" className="mbx-ib" onClick={() => closeReading(true)} aria-label="Close the email (Esc)" title="Close · Esc"><ArrowLeft /></button>
                  <span className="flex-1" />
                  {isInbox(openEmail) && (
                    <>
                      <button type="button" className="mbx-ib mbx-ib-key" onClick={() => archive(openEmail.id)} aria-label="Archive (E)"><Archive /><kbd>E</kbd></button>
                      <button type="button" className="mbx-ib mbx-ib-key" data-act="snooze" onClick={(e) => openSnooze(openEmail.id, e.currentTarget)} aria-label="Snooze (P)"><Clock /><kbd>P</kbd></button>
                    </>
                  )}
                  <button type="button" className="mbx-ib mbx-ib-key" onClick={() => toggleStar(openEmail.id)} aria-pressed={!!openEmail.starred} aria-label="Star (S)"><Star /><kbd>S</kbd></button>
                  <button
                    type="button"
                    onClick={() => {
                      setComposeTo(isInbox(openEmail) ? replyAddress(openEmail) : openEmail.to);
                      setComposeSubject(`Re: ${openEmail.subject}`);
                      setComposeBody(`\n\n--- Original Message ---\n${openEmail.body || openEmail.snippet || ''}`);
                      setIsComposing(true);
                    }}
                    className="ml-1 px-3 py-1.5 rounded-xl border border-surface-200 dark:border-surface-700 text-xs font-bold hover:bg-surface-100 dark:hover:bg-surface-800 flex items-center gap-1 cursor-pointer"
                  >
                    <Reply className="w-3.5 h-3.5" /> Reply
                  </button>
                </div>

                <h3 className="mbx-reading-subject" style={{ '--k': 1 }}>{openEmail.subject}</h3>

                <div className="mbx-reading-from" style={{ '--k': 2 }}>
                  <span className="mbx-av mbx-av-lg" aria-hidden="true">{initial(openEmail, isInbox(openEmail) ? 'inbox' : 'sent')}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-surface-900 dark:text-white truncate">{isInbox(openEmail) ? openEmail.fromName || openEmail.from : `To: ${openEmail.to}`}</p>
                    <p className="text-[11px] text-surface-500 dark:text-surface-400 truncate">
                      {isInbox(openEmail) ? replyAddress(openEmail) : 'Sent'} · {new Date(openEmail.date).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                  {(openEmail.company || openEmail.client_name) && <span className="mbx-chip">{openEmail.company || openEmail.client_name}</span>}
                </div>

                <div className="mbx-reading-body" style={{ '--k': 3 }}>
                  {openEmail.body || openEmail.snippet}
                </div>
                {openEmail.attachment && (
                  <div className="mbx-attachment" style={{ '--k': 4 }}><Paperclip className="w-4 h-4" />{openEmail.attachment}</div>
                )}

                {isInbox(openEmail) && (
                  <form className={`mbx-reply ${replyState === 'sent' ? 'is-sent' : ''}`} style={{ '--k': 5 }} onSubmit={sendReply} noValidate>
                    <input
                      className="mbx-reply-field"
                      type="text"
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      placeholder={`Reply to ${openEmail.fromName || 'sender'}…`}
                      aria-label={`Reply to ${openEmail.fromName || 'sender'}`}
                      autoComplete="off"
                      maxLength={500}
                    />
                    <button type="submit" className="mbx-reply-send" aria-label="Send the reply" disabled={!reply.trim() || replyState === 'sending'}>
                      {replyState === 'sending' ? <RefreshCw className="animate-spin" /> : replyState === 'sent' ? <Check /> : <ArrowUp />}
                    </button>
                  </form>
                )}
              </div>
            )}
          </article>
        </div>

        {/* Snooze popover */}
        {snoozePop && (
          <div
            ref={popRef}
            className="mbx-pop"
            role="menu"
            aria-label="Snooze until…"
            style={{ '--x': `${snoozePop.x}px`, '--y': `${snoozePop.y}px`, '--ox': `${snoozePop.ox}%` }}
            onKeyDown={onPopKey}
          >
            <p className="mbx-pop-title">Snooze until…</p>
            {snoozePop.options.map((opt, i) => (
              <button key={opt.key} type="button" role="menuitem" className="mbx-pop-opt" style={{ '--k': i }} onClick={() => snooze(snoozePop.id, opt)}>
                <opt.icon />
                <span>{opt.label}<small>{opt.hint}</small></span>
                <kbd>{i + 1}</kbd>
              </button>
            ))}
          </div>
        )}

        <p className="sr-only" aria-live="polite">{announcement}</p>

        {/* Real Email Composer Window (Modal / Overlay) */}
        {isComposing && (
          <div className="absolute inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white dark:bg-surface-850 rounded-2xl border border-surface-200 dark:border-surface-700 shadow-2xl w-full max-w-xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
              {/* Composer Header */}
              <div className="px-4 py-3.5 bg-brand-600 text-white flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                    <Edit3 className="w-3.5 h-3.5" />
                  </span>
                  <div>
                    <span className="text-[13px] font-bold leading-none block">New Email Message</span>
                    <span className="text-[10px] text-white/70 leading-none block mt-0.5">Sent from Client Mailbox</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsComposing(false)}
                  aria-label="Close composer"
                  className="p-1.5 rounded-lg hover:bg-white/15 text-white/80 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Quick Template Chips */}
              <div className="px-4 py-2.5 bg-surface-50 dark:bg-surface-900/60 border-b border-surface-100 dark:border-surface-750 flex items-center gap-1.5 overflow-x-auto shrink-0">
                <span className="text-[10px] uppercase tracking-wide text-surface-400 font-bold shrink-0 mr-0.5">Templates</span>
                <button
                  type="button"
                  onClick={() => applyTemplate('renewal_reminder')}
                  className="px-2.5 py-1 rounded-full border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 hover:border-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/40 hover:text-brand-600 dark:hover:text-brand-300 text-surface-600 dark:text-surface-300 text-[11px] font-semibold shrink-0 transition-colors cursor-pointer"
                >
                  Renewal Reminder
                </button>
                <button
                  type="button"
                  onClick={() => applyTemplate('sla_notice')}
                  className="px-2.5 py-1 rounded-full border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 hover:border-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/40 hover:text-brand-600 dark:hover:text-brand-300 text-surface-600 dark:text-surface-300 text-[11px] font-semibold shrink-0 transition-colors cursor-pointer"
                >
                  SLA Notice
                </button>
                <button
                  type="button"
                  onClick={() => applyTemplate('quotation_ready')}
                  className="px-2.5 py-1 rounded-full border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 hover:border-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/40 hover:text-brand-600 dark:hover:text-brand-300 text-surface-600 dark:text-surface-300 text-[11px] font-semibold shrink-0 transition-colors cursor-pointer"
                >
                  Quotation Estimate
                </button>
              </div>

              {/* Composer Form */}
              <form onSubmit={handleSendEmail} className="p-4 sm:p-5 space-y-3.5 text-xs flex-1 flex flex-col min-h-0">
                {/* Recipient To with Autocomplete */}
                <div className="relative">
                  <div className="flex items-center gap-2 border-b border-surface-200 dark:border-surface-700 pb-2 focus-within:border-brand-400 transition-colors">
                    <span className="w-14 text-surface-400 dark:text-surface-500 font-semibold shrink-0 text-[11px] uppercase tracking-wide">To</span>
                    <input
                      type="email"
                      required
                      value={composeTo}
                      onChange={(e) => {
                        setComposeTo(e.target.value);
                        setShowClientSuggestions(true);
                      }}
                      onFocus={() => setShowClientSuggestions(true)}
                      placeholder="client@company.com or search client..."
                      className="w-full bg-transparent text-surface-900 dark:text-white focus:outline-none font-mono text-xs"
                    />
                  </div>

                  {showClientSuggestions && clientsDirectory.length > 0 && (
                    <div className="absolute top-8 left-12 right-0 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl shadow-xl z-20 max-h-48 overflow-y-auto p-1 divide-y divide-surface-100 dark:divide-surface-750">
                      {clientsDirectory
                        .filter(c =>
                          !composeTo ||
                          c.client_name?.toLowerCase().includes(composeTo.toLowerCase()) ||
                          c.client_email?.toLowerCase().includes(composeTo.toLowerCase())
                        )
                        .slice(0, 6)
                        .map((c, idx) => (
                          <div
                            key={idx}
                            onClick={() => handleSelectClientSuggestion(c)}
                            className="p-2 hover:bg-brand-50 dark:hover:bg-brand-950/40 cursor-pointer rounded-lg transition-colors"
                          >
                            <p className="font-bold text-surface-900 dark:text-white text-xs">{c.client_name}</p>
                            <p className="text-[10px] text-surface-500 font-mono">{c.client_email} • {c.service}</p>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                {/* Subject */}
                <div className="flex items-center gap-2 border-b border-surface-200 dark:border-surface-700 pb-2 focus-within:border-brand-400 transition-colors">
                  <span className="w-14 text-surface-400 dark:text-surface-500 font-semibold shrink-0 text-[11px] uppercase tracking-wide">Subject</span>
                  <input
                    type="text"
                    required
                    value={composeSubject}
                    onChange={(e) => setComposeSubject(e.target.value)}
                    placeholder="Enter email subject line"
                    className="w-full bg-transparent text-surface-900 dark:text-white focus:outline-none text-xs font-semibold"
                  />
                </div>

                {/* Body */}
                <div className="flex-1 min-h-[160px] flex flex-col">
                  <textarea
                    required
                    rows={8}
                    value={composeBody}
                    onChange={(e) => setComposeBody(e.target.value)}
                    placeholder="Type your message here..."
                    className="w-full h-full p-3 bg-surface-50 dark:bg-surface-900 rounded-xl border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white placeholder-surface-400 dark:placeholder-surface-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-400 text-xs leading-relaxed resize-none font-sans transition-colors"
                  />
                </div>

                {/* Actions Footer */}
                <div className="pt-3 flex items-center justify-between border-t border-surface-200 dark:border-surface-700">
                  <a
                    href={`mailto:${composeTo}?subject=${encodeURIComponent(composeSubject)}&body=${encodeURIComponent(composeBody)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1.5 shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open in Outlook / Gmail</span>
                  </a>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsComposing(false)}
                      className="px-3.5 py-1.5 rounded-xl border border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 font-semibold hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={sending}
                      className="btn-primary flex items-center gap-1.5 px-4 py-1.5 font-bold shadow-md cursor-pointer disabled:opacity-50"
                    >
                      {sending ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>{sending ? 'Sending...' : 'Send Message'}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}
      </aside>
  );

  if (inline) return drawer;

  return createPortal(
    <div
      className="mbx-overlay fixed inset-0 z-[230] flex items-center justify-center bg-black/55 backdrop-blur-md animate-in fade-in"
      onClick={onClose}
    >
      {drawer}
    </div>,
    document.body
  );
}
