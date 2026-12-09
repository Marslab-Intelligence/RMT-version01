import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readRemiExportRequest, REMI_EXPORT_FORMATS } from '../src/lib/remiExportRequest.js';

const dataset = new URL('../datasets/remi-context-v1/', import.meta.url);
const allowed = new Set(['export', 'lookup', 'summarize', 'compare', 'calculate', 'explain', 'draft', 'clarify', 'request_approval', 'unsupported']);
const prompts = new Set();
const ids = new Set();
const historySplits = new Map();
let runtimeCount = 0;

for (const split of ['train', 'validation', 'test']) {
  const rows = readFileSync(new URL(`${split}.jsonl`, dataset), 'utf8').trimEnd().split('\n').map(JSON.parse);
  assert.ok(rows.length, `${split} must contain examples`);
  const actions = new Set();
  for (const row of rows) {
    const { id, family, messages, masked_assistant_indices: mask } = row;
    assert.ok(id.startsWith(`${split}-`) && !ids.has(id), `Duplicate or invalid ID: ${id}`);
    ids.add(id);
    assert.ok(family, `${id} is missing a scenario family`);
    assert.ok(messages.length >= 3 && messages.length % 2 === 1);
    assert.deepEqual(messages.map(message => message.role), ['system', ...messages.slice(1).map((_, i) => i % 2 ? 'assistant' : 'user')], id);
    assert.ok(messages.every(message => typeof message.content === 'string' && message.content.trim()), id);
    const history = messages.slice(0, -2).flatMap((message, index) => message.role === 'assistant' ? [index] : []);
    assert.deepEqual(mask, history, `Mask all historical assistant replies in ${id}`);
    const sourceIds = new Set();
    for (const index of history) {
      const content = messages[index].content;
      const source = /^\[([a-z]+)\]/.exec(content)?.[1];
      assert.ok(source && !sourceIds.has(source), `Invalid prior source in ${id}`);
      assert.ok(!historySplits.has(content) || historySplits.get(content) === split, `Shared context across splits in ${id}`);
      historySplits.set(content, split);
      sourceIds.add(source);
    }
    const prompt = messages.at(-2).content;
    const normalized = prompt.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    assert.ok(!prompts.has(normalized), `Duplicate final prompt: ${prompt}`);
    prompts.add(normalized);
    const decision = JSON.parse(messages.at(-1).content);
    assert.ok(allowed.has(decision.action), id);
    assert.ok(typeof decision.request === 'string' && decision.request.trim(), id);
    assert.ok(Array.isArray(decision.sources) && decision.sources.every(source => sourceIds.has(source)), `Unknown source in ${id}`);
    assert.deepEqual(Object.keys(decision).sort(), decision.action === 'export'
      ? ['action', 'format', 'request', 'sources']
      : ['action', 'request', 'sources'], id);
    if (decision.action === 'export') assert.ok(Object.hasOwn(REMI_EXPORT_FORMATS, decision.format), id);
    actions.add(decision.action);
    if (Object.hasOwn(row, 'runtime')) {
      assert.deepEqual(readRemiExportRequest(prompt), row.runtime, `Chat routing mismatch for ${id}`);
      runtimeCount += 1;
    }
  }
  assert.deepEqual(actions, allowed, `${split} should cover every action`);
  console.log(`${split}: ${rows.length} examples, ${actions.size} actions`);
}
console.log(`${ids.size} total examples, ${runtimeCount} chat routing checks passed`);
