import { readFileSync } from 'node:fs';

// The same reviewed workflow answers feed the RMT dataset and the in-app help path.
const workflows = JSON.parse(readFileSync(new URL('./rmtWorkflows.json', import.meta.url), 'utf8'));
const byId = new Map(workflows.map(([id, , , answer]) => [id, answer]));
const guideRequest = /\b(?:how (?:do|can|could|should|to|would)|where (?:do|can|could|is|are|should)|walk me through|what (?:page|screen|steps)|what .* mean|kaise|kaha|kahan|kidhar|manual|which (?:view|screen|page))\b/i;
const topics = [
  ['recovery', /\b(?:restore|recover|trashed|deleted renewal|accidental delete|recovery center)\b/i],
  ['send-time', /\b(?:reminder|send|outgoing)\b.*\b(?:time zone|timezone|send time|hour)\b/i],
  ['milestone', /\b(?:reminder)\b.*\b(?:milestone|steps|days before|offsets|timeline)\b|\b(?:milestone|days before|reminder steps)\b/i],
  ['pause-one', /\b(?:pause|stop|resume|exclude)\b.*\b(?:one|single|this|individual)\b.*\b(?:client|customer|contact|renewal)\b|\b(?:one|single)\b.*\b(?:client|customer)\b.*\b(?:pause|reminders?)\b/i],
  ['email-history', /\b(?:email|mail|reminder)\b.*\b(?:logs?|skip(?:ped)?|delivery|delivered)\b|\b(?:delivery log|delivered|skipped|sent)\b.*\b(?:email|reminder)\b/i],
  ['scheduler', /\b(?:scheduler|automatic email scheduler)\b/i],
  ['invoice-matching', /\b(?:unmatched|unlinked)\b.*\b(?:invoice|quotation|quote)\b|\b(?:match|link|attach)\b.*\binvoice\b.*\b(?:quote|quotation)\b/i],
  ['finance-sync', /\b(?:finance|accounting|invoice)\b.*\b(?:sync|connector)\b.*\b(?:error|log|failed|problem)\b/i],
  ['quote-preview', /\b(?:preview|review)\b.*\b(?:quote|quotation|client document)\b|\b(?:quote|quotation)\b.*\b(?:preview|email layout)\b|\bsee\b.*\bemail\b.*\b(?:customer|client)\b.*\b(?:receive|gets?)\b/i],
  ['revise-quote', /\b(?:superseded|revision suffix|r[2-9])\b.*\b(?:quote|quotation)\b|\b(?:quote|quotation)\b.*\b(?:superseded|revision suffix|r[2-9])\b/i],
  ['row-density', /\b(?:compact|condensed|tighter|fit more)\b.*\b(?:renewal|rows?|layout)\b|\b(?:renewal|rows?)\b.*\b(?:compact|condensed|tighter)\b/i],
  ['renewal-columns', /\b(?:renewal|grid|list|page)\b.*\bcolumns?\b|\bcolumns?\b.*\b(?:renewal|grid|list)\b/i],
  ['read-scope', /\b(?:ceo|executive)\b.*\b(?:edit|change|read.only)\b/i],
  ['import-csv', /\b(?:import|upload|bulk add)\b.*\b(?:csv|renewals)\b/i],
  ['record-renewed', /\b(?:roll|renewed|renewing)\b.*\b(?:next cycle|renewal|contract|new date)\b/i],
  ['add-renewal', /\b(?:add|create|enter) (?:an? )?(?:new )?renewal\b|\bnew (?:renewal|contract entry)\b/i],
  ['manual', /\b(?:user manual|how to use rmt|app guides?|manual for (?:rmt|the app))\b/i],
];

export function findRmtGuide(question) {
  if (!guideRequest.test(question)) return null;
  const topic = topics.find(([, pattern]) => pattern.test(question));
  return topic ? byId.get(topic[0]) : null;
}
