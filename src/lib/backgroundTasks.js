/*
 * Background tasks: a tiny store the TaskTray (components/TaskTray.jsx) renders, ported from the Obrador prototype.
 *
 *   runTask({
 *     kind: 'export' | 'import',          // picks the row icon
 *     title: 'Export renewals',
 *     meta: 'CSV · 1,240 rows',           // shown while it runs
 *     estimate: 2,                         // seconds; drives the progress bar when run() never reports progress
 *     pausable: true, cancellable: true,  // only offer what the task can really do
 *     run: async ({ progress, signal, checkpoint }) => ({ summary, action: { label, onClick } }),
 *   });
 *
 * run() calls progress(0…1) as it goes (optional), awaits checkpoint() between chunks so Pause can hold it,
 * and stops when signal aborts (Cancel). It resolves with what the finished row shows: a summary line and an
 * optional action (e.g. "Download"). If it throws, the row turns coral with Retry, which calls run() again.
 */

let tasks = [];
let seq = 0;
const listeners = new Set();

const emit = () => { tasks = tasks.slice(); listeners.forEach(l => l()); };
const patch = (task, changes) => { Object.assign(task, changes); emit(); };

export const subscribeTasks = (l) => { listeners.add(l); return () => listeners.delete(l); };
export const getTasks = () => tasks;

function start(task) {
  const controller = new AbortController();
  let resumeGate = null;
  task.controller = controller;
  task.hold = () => { if (!resumeGate) { let release; const p = new Promise(r => { release = r; }); resumeGate = { p, release }; } };
  task.release = () => { if (resumeGate) { resumeGate.release(); resumeGate = null; } };
  const ctx = {
    signal: controller.signal,
    progress: (p) => { if (task.status === 'running' || task.status === 'paused') { task.progress = Math.max(0, Math.min(0.999, p)); task.reported = true; } },
    checkpoint: async () => {
      while (resumeGate) await resumeGate.p;
      if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      await new Promise(r => setTimeout(r, 0));   // let the tray paint between chunks
    },
  };
  Promise.resolve()
    .then(() => task.run(ctx))
    .then(
      (result = {}) => { if (tasks.includes(task) && !controller.signal.aborted) patch(task, { status: 'done', progress: 1, result }); },
      (err) => { if (tasks.includes(task) && !controller.signal.aborted) patch(task, { status: 'error', error: err?.message || 'Something went wrong' }); },
    );
}

export function runTask(def) {
  const task = {
    id: ++seq, kind: def.kind || 'export', title: def.title, meta: def.meta || '', estimate: def.estimate || 2,
    pausable: !!def.pausable, cancellable: def.cancellable !== false, run: def.run,
    status: 'running', progress: 0, reported: false, result: null, error: null, downloaded: false,
  };
  tasks.push(task);
  emit();
  start(task);
  return task.id;
}

const byId = (id) => tasks.find(t => t.id === id);

export function pauseTask(id) {
  const t = byId(id);
  if (!t || !t.pausable) return;
  if (t.status === 'running') { t.hold(); patch(t, { status: 'paused' }); }
  else if (t.status === 'paused') { t.release(); patch(t, { status: 'running' }); }
}

export function cancelTask(id) {
  const t = byId(id);
  if (!t) return;
  t.release?.();
  t.controller?.abort();
  tasks = tasks.filter(x => x !== t);
  emit();
}

export function retryTask(id) {
  const t = byId(id);
  if (!t || t.status !== 'error') return;
  patch(t, { status: 'running', error: null, reported: false });
  start(t);
}

export function markTaskActioned(id) {
  const t = byId(id);
  if (t) patch(t, { downloaded: true });
}

export function clearFinishedTasks() {
  tasks = tasks.filter(t => t.status !== 'done');
  emit();
}
