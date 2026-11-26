import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { Search, X, Phone, Mail, MapPin, User, Building2, Loader2, ChevronLeft, ChevronRight, Copy, ArrowUp, ArrowDown, LayoutList, Layers, Filter, Send, ExternalLink } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import GlassDatePicker from '../../components/GlassDatePicker';
import StatusBadge from '../../components/common/StatusBadge';
import { buildDeptColors, STATUS_BADGE, formatDate, daysUntil } from '../../components/infra/infraColors';
import ViewState from '../../components/common/ViewState';
import { getDaysLeftColor } from '../../utils/formatters';

const STATUS_ORDER = { yet_to_renew: 0, renewed: 1, cancelled: 2 };
const ROW_H = 44;
const HEAD_H = 38;
const STATUS_TABS = [['', 'All'], ['renewed', 'Renewed'], ['yet_to_renew', 'Yet to renew'], ['cancelled', 'Cancelled']];

const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '•';

/** Client details side panel: who they are and how to reach them. */
function ClientDrawer({ renewal, token, color, onClose }) {
  const [client, setClient] = useState(null);
  const [error, setError] = useState('');
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailMessage, setEmailMessage] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/infra/renewals/${renewal.id}/client`, { headers: { Authorization: `Bearer ${token}` } });
        const json = await res.json();
        if (!alive) return;
        if (res.ok) setClient(json); else setError(json.error || 'Could not load client details.');
      } catch { if (alive) setError('Could not reach the server.'); }
    })();
    return () => { alive = false; };
  }, [renewal.id, token]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { if (showEmailModal) setShowEmailModal(false); else onClose(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, showEmailModal]);

  const copy = (text, label) => { navigator.clipboard?.writeText(text); toast.success(`${label} copied`); };

  const handleOpenEmailModal = () => {
    setEmailSubject(`Regarding Service Renewal - ${renewal.client_name} (${renewal.unique_id})`);
    setEmailMessage(
      `Dear ${client?.contactPerson || client?.name || 'Client'},\n\nWe are following up regarding your renewal for ${renewal.service || 'service'} (Reference ID: ${renewal.unique_id}).\n\nPlease let us know if you have any questions or require an updated quotation.\n\nBest regards,\nOperations Team`
    );
    setShowEmailModal(true);
  };

  const handleSendEmail = async (e) => {
    e.preventDefault();
    if (!emailSubject.trim() || !emailMessage.trim()) {
      toast.error('Subject and message cannot be empty');
      return;
    }
    setSendingEmail(true);
    try {
      const res = await fetch(`/api/infra/renewals/${renewal.id}/send-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          recipientEmail: client.email,
          subject: emailSubject,
          message: emailMessage
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send email');
      toast.success(`Email successfully sent to ${client.email}`);
      setShowEmailModal(false);
    } catch (err) {
      toast.error(err.message || 'Error sending email');
    } finally {
      setSendingEmail(false);
    }
  };

  const Row = ({ icon: Icon, label, children, copyText }) => (
    <div className="flex gap-3 py-3 border-b border-surface-200/70 dark:border-surface-700/60 last:border-0 group">
      <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-brand-500/10 text-brand-700 dark:text-brand-300"><Icon className="w-4 h-4" /></span>
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-bold uppercase tracking-wider text-surface-500">{label}</div>
        <div className="text-sm font-semibold text-black dark:text-white break-words">{children || <span className="text-surface-400 font-normal">Not provided</span>}</div>
      </div>
      {copyText && <button onClick={() => copy(copyText, label)} className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg hover:bg-brand-500/10 text-surface-400 self-center transition cursor-pointer" aria-label={`Copy ${label}`}><Copy className="w-3.5 h-3.5" /></button>}
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-[200] flex justify-end bg-black/40 backdrop-blur-sm animate-in fade-in" onMouseDown={onClose}>
      <aside className="w-full max-w-md h-full modal-glass !rounded-none !rounded-l-3xl overflow-y-auto animate-in slide-in-from-right duration-200" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Client details">
        <div className="relative px-6 pt-8 pb-5 border-b border-surface-200/70 dark:border-surface-700/60">
          <button onClick={onClose} className="absolute top-4 right-4 p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-surface-400 cursor-pointer" aria-label="Close"><X className="w-4 h-4" /></button>
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center text-lg font-black text-white shadow-lg bg-gradient-to-br from-brand-500 to-brand-700">{initials(renewal.client_name)}</div>
          <h2 className="text-lg font-black text-black dark:text-white mt-3">{renewal.client_name}</h2>
          <div className="flex items-center gap-2 mt-1.5">
            <span className="font-mono text-xs font-bold text-black dark:text-brand-400">{renewal.unique_id}</span>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-surface-200 dark:border-surface-700 text-surface-700 dark:text-surface-200">
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: color.solid }} /> {renewal.department_name}
            </span>
          </div>

          {/* Email Option: Direct action to send email to the client (no call option) */}
          {client?.email && (
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={handleOpenEmailModal}
                className="btn-primary flex-1 !justify-center flex items-center gap-2 text-xs py-2.5 font-bold shadow-sm transition cursor-pointer"
              >
                <Mail className="w-4 h-4" /> Send Email to Client
              </button>
              <button
                type="button"
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('open-infra-mailbox', {
                    detail: {
                      recipient: client.email,
                      subject: `Regarding ${renewal.service || 'Service'} Renewal - ${renewal.client_name} (${renewal.unique_id})`,
                      message: `Dear ${client.contactPerson || renewal.client_name},\n\nWe are following up regarding your upcoming renewal for ${renewal.service || 'service'} (Reference ID: ${renewal.unique_id}).\n\nPlease let us know if you have any questions or require an updated quotation.\n\nBest regards,\nOperations Team`
                    }
                  }));
                }}
                className="btn-secondary !justify-center flex items-center gap-1.5 text-xs py-2.5 font-bold shadow-sm transition cursor-pointer px-3"
                title="Open in Real Mailbox Drawer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Mailbox</span>
              </button>
            </div>
          )}
        </div>
        <div className="px-6 pb-8 pt-2">
          {error && <div className="p-3 rounded-xl bg-rose-500/10 text-xs text-rose-600">{error}</div>}
          {!client && !error && <div className="py-6 flex items-center gap-2 text-sm text-surface-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>}
          {client && (
            <div>
              <Row icon={Building2} label="Client name">{client.name}</Row>
              <Row icon={User} label="Contact person">{client.contactPerson}</Row>
              <Row icon={Phone} label="Phone number" copyText={client.phone}>{client.phone}</Row>
              <Row icon={Mail} label="Email" copyText={client.email}>{client.email}</Row>
              <Row icon={MapPin} label="Address" copyText={client.address}>{client.address}</Row>
              {client.reference && <Row icon={Building2} label="Reference">{client.reference}</Row>}
            </div>
          )}
        </div>

        {/* Dedicated Email Composer Modal */}
        {showEmailModal && client?.email && (
          <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in" onClick={() => setShowEmailModal(false)}>
            <div
              className="bg-white dark:bg-surface-800 rounded-2xl border border-surface-200 dark:border-surface-700 shadow-2xl max-w-lg w-full p-5 space-y-4 animate-in zoom-in-95"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 border-b border-surface-200 dark:border-surface-700">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400">
                    <Mail className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-surface-900 dark:text-white">Send Email to Client</h3>
                    <p className="text-[11px] text-surface-500 dark:text-surface-400">To: {client.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEmailModal(false)}
                  className="p-1 rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSendEmail} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Recipient</label>
                  <input
                    type="text"
                    disabled
                    value={`${client.contactPerson ? client.contactPerson + ' <' : ''}${client.email}${client.contactPerson ? '>' : ''}`}
                    className="w-full px-3 py-2 rounded-xl bg-surface-100 dark:bg-surface-900/60 border border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-400 font-mono text-xs cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Subject</label>
                  <input
                    type="text"
                    required
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    placeholder="Enter email subject"
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Message Body</label>
                  <textarea
                    rows={6}
                    required
                    value={emailMessage}
                    onChange={(e) => setEmailMessage(e.target.value)}
                    placeholder="Compose your message to the client..."
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 leading-relaxed font-sans"
                  />
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-surface-100 dark:border-surface-700">
                  <a
                    href={`mailto:${client.email}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailMessage)}`}
                    className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open in Desktop Mail App</span>
                  </a>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowEmailModal(false)}
                      className="px-3 py-1.5 rounded-xl border border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-700 font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={sendingEmail}
                      className="btn-primary flex items-center gap-1.5 px-4 py-1.5 font-bold cursor-pointer disabled:opacity-50"
                    >
                      {sendingEmail ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>{sendingEmail ? 'Sending...' : 'Send Email'}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}
      </aside>
    </div>,
    document.body
  );
}

const monthLabel = (v) => { const m = /^(\d{4})-(\d{2})/.exec(String(v || '')); return m ? new Date(+m[1], +m[2] - 1, 1).toLocaleString('en-GB', { month: 'short', year: 'numeric' }) : '—'; };
const COLS = {
  id: (r) => r.unique_id || '—',
  client: (r) => r.client_name || '—',
  date: (r) => monthLabel(r.renewal_date),
  qty: (r) => String(r.quantity ?? '—'),
  service: (r) => r.service || '—',
  vendor: (r) => r.vendor || '—',
  status: (r) => (STATUS_BADGE[r.status] || STATUS_BADGE.yet_to_renew).label,
};

/** Excel-style filter for one column: tick the values to keep. */
function ColumnFilter({ options, selected, onChange, range, onRange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const btn = useRef(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const hasRange = Boolean(range && (range.from || range.to));
  const active = selected.length > 0 || hasRange;
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!e.target.closest?.('[data-colfilter], .colfilter-dp') && !btn.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const toggleOpen = () => {
    if (!open) { const r = btn.current.getBoundingClientRect(); setPos({ top: r.bottom + 6, left: Math.min(r.left, window.innerWidth - 248) }); setQ(''); }
    setOpen((o) => !o);
  };
  const shown = options.filter((o) => o.toLowerCase().includes(q.toLowerCase()));
  const toggle = (o) => onChange(selected.includes(o) ? selected.filter((x) => x !== o) : [...selected, o]);
  return (
    <>
      <button ref={btn} type="button" onClick={toggleOpen} aria-label="Filter column" className={`p-1 rounded-md transition cursor-pointer ${active ? 'bg-brand-600 text-white' : 'text-surface-400 hover:text-brand-600 hover:bg-brand-500/10'}`}>
        <Filter className="w-3 h-3" />
      </button>
      {open && createPortal(
        <div data-colfilter style={{ top: pos.top, left: pos.left }} className="fixed z-[300] w-60 modal-glass !rounded-xl p-2.5 shadow-2xl">
          {onRange && (
            <div className="mb-2 pb-2 border-b border-surface-200 dark:border-surface-700 space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-surface-500">Pick dates</p>
              <div className="grid grid-cols-2 gap-1.5">
                <GlassDatePicker size="sm" placeholder="From" showPresets={false} popoverClassName="colfilter-dp" outputFormat="YYYY-MM-DD" value={range?.from || ''} maxDate={range?.to || null}
                  onChange={(e, val) => onRange({ ...range, from: (val !== undefined ? val : e.target.value) || '' })} className="w-full" />
                <GlassDatePicker size="sm" placeholder="To" showPresets={false} popoverClassName="colfilter-dp" outputFormat="YYYY-MM-DD" value={range?.to || ''} minDate={range?.from || null}
                  onChange={(e, val) => onRange({ ...range, to: (val !== undefined ? val : e.target.value) || '' })} className="w-full" />
              </div>
            </div>
          )}
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="input-field w-full text-xs mb-2" />
          <div className="max-h-56 overflow-y-auto custom-scrollbar space-y-0.5">
            {shown.length === 0 && <p className="text-xs text-surface-500 px-2 py-3">No values</p>}
            {shown.map((o) => (
              <label key={o} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-brand-500/10 cursor-pointer text-xs text-black dark:text-white">
                <input type="checkbox" checked={selected.includes(o)} onChange={() => toggle(o)} className="accent-[#7a2a86]" />
                <span className="truncate">{o}</span>
              </label>
            ))}
          </div>
          <div className="flex justify-between items-center pt-2 mt-2 border-t border-surface-200 dark:border-surface-700 text-xs font-bold">
            <button type="button" onClick={() => { onChange([]); onRange?.({ from: '', to: '' }); }} disabled={!active} className="text-surface-500 hover:text-black dark:hover:text-white disabled:opacity-40 cursor-pointer">Clear</button>
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-1 rounded-lg bg-brand-600 text-white cursor-pointer">Done</button>
          </div>
        </div>, document.body)}
    </>
  );
}

/** Infra Manager renewal list: colour-coded by department, client name opens the client details. */
export default function InfraRenewals() {
  const { token, authFetch } = useAuth();
  const [params, setParams] = useSearchParams();
  const dept = params.get('dept') || 'all';
  const status = params.get('status') || '';
  const view = params.get('view') === 'grouped' ? 'grouped' : 'list';
  const [search, setSearch] = useState(params.get('q') || '');
  const [debounced, setDebounced] = useState(params.get('q') || '');
  const [colFilters, setColFilters] = useState({});
  const [dateRange, setDateRange] = useState({ from: '', to: '' });
  const [bodyH, setBodyH] = useState(480);
  const bodyRef = useRef(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [departments, setDepartments] = useState([]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);

  const colorFor = useMemo(() => buildDeptColors(departments), [departments]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    authFetch('/api/infra/dashboard', { signal }).then(response => response.ok ? response.json() : null).then(data => {
      if (!signal.aborted && data) setDepartments(data.departments || []);
    }).catch(error => {
      if (!signal.aborted) console.error('Could not load department counts:', error);
    });
    return () => controller.abort();
  }, [authFetch]);

  useEffect(() => { const t = setTimeout(() => { setDebounced(search.trim()); }, 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setBodyH(el.clientHeight));
    ro.observe(el); setBodyH(el.clientHeight);
    return () => ro.disconnect();
  });

  const grouped = view === 'grouped' && dept === 'all';

  const infraAbortRef = useRef(null);
  // Everything is fetched once (500 per request) so column filters and fit-to-screen paging work on the full set.
  const load = useCallback(async () => {
    if (infraAbortRef.current) infraAbortRef.current.abort();
    const controller = new AbortController();
    infraAbortRef.current = controller;
    setLoading(true); setError('');
    const base = new URLSearchParams({ limit: '500' });
    if (dept !== 'all') base.set('department', dept);
    if (status) base.set('status', status);
    if (debounced) base.set('search', debounced);
    try {
      let all = []; let pg = 1; let count = 0;
      do {
        base.set('page', String(pg));
        const res = await authFetch(`/api/infra/renewals?${base}`, { signal: controller.signal });
        const json = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok) { setError(json.error || 'Could not load renewals.'); all = []; break; }
        all = all.concat(json.data); count = json.total; pg += 1;
      } while (all.length < count && pg <= 20);
      if (!controller.signal.aborted) setRows(all);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError('Could not reach the server.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [dept, status, debounced, authFetch]);
  useEffect(() => {
    load();
    return () => infraAbortRef.current?.abort();
  }, [load]);

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value && value !== 'all') next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  // Counts for the status tabs follow the chosen department
  const counts = useMemo(() => {
    const src = dept === 'all' ? departments : departments.filter((d) => String(d.id) === dept);
    const sum = (k) => src.reduce((a, d) => a + (d[k] || 0), 0);
    return { '': sum('total'), renewed: sum('renewed'), yet_to_renew: sum('yet_to_renew'), cancelled: sum('cancelled') };
  }, [departments, dept]);

  const filtered = useMemo(() => rows.filter((r) => {
    if (!Object.entries(colFilters).every(([k, vals]) => !vals.length || vals.includes(COLS[k](r)))) return false;
    const d = String(r.renewal_date || '').slice(0, 10);
    if (dateRange.from && d < dateRange.from) return false;
    if (dateRange.to && d > dateRange.to) return false;
    return true;
  }), [rows, colFilters, dateRange]);
  const sorted = useMemo(() => {
    const copy = [...filtered];
    const deptIndex = new Map(departments.map((d, i) => [d.id, i]));
    copy.sort((a, b) => {
      if (grouped) { const g = (deptIndex.get(a.department_id) ?? 99) - (deptIndex.get(b.department_id) ?? 99); if (g) return g; }
      const o = (STATUS_ORDER[a.status] ?? 0) - (STATUS_ORDER[b.status] ?? 0);   // open first, then renewed, cancelled last
      if (o) return o;
      return (sortAsc ? 1 : -1) * String(a.renewal_date || '').localeCompare(String(b.renewal_date || ''));
    });
    return copy;
  }, [filtered, sortAsc, grouped, departments]);
  const options = useMemo(() => Object.fromEntries(Object.keys(COLS).map((k) => {
    const vals = [...new Set(rows.map(COLS[k]))];
    if (k === 'qty') vals.sort((a, b) => Number(a) - Number(b));
    else if (k === 'date') vals.sort((a, b) => new Date(`1 ${a}`) - new Date(`1 ${b}`));
    else vals.sort((a, b) => a.localeCompare(b));
    return [k, vals];
  })), [rows]);

  // The table scrolls inside its own frame; the screen itself never scrolls.
  const pageRows = sorted;
  const total = filtered.length;
  const activeFilters = Object.values(colFilters).filter((v) => v.length).length + (dateRange.from || dateRange.to ? 1 : 0);

  const renderRow = (r) => {
    const c = colorFor(r.department_id);
    const badge = STATUS_BADGE[r.status] || STATUS_BADGE.yet_to_renew;
    const d = daysUntil(r.renewal_date);
    return (
      <tr key={r.id} style={{ height: ROW_H }} className="hover:bg-surface-50 dark:hover:bg-surface-700/30 transition-colors">
        <td className="px-2 py-1.5 font-mono text-[11px] font-bold text-black dark:text-brand-400 whitespace-nowrap" style={{ boxShadow: `inset 3px 0 0 ${c.solid}` }} title={r.department_name}>
          <span className="pl-1.5">{r.unique_id}</span>
        </td>
        <td className="px-2 py-1.5">
          <button onClick={() => setOpen(r)} title="View client details" className="flex items-center gap-1.5 text-left max-w-full group">
            <span className="w-4 h-4 rounded-full flex items-center justify-center text-[8px] font-bold text-white flex-shrink-0 bg-gradient-to-br from-brand-500 to-brand-700">{r.client_name?.charAt(0)?.toUpperCase() || '?'}</span>
            <span className="font-bold text-black dark:text-brand-400 group-hover:text-slate-700 dark:group-hover:text-brand-300 transition-colors truncate text-[11px]">{r.client_name}</span>
          </button>
        </td>
        <td className="px-2 py-1.5 whitespace-nowrap">
          <p className="text-black dark:text-white text-[11px]">{formatDate(r.renewal_date)}</p>
          {/* the same second line as the main renewals table */}
          {Number.isFinite(d) && <p className={`text-[10px] mt-0.5 whitespace-nowrap ${getDaysLeftColor(d)}`}>{d < 0 ? 'Expired' : d === 0 ? 'Due Today' : `${d}d left`}</p>}
        </td>
        <td className="px-2 py-1.5 text-center tabular-nums text-black dark:text-white">{r.quantity ?? '-'}</td>
        <td className="px-2 py-1.5"><p className="text-black dark:text-white font-medium truncate" title={r.service}>{r.service}</p></td>
        <td className="px-2 py-1.5 overflow-hidden" title={r.vendor || '-'}>
          {r.vendor
            ? <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 truncate max-w-full">{r.vendor}</span>
            : <span className="text-surface-400 dark:text-surface-600">-</span>}
        </td>
        <td className="px-2 py-1.5"><StatusBadge status={badge.status} label={badge.label} size="xs" /></td>
      </tr>
    );
  };

  const th = (key, children, className = '') => (
    <th key={key} className={`px-2 py-2 font-semibold border-r border-surface-200/50 dark:border-surface-700/50 last:border-r-0 text-[11px] whitespace-nowrap ${className}`} style={{ height: HEAD_H }}>
      <div className={`flex items-center gap-1 ${className.includes('text-center') ? 'justify-center' : ''}`}>
        {children}
        <ColumnFilter options={options[key]} selected={colFilters[key] || []} onChange={(v) => setColFilters((f) => ({ ...f, [key]: v }))} range={key === 'date' ? dateRange : undefined} onRange={key === 'date' ? setDateRange : undefined} />
      </div>
    </th>
  );

  const renderHead = () => (
    <thead className="sticky top-0 z-20 backdrop-blur-md bg-slate-100/95 dark:bg-slate-950/95 text-slate-700 dark:text-slate-300 font-semibold border-b border-black/10 dark:border-white/10 shadow-sm">
      <tr>
        {th('id', 'RMT-ID')}
        {th('client', 'Client')}
        {th('date', (
          <button onClick={() => setSortAsc((x) => !x)} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap cursor-pointer">
            <span>Renewal Date</span>{sortAsc ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />}
          </button>))}
        {th('qty', 'Quantity', 'text-center')}
        {th('service', 'Service')}
        {th('vendor', 'Vendor')}
        {th('status', 'Status')}
      </tr>
    </thead>
  );

  const deptById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const renderBody = () => {
    const out = []; let last = null;
    pageRows.forEach((r) => {
      if (grouped && r.department_id !== last) {
        const d = deptById.get(r.department_id); const c = colorFor(r.department_id);
        out.push(
          <tr key={`h${r.department_id}-${r.id}`} style={{ height: ROW_H }} className="bg-white/60 dark:bg-white/[0.04]">
            <td colSpan={7} className="px-3 font-black text-sm text-black dark:text-white">
              <span className="inline-flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: c.solid }} />{d?.name || r.department_name}</span>
            </td>
          </tr>
        );
        last = r.department_id;
      }
      out.push(renderRow(r));
    });
    return out;
  };

  return (
    <div className="flex flex-col gap-3 animate-fade-in lg:h-[calc(100vh-3rem)] lg:overflow-hidden">
      <div className="pb-2.5 border-b border-surface-200/80 dark:border-surface-800/80 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-black dark:text-white">Renewals</h1>
          <p className="text-xs text-surface-500 dark:text-surface-400 font-medium mt-0.5">Click a client to see who they are and how to reach them.</p>
        </div>
        <div className="inline-flex p-1 rounded-xl border border-surface-200 dark:border-surface-700 bg-white/60 dark:bg-white/[0.04] text-xs font-bold self-start">
          {[['list', 'List', LayoutList], ['grouped', 'By department', Layers]].map(([key, label, Icon]) => (
            <button key={key} onClick={() => setFilter('view', key === 'list' ? 'all' : key)} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition cursor-pointer ${view === key ? 'bg-brand-600 text-white shadow' : 'text-surface-600 dark:text-surface-300 hover:text-black dark:hover:text-white'}`}>
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col xl:flex-row gap-3 xl:items-center justify-between">
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setFilter('dept', 'all')} className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer ${dept === 'all' ? 'bg-brand-600 text-white border-brand-600 shadow' : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 hover:bg-brand-500/5'}`}>
            All departments
          </button>
          {departments.map((d) => {
            const c = colorFor(d.id);
            const active = dept === String(d.id);
            return (
              <button key={d.id} onClick={() => setFilter('dept', String(d.id))} className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer flex items-center gap-2 ${active ? 'bg-brand-600 text-white border-brand-600 shadow' : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 hover:bg-brand-500/5'}`}>
                <span className="w-2 h-2 rounded-full" style={{ background: c.solid, boxShadow: active ? '0 0 0 2px rgba(255,255,255,0.7)' : 'none' }} />
                {d.name} <span className="opacity-70 tabular-nums">{d.total}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search RMT-ID, client, service, vendor…" className="input-field w-full !pl-9 text-xs" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STATUS_TABS.map(([key, label]) => (
              <button key={key || 'all'} onClick={() => setFilter('status', key)} className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${status === key ? 'bg-brand-600 text-white shadow' : 'border border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 hover:bg-brand-500/5'}`}>
                {label} <span className="opacity-70 tabular-nums">{counts[key] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card overflow-hidden flex flex-col flex-1 min-h-[360px]">
        <div ref={bodyRef} className="flex-1 min-h-0 overflow-auto custom-scrollbar relative">
          {loading ? (
            <ViewState kind="loading" title="Loading renewals…" description="" />
          ) : error ? (
            <ViewState kind="error" title="We couldn’t load the renewals" description={error} />
          ) : sorted.length === 0 ? (
            <div className="px-6 py-12 text-center text-surface-500">No renewals match your filters.</div>
          ) : (
            <table className="w-full text-left text-[11px] sm:text-xs table-fixed">
              <colgroup><col style={{ width: '11%' }} /><col style={{ width: '20%' }} /><col style={{ width: '13%' }} /><col style={{ width: '8%' }} /><col style={{ width: '18%' }} /><col style={{ width: '14%' }} /><col style={{ width: '16%' }} /></colgroup>
              {renderHead()}
              <tbody className="divide-y divide-surface-200 dark:divide-surface-700">{renderBody()}</tbody>
            </table>
          )}
        </div>
        <div className="px-5 py-2.5 border-t border-surface-200 dark:border-surface-700 flex items-center justify-between bg-white dark:bg-surface-800 shrink-0">
          <div className="text-xs text-surface-500 dark:text-surface-400 flex items-center gap-3">
            <span>Showing <span className="font-bold text-surface-900 dark:text-white">{total}</span> of <span className="font-bold text-surface-900 dark:text-white">{rows.length}</span> renewals</span>
            {activeFilters > 0 && <button onClick={() => { setColFilters({}); setDateRange({ from: '', to: '' }); }} className="font-bold text-brand-600 dark:text-brand-400 cursor-pointer">Clear {activeFilters} column filter{activeFilters > 1 ? 's' : ''}</button>}
          </div>
        </div>
      </div>

      {open && <ClientDrawer renewal={open} token={token} color={colorFor(open.department_id)} onClose={() => setOpen(null)} />}
    </div>
  );
}
