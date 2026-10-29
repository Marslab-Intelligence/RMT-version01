// Goal-Oriented Action Planner: A* search over the tool registry's preconditions/effects. Pure function —
// no model, no network. Given a starting world-state and a goal predicate, it returns the shortest chain
// of tool calls whose effects satisfy the goal, or null if no such chain exists within the step budget.
import { TOOLS } from '../tools/registry.js';

const stateKey = (s) => JSON.stringify(Object.keys(s).sort().map((k) => [k, s[k]]));

/**
 * plan(startState, goalFn, { toolArgsFor, maxSteps, allow })
 *  - goalFn(state) -> bool
 *  - toolArgsFor(toolName, state) -> args object for that tool (or null to skip it from this state)
 *  - allow(toolName) -> bool, lets a caller exclude tools outside what this plan is allowed to use
 */
export function plan(startState, goalFn, { toolArgsFor = () => ({}), maxSteps = 6, allow = () => true } = {}) {
  if (goalFn(startState)) return [];
  const names = Object.keys(TOOLS).filter(allow);
  const open = [{ state: startState, path: [], cost: 0 }];
  const seen = new Set([stateKey(startState)]);
  let iterations = 0;
  while (open.length && iterations++ < 2000) {
    open.sort((a, b) => a.cost + a.path.length - (b.cost + b.path.length)); // simple f = g (uniform cost; heuristic is 0 as all tools cost 1)
    const node = open.shift();
    if (node.path.length >= maxSteps) continue;
    for (const name of names) {
      const tool = TOOLS[name];
      if (!tool.preconditions(node.state)) continue;
      const args = toolArgsFor(name, node.state);
      if (args === null) continue;
      const nextState = tool.effects(node.state);
      const key = stateKey(nextState);
      if (seen.has(key)) continue;
      seen.add(key);
      const nextPath = [...node.path, { tool: name, args, risk: tool.risk }];
      if (goalFn(nextState)) return nextPath;
      open.push({ state: nextState, path: nextPath, cost: node.cost + 1 });
    }
  }
  return null; // no plan found within budget
}

/** A handful of named goals the Dots engine and chat planner both reuse. */
export const GOALS = {
  knowRisk: (s) => s.renewalLoaded && s.riskKnown,
  knowRenewalFull: (s) => s.renewalLoaded && s.riskKnown && s.anomaliesKnown && s.actionsKnown,
  draftedFollowup: (s) => s.renewalLoaded && s.draftReady,
};
