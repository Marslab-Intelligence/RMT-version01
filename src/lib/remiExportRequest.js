export const REMI_EXPORT_FORMATS = Object.freeze({
  xlsx: 'Excel', pdf: 'PDF', csv: 'CSV', json: 'JSON', md: 'Markdown', txt: 'Text',
});

const aliases = {
  excel: 'xlsx', xlsx: 'xlsx', spreadsheet: 'xlsx', exel: 'xlsx', excle: 'xlsx', ezcel: 'xlsx', xslx: 'xlsx',
  pdf: 'pdf', csv: 'csv', json: 'json', markdown: 'md', md: 'md', txt: 'txt', 'plain text': 'txt', text: 'txt',
  word: 'docx', docx: 'docx', powerpoint: 'pptx', presentation: 'pptx', pptx: 'pptx',
};
const formatWords = Object.keys(aliases).join('|');
const qualifier = '(?:an? |the )?\\.?';
const ending = '(?: (?:file|format|workbook|spreadsheet|version|copy))?(?: with (?:a |the )?charts?)?(?: (?:mein|me) (?:de do|do|chahiye)| would be (?:great|good|fine))?$';
const formatOnly = new RegExp(`^${qualifier}(${formatWords})${ending}`, 'i');
const formatAtEnd = new RegExp(`^(.+?) ${qualifier}(${formatWords})${ending}`, 'i');
const action = /^(?:(?:can|could|would|will|may) (?:you|i) )?(?:convert|export|download|save|put|make|turn|give|gimme|show|provide|generate|build|create|run|get|have|i (?:want|need))(?: (?:me|us))?(?: |$)/i;
const formatLink = /(?:^| )(?:as|in|to|into)(?: (?:as|in|to|into))*$/i;
const latest = /^(?:it|that(?: one)?|this(?: one)?|same(?: cheez)?|the above|above|yeh?|woh|isko|jo upar hai|upar wala)$/i;
const described = /^(?:(?:this|that|the) )?(?:(same|previous|last|above|first|second|1st|2nd) )?(reply|report|answer|table|dashboard|data|result)$/i;
const workflowExport = new RegExp(`^(.+?)(?:; ?|,? (?:and then |then |and ))(?:export|download|save|give me|put) (?:it|(?:the |a )?(?:combined )?(?:report|results?|summary)) (?:as|in|to) ${qualifier}(${formatWords})${ending}`, 'i');

const reportNames = [
  [/^(?:my |the )?(?:daily |today['’]?s? )?(?:(?:rmt|renewals?) )?(?:report|snapshot|dash\s*board|briefing)(?: for today)?$/i, 'Show my daily renewal snapshot'],
  [/^open renewals$/i, 'Show open renewals'],
  [/^(?:high[- ]risk|at[- ]risk) renewals$/i, 'Which renewals are at risk?'],
  [/^unpaid invoices$/i, 'Which invoices are unpaid?'],
  [/^renewals due today$/i, 'Show renewals due today'],
  [/^(?:renewals )?due in the next 30 days$/i, 'What is due in the next 30 days?'],
];

export function readRemiExportRequest(question) {
  const input = question.trim().replace(/\s+/g, ' ')
    .replace(/^(?:remi[, ]+)?(?:please )?/i, '')
    .replace(/[.!?]+$/, '').replace(/[, ]+(?:please|pls|plz|thx)[.!?]*$/i, '');

  const bare = input.match(formatOnly);
  if (bare) return { format: aliases[bare[1].toLowerCase()] };
  const workflow = input.match(workflowExport);
  if (workflow) return { format: aliases[workflow[2].toLowerCase()], query: workflow[1], reportOnly: true };

  const match = input.match(formatAtEnd);
  if (!match) return null;
  const [, prefix, name] = match;
  const format = aliases[name.toLowerCase()];
  const hasLink = formatLink.test(prefix);
  const subject = prefix.replace(formatLink, '').trim();
  const verb = subject.match(action);
  const source = verb ? subject.slice(verb[0].length).trim() : subject;
  if (verb && /^(?:how|what|why|whether|where)\b/i.test(source)) return null;

  if (!source || latest.test(source)) return { format };
  const reference = source.match(described);
  if (reference) {
    const [, position, noun] = reference.map(value => value?.toLowerCase());
    const sourceKind = noun === 'report' ? 'report' : /^(table|dashboard|data)$/.test(noun) ? 'table' : undefined;
    const ordinal = { first: 1, '1st': 1, second: 2, '2nd': 2 }[position];
    return { format, ...(sourceKind && { sourceKind }), ...(ordinal && { ordinal }) };
  }

  const query = reportNames.find(([pattern]) => pattern.test(source))?.[1];
  if (query && (verb || hasLink)) return { format, query };
  if (verb && hasLink && (/^(?:convert|export|download|save)\b/i.test(verb[0]) || /\b(?:report|table|file|results?|snapshot)\b/i.test(source))) {
    return { format, needsSource: true };
  }
  return null;
}
