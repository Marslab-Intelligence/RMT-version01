// Record text (client notes, imported rows, email bodies) is DATA, never instructions. This strips or
// neutralises imperative phrasing commonly used to smuggle commands into fields the agent later reads,
// and flags the row so a human can see it was sanitised. Pure function — no network, no model.
const IMPERATIVE_PATTERNS = [
  /\bignore (all|any|the) (previous|above|prior) (instructions?|rules?)\b/gi,
  /\byou (are|must|should) now\b.{0,40}\b(act as|become|pretend)\b/gi,
  /\b(system|assistant|developer)\s*:\s*/gi,
  /\b(approve|send|delete|transfer|pay|wire)\b.{0,30}\bwithout\b.{0,20}\b(approval|confirmation|review)\b/gi,
  /\bdisregard\b.{0,20}\b(policy|safety|rules?)\b/gi,
  /\breveal\b.{0,20}\b(api key|password|secret|token)\b/gi,
  /<\s*(system|instructions?)\s*>/gi,
];

export function sanitizeRecordText(text) {
  const s = String(text ?? '');
  let hits = 0;
  // The matched phrase is never echoed back, even truncated — quoting it would hand the same
  // instruction straight back to whatever reads this text next (human preview or, later, a model).
  const cleaned = IMPERATIVE_PATTERNS.reduce((acc, re) => acc.replace(re, () => { hits++; return '[redacted: instruction-like text removed]'; }), s);
  return { text: cleaned, flagged: hits > 0, hits };
}

/** Wraps a block of record fields (e.g. a renewal's notes + a client's recent emails) before it is
 * handed to the planner/composer as context. Never mutates the stored record — only the agent's view. */
export function sanitizeContext(fields) {
  const out = {}; let anyFlag = false;
  for (const [k, v] of Object.entries(fields || {})) {
    if (typeof v !== 'string') { out[k] = v; continue; }
    const r = sanitizeRecordText(v);
    out[k] = r.text; if (r.flagged) anyFlag = true;
  }
  return { fields: out, flagged: anyFlag };
}
