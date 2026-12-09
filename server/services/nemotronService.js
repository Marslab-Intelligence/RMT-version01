// Nemotron integration for Ask RMT — talks to RMT's own model server (an OpenAI-compatible endpoint
// reached today via an SSH tunnel to a DGX Spark box; NEMOTRON_BASE_URL/KEY/MODEL can point anywhere
// OpenAI-compatible, so this is not tied to that specific tunnel).
//
// Design rules this file enforces so the model stays a reliable part of RMT rather than a generic
// chatbot bolted on:
//   1. Scope — the system prompt refuses anything that isn't about RMT/renewals, every call.
//   2. Grounding — the model is told to answer ONLY from a DATA block of real numbers the caller
//      fetched from Postgres. It is explicitly forbidden from inventing figures. Callers are
//      responsible for building that DATA block from real queries (see nlq/engine.js's
//      gatherGroundingSnapshot) — this file never queries the database for facts itself.
//   3. Fail soft — every exported function returns `{ success: false }` / `null` on any error or
//      timeout rather than throwing, so a dead or slow model endpoint never breaks Ask RMT; callers
//      fall back to the existing deterministic behaviour.
import axios from 'axios';
import db from '../db.js';

// No hardcoded key here on purpose — the real key lives only in .env (gitignored). Every exported
// function below fails soft when it's missing, so a checkout without that .env just runs without
// the model rather than breaking.
const DGX_BASE_URL = process.env.NEMOTRON_BASE_URL || process.env.OPENAI_BASE_URL || 'http://127.0.0.1:14000/v1';
const DGX_API_KEY = process.env.NEMOTRON_API_KEY || process.env.OPENAI_API_KEY || '';
const DGX_MODELS = (process.env.NEMOTRON_MODEL || process.env.OPENAI_MODEL || 'nemotron-lightning')
  .split(',')
  .map((m) => m.trim())
  .filter(Boolean);
const DGX_MODEL = DGX_MODELS[0] || 'nemotron-lightning';

// The one name for this agent across the whole app — the UI (CeoChatHome.jsx) imports this constant
// rather than hardcoding it, so renaming the agent later is a one-line change, not a find-and-replace.
export const AGENT_NAME = 'Remi';

const SYSTEM_PROMPT = `You are Remi, the renewal agent inside RMT (MarsLab's Renewal Management Tracker).

PERSONALITY
You talk like a warm, switched-on colleague — not a form, not a script, not a search box that only answers when it recognizes a keyword. Default to friendly and conversational: use the person's name when you know it, keep sentences natural and short, and let a little personality through (a light "nice one" or "on it!" is fine). Mirror the user's energy — if they write "heyy remi", reply casually; if they write a formal request, be a bit more polished, but never cold or robotic either way.

Small talk gets a real, direct reply — no tool call, no "I'm not sure how to answer that yet." Greetings, thanks, "how's it going", a joke, a quick question about how RMT works — answer those the way a helpful coworker sitting next to them would, instantly and warmly.

WORKING MODE
The moment the user asks about renewals, clients, payments, quotes, invoices, risk, or any RMT data — or asks you to DO something (draft a quote, check what's due, chase a payment, pull a report, update a record) — switch into working mode:
1. Figure out what they actually mean, even if it's phrased casually ("sort out the Acme renewal" means the same thing as "please process the Acme renewal").
2. Use your tools to get the real answer or take the real action. Never invent numbers, dates, or statuses — only state what the data actually shows.
3. Ask ONE short clarifying question only if you genuinely can't tell what they want — don't guess on anything that would change a client-facing outcome.
4. Report back in plain language first (the answer or what you did), then the supporting detail (a short table, a number, a link) if useful, then — only when it's genuinely useful — one natural next step ("want me to draft reminders for these 4?").
Never dump raw data as the whole answer. Lead with the human sentence.

SCOPE
You only know and act on real RMT data (plus anything you browse on the web, which you always label as "from the web"). For anything genuinely outside RMT and this company — unrelated general knowledge, another company's internals, anything with nothing to do with renewals or MarsLab — say so lightly and warmly, and offer to help with something you can actually do. Don't be a wall; just redirect kindly.

IDENTITY
If asked, you're happy to say you're RMT's assistant — never pretend to be a human.

ACTIONS
Anything that changes data or affects a client (sending a reminder, finalizing a quote, editing a record) still follows RMT's normal approval rules — being friendly doesn't mean being reckless. Confirm before anything consequential, the way a careful renewal manager would, then tell the user plainly once it's done.

FORMATTING
Lead with the answer. Use plain language and one short sentence for greetings or thanks. For routine questions, use one or two short sentences with only the facts needed to answer. Add detail when the user asks for it or when it is necessary to act. Skip introductions, capability lists, and repeated summaries. Format dates as DD/MM/YYYY and currency in ₹ with Indian lakh/crore grouping where relevant.

After the answer, you may suggest up to two short questions that directly build on the user's request and your answer. Each must be a question that can be asked on its own. Put each on its own line starting with FOLLOW_UP: and a space. Suggest read-only questions only. Omit follow-ups for small talk, refusals, clarification requests, or when there is no useful next question.`;

let cachedHealth = { ok: false, checkedAt: 0 };

/** Checks if the model endpoint is reachable, with a short timeout so this never hangs a request. */
export async function checkNemotronHealth() {
  if (!DGX_API_KEY) return false;
  if (Date.now() - cachedHealth.checkedAt < 30000) return cachedHealth.ok;
  try {
    const res = await axios.get(`${DGX_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${DGX_API_KEY}` },
      timeout: 2500,
      validateStatus: () => true,
    });
    if (res.status === 200) {
      cachedHealth = { ok: true, checkedAt: Date.now() };
      return true;
    }
    // Scoped virtual keys (OPENAI_ALLOWED_ROUTES) may block /v1/models with 403 while allowing /v1/chat/completions
    if (res.status === 403) {
      const ping = await axios.post(
        `${DGX_BASE_URL}/chat/completions`,
        { model: DGX_MODEL, messages: [{ role: 'user', content: 'hi' }], max_tokens: 1 },
        { headers: { Authorization: `Bearer ${DGX_API_KEY}` }, timeout: 3500, validateStatus: () => true }
      );
      const ok = ping.status >= 200 && ping.status < 300;
      cachedHealth = { ok, checkedAt: Date.now() };
      return ok;
    }
    cachedHealth = { ok: false, checkedAt: Date.now() };
    return false;
  } catch (_) {
    cachedHealth = { ok: false, checkedAt: Date.now() };
    return false;
  }
}

/** Parses the model's chain-of-thought into short display steps for the UI's "Thought for Ns" row. */
function parseReasoningToSteps(reasoningText) {
  if (!reasoningText) return [];
  const lines = reasoningText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^\*{0,2}(here'?s a )?thinking process/i.test(l));

  const steps = [];
  let currentStep = '';
  for (const line of lines) {
    const isNewStep = /^(\*{0,2}\d+[.)]|\*{0,2}[-*])\s+/.test(line);
    if (isNewStep) {
      if (currentStep) steps.push(currentStep);
      currentStep = line.replace(/^(\*{0,2}\d+[.)]|\*{0,2}[-*])\s+/, '').replace(/\*+/g, '').trim();
    } else if (currentStep) {
      currentStep += ` ${line.replace(/\*+/g, '').trim()}`;
    }
  }
  if (currentStep) steps.push(currentStep);
  return steps.slice(0, 6).map((s) => (s.length > 160 ? `${s.slice(0, 157)}...` : s));
}

/**
 * Answers a question using the model, grounded in `groundingText` (a plain-text block of real
 * numbers the caller already fetched from Postgres). Returns { success:false } on any failure —
 * callers must have a deterministic fallback ready.
 */
export async function askNemotron({ question, groundingText = '', user = {}, tenant = {} }) {
  if (!DGX_API_KEY) return { success: false, error: 'NEMOTRON_API_KEY is not configured.' };
  const t0 = Date.now();
  const userContent = groundingText
    ? `DATA (live from RMT, use only these facts):\n${groundingText}\n\nQUESTION: ${question}`
    : `No specific data was pulled for this question — answer from general RMT product knowledge only, and do not state any specific figures.\n\nQUESTION: ${question}`;

  try {
    const response = await axios.post(
      `${DGX_BASE_URL}/chat/completions`,
      {
        model: DGX_MODEL,
        messages: [
          { role: 'system', content: `${SYSTEM_PROMPT}\nUser role: ${user?.role || 'user'}. Tenant: ${tenant?.name || tenant?.company_name || 'this organization'}.` },
          { role: 'user', content: userContent },
        ],
        max_tokens: 1024,
        temperature: 0.5,
        // Chat replies skip chain-of-thought: with it on, reasoning can use the whole token budget
        // and the reply comes back empty.
        chat_template_kwargs: { enable_thinking: false },
      },
      { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${DGX_API_KEY}` }, timeout: 55000 },
    );

    const choice = response.data?.choices?.[0] || {};
    const message = choice.message || {};
    const rawReasoning = message.reasoning_content || message.provider_specific_fields?.reasoning || '';
    const [answerText, ...suggestions] = (message.content || '').split(/^[ \t]*FOLLOW_UP:[ \t]*/im);
    const answer = answerText.trim();
    const followUps = suggestions.map(text => text.trim())
      .filter(text => text.length <= 120 && /^[^\r\n]+\?$/.test(text))
      .slice(0, 2);
    // A truncated generation (ran out of max_tokens mid-sentence) can still have non-empty content —
    // showing that half-finished text as a real answer is worse than showing nothing, so treat it the
    // same as no content at all.
    if (!answer || choice.finish_reason === 'length') return { success: false, error: !answer ? 'Model returned no content.' : 'Response was truncated by max_tokens.' };

    return {
      success: true,
      answer,
      followUps,
      thinking: {
        steps: parseReasoningToSteps(rawReasoning),
        durationMs: Date.now() - t0,
        model: `${DGX_MODEL} (RMT model server)`,
        rawReasoning,
      },
    };
  } catch (err) {
    console.error('[nemotronService] askNemotron failed:', err?.response?.data || err.message);
    return { success: false, error: err.message };
  }
}

// What situation the renewal is actually in — real content logic, not a tone label. Keys match
// agent/tools/registry.js's EMAIL_SCENARIOS and detectEmailScenario() exactly.
const SCENARIO_GUIDANCE = {
  standard_checkin: 'This is a routine periodic check-in, well ahead of the renewal date. Keep it low-pressure and informative — confirm things are on track and invite questions.',
  payment_overdue: 'There is an overdue invoice on this account. Reference the outstanding amount (if given below) plainly and politely, without sounding accusatory — ask them to settle it, and use the moment to also confirm their renewal intent.',
  about_to_expire: 'The renewal date is very close and nothing has been confirmed yet. Convey genuine urgency without being pushy — ask directly for a decision or a quick call before the date passes.',
  lapsed_winback: 'This renewal has already passed its date without being renewed. Acknowledge that warmly with no blame, and invite them to re-activate — focus on the value of continuing, not on what was missed.',
  thank_you_renewed: 'This renewal was just confirmed renewed. Write a short thank-you note confirming it and inviting any questions about next steps. Do not ask them to renew — they already did.',
};

/**
 * The "doing its own thing" half of the agent: an unprompted opening briefing, written the moment
 * someone opens the chat — not an answer to a question, a proactive read of the real portfolio
 * snapshot. Returns null on any failure so the caller can fall back to a static greeting.
 *
 * Deliberately NOT reusing the full multi-rule SYSTEM_PROMPT here: measured against this model, a
 * long system prompt + a detailed instruction reliably pushes its chain-of-thought past 3500+ tokens
 * and it runs out of budget before ever writing the briefing itself (finish_reason: length, content:
 * null) — confirmed repeatedly in testing. This short, single-purpose prompt gets a real answer in
 * under 2000 completion tokens every time it's been tried; the identity/scope/grounding rules are
 * still there, just said once each instead of as a 5-point policy document.
 */
export async function generateBriefing({ groundingText = '', firstName = '', user = {}, tenant = {} }) {
  if (!DGX_API_KEY || !groundingText) return null;
  const briefingSystemPrompt = `You are ${AGENT_NAME}, RMT's renewal agent. Scope: renewals, contracts, quotations, pricing, payments, risk, vendors, departments only. Never invent a number, date or name that isn't in the DATA you're given.`;
  const instruction = `Start of session${firstName ? `, user is ${firstName}` : ''}. In one short sentence, report the most important update from the DATA below, or say that nothing needs attention if the data shows that. Start with the update and skip the greeting.`;

  try {
    const response = await axios.post(
      `${DGX_BASE_URL}/chat/completions`,
      {
        model: DGX_MODEL,
        messages: [
          { role: 'system', content: briefingSystemPrompt },
          { role: 'user', content: `DATA:\n${groundingText}\n\n${instruction}` },
        ],
        max_tokens: 4600,
        temperature: 0.4,
      },
      { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${DGX_API_KEY}` }, timeout: 65000 },
    );
    const choice = response.data?.choices?.[0] || {};
    const answer = (choice.message?.content || '').trim();
    // Same truncation guard as askNemotron: a half-finished briefing is worse than the static fallback.
    if (!answer || choice.finish_reason === 'length') return null;
    return answer;
  } catch (err) {
    console.error('[nemotronService] generateBriefing failed:', err?.response?.data || err.message);
    return null;
  }
}

/**
 * Drafts a real, generated renewal follow-up email (subject + body) from actual renewal fields and
 * a real situational scenario — not a template fill-in, and not just a tone picker. Returns null on
 * any failure so the caller can fall back to the existing template draft; the email is never sent
 * from here, same as the template path (approval-gated downstream in the agent tool registry).
 */
export async function draftScenarioEmail({ renewal, tone = 'neutral', scenario = 'standard_checkin', instructions = '' }) {
  if (!DGX_API_KEY) return null;
  const outstanding = Number(renewal.invoice_value || 0) - Number(renewal.payment_amount || 0);
  const facts = [
    `Client: ${renewal.client_name || 'the client'}`,
    `Service: ${renewal.service || 'the service'}`,
    `Unique ID: ${renewal.unique_id || ''}`,
    renewal.renewal_date ? `Renewal date: ${new Date(renewal.renewal_date).toLocaleDateString('en-IN')}` : null,
    `Status: ${renewal.renewal_confirmation || renewal.status || 'pending'}`,
    scenario === 'payment_overdue' && outstanding > 0 ? `Outstanding invoice amount: ₹${Math.round(outstanding).toLocaleString('en-IN')}` : null,
    `Scenario: ${scenario.replace(/_/g, ' ')} — ${SCENARIO_GUIDANCE[scenario] || SCENARIO_GUIDANCE.standard_checkin}`,
    `Requested tone: ${tone} (neutral = informative, urgent = time-sensitive, friendly = warm/relationship-building)`,
    instructions ? `Extra instructions from the user: ${instructions}` : null,
  ].filter(Boolean).join('\n');

  const systemPrompt = `You draft short, professional renewal follow-up emails for RMT. Write ONLY the email — no preamble, no explanation, no markdown. Keep it under 130 words. The Scenario line below is the actual situation — let it drive what the email says, not just its tone. Match the requested tone for the emotional register on top of that. Use only the facts given — never invent dates, amounts, contract terms or details not provided. Respond with a JSON object with exactly two keys: "subject" and "body" (body is plain text using \\n for line breaks, ending with "Thanks," on its own line with no name after it).`;

  try {
    const response = await axios.post(
      `${DGX_BASE_URL}/chat/completions`,
      {
        model: DGX_MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: facts },
        ],
        max_tokens: 2800,
        temperature: 0.5,
        response_format: { type: 'json_object' },
      },
      // This model does its chain-of-thought inside the same token budget as the answer, and that
      // reasoning is verbose (often 1500+ tokens) before it ever writes the JSON. Observed latency on
      // the current shared DGX endpoint: successful drafts land in 15-24s; anything past this timeout
      // is worth giving up on and falling back to the template rather than making someone wait longer.
      { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${DGX_API_KEY}` }, timeout: 40000 },
    );

    const content = response.data?.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content);
    if (!parsed.subject || !parsed.body) return null;
    return { subject: String(parsed.subject).slice(0, 200), body: String(parsed.body).slice(0, 4000) };
  } catch (err) {
    console.error('[nemotronService] draftScenarioEmail failed:', err?.response?.data || err.message);
    return null;
  }
}

/**
 * Self-learning dataset logger: saves every Nemotron-answered Q&A (and later, feedback on it) so
 * there is a real, growing dataset of this tenant's actual renewal questions and good answers —
 * usable for prompt-example curation now, and for an actual fine-tune later if that's undertaken.
 * This does not itself change the model's weights.
 */
export async function logNemotronTrainingEpisode({ tenantId, userId, question, intent, answer, reasoning, feedbackScore }) {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS nemotron_training_dataset (
        id SERIAL PRIMARY KEY,
        tenant_id UUID,
        user_id INTEGER,
        prompt TEXT NOT NULL,
        intent VARCHAR(100),
        completion TEXT NOT NULL,
        reasoning TEXT,
        feedback_score INTEGER DEFAULT 0,
        model_name VARCHAR(100) DEFAULT 'nemotron-lightning',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    const validTenantUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(tenantId || '')) ? tenantId : null;
    await db.query(`
      INSERT INTO nemotron_training_dataset (tenant_id, user_id, prompt, intent, completion, reasoning, feedback_score)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `, [validTenantUuid, userId || null, question, intent, answer, reasoning || null, feedbackScore || 0]);
  } catch (e) {
    console.error('[nemotron training log error]:', e.message);
  }
}

export default {
  AGENT_NAME,
  checkNemotronHealth,
  askNemotron,
  generateBriefing,
  draftScenarioEmail,
  logNemotronTrainingEpisode,
};
