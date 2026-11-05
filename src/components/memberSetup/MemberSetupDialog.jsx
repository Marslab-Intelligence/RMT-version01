import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Crown, Briefcase, Building2, User, Eye, Check, Plus, Sparkles, Loader2, ArrowRight, AlertCircle } from 'lucide-react';
import WorkspacePreview from './WorkspacePreview';
import { ROLES, NAV, PANELS, needsDepartment, pickManyDepartments } from './roleWorkspaces';
import './memberSetup.css';

/*
 * MemberSetupDialog — add or edit a team member, with a live preview of the workspace they will get.
 *
 * On the left the details, the role (one, a radio group with arrow keys) and the department (one for team users and
 * department admins, several for an Infra Manager). On the right WorkspacePreview rebuilds itself on every choice and a
 * thread joins the card you picked to what it added. Saving runs `onSubmit()`; when it resolves true the preview's ✓
 * flies to "Ready" and then `onDone()` is called (the page closes the dialog and shows credentials).
 *
 *   <MemberSetupDialog mode="add" | "edit" form setForm infraDepts setInfraDepts departments
 *     roleOptions={[{ id, disabled, note }]} roleLocked planName submitting
 *     onSubmit={async () => ok} onDone onClose onNewDepartment />
 */
const ROLE_ICONS = { super_admin: Crown, ceo: Briefcase, dept_admin: Building2, user: User, infra_manager: Eye };

export default function MemberSetupDialog({
  mode = 'add', form, setForm, infraDepts, setInfraDepts, departments = [], roleOptions, roleLocked = false,
  planName = '', submitting = false, onSubmit, onDone, onClose, onNewDepartment,
}) {
  const [source, setSource] = useState(null);          // { el, n }: the card whose choice the preview answers with a thread
  const [ready, setReady] = useState(false);
  const [said, setSaid] = useState('');
  const roleRefs = useRef({}), deptRefs = useRef({}), n = useRef(0), dialogRef = useRef(null), returnFocus = useRef(null);
  const editing = mode === 'edit';
  const role = form.role;
  const active = departments.filter(d => d.is_active !== false);
  const chosenDepts = pickManyDepartments(role)
    ? active.filter(d => infraDepts.includes(d.id))
    : active.filter(d => String(d.id) === String(form.department_id));

  const announce = t => { setSaid(''); setTimeout(() => setSaid(t), 30); };
  const point = el => { n.current += 1; setSource({ el, n: n.current }); };

  useEffect(() => {
    returnFocus.current = document.activeElement;
    const onKey = e => { if (e.key === 'Escape' && !submitting && !ready) onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); returnFocus.current?.focus?.({ preventScroll: true }); };
  }, [onClose, submitting, ready]);

  const pickRole = (id, el) => {
    if (roleLocked || id === role) return;
    setForm(p => ({ ...p, role: id, department_id: needsDepartment(id) ? p.department_id : '' }));
    point(el || roleRefs.current[id]);
    const r = ROLES[id];
    announce(`${r.label}: their sidebar shows ${r.nav.slice(0, 4).map(k => NAV[k]).join(', ')} and more; their dashboard opens on ${r.panels.map(k => PANELS[k].title).join(', ')}.`);
  };
  const onRoleKey = e => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
    e.preventDefault();
    const ids = roleOptions.filter(o => !o.disabled).map(o => o.id);
    const i = (ids.indexOf(role) + d + ids.length) % ids.length;
    roleRefs.current[ids[i]]?.focus();
    pickRole(ids[i]);
  };
  const pickDept = (id, el) => {
    if (pickManyDepartments(role)) {
      const on = !infraDepts.includes(id);
      setInfraDepts(v => (on ? [...v, id] : v.filter(x => x !== id)));
      if (on) point(el);
      announce(`${active.find(d => d.id === id)?.name}: ${on ? 'added to' : 'removed from'} what they can see.`);
    } else {
      setForm(p => ({ ...p, department_id: String(id) }));
      point(el);
      announce(`Department: ${active.find(d => d.id === id)?.name}.`);
    }
  };

  const submit = async e => {
    e.preventDefault();
    if (submitting || ready) return;
    const ok = await onSubmit?.();
    if (ok) { setReady(true); announce(editing ? 'Saved.' : `${form.full_name} added. Their workspace is ready.`); }
  };

  const deptBlock = () => {
    if (!needsDepartment(role) && !pickManyDepartments(role)) {
      return <p className="ms-note"><Building2 />{role === 'ceo' ? 'Sees every department, portfolio and report. No department needed.' : 'Organization-wide. No department needed.'}</p>;
    }
    if (!active.length) {
      return (
        <div className="ms-warn">
          <AlertCircle />
          <div><b>Create a department first.</b> {pickManyDepartments(role) ? 'An Infra Manager sees the departments you tick.' : `A ${ROLES[role].label} belongs to one department.`}</div>
          {onNewDepartment && <button type="button" className="ms-btn ms-btn-sm" onClick={onNewDepartment}><Plus />New department</button>}
        </div>
      );
    }
    const many = pickManyDepartments(role);
    return (
      <>
        <div className="ms-depts" role={many ? 'group' : 'radiogroup'} aria-labelledby="ms-q-dept">
          {active.map(d => {
            const on = many ? infraDepts.includes(d.id) : String(form.department_id) === String(d.id);
            return (
              <button key={d.id} type="button" ref={el => { deptRefs.current[d.id] = el; }} {...(many ? { 'aria-pressed': on } : { role: 'radio', 'aria-checked': on })}
                className={`ms-chip ${on ? 'is-on' : ''}`} onClick={e => pickDept(d.id, e.currentTarget)}>
                <i className="ms-plus" />{d.name}
              </button>
            );
          })}
        </div>
        {many && <p className="ms-fine">Read-only: client, service, vendor, dates, quantity and status, never values, profit or pricing. One Infra Manager per organization.</p>}
      </>
    );
  };

  return createPortal(
    <div className="ms-veil" onPointerDown={e => { if (e.target === e.currentTarget && !submitting && !ready) onClose?.(); }}>
      <section ref={dialogRef} className="ms-dialog" role="dialog" aria-modal="true" aria-labelledby="ms-title">
        <form className="ms-left" onSubmit={submit}>
          <header className="ms-head">
            <div>
              <p className="ms-kicker">{editing ? 'Edit member' : 'New team member'}</p>
              <h3 id="ms-title">{editing ? 'Shape their workspace' : 'Set up their workspace'}</h3>
              <p className="ms-sub">{editing ? 'Change the role or department and watch their workspace change with it.' : `Pick a role and a department: the preview builds what they will see. ${planName ? `Uses 1 seat on your ${planName} plan.` : ''}`}</p>
            </div>
            <button type="button" className="ms-close" onClick={onClose} aria-label="Close" disabled={submitting || ready}><X /></button>
          </header>

          <div className="ms-fields">
            <label className="ms-field"><span>Full name</span>
              <input required value={form.full_name} autoFocus={!editing} onChange={e => setForm(p => ({ ...p, full_name: e.target.value }))} placeholder="e.g. Maya Patel" />
            </label>
            {!editing && (
              <label className="ms-field"><span>Email address</span>
                <input required type="email" value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} placeholder="member@company.com" />
              </label>
            )}
          </div>

          <div className="ms-block">
            <p className="ms-q" id="ms-q-role">Role</p>
            <div className="ms-roles" role="radiogroup" aria-labelledby="ms-q-role" onKeyDown={onRoleKey}>
              {roleOptions.map(o => {
                const r = ROLES[o.id], Icon = ROLE_ICONS[o.id], on = role === o.id;
                return (
                  <button key={o.id} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} disabled={o.disabled || (roleLocked && !on)}
                    ref={el => { roleRefs.current[o.id] = el; }} className="ms-role" onClick={e => pickRole(o.id, e.currentTarget)} title={o.note || ''}>
                    <span className="ms-ico"><Icon /></span>
                    <span className="ms-role-t"><b>{r.label}</b><small>{o.note || r.short}</small></span>
                    <i className="ms-tick"><Check /></i>
                  </button>
                );
              })}
            </div>
            {roleLocked && <p className="ms-fine">The Super Admin role is permanent: one organization owner.</p>}
          </div>

          <div className="ms-block">
            <div className="ms-q-row">
              <p className="ms-q" id="ms-q-dept">{pickManyDepartments(role) ? 'Departments they can see' : 'Department'}</p>
              {onNewDepartment && active.length > 0 && (needsDepartment(role) || pickManyDepartments(role)) && <button type="button" className="ms-link" onClick={onNewDepartment}><Plus />New department</button>}
            </div>
            {deptBlock()}
          </div>

          {!editing && (
            <div className="ms-block">
              <label className="ms-field"><span className="ms-q-row"><span>Temporary password <em>optional</em></span>
                <button type="button" className="ms-link" onClick={() => setForm(p => ({ ...p, temp_password: `Temp@${Math.random().toString(36).substring(2, 8).toUpperCase()}!` }))}><Sparkles />Generate</button></span>
                <input value={form.temp_password || ''} onChange={e => setForm(p => ({ ...p, temp_password: e.target.value }))} placeholder="Leave empty to generate one" className="ms-mono" />
              </label>
              <p className="ms-fine">They choose a permanent password at first sign-in.</p>
            </div>
          )}

          <footer className="ms-foot">
            <button type="submit" className="ms-go" disabled={submitting || ready}>
              {submitting ? <Loader2 className="ms-spin" /> : null}
              <span>{submitting ? (editing ? 'Saving…' : 'Adding…') : ready ? (editing ? 'Saved' : 'Added') : (editing ? 'Save changes' : 'Add member')}</span>
              {!submitting && !ready && <ArrowRight />}
            </button>
            <button type="button" className="ms-cancel" onClick={onClose} disabled={submitting || ready}>Cancel</button>
          </footer>
        </form>

        <div className="ms-right">
          <WorkspacePreview role={role} departments={chosenDepts} memberName={form.full_name} source={source} ready={ready} onReadyDone={onDone} />
        </div>
        <p className="ms-sr" role="status" aria-live="polite">{said}</p>
      </section>
    </div>,
    document.body,
  );
}
