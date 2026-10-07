// One colour per department, shared by the Infra Manager dashboard and renewals list.
// Assigned by the department's position in the (id-sorted) list the Infra Manager is allowed to see,
// so a department keeps the same colour on every screen.
export const DEPT_PALETTE = [
  { name: 'Aubergine', solid: '#7a2a86', soft: 'rgba(122,42,134,0.10)', border: 'rgba(122,42,134,0.30)' },
  { name: 'Teal',      solid: '#0f766e', soft: 'rgba(15,118,110,0.10)', border: 'rgba(15,118,110,0.30)' },
  { name: 'Blue',      solid: '#2563eb', soft: 'rgba(37,99,235,0.10)',  border: 'rgba(37,99,235,0.30)' },
  { name: 'Amber',     solid: '#b45309', soft: 'rgba(180,83,9,0.10)',   border: 'rgba(180,83,9,0.30)' },
  { name: 'Rose',      solid: '#be185d', soft: 'rgba(190,24,93,0.10)',  border: 'rgba(190,24,93,0.30)' },
  { name: 'Olive',     solid: '#4d7c0f', soft: 'rgba(77,124,15,0.10)',  border: 'rgba(77,124,15,0.30)' },
  { name: 'Slate',     solid: '#475569', soft: 'rgba(71,85,105,0.10)',  border: 'rgba(71,85,105,0.30)' },
  { name: 'Indigo',    solid: '#4338ca', soft: 'rgba(67,56,202,0.10)',  border: 'rgba(67,56,202,0.30)' },
];

export const paletteAt = (index) => DEPT_PALETTE[((index % DEPT_PALETTE.length) + DEPT_PALETTE.length) % DEPT_PALETTE.length];

// departments: [{ id, colorIndex }] from the API. colorIndex is the department's position among ALL the
// organisation's active departments, so every screen shows the same colour for the same department.
export function buildDeptColors(departments = []) {
  const map = new Map(departments.map((d, i) => [d.id, paletteAt(d.colorIndex ?? i)]));
  return (id) => map.get(id) || DEPT_PALETTE[0];
}

// The pill used on every other RMT table (components/common/StatusBadge): label + the status word it colours by.
export const STATUS_BADGE = {
  renewed:      { status: 'renewed',         label: 'Renewed' },
  yet_to_renew: { status: 'pending renewal', label: 'Yet to renew' },
  cancelled:    { status: 'cancelled',       label: 'Cancelled' },
};

export const STATUS_META = {
  renewed:      { label: 'Renewed',      cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40' },
  yet_to_renew: { label: 'Yet to renew', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40' },
  cancelled:    { label: 'Cancelled',    cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40' },
};

// 'YYYY-MM-DD…' -> 'DD/MM/YYYY' without timezone shifts
export function formatDate(value) {
  if (!value) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(value);
}

// Whole days from today until a 'YYYY-MM-DD…' date (negative = past).
export function daysUntil(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  if (!m) return NaN;
  const target = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}

export function relativeDays(d) {
  if (!Number.isFinite(d)) return '';
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d > 1) return `in ${d} days`;
  return `${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'} overdue`;
}
