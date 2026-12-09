import React, { useId } from 'react';
import { ArrowRight, CalendarDays, CircleAlert, Layers3, Receipt } from 'lucide-react';
import { DAILY_DRILLDOWNS, remiVisualSchema } from '../../../server/services/nlq/visuals.js';
import { readMarkdownTable } from '../../lib/remiMarkdownTable';
import RemiExportActions from './RemiExportActions';
import './RemiResponse.css';

const number = new Intl.NumberFormat('en-IN');
const primaryMetrics = [
  ['open', 'Open renewals', Layers3],
  ['risk', 'At-risk renewals', CircleAlert],
  ['unpaid', 'Unpaid invoices', Receipt],
  ['today', 'Due today', CalendarDays],
];
const operationalMetrics = [
  ['upcoming', 'Due in the next 30 days'],
  ['lapsed', 'Lapsed or expired'],
  ['anomalies', 'Open anomalies'],
  ['approvals', 'Pending approvals'],
];

export function readRemiVisual(value) {
  const result = remiVisualSchema.safeParse(value);
  return result.success ? result.data : null;
}

function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*(?!\s)[^*]+(?<!\s)\*)/g).map((part, index) => {
    if ((part.startsWith('**') && part.endsWith('**') && part.length > 4) || (part.startsWith('__') && part.endsWith('__') && part.length > 4)) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={index}>{part.slice(1, -1)}</em>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={index}>{part.slice(1, -1)}</code>;
    return part;
  });
}


export function RemiRichText({ text, tables = true }) {
  if (typeof text !== 'string' || !text) return null;
  const lines = text.split(/\r?\n/);
  const blocks = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) continue;

    if (trimmed.startsWith('```')) {
      const start = i;
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      blocks.push(<pre className="remi-md-code" key={start}><code>{codeLines.join('\n')}</code></pre>);
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push(<h4 className="remi-md-heading" key={i}>{inline(headingMatch[2])}</h4>);
      continue;
    }

    const table = tables ? readMarkdownTable(lines, i) : null;
    if (table) {
      const start = i;
      const { columns: header, rows } = table;
      i = table.end;
      blocks.push(
        <div className="remi-markdown-table" key={start} tabIndex={0} role="region" aria-label="Response table">
          <table>
            <thead><tr>{header.map((cell, index) => <th key={index} scope="col">{inline(cell)}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, col) => <td key={col}>{inline(cell)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
      continue;
    }

    if (/^(?:[-•]|\*(?!\*))\s+/.test(trimmed)) {
      const start = i;
      const items = [];
      while (i < lines.length && /^(?:[-•]|\*(?!\*))\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^(?:[-•]|\*(?!\*))\s+/, ''));
        i += 1;
      }
      i -= 1;
      blocks.push(
        <ul className="remi-md-list" key={start}>
          {items.map((item, idx) => <li key={idx}>{inline(item)}</li>)}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const start = i;
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      i -= 1;
      blocks.push(
        <ol className="remi-md-olist" key={start}>
          {items.map((item, idx) => <li key={idx}>{inline(item)}</li>)}
        </ol>
      );
      continue;
    }

    blocks.push(<p className="remi-md-p" key={i}>{inline(line)}</p>);
  }
  return <div className="remi-md-flow">{blocks}</div>;
}

function RiskMix({ open, risk }) {
  const total = open.amount.value;
  const atRisk = risk.amount.value;
  if (total <= 0 || atRisk < 0 || atRisk > total || risk.count > open.count) return null;
  const fraction = atRisk / total;
  const share = new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 }).format(fraction);
  return (
    <div className="remi-dash__risk">
      <div className="remi-dash__ring" style={{ '--remi-risk-share': `${fraction * 100}%` }} aria-hidden="true"><strong>{share}</strong></div>
      <div><h4>Renewal value at risk</h4><p><strong>{share}</strong> of open renewal value is at high or critical risk.</p></div>
    </div>
  );
}

function DailyDashboard({ visual, onAsk, busy }) {
  const heading = useId();
  const { date, summary, metrics } = visual;
  const scale = Math.max(1, ...operationalMetrics.map(([key]) => metrics[key]));
  return (
    <section className="remi-dash" aria-labelledby={heading}>
      <header className="remi-dash__hero">
        <div className="remi-dash__heading"><CalendarDays aria-hidden="true" /><div><h3 id={heading}>Daily renewal dashboard</h3><p>{date}</p></div></div>
        <p className="remi-dash__summary">{summary}</p>
      </header>
      <div className="remi-dash__kpis">
        {primaryMetrics.map(([key, label, Icon]) => {
          const metric = metrics[key];
          if (!metric) return null;
          const isToday = key === 'today';
          return (
            <button type="button" className="remi-dash__kpi" data-tone={key} key={key} disabled={busy || !onAsk}
              onClick={() => onAsk(DAILY_DRILLDOWNS[key])}>
              <span className="remi-dash__kpi-top"><Icon aria-hidden="true" /><ArrowRight aria-hidden="true" /></span>
              <span className="remi-dash__label">{label}</span>
              <strong className="remi-dash__value">{isToday ? number.format(metric.count) : metric.amount.label}</strong>
              <span className="remi-dash__detail">{isToday ? metric.amount.label : `${number.format(metric.count)} ${metric.count === 1 ? 'record' : 'records'}`}</span>
            </button>
          );
        })}
      </div>
      <RiskMix open={metrics.open} risk={metrics.risk} />
      <section className="remi-dash__operations" aria-label="Operational overview">
        <h4>Operational overview</h4>
        {operationalMetrics.map(([key, label]) => (
          <button type="button" className="remi-dash__operation" disabled={busy || !onAsk} key={key}
            onClick={() => onAsk(DAILY_DRILLDOWNS[key])}>
            <span>{label}</span><strong>{number.format(metrics[key])}</strong><ArrowRight aria-hidden="true" />
            <span className="remi-dash__track" aria-hidden="true"><i style={{ width: `${metrics[key] / scale * 100}%` }} /></span>
          </button>
        ))}
      </section>
    </section>
  );
}

const visualRegistry = {
  daily_dashboard: DailyDashboard,
  metric: ({ visual }) => <div className="remi-dash__single"><span>{visual.label}</span><strong>{visual.amount.label}</strong><small>{number.format(visual.count)} {visual.count === 1 ? 'renewal' : 'renewals'}</small></div>,
};

export default function RemiResponse({
  text, visual, table, artifact, messageId, onAsk, busy, mine = false, onPreviewArtifact, activeArtifact,
}) {
  const validated = mine ? null : readRemiVisual(visual);
  const Visual = validated && visualRegistry[validated.kind];
  const lines = typeof text === 'string' && text.includes('|') ? text.split(/\r?\n/) : [];
  const canExport = !!(validated || table?.rows?.length || lines.some((_, i) => readMarkdownTable(lines, i)));
  return <>
    {validated?.kind !== 'daily_dashboard' && <RemiRichText text={text} tables={!mine} />}
    {Visual && <Visual visual={validated} onAsk={onAsk} busy={busy} />}
    {!mine && (
      <RemiExportActions
        artifact={artifact}
        messageId={messageId}
        canExport={canExport}
        busy={busy}
        onPreviewArtifact={onPreviewArtifact}
        isPreviewing={!!(artifact && activeArtifact && activeArtifact === artifact)}
      />
    )}
  </>;
}
