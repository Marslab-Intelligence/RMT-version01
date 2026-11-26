import { canViewCostAndMargin } from '../auth/permissions.js';
import { TOOLS } from './tools/registry.js';

const REPORT_AGENTS = [
  {
    name: 'Renewal',
    tool: 'summarize_renewals',
    metrics: (stats) => [
      ['Open renewals', stats.open],
      ['High or critical risk', stats.at_risk],
      ['Due in the next 30 days', stats.due_soon],
    ],
  },
  {
    name: 'Finance',
    tool: 'summarize_unpaid_invoices',
    allowed: canViewCostAndMargin,
    metrics: (stats) => [
      ['Unpaid invoices', stats.unpaid],
      ['Outstanding balance', `₹${Number(stats.outstanding).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`],
    ],
  },
];

export const PORTFOLIO_BRIEFING_PATTERN = /^(?:remi[, ]+)?(?:please )?(?:(?:give|show) me (?:a |the |my )?|(?:run|prepare|generate) (?:a |the |my )?)?(?:(?:portfolio|operations|renewal) briefing|briefing on renewals and (?:unpaid )?invoices)[.!?]*$/i;

export async function runPortfolioBriefing(user, tenant) {
  const scope = { user, tenant };
  const reports = await Promise.allSettled(REPORT_AGENTS.map(async (agent) => {
    if (agent.allowed && !agent.allowed(user, tenant)) return null;
    const tool = TOOLS[agent.tool];
    if (tool?.risk !== 'read') throw new Error('A briefing can only run read tools.');
    return agent.metrics(await tool.run({}, scope));
  }));

  const rows = reports.flatMap((report, index) => {
    const { name } = REPORT_AGENTS[index];
    if (report.status === 'rejected') {
      console.error(`[remi briefing] ${name} report failed`, report.reason?.message);
      return [[name, 'Report', 'Unavailable']];
    }
    if (!report.value) return [[name, 'Invoice figures', 'Restricted for your account']];
    return report.value.map(([metric, value]) => [name, metric, value]);
  });

  return {
    answer: reports.some(report => report.status === 'fulfilled' && report.value)
      ? 'Here’s your portfolio briefing.'
      : 'I couldn’t load your portfolio briefing.',
    table: { columns: ['Agent', 'Metric', 'Value'], rows },
  };
}
