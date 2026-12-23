import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeChat } from '../lib/brain.js';

test('chat ideas that recommend a trigger get a warning', () => {
  const out = safeChat('Try grilled chicken with green beans. Season with fresh herbs and lemon juice.');
  assert.match(out, /Skip the lemon/);
  assert.doesNotMatch(out, /green beans if/);
});

test('safe ideas and warnings to avoid pass unchanged', () => {
  for (const t of ['Try rice with courgette and fresh chicken.', 'Avoid aged cheese and wine for now. Fresh fish is a good choice.']) assert.equal(safeChat(t), t);
});

import { withVote } from '../lib/brain.js';
test('HELP asks for a vote only while voting is open', () => {
  assert.match(withVote('help', new Date('2026-12-20T10:00:00Z')), /try\/histalog-dc8491/);
  assert.match(withVote('help', new Date('2026-12-25T02:59:00Z')), /try\/histalog-dc8491/);
  assert.equal(withVote('help', new Date('2026-12-25T03:00:01Z')), 'help');
});
