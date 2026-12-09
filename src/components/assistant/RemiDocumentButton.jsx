import React, { useRef } from 'react';
import { Paperclip } from 'lucide-react';
import { useRemiChat } from '../../context/RemiChatContext';

export default function RemiDocumentButton({ className }) {
  const { busy, documentEnabled, documentImportOpen, startDocumentImport } = useRemiChat();
  const input = useRef(null);
  if (!documentEnabled) return null;

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.csv,.tsv,.txt,.json,.docx,.pdf"
        hidden
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) startDocumentImport(file);
        }}
      />
      <button
        type="button"
        className={className}
        title="Upload a file"
        aria-label="Upload a file"
        disabled={busy || documentImportOpen}
        onClick={() => input.current?.click()}
      >
        <Paperclip aria-hidden="true" />
        <span>Upload file</span>
      </button>
    </>
  );
}
