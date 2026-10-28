import React from 'react';
import './themeChanger.css';

export default function ThemeSaveStatus({
  status = 'idle', // 'idle' | 'saving' | 'saved'
  savingText = 'Saving…',
  savedText = 'Saved',
  className = '',
}) {
  const isSaving = status === 'saving';
  const isSaved = status === 'saved';
  const isVisible = isSaving || isSaved;

  return (
    <div
      className={`sn-estado ${isSaving ? 'is-guarda' : ''} ${isSaved ? 'is-listo' : ''} ${className}`}
      aria-live="polite"
      style={{ opacity: isVisible ? 1 : 0, pointerEvents: isVisible ? 'auto' : 'none' }}
    >
      {/* Saving State */}
      <span className="sn-e sn-e-guarda">
        <svg className="sn-gira" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="8" fill="none" strokeWidth="2.4" strokeDasharray="18 36" />
        </svg>
        <span>{savingText}</span>
      </span>

      {/* Saved State with Drawing Stroke */}
      <span className="sn-e sn-e-listo">
        <svg className="sn-tic" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m5.5 12.8 4.2 4.2 8.8-9" pathLength="1" />
        </svg>
        <span>{savedText}</span>
      </span>
    </div>
  );
}
