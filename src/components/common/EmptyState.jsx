import React from 'react';
import ViewState from './ViewState';

/*
 * EmptyState — the app's "nothing to show" block, now drawn by ViewState so every empty table, list and panel
 * gets the same animated state. Its props are unchanged; `kind` is optional and otherwise inferred from the icon
 * (a search icon means "no results", an alert icon means "error"); any other icon is kept as the empty icon.
 */
const KIND_BY_ICON = { Search: 'no-results', AlertCircle: 'error', AlertTriangle: 'error' };

export default function EmptyState({
  icon: Icon,
  title = 'No data found',
  description = 'There are no records to display at this time.',
  action = null,
  actionText = null,
  onAction = null,
  secondaryText,
  onSecondary,
  className = '',
  compact = false,
  kind,
}) {
  const resolved = kind || KIND_BY_ICON[Icon?.displayName] || 'empty';
  return (
    <ViewState
      kind={resolved}
      icon={resolved === 'empty' ? Icon : undefined}
      title={title}
      description={description}
      action={action}
      actionText={actionText}
      onAction={onAction}
      secondaryText={secondaryText}
      onSecondary={onSecondary}
      compact={compact}
      className={className}
    />
  );
}
