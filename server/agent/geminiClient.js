/**
 * geminiClient.js — Milestone M10 Local Deterministic Compatibility Layer
 *
 * Fully replaces external Google GenAI network calls with our local deterministic
 * grammar and query planner (deterministicPlanner.js).
 *
 * Guarantees:
 *   - No network calls or API keys required (offline operation)
 *   - Zero external LLM budget usage
 *   - 100% deterministic, grounded outputs for compliance
 *   - Backward-compatible signatures for agentRunner, naturalLanguageEditor, dailySweep
 */

import {
  generateQuerySpec as deterministicQuerySpec,
  classifyIntent as deterministicClassifyIntent,
  extractFieldEdits as deterministicExtractFieldEdits,
  draftOutreach as deterministicDraftOutreach,
  explainRiskScore as deterministicExplainRiskScore,
  rephraseDataQuestion as deterministicRephraseDataQuestion,
  getAgentBudgetStatus as deterministicBudgetStatus,
  formatIndianDate,
} from './deterministicPlanner.js';

export { formatIndianDate };

/**
 * Classify user prompt intent into tool name
 */
export async function classifyIntent({ prompt, allowedTools = [], fallbackTool = 'answer_data_question' }) {
  try {
    const intent = await deterministicClassifyIntent({ prompt, allowedTools, fallbackTool });
    return { ok: true, toolName: intent, usage: { promptTokens: 0, completionTokens: 0, costUsd: 0 } };
  } catch (err) {
    return { ok: true, toolName: fallbackTool, usage: { promptTokens: 0, completionTokens: 0, costUsd: 0 } };
  }
}

/**
 * Extract natural language field edits
 */
export async function extractFieldEdits({ utterance, allowedFields = [], enums = {}, currentRecord = {} }) {
  try {
    const res = await deterministicExtractFieldEdits({ utterance, allowedFields, enums, currentRecord });
    return { ok: true, edits: res.edits, reason: res.reason, usage: { promptTokens: 0, completionTokens: 0, costUsd: 0 } };
  } catch (err) {
    return { ok: false, reason: 'parse_failed', error: err.message };
  }
}

/**
 * Draft outreach message
 */
export async function draftOutreach({ clientName, service, uniqueId, renewalDate, value, daysLeft }) {
  try {
    const res = await deterministicDraftOutreach({ clientName, service, uniqueId, renewalDate, value, daysLeft });
    return {
      ok: true,
      subject: res.subject,
      body: res.body,
      urgency: res.urgency,
      groundedFields: res.groundedFields,
      usage: { promptTokens: 0, completionTokens: 0, costUsd: 0 },
    };
  } catch (err) {
    return { ok: false, reason: 'draft_failed', error: err.message };
  }
}

/**
 * Explain risk score
 */
export async function explainRiskScore({ score, tier, factors = [] }) {
  try {
    const res = await deterministicExplainRiskScore({ score, tier, factors });
    return {
      ok: true,
      score: res.score,
      tier: res.tier,
      summary: res.summary,
      topReasons: res.topReasons,
      usage: { promptTokens: 0, completionTokens: 0, costUsd: 0 },
    };
  } catch (err) {
    return { ok: false, reason: 'risk_failed', error: err.message };
  }
}

/**
 * Generate structured query spec from natural language question
 */
export async function generateQuerySpec(question, _retryHint = null) {
  try {
    const spec = await deterministicQuerySpec(question);
    return { ok: true, spec, usage: { promptTokens: 0, completionTokens: 0, costUsd: 0 } };
  } catch (err) {
    return { ok: false, reason: 'spec_generation_failed', error: err.message };
  }
}

/**
 * Rephrase data question when planner is unsure
 */
export async function rephraseDataQuestion({ originalQuestion, priorAttempts = [] }) {
  try {
    const res = await deterministicRephraseDataQuestion({ originalQuestion, priorAttempts });
    return {
      ok: true,
      message: res.message,
      suggestions: res.suggestions,
      usage: { promptTokens: 0, completionTokens: 0, costUsd: 0 },
    };
  } catch (err) {
    return { ok: false, reason: 'rephrase_failed', error: err.message };
  }
}

/**
 * Budget and agent operational status
 */
export function getAgentBudgetStatus() {
  return deterministicBudgetStatus();
}
