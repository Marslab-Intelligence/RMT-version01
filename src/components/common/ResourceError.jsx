import React from 'react';

export default function ResourceError({ error, onRetry }) {
  return (
    <div role="alert" className="flex items-center gap-3 text-xs">
      <p className="text-rose-600 dark:text-rose-400">{error}</p>
      <button type="button" className="btn-secondary px-3 py-1.5" onClick={onRetry}>Retry</button>
    </div>
  );
}
