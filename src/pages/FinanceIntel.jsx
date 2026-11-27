import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, BarChart, Legend } from 'recharts';
import { Download, AlertTriangle, TrendingUp } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import PageHeader from '../components/common/PageHeader';
import GlassDatePicker from '../components/GlassDatePicker';

const inr = (n) => (n === null || n === undefined ? '—' : `₹${Number(n).toLocaleString('en-IN')}`);
const short = (n) => { const a = Math.abs(n); return a >= 1e7 ? `${(n / 1e7).toFixed(1)}Cr` : a >= 1e5 ? `${(n / 1e5).toFixed(1)}L` : a >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(n); };
const tipProps = (dark) => ({
  contentStyle: {
    borderRadius: 12,
    fontSize: 12,
    padding: '8px 12px',
    border: `1px solid ${dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)'}`,
    background: dark ? 'rgba(24,20,30,0.92)' : 'rgba(255,255,255,0.96)',
    backdropFilter: 'blur(12px)',
    boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
    color: dark ? '#f4f4f5' : '#1d1230'
  },
  labelStyle: { color: dark ? '#f4f4f5' : '#1d1230', fontWeight: 700, marginBottom: 2 },
  itemStyle: { color: dark ? '#e4e4e7' : '#1d1230' },
  cursor: { fill: dark ? 'rgba(255,255,255,0.06)' : 'rgba(122,42,134,0.06)' }
});
const SEV = { high: 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300', medium: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300', low: 'bg-sky-100 text-sky-700' };

function useFApi() {
  const { token, getValidToken } = useAuth();
  return useCallback(async (path) => {
    const t = (await getValidToken?.()) || token;
    const r = await fetch(`/api/finance-intel${path}`, { headers: { Authorization: `Bearer ${t}` } });
    const d = await r.json().catch(() => null);
    if (!r.ok) throw new Error(d?.error || 'Request failed');
    return d;
  }, [token, getValidToken]);
}

const Tile = ({ label, value, sub, tone }) => (
  <div className="stat-card p-4 rounded-xl">
    <div className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">{label}</div>
    <div className={`text-xl font-black mt-1 ${tone || 'text-[var(--text-primary)]'}`}>{value}</div>
    {sub && <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{sub}</div>}
  </div>
);

export default function FinanceIntel() {
  const api = useFApi();
  const nav = useNavigate();
  const { token, getValidToken } = useAuth();
  const { isDarkMode: dark } = useTheme();
  const [tab, setTab] = useState('margins');
  const [range, setRange] = useState({ from: '', to: '' });
  const [sum, setSum] = useState(null);
  const [data, setData] = useState({});
  const [by, setBy] = useState('service');
  const qs = `${range.from ? `from=${range.from}` : ''}${range.to ? `${range.from ? '&' : ''}to=${range.to}` : ''}`;
  const q = (p, extra = '') => `${p}?${[qs, extra].filter(Boolean).join('&')}`;

  useEffect(() => { api(q('/summary')).then(setSum).catch(e => toast.error(e.message)); }, [api, qs]);
  useEffect(() => {
    const path = { margins: q('/margins', `by=${by}`), trend: q('/trend'), risk: q('/at-risk'), disc: q('/discrepancies'), recv: null }[tab];
    if (path) api(path).then(d => setData(s => ({ ...s, [tab]: d }))).catch(e => toast.error(e.message));
  }, [api, tab, by, qs]);

  const exportCsv = async () => {
    const t = (await getValidToken?.()) || token;
    const r = await fetch(`/api/finance-intel/export.csv?${qs}`, { headers: { Authorization: `Bearer ${t}` } });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob());
    a.download = 'financial-intelligence.csv';
    a.click();
  };

  const tp = tipProps(dark);
  const axis = dark ? '#a1a1aa' : '#64748b';
  const tabs = [['margins', 'Margins'], ['trend', 'Margin trend'], ['risk', 'Margins at risk'], ['recv', 'Receivables'], ['disc', 'Discrepancies']];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Financial Intelligence"
        subtitle="Profitability, payment health and mismatches between contracts, invoices and payments"
        actions={
          <button onClick={exportCsv} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5 rounded-lg shadow-xs">
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        }
      />

      <div className="glass p-3 rounded-2xl flex flex-wrap gap-2 items-center text-xs">
        <span className="text-[var(--text-muted)] font-semibold">Renewal dates from</span>
        <GlassDatePicker size="sm" outputFormat="YYYY-MM-DD" placeholder="DD/MM/YYYY" value={range.from} maxDate={range.to ? new Date(range.to) : null} onChange={(e, val) => setRange({ ...range, from: val !== undefined ? val : e.target.value })} />
        <span className="text-[var(--text-muted)] font-semibold">to</span>
        <GlassDatePicker size="sm" outputFormat="YYYY-MM-DD" placeholder="DD/MM/YYYY" value={range.to} minDate={range.from ? new Date(range.from) : null} onChange={(e, val) => setRange({ ...range, to: val !== undefined ? val : e.target.value })} />
        {(range.from || range.to) && (
          <button onClick={() => setRange({ from: '', to: '' })} className="text-[11px] font-bold text-rose-500 hover:text-rose-600 dark:hover:text-rose-400 ml-1">
            Clear
          </button>
        )}
      </div>

      {sum && (
        <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          <Tile label="Revenue (with cost known)" value={inr(sum.revenue)} sub={`${sum.marginUnknown} without cost data`} />
          <Tile label="Profit" value={inr(sum.profit)} tone={sum.profit < 0 ? 'text-rose-600' : 'text-emerald-600 dark:text-emerald-400'} />
          <Tile label="Margin" value={sum.marginPct === null ? '—' : `${sum.marginPct}%`} sub={`baseline ${sum.baselinePct}%`} tone={sum.marginPct !== null && sum.marginPct < sum.baselinePct ? 'text-amber-600' : ''} />
          <Tile label="Invoiced" value={inr(sum.invoiced)} sub={sum.collectionRate === null ? '' : `${sum.collectionRate}% collected`} />
          <Tile label="Outstanding" value={inr(sum.outstanding)} tone="text-amber-600 dark:text-amber-400" />
          <Tile label="Overdue (30+ days)" value={inr(sum.overdue)} tone={sum.overdue > 0 ? 'text-rose-600' : ''} />
          <Tile label="Days to collect (DSO)" value={sum.dso === null ? '—' : `${sum.dso} d`} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-surface-200/60 dark:border-surface-800/60 w-fit">
        {tabs.map(([k, l]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              tab === k
                ? 'bg-[var(--app-bg)] text-[var(--brand)] shadow-sm'
                : 'text-[var(--text-muted)] hover:bg-white/70 dark:hover:bg-white/5'
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === 'margins' && data.margins && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5 items-center text-xs">
            <span className="text-[var(--text-muted)] font-semibold mr-1">Group by</span>
            {['service', 'vendor', 'client', 'department'].map(g => (
              <button
                key={g}
                onClick={() => setBy(g)}
                className={`px-3 py-1 rounded-full border capitalize font-semibold transition-colors ${
                  by === g
                    ? 'bg-gradient-to-br from-brand-500 to-fuchsia-500 text-white border-transparent shadow-sm shadow-brand-500/30'
                    : 'border-[var(--glass-border)] text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          {data.margins.rows.length > 0 && (
            <div className="glass p-4 rounded-2xl space-y-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[var(--brand)]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Revenue &amp; Profit by {by}
                </h3>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.margins.rows.slice(0, 12)} margin={{ left: 0, right: 8 }} barCategoryGap="28%">
                    <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'} />
                    <XAxis dataKey="name" tick={{ fill: axis, fontSize: 11 }} interval={0} angle={-20} textAnchor="end" height={50} axisLine={{ stroke: dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }} tickLine={false} />
                    <YAxis tick={{ fill: axis, fontSize: 11 }} tickFormatter={short} axisLine={false} tickLine={false} width={48} />
                    <Tooltip {...tp} formatter={(v) => inr(v)} />
                    <Legend wrapperStyle={{ fontSize: 12, fontWeight: 600, paddingTop: 8 }} iconType="circle" />
                    <Bar dataKey="revenue" name="Revenue" fill="#8b5cf6" radius={[6, 6, 0, 0]} maxBarSize={38} />
                    <Bar dataKey="profit" name="Profit" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={38} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="glass rounded-2xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-black/[0.03] dark:bg-white/5 text-left text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-2.5 capitalize font-bold uppercase tracking-wider text-[10px]">{by}</th>
                  <th className="font-bold uppercase tracking-wider text-[10px]">Renewals</th>
                  <th className="text-right font-bold uppercase tracking-wider text-[10px]">Revenue</th>
                  <th className="text-right font-bold uppercase tracking-wider text-[10px]">Cost</th>
                  <th className="text-right font-bold uppercase tracking-wider text-[10px]">Profit</th>
                  <th className="text-right pr-4 font-bold uppercase tracking-wider text-[10px]">Margin</th>
                </tr>
              </thead>
              <tbody>
                {data.margins.rows.map(r => (
                  <tr key={r.name} className="border-t border-[var(--glass-border)] hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-2.5 font-bold text-[var(--text-primary)]">{r.name}</td>
                    <td className="text-[var(--text-secondary)]">{r.renewals}</td>
                    <td className="text-right tabular-nums text-[var(--text-secondary)]">{inr(r.revenue)}</td>
                    <td className="text-right tabular-nums text-[var(--text-secondary)]">{inr(r.cost)}</td>
                    <td className="text-right tabular-nums text-[var(--text-secondary)]">{inr(r.profit)}</td>
                    <td className={`text-right pr-4 font-bold tabular-nums ${r.status === 'loss' ? 'text-rose-600' : r.status === 'below' ? 'text-amber-600' : 'text-emerald-600'}`}>
                      {r.margin}%
                    </td>
                  </tr>
                ))}
                {data.margins.rows.length === 0 && (
                  <tr><td colSpan="6" className="px-4 py-6 text-center text-[var(--text-muted)]">No renewals with cost data yet. Add purchase and sales cost to see margins.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'trend' && data.trend && (
        <div className="space-y-3">
          {data.trend.drops.length > 0 && (
            <div className="rounded-2xl border border-amber-300/60 bg-amber-50 dark:bg-amber-500/10 p-3.5 text-xs space-y-1">
              <p className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" /> Margin dropped
              </p>
              {data.trend.drops.map(d => (
                <p key={d.month} className="text-amber-800/90 dark:text-amber-200/80">
                  {d.month}: {d.margin}% vs {d.average}% before (down {d.drop} pts)
                </p>
              ))}
            </div>
          )}
          {data.trend.series.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)] py-8 text-center">Not enough cost data for a trend yet.</p>
          ) : (
            <div className="glass p-4 rounded-2xl h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.trend.series}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'} />
                  <XAxis dataKey="month" tick={{ fill: axis, fontSize: 11 }} axisLine={{ stroke: dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }} tickLine={false} />
                  <YAxis yAxisId="l" tick={{ fill: axis, fontSize: 11 }} tickFormatter={short} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="r" orientation="right" tick={{ fill: axis, fontSize: 11 }} unit="%" axisLine={false} tickLine={false} />
                  <Tooltip {...tp} formatter={(v, n) => (n === 'Margin %' ? `${v}%` : inr(v))} />
                  <Legend wrapperStyle={{ fontSize: 12, fontWeight: 600, paddingTop: 8 }} iconType="circle" />
                  <Bar yAxisId="l" dataKey="revenue" name="Revenue" fill="#8b5cf6" radius={[6, 6, 0, 0]} maxBarSize={38} />
                  <Bar yAxisId="l" dataKey="profit" name="Profit" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={38} />
                  <Line yAxisId="r" dataKey="margin" name="Margin %" stroke="#f59e0b" strokeWidth={2.5} dot={{ r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {tab === 'risk' && data.risk && (
        data.risk.rows.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)] py-8 text-center">No open renewals have a margin problem.</p>
        ) : (
          <div className="glass rounded-2xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-black/[0.03] dark:bg-white/5 text-left text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-bold uppercase tracking-wider text-[10px]">Renewal</th>
                  <th className="font-bold uppercase tracking-wider text-[10px]">Margin</th>
                  <th className="font-bold uppercase tracking-wider text-[10px]">Why</th>
                </tr>
              </thead>
              <tbody>
                {data.risk.rows.map(r => (
                  <tr key={r.id} onClick={() => nav(`/renewals/${r.id}`)} className="border-t border-[var(--glass-border)] hover:bg-brand-500/5 cursor-pointer align-top transition-colors">
                    <td className="px-4 py-2.5">
                      <p className="font-bold text-[var(--text-primary)]">{r.client_name}</p>
                      <p className="text-[var(--text-muted)]">{r.service} · {String(r.renewal_date).slice(0, 10)}</p>
                    </td>
                    <td className={`font-bold ${r.margin < 0 ? 'text-rose-600' : 'text-amber-600'}`}>{r.margin}%</td>
                    <td className="text-[var(--text-secondary)] py-2.5 pr-4">{r.reasons.join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {tab === 'recv' && sum && (
        <div className="space-y-3">
          <div className="glass p-4 rounded-2xl h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sum.aging}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'} />
                <XAxis dataKey="bucket" tick={{ fill: axis, fontSize: 11 }} unit=" days" axisLine={{ stroke: dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }} tickLine={false} />
                <YAxis tick={{ fill: axis, fontSize: 11 }} tickFormatter={short} axisLine={false} tickLine={false} />
                <Tooltip {...tp} formatter={(v) => inr(v)} />
                <Bar dataKey="amount" name="Outstanding" fill="#f97316" radius={[6, 6, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {sum.aging.map(a => (
              <Tile key={a.bucket} label={`${a.bucket} days old`} value={inr(a.amount)} sub={`${a.count} invoice${a.count === 1 ? '' : 's'}`} />
            ))}
          </div>
        </div>
      )}

      {tab === 'disc' && data.disc && (
        <div className="space-y-3">
          {data.disc.unmatchedInvoices?.count > 0 && (
            <p className="text-xs rounded-2xl bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 p-3.5">
              {data.disc.unmatchedInvoices.count} invoice(s) from your finance tool ({inr(data.disc.unmatchedInvoices.amount)}) could not be matched to a quotation.
            </p>
          )}
          {data.disc.rows.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)] py-8 text-center">Contracts, invoices and payments agree.</p>
          ) : (
            <div className="glass rounded-2xl overflow-hidden">
              <table className="w-full text-xs">
                <tbody>
                  {data.disc.rows.map((d, i) => (
                    <tr key={i} onClick={() => nav(`/renewals/${d.id}`)} className="border-t border-[var(--glass-border)] first:border-0 hover:bg-brand-500/5 cursor-pointer transition-colors">
                      <td className="px-4 py-2.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${SEV[d.severity]}`}>{d.severity}</span>
                      </td>
                      <td className="font-bold text-[var(--text-primary)]">{d.client_name}</td>
                      <td className="text-[var(--text-muted)]">{d.service}</td>
                      <td className="text-[var(--text-secondary)] pr-4">{d.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
