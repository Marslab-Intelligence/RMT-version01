import { readFileSync } from 'node:fs';
import { z } from 'zod';

const schema = JSON.parse(readFileSync(new URL('./documentAdvice.schema.json', import.meta.url), 'utf8'));
const shape = z.fromJSONSchema(schema);

const trustedDecisions = {
  access_denied: 'blocked',
  verified_receipt: 'confirmed',
  verified_failure: 'failed',
  pending_approval: 'wait_approval',
  duplicate: 'duplicate_review',
};
const requiresState = new Set(Object.values(trustedDecisions));

/**
 * Checks advisory model output against server-owned context. This function has no database
 * connection and returns a preview suggestion or a rejection. It never dispatches a tool.
 * Runtime callers must provide scoped candidates, a server-verified state, and the Smart Import
 * preview result. File metadata and chat text cannot supply any of those values.
 */
export function guardDocumentAdvice(raw, context) {
  let parsed;
  try {
    parsed = shape.safeParse(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch {
    return { accepted: false, reason: 'invalid_output' };
  }
  if (!parsed.success || new Set(parsed.data.missing_fields).size !== parsed.data.missing_fields.length) {
    return { accepted: false, reason: 'invalid_output' };
  }

  const advice = parsed.data;
  const stateDecision = trustedDecisions[context.state];
  if ((stateDecision && advice.decision !== stateDecision)
      || (requiresState.has(advice.decision) && advice.decision !== stateDecision)
      || (advice.decision === 'confirmed' && (!context.verifiedReceipt || context.documentType !== 'renewal'))) {
    return { accepted: false, reason: 'unverified_state' };
  }

  const candidates = context.candidates || [];
  const matching = candidates.filter(candidate => candidate.clientChoice === advice.client_choice);
  const client = matching[0];
  const service = matching.find(candidate => candidate.categoryChoice === advice.category_choice);
  if ((advice.client_choice !== null && !client)
      || (advice.category_choice !== null && !service)
      || (context.state === 'access_denied' && (client || service))) {
    return { accepted: false, reason: 'out_of_scope_choice' };
  }
  if (advice.decision === 'renewal_preview') {
    const { preview, resolved } = context;
    if (context.operation !== 'prepare' || context.documentType !== 'renewal'
        || !preview || preview.status !== 'ready' || preview.dup || preview.missing?.length
        || !resolved || !client || !service
        || resolved.clientId !== client.clientId || resolved.categoryId !== service.categoryId
        || advice.missing_fields.length) {
      return { accepted: false, reason: 'preview_unavailable' };
    }
  }

  // Completion and permission notices must use host-owned copy. Keep generated prose out of tool payloads.
  return {
    accepted: true,
    decision: advice.decision,
    clientId: client?.clientId ?? null,
    categoryId: service?.categoryId ?? null,
    missingFields: advice.missing_fields,
  };
}
