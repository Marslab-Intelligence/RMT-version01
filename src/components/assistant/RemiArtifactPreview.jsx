import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, ChevronDown, Download, FileCode2, FileSpreadsheet, FileText,
  Maximize2, Minimize2, X,
} from 'lucide-react';
import { fileSize } from '../../lib/exportCore.js';
import { REMI_EXPORT_FORMATS } from '../../lib/remiExportRequest.js';
import { RemiRichText } from './RemiResponse';

const PAGE_WIDTH = 720;
const PAGE_HEIGHT = 980;
const CONTENT_BUDGET = 740;
const ZOOM_OPTIONS = [
  { id: 'fit', label: 'Fit to width' },
  { id: 0.5, label: '50%' },
  { id: 0.75, label: '75%' },
  { id: 1, label: '100%' },
  { id: 1.25, label: '125%' },
  { id: 1.5, label: '150%' },
];

const moneyFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

const formatIcon = (format) => {
  if (format === 'xlsx' || format === 'csv') return FileSpreadsheet;
  if (format === 'json' || format === 'md') return FileCode2;
  return FileText;
};

const formatCell = (val) => {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'number') return moneyFmt.format(val);
  return String(val);
};

function buildPlainContent(artifact) {
  const { format, source } = artifact;
  if (!source) return '';
  if (format === 'json') {
    return JSON.stringify(
      { title: source.title, date: source.stamp, notes: source.notes, tables: source.tables },
      null,
      2,
    );
  }
  const cell = (v) => String(v ?? '').replaceAll('|', '\\|').replace(/\r?\n/g, ' ');
  const isMd = format === 'md';
  const tablesToAppend = isMd
    ? (source.tables || []).filter((t) => !t.name?.startsWith('Table '))
    : (source.tables || []);
  const tableBlocks = tablesToAppend.flatMap(({ name, columns, rows }) => {
    const render = (row) => (isMd ? `| ${row.map(cell).join(' | ')} |` : row.map((v) => String(v ?? '')).join('\t'));
    return [
      isMd ? `## ${name}` : name,
      render(columns),
      ...(isMd ? [render(columns.map(() => '---'))] : []),
      ...rows.map(render),
      '',
    ];
  });
  const body = isMd ? (source.text || '') : (source.notes || []).join('\n');
  return [body, '', ...tableBlocks].join('\n').trim();
}

function estimateRowHeight(row) {
  const longest = row.reduce((max, c) => Math.max(max, String(c ?? '').length), 0);
  const lines = Math.max(1, Math.ceil(longest / 28));
  return Math.min(96, 14 + lines * 17);
}

function paginateArtifact(artifact) {
  if (!artifact) return [];
  const source = artifact.source || {};
  const tables = Array.isArray(source.tables) ? source.tables : [];
  const notes = Array.isArray(source.notes) ? source.notes : [];

  if (artifact.format === 'json' || artifact.format === 'txt') {
    const rawLines = buildPlainContent(artifact).split('\n');
    const perPage = 34;
    const pages = [];
    for (let i = 0; i < Math.max(1, rawLines.length); i += perPage) {
      pages.push({
        blocks: [
          ...(i === 0 ? [{ kind: 'header', title: source.title || artifact.name, stamp: source.stamp, format: artifact.format }] : []),
          { kind: 'code', lines: rawLines.slice(i, i + perPage) },
        ],
      });
    }
    return pages;
  }

  if (artifact.format === 'md' && source.text) {
    const paragraphs = source.text.split(/\n{2,}/).filter(Boolean);
    const pages = [];
    let current = { blocks: [{ kind: 'header', title: source.title || artifact.name, stamp: source.stamp, format: artifact.format }], used: 115 };
    for (const para of paragraphs) {
      const est = Math.max(36, Math.ceil(para.length / 72) * 22 + 12);
      if (current.used + est > CONTENT_BUDGET && current.blocks.length > 1) {
        pages.push({ blocks: current.blocks });
        current = { blocks: [], used: 0 };
      }
      current.blocks.push({ kind: 'markdown', text: para });
      current.used += est;
    }
    pages.push({ blocks: current.blocks });
    return pages;
  }

  // Paginated document sheets for PDF / Excel / CSV (matches remiPdf layout)
  const pages = [];
  let current = {
    blocks: [{ kind: 'header', title: source.title || 'Remi Report', stamp: source.stamp, format: artifact.format }],
    used: 120,
  };

  const pushPage = () => {
    pages.push({ blocks: current.blocks });
    current = { blocks: [], used: 0 };
  };

  tables.forEach((table, tIdx) => {
    const title = table.name || `Section ${tIdx + 1}`;
    const columns = table.columns || [];
    const rows = table.rows || [];

    if (current.used + 95 > CONTENT_BUDGET && current.blocks.length > 0) {
      pushPage();
    }

    let headingPending = `${tIdx + 1}. ${title}`;
    let rowIdx = 0;

    if (rows.length === 0) {
      current.blocks.push({ kind: 'table', heading: headingPending, columns, rows: [] });
      current.used += 75;
      return;
    }

    while (rowIdx < rows.length) {
      const overhead = (headingPending ? 36 : 0) + 34;
      if (current.used + overhead + 32 > CONTENT_BUDGET && current.blocks.length > 0) {
        pushPage();
      }
      const chunk = [];
      let chunkH = overhead;
      while (rowIdx < rows.length) {
        const rh = estimateRowHeight(rows[rowIdx]);
        if (chunk.length > 0 && current.used + chunkH + rh > CONTENT_BUDGET) break;
        chunk.push(rows[rowIdx]);
        chunkH += rh;
        rowIdx += 1;
      }
      current.blocks.push({
        kind: 'table',
        heading: headingPending,
        continued: !headingPending,
        columns,
        rows: chunk,
      });
      current.used += chunkH + 18;
      headingPending = null;
      if (rowIdx < rows.length) pushPage();
    }
  });

  const entries = source.chart?.entries;
  if (entries?.length && entries.every((e) => e.value >= 0) && entries.some((e) => e.value > 0)) {
    const chartH = 56 + entries.length * 36;
    if (current.used + chartH > CONTENT_BUDGET && current.blocks.length > 0) pushPage();
    current.blocks.push({ kind: 'chart', chart: source.chart });
    current.used += chartH;
  }

  if (notes.length > 0) {
    const sectionTitle = tables.length ? 'Notes & Summary' : 'Report Summary';
    if (current.used + 70 > CONTENT_BUDGET && current.blocks.length > 0) pushPage();
    let noteHeader = sectionTitle;
    let chunk = [];
    let chunkH = 38;
    for (const note of notes) {
      const est = Math.max(24, Math.ceil(note.length / 78) * 20 + 8);
      if (chunk.length > 0 && current.used + chunkH + est > CONTENT_BUDGET) {
        current.blocks.push({ kind: 'notes', heading: noteHeader, notes: chunk });
        pushPage();
        noteHeader = null;
        chunk = [];
        chunkH = 0;
      }
      chunk.push(note);
      chunkH += est;
    }
    if (chunk.length > 0) {
      current.blocks.push({ kind: 'notes', heading: noteHeader, notes: chunk });
      current.used += chunkH;
    }
  }

  pages.push({ blocks: current.blocks });
  return pages;
}

function renderBlock(block, idx) {
  if (block.kind === 'header') {
    return (
      <div className="remi-paper__head" key={`h-${idx}`}>
        <span className="remi-paper__eyebrow">
          REMI {REMI_EXPORT_FORMATS[block.format] ? `${REMI_EXPORT_FORMATS[block.format].toUpperCase()} REPORT` : 'REPORT'}
        </span>
        <h2>{block.title}</h2>
        {block.stamp && <p className="remi-paper__stamp">{block.stamp}</p>}
        <div className="remi-paper__rule" />
      </div>
    );
  }

  if (block.kind === 'table') {
    return (
      <section className="remi-paper__section" key={`t-${idx}`}>
        {block.heading && <h3>{block.heading}</h3>}
        <div className="remi-paper__table-wrap">
          <table>
            <thead>
              <tr>
                {block.columns.map((col, i) => (
                  <th key={i}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, ri) => (
                <tr key={ri}>
                  {block.columns.map((_, ci) => (
                    <td key={ci} className={typeof row[ci] === 'number' ? 'is-num' : ''}>
                      {formatCell(row[ci])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  if (block.kind === 'chart') {
    const { title, currency, entries } = block.chart;
    const maxVal = Math.max(1, ...entries.map((e) => e.value));
    const prefix = currency ? `${currency} ` : '';
    return (
      <section className="remi-paper__section" key={`c-${idx}`}>
        <h3>{title}</h3>
        <div className="remi-paper__chart">
          {entries.map((entry, ei) => (
            <div className="remi-paper__bar-row" key={ei}>
              <span className="remi-paper__bar-label">{entry.label}</span>
              <div className="remi-paper__bar-track">
                <i style={{ width: `${Math.max(2, (entry.value / maxVal) * 100)}%` }} />
              </div>
              <strong className="remi-paper__bar-val">{prefix}{moneyFmt.format(entry.value)}</strong>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (block.kind === 'notes') {
    return (
      <section className="remi-paper__section" key={`n-${idx}`}>
        {block.heading && <h3>{block.heading}</h3>}
        <div className="remi-paper__notes">
          {block.notes.map((line, ni) => (
            <p key={ni}>{line}</p>
          ))}
        </div>
      </section>
    );
  }

  if (block.kind === 'markdown') {
    return (
      <div className="remi-paper__md" key={`m-${idx}`}>
        <RemiRichText text={block.text} tables />
      </div>
    );
  }

  if (block.kind === 'code') {
    return (
      <pre className="remi-paper__code" key={`cd-${idx}`}>
        <code>{block.lines.join('\n')}</code>
      </pre>
    );
  }

  return null;
}

export default function RemiArtifactPreview({
  artifact,
  artifacts = [],
  onSelectArtifact,
  isExpanded = false,
  onToggleExpand,
  onClose,
}) {
  const [zoomMode, setZoomMode] = useState('fit');
  const [stageWidth, setStageWidth] = useState(560);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [docMenuOpen, setDocMenuOpen] = useState(false);
  const [activePage, setActivePage] = useState(1);
  const [downloading, setDownloading] = useState(false);

  const stageRef = useRef(null);
  const zoomWrapRef = useRef(null);
  const docWrapRef = useRef(null);
  const pageRefs = useRef([]);

  const pages = useMemo(() => paginateArtifact(artifact), [artifact]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w) setStageWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setActivePage(1);
    setDocMenuOpen(false);
    setZoomMenuOpen(false);
    if (stageRef.current) stageRef.current.scrollTop = 0;
  }, [artifact]);

  useEffect(() => {
    if (!zoomMenuOpen && !docMenuOpen) return undefined;
    const onDown = (e) => {
      if (zoomMenuOpen && !zoomWrapRef.current?.contains(e.target)) setZoomMenuOpen(false);
      if (docMenuOpen && !docWrapRef.current?.contains(e.target)) setDocMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [zoomMenuOpen, docMenuOpen]);

  if (!artifact) return null;

  const fitScale = Math.max(0.35, Math.min(1, (stageWidth - 48) / PAGE_WIDTH));
  const scale = zoomMode === 'fit' ? fitScale : zoomMode;
  const zoomLabel = `${Math.round(scale * 100)}%`;
  const Icon = formatIcon(artifact.format);
  const docList = artifacts.length > 0 ? artifacts : [artifact];

  const handleStageScroll = () => {
    const el = stageRef.current;
    if (!el || pages.length <= 1) return;
    const mid = el.scrollTop + el.clientHeight * 0.35;
    let best = 1;
    let bestDist = Infinity;
    pageRefs.current.forEach((node, idx) => {
      if (!node) return;
      const dist = Math.abs(node.offsetTop - mid);
      if (dist < bestDist) {
        bestDist = dist;
        best = idx + 1;
      }
    });
    setActivePage(best);
  };

  const scrollToPage = (pageNum) => {
    const node = pageRefs.current[pageNum - 1];
    if (node && stageRef.current) {
      stageRef.current.scrollTo({ top: Math.max(0, node.offsetTop - 16), behavior: 'smooth' });
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const { getRemiArtifactFile } = await import('../../lib/remiExport.js');
      const blob = await getRemiArtifactFile(artifact);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = artifact.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <aside className={`remi-cgpt-preview ${isExpanded ? 'is-expanded' : ''}`} aria-label={`File preview: ${artifact.name}`}>
      <header className="remi-cgpt-preview__bar">
        <div className="remi-cgpt-preview__left" ref={docWrapRef}>
          <button
            type="button"
            className={`remi-cgpt-pill ${docMenuOpen ? 'is-open' : ''}`}
            onClick={() => setDocMenuOpen((o) => !o)}
            title={artifact.name}
            aria-label="Switch previewed file"
            aria-expanded={docMenuOpen}
          >
            <Icon className="w-4 h-4" />
            <span className="remi-cgpt-pill__name">{artifact.name}</span>
            <ChevronDown className="w-3.5 h-3.5 opacity-70" />
          </button>

          {docMenuOpen && (
            <div className="remi-cgpt-menu is-left" role="menu">
              <div className="remi-cgpt-menu__cap">
                Files in thread · {docList.length}
              </div>
              {docList.map((item, i) => {
                const ItemIcon = formatIcon(item.format);
                const selected = item === artifact;
                return (
                  <button
                    key={`${item.name}-${i}`}
                    type="button"
                    role="menuitem"
                    className={`remi-cgpt-menu__item ${selected ? 'is-selected' : ''}`}
                    onClick={() => {
                      onSelectArtifact?.(item);
                      setDocMenuOpen(false);
                    }}
                  >
                    <ItemIcon className="w-4 h-4 shrink-0" />
                    <div className="remi-cgpt-menu__copy">
                      <strong>{item.name}</strong>
                      <small>{REMI_EXPORT_FORMATS[item.format] || item.format.toUpperCase()} · {fileSize(item.size)}</small>
                    </div>
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="remi-cgpt-preview__right">
          <div className="remi-cgpt-zoom" ref={zoomWrapRef}>
            <button
              type="button"
              className={`remi-cgpt-pill ${zoomMenuOpen ? 'is-open' : ''}`}
              onClick={() => setZoomMenuOpen((o) => !o)}
              aria-label="Zoom level"
              aria-expanded={zoomMenuOpen}
            >
              <span>{zoomLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-70" />
            </button>

            {zoomMenuOpen && (
              <div className="remi-cgpt-menu is-right" role="menu">
                {ZOOM_OPTIONS.map((opt) => {
                  const selected = zoomMode === opt.id;
                  return (
                    <button
                      key={String(opt.id)}
                      type="button"
                      role="menuitem"
                      className={`remi-cgpt-menu__item ${selected ? 'is-selected' : ''}`}
                      onClick={() => {
                        setZoomMode(opt.id);
                        setZoomMenuOpen(false);
                      }}
                    >
                      <span>{opt.label}</span>
                      {selected && <Check className="w-3.5 h-3.5 ml-auto" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            className="remi-cgpt-icon-btn"
            disabled={downloading}
            onClick={handleDownload}
            title={`Download ${artifact.name}`}
            aria-label={`Download ${artifact.name}`}
          >
            <Download />
          </button>

          {onToggleExpand && (
            <button
              type="button"
              className="remi-cgpt-icon-btn"
              onClick={onToggleExpand}
              title={isExpanded ? 'Exit wide preview' : 'Expand preview'}
              aria-label={isExpanded ? 'Exit wide preview' : 'Expand preview'}
            >
              {isExpanded ? <Minimize2 /> : <Maximize2 />}
            </button>
          )}

          <button
            type="button"
            className="remi-cgpt-icon-btn"
            onClick={onClose}
            title="Close preview"
            aria-label="Close preview"
          >
            <X />
          </button>
        </div>
      </header>

      <div className="remi-cgpt-preview__stage-wrap">
        {pages.length > 1 && (
          <div className="remi-cgpt-ticks" aria-label="Page navigation">
            {pages.map((_, idx) => {
              const pageNum = idx + 1;
              return (
                <button
                  key={pageNum}
                  type="button"
                  className={`remi-cgpt-tick ${activePage === pageNum ? 'is-active' : ''}`}
                  onClick={() => scrollToPage(pageNum)}
                  title={`Page ${pageNum} of ${pages.length}`}
                  aria-label={`Jump to page ${pageNum}`}
                />
              );
            })}
          </div>
        )}

        <div
          ref={stageRef}
          className="remi-cgpt-stage custom-scrollbar"
          onScroll={handleStageScroll}
        >
          <div className="remi-cgpt-pages">
            {pages.map((page, idx) => (
              <div
                key={idx}
                ref={(el) => { pageRefs.current[idx] = el; }}
                className="remi-paper-slot"
                style={{
                  width: `${Math.round(PAGE_WIDTH * scale)}px`,
                  height: `${Math.round(PAGE_HEIGHT * scale)}px`,
                }}
              >
                <article
                  className="remi-paper"
                  style={{
                    width: `${PAGE_WIDTH}px`,
                    height: `${PAGE_HEIGHT}px`,
                    transform: `scale(${scale})`,
                    transformOrigin: 'top left',
                  }}
                >
                  <div className="remi-paper__body">
                    {page.blocks.map((block, bIdx) => renderBlock(block, bIdx))}
                  </div>
                  <footer className="remi-paper__foot">
                    <span>Remi</span>
                    <span>Page {idx + 1} of {pages.length}</span>
                  </footer>
                </article>
              </div>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
