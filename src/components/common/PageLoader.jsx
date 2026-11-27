import React from 'react';

/** Consistent loader for route transitions and initial page data fetches. */
export default function PageLoader({
  label = 'Loading…',
  fullScreen = false,
  compact = false,
  className = '',
}) {
  return (
    <div
      className={`page-loader ${fullScreen ? 'page-loader-full' : ''} ${compact ? 'page-loader-compact' : ''} ${className}`.trim()}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <span className="page-loader-ring" aria-hidden="true" />
      {label ? <span className="page-loader-label">{label}</span> : null}
    </div>
  );
}
