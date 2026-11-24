import express from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { enqueueAgentJob } from '../agent/jobProcessor.js';
import { runDailySweep } from '../agent/dailySweep.js';
import { runGuardianIntegrityScan } from '../agent/guardian.js';
import { parseNaturalLanguageMutation, executeNaturalLanguageMutation } from '../agent/naturalLanguageEditor.js';
import { computeRiskScore } from '../agent/riskScorer.js';
import { getAgentBudgetStatus } from '../agent/agentClient.js';
import { buildScopeClause, isRecordVisibleToUser } from '../utils/scope.js';
import { sendEmail } from '../services/emailService.js';
import { checkNemotronHealth } from '../services/nemotronService.js';

const router = express.Router();

// AI usage/quota status — lets the chat UI show how much of the daily agent
// allowance has been used and stop offering the AI path once it's gone,
// rather than the user finding out via a confusing failed request.
router.get('/usage', authenticateToken, (req, res) => {
  res.json(getAgentBudgetStatus());
});

// AI model health check — tells the UI whether the LLM is reachable so the
// agent can show "Online" vs. "Model unavailable" instead of spinning forever.
router.get('/health', authenticateToken, async (req, res) => {
  try {
    const modelOk = await checkNemotronHealth();
    res.json({ model: modelOk ? 'online' : 'offline', status: modelOk ? 'healthy' : 'unreachable' });
  } catch (err) {
    console.error('[agent health]', err.message);
    res.json({ model: 'offline', status: 'error', error: err.message });
  }
});

// Enqueue agent job (Chat / Analytics / Report)
router.post('/query', authenticateToken, async (req, res) => {
  try {
    const { prompt, context = {} } = req.body;
    if (!prompt) return res.status(400).json({ error: 'Prompt instruction is required.' });

    const job = await enqueueAgentJob({
      jobType: 'agent_chat_query',
      userId: req.user.id,
      payload: { prompt, context, userRole: req.user.role, userName: req.user.fullName, userEmail: req.user.email }
    });

    res.json({ message: 'Agent query job enqueued.', jobId: job.id });
  } catch (err) {
    console.error('Agent query error:', err);
    res.status(500).json({ error: 'Failed to process agent query.' });
  }
});

// The signed-in user's own recent agent requests (what is running, done or failed)
router.get('/my-requests', authenticateToken, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, status, payload->>'prompt' AS prompt, error, created_at, started_at, completed_at
         FROM agent_jobs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 8`, [req.user.id]);
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Could not load your requests.' }); }
});

// Fetch a background job's status/result — the piece that was missing
// entirely: jobs completed and broadcast their result over SSE, but nothing
// in the app ever listened for that or had a way to poll for it, so a chat
// query would enqueue successfully and then never surface an actual answer.
router.get('/jobs/:id', authenticateToken, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, job_type, status, result, error, created_at, completed_at
       FROM agent_jobs WHERE id = $1 AND (user_id = $2 OR user_id IS NULL)`,
      [req.params.id, req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Job not found.' });
    res.json(rows[0]);
  } catch (err) {
    console.error('Fetch agent job error:', err);
    res.status(500).json({ error: 'Failed to fetch job status.' });
  }
});

// Fetch pending items for Approval Inbox
router.get('/episodes', authenticateToken, async (req, res) => {
  try {
    const { status = 'pending' } = req.query;
    // RBAC v2 row scoping — mirrors renewals.js: super_admin/ceo see
    // everything, dept_admin scoped to their department, a plain 'user' role
    // scoped to their category + own ownership. Without this every
    // authenticated user could see every pending outreach draft for every
    // renewal in the system regardless of department/ownership (the reported
    // cross-tenant IDOR). An episode whose renewal_id is null (renewal since
    // deleted) has no department_id/category_id to match against, so it's
    // only visible to super_admin/ceo — fail closed for everyone else.
    const scope = buildScopeClause(req.user, 2, 'r');
    const { rows } = await db.query(`
      SELECT ae.*, r.unique_id, r.client_name, r.service, r.owner, r.value
      FROM agent_episodes ae
      LEFT JOIN renewals r ON ae.renewal_id = r.id
      WHERE ae.human_verdict = $1 ${scope.clause}
      ORDER BY ae.created_at DESC
    `, [status, ...scope.params]);

    res.json(rows);
  } catch (err) {
    console.error('Fetch agent episodes error:', err);
    res.status(500).json({ error: 'Failed to fetch approval inbox items.' });
  }
});

// Approve or Reject draft episode in Approval Inbox.
// Restricted to dept_admin/super_admin — AgentDrawer.jsx already hides the
// whole AI Agent UI (including the approval inbox this backs) for 'user' and
// 'sales' roles, so this mirrors the app's evident intent rather than
// inventing a new restriction; the CEO read-only barrier in
// middleware/auth.js already blocks 'ceo' from any POST regardless.
router.post('/episodes/:id/verdict', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { verdict, rejectionReason, editDiff } = req.body;

    if (!['approved', 'edited', 'rejected', 'expired'].includes(verdict)) {
      return res.status(400).json({ error: 'Invalid verdict value.' });
    }

    // Look up the episode together with its linked renewal's scoping fields
    // BEFORE allowing the verdict update — without this, any dept_admin
    // could approve/reject an episode belonging to a renewal outside their
    // own department (cross-tenant IDOR). An episode whose renewal was since
    // deleted (renewal_id set NULL) has no department_id/category_id to
    // check, so it's fail-closed to everyone except super_admin/ceo, same as
    // GET /episodes above.
    const { rows: episodeRows } = await db.query(`
      SELECT ae.*, r.department_id, r.category_id, r.owner, r.sales_email,
             r.client_email, r.client_name, r.service, r.unique_id
      FROM agent_episodes ae
      LEFT JOIN renewals r ON ae.renewal_id = r.id
      WHERE ae.id = $1
    `, [id]);

    if (episodeRows.length === 0) return res.status(404).json({ error: 'Episode item not found.' });
    const episodeRow = episodeRows[0];

    if (!isRecordVisibleToUser({
      department_id: episodeRow.department_id,
      category_id: episodeRow.category_id,
      owner: episodeRow.owner,
      sales_email: episodeRow.sales_email,
    }, req.user)) {
      return res.status(403).json({ error: 'You do not have access to this episode.' });
    }

    const { rows } = await db.query(`
      UPDATE agent_episodes
      SET human_verdict = $1, rejection_reason = $2, edit_diff = $3, approver_id = $4
      WHERE id = $5
      RETURNING *
    `, [verdict, rejectionReason || null, JSON.stringify(editDiff || {}), req.user.id, id]);

    if (rows.length === 0) return res.status(404).json({ error: 'Episode item not found.' });
    const updatedEpisode = rows[0];

    // Approving a draft previously had no downstream effect at all — the DB
    // column flipped to 'approved' but the actual outreach email never went
    // out, so "approving" something in the inbox silently did nothing.
    // proposed_action.message is the drafted body text (set in
    // dailySweep.js), and the client's email lives on the joined renewal
    // row, not on the episode itself.
    if (verdict === 'approved') {
      try {
        const proposedAction = updatedEpisode.proposed_action || {};
        const draftMessage = proposedAction.message;
        const recipientEmail = episodeRow.client_email;

        if (draftMessage && recipientEmail) {
          const subjectParts = ['Renewal Reminder'];
          if (episodeRow.unique_id) subjectParts.push(`— ${episodeRow.unique_id}`);
          if (episodeRow.service) subjectParts.push(`(${episodeRow.service})`);
          const subject = subjectParts.join(' ');
          const html = `<p>${String(draftMessage).replace(/\n/g, '<br/>')}</p>`;

          const sendResult = await sendEmail({ to: recipientEmail, subject, html });
          if (!sendResult.success) {
            // agent_episodes has no send_status/send_error column today (see
            // the CREATE TABLE in server/db.js) — logging clearly here rather
            // than inventing a new migration, per instructions. The verdict
            // update itself has already succeeded and must not be rolled
            // back just because the send failed.
            console.error(`Agent episode ${id} approved but outreach email failed to send:`, sendResult.error);
          } else {
            console.log(`✅ Agent episode ${id} approved — outreach email sent to ${recipientEmail}.`);
          }
        } else {
          console.warn(`Agent episode ${id} approved but has no draft message or recipient email — no email sent.`);
        }
      } catch (sendErr) {
        // Never fail the verdict-update response because the send failed —
        // the human decision (approved) already recorded successfully.
        console.error(`Agent episode ${id} approved but sending outreach email threw an error:`, sendErr);
      }
    }

    res.json({ message: `Item successfully marked as ${verdict}.`, episode: updatedEpisode });
  } catch (err) {
    console.error('Update episode verdict error:', err);
    res.status(500).json({ error: 'Failed to update item verdict.' });
  }
});

// Trigger Catch-Up Daily Sweep — admin-only: it queues real outreach drafts
// (and, once approved, sends real emails) against every active renewal, not
// a read-only action any authenticated user should be able to fire.
router.post('/daily-sweep', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const summary = await runDailySweep();
    res.json({ message: 'Daily sweep completed successfully.', summary });
  } catch (err) {
    console.error('Daily sweep trigger error:', err);
    res.status(500).json({ error: 'Failed to execute daily sweep.' });
  }
});

// Fetch Guardian Health Findings — admin-only: an internal data-integrity
// diagnostic, not something a non-admin caller needs or should trigger.
router.get('/guardian-health', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const health = await runGuardianIntegrityScan();
    res.json(health);
  } catch (err) {
    console.error('Guardian health scan error:', err);
    res.status(500).json({ error: 'Failed to perform guardian scan.' });
  }
});

// Parse & preview natural language edit instruction
router.post('/nl-edit/parse', authenticateToken, async (req, res) => {
  try {
    const { utterance } = req.body;
    if (!utterance) return res.status(400).json({ error: 'Utterance is required.' });

    const mutation = await parseNaturalLanguageMutation(utterance, req.user);
    res.json(mutation);
  } catch (err) {
    console.error('NL edit parse error:', err);
    res.status(500).json({ error: 'Failed to parse natural language edit.' });
  }
});

// Confirm & execute natural language edit instruction
router.post('/nl-edit/confirm', authenticateToken, async (req, res) => {
  try {
    const { mutation } = req.body;
    if (!mutation) return res.status(400).json({ error: 'Mutation object is required.' });

    const result = await executeNaturalLanguageMutation(mutation, req.user);
    res.json({ message: 'Mutation executed successfully.', result });
  } catch (err) {
    console.error('NL edit execute error:', err.message);
    if (err.message?.includes('Access denied')) {
      return res.status(403).json({ error: err.message });
    }
    if (err.message?.includes('not found')) {
      return res.status(404).json({ error: err.message });
    }
    if (err.message?.includes('allow-list') || err.message?.includes('Invalid')) {
      return res.status(400).json({ error: err.message });
    }
    res.status(500).json({ error: 'Failed to execute edit.' });
  }
});

export default router;
