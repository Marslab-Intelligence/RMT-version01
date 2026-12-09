import React, { useState } from 'react';
import { Download, Eye, FileText } from 'lucide-react';
import { useRemiChat } from '../../context/RemiChatContext';
import { fileSize } from '../../lib/exportCore.js';
import { REMI_EXPORT_FORMATS } from '../../lib/remiExportRequest.js';

function ArtifactCard({ artifact, onPreviewArtifact, isPreviewing = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const openFile = async (preview) => {
    if (preview && onPreviewArtifact) {
      setError('');
      onPreviewArtifact(artifact);
      return;
    }
    // Open the preview window while the click still has user activation.
    const tab = preview ? window.open('', '_blank') : null;
    if (preview && !tab) {
      setError('Allow pop-ups to preview the PDF, or use Download.');
      return;
    }
    if (tab) tab.opener = null;
    setBusy(true);
    setError('');
    try {
      const { getRemiArtifactFile } = await import('../../lib/remiExport.js');
      const blob = await getRemiArtifactFile(artifact);
      const url = URL.createObjectURL(blob);
      if (tab) {
        tab.location.replace(url);
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = artifact.name;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), preview ? 60_000 : 5_000);
    } catch {
      tab?.close();
      setError('Could not open the file. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const canPreview = !!onPreviewArtifact || artifact.format === 'pdf';

  return (
    <section className={`remi-file ${isPreviewing ? 'is-previewing' : ''}`} aria-label="Downloadable file">
      <FileText className="remi-file__icon" aria-hidden="true" />
      <div className="remi-file__info">
        <strong>{artifact.name}</strong>
        <small>{REMI_EXPORT_FORMATS[artifact.format]} · {fileSize(artifact.size)}{artifact.format === 'csv' && artifact.source.tables.length > 0 ? ' · Primary table' : ''}</small>
      </div>
      <div className="remi-file__actions">
        {canPreview && (
          <button
            type="button"
            className={isPreviewing ? 'is-active' : ''}
            disabled={busy}
            onClick={() => openFile(true)}
          >
            <Eye aria-hidden="true" /> {isPreviewing ? 'Previewing' : 'Preview'}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => openFile(false)}><Download aria-hidden="true" /> Download</button>
      </div>
      {error && <small className="remi-file__error" role="status">{error}</small>}
    </section>
  );
}

export default function RemiExportActions({ artifact, messageId, canExport, busy, onPreviewArtifact, isPreviewing = false }) {
  const chat = useRemiChat();
  if (artifact) return <ArtifactCard artifact={artifact} onPreviewArtifact={onPreviewArtifact} isPreviewing={isPreviewing} />;
  if (!canExport || !messageId || !chat) return null;

  return (
    <details className="remi-export">
      <summary><Download aria-hidden="true" /> Export</summary>
      <div className="remi-export__formats">
        {Object.entries(REMI_EXPORT_FORMATS).map(([format, label]) => (
          <button type="button" key={format} disabled={busy}
            onClick={event => {
              if (chat.exportMessage(messageId, format)) event.currentTarget.closest('details').open = false;
            }}>{label}</button>
        ))}
      </div>
    </details>
  );
}
