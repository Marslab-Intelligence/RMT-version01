import React, { useCallback, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useRemiChat } from '../../context/RemiChatContext';
import useResource from '../../lib/useResource';

const buttonClass = 'px-3 py-2 rounded-lg glass-tile text-sm font-semibold disabled:opacity-50';

export function RemiTasksPanel() {
  const { authFetch, user } = useAuth();
  const { profile } = useRemiChat();
  const [working, setWorking] = useState(null);
  const [updateError, setUpdateError] = useState('');
  const load = useCallback(async (signal) => {
    const res = await authFetch('/api/assistant/tasks', { signal });
    if (!res.ok) throw new Error('Could not load your tasks.');
    return res.json();
  }, [authFetch]);
  const { data, loading, error, reload } = useResource(load);
  const dateLabel = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: profile.timeZone || undefined,
  });

  const changeStatus = async (task) => {
    const status = task.status === 'active' ? 'paused' : 'active';
    setWorking(task.id);
    setUpdateError('');
    try {
      const res = await authFetch(`/api/assistant/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Could not update the task.');
      }
      await reload();
    } catch (error) {
      setUpdateError(error.message || 'Could not update the task.');
      await reload();
    } finally {
      setWorking(null);
    }
  };

  return (
    <section className="card min-h-0 flex-1 overflow-auto p-4 sm:p-6" aria-labelledby="remi-tasks-title" aria-busy={loading}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 id="remi-tasks-title" className="text-lg font-bold">Monitoring tasks</h3>
          <p className="text-sm text-[var(--text-muted)]">Use Chat to ask {profile.displayName} to monitor renewals or unpaid invoices.</p>
        </div>
        <button type="button" className={buttonClass} disabled={loading || !!working} onClick={reload}>Refresh</button>
      </div>
      {loading && !data && <p className="mt-4 text-sm" role="status">Loading tasks…</p>}
      {error && <p className="mt-4 text-sm text-rose-600 dark:text-rose-300" role="alert">{error}</p>}
      {updateError && <p className="mt-4 text-sm text-rose-600 dark:text-rose-300" role="alert">{updateError}</p>}
      {data?.tasks?.length === 0 && <p className="mt-5 text-sm text-[var(--text-muted)]">You have no monitoring tasks yet.</p>}
      {data?.tasks?.length > 0 && (
        <ul className="mt-4 grid gap-2.5">
          {data.tasks.map(task => (
            <li key={task.id} className="glass-tile flex flex-wrap items-start justify-between gap-3 rounded-xl p-3">
              <div className="min-w-0">
                <h4 className="break-words text-sm font-semibold">{task.title}</h4>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                  <span className="capitalize">{task.status}</span>
                  <span>{task.last_heartbeat_at ? `Last checked ${dateLabel.format(new Date(task.last_heartbeat_at))}` : 'Awaiting first check'}</span>
                  {task.status === 'active' && task.next_wake_at && <span>Next check {dateLabel.format(new Date(task.next_wake_at))}</span>}
                </div>
                {task.blocked_reason && <p className="mt-1 break-words text-xs text-[var(--text-secondary)]">{task.blocked_reason}</p>}
              </div>
              {user.role !== 'ceo' && ['active', 'paused'].includes(task.status) && (
                <button type="button" className={buttonClass} disabled={loading || !!working} onClick={() => changeStatus(task)}>
                  {working === task.id ? 'Updating…' : task.status === 'active' ? 'Pause' : 'Resume'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function RemiSettingsPanel() {
  const { profile, profileResource, saveProfile } = useRemiChat();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const save = async (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setSaving(true);
    setNotice('');
    setError('');
    try {
      await saveProfile({ displayName: fields.get('displayName'), timeZone: fields.get('timeZone') });
      setNotice('Settings saved.');
    } catch (error) {
      setError(error.message || 'Could not save your settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card min-h-0 flex-1 overflow-auto p-4 sm:p-6" aria-labelledby="remi-settings-title">
      <h3 id="remi-settings-title" className="text-lg font-bold">Assistant settings</h3>
      {profileResource.loading && <p className="mt-4 text-sm" role="status">Loading settings…</p>}
      {profileResource.error && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-sm text-rose-600 dark:text-rose-300" role="alert">{profileResource.error}</p>
          <button type="button" className={buttonClass} onClick={profileResource.reload}>Try again</button>
        </div>
      )}
      {!profileResource.loading && !profileResource.error && (
        <form key={JSON.stringify(profile)} className="mt-4 grid max-w-sm gap-4" onSubmit={save}>
          <label className="grid gap-1.5 text-sm font-semibold">
            Assistant name
            <input name="displayName" maxLength={40} defaultValue={profile.displayName} className="glass-tile rounded-lg px-3 py-2 font-normal" disabled={saving} />
          </label>
          <label className="grid gap-1.5 text-sm font-semibold">
            Display time zone
            <input name="timeZone" maxLength={64} defaultValue={profile.timeZone || ''} placeholder="Browser time zone" className="glass-tile rounded-lg px-3 py-2 font-normal" disabled={saving} aria-describedby="remi-zone-hint" />
            <span id="remi-zone-hint" className="text-xs font-normal text-[var(--text-muted)]">Enter a time zone such as Asia/Kolkata, or leave it blank to use your browser’s.</span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={buttonClass} disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</button>
            {notice && <span className="text-sm" role="status">{notice}</span>}
            {error && <span className="text-sm text-rose-600 dark:text-rose-300" role="alert">{error}</span>}
          </div>
        </form>
      )}
    </section>
  );
}
