import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, scrub, topicOf } from '../lib/aiFeedback.js';

test('scrub removes emails, numbers and links', () => {
  assert.equal(scrub('mail me at a.b@x.com or +44 7700 900123, see https://x.y/z', 200), 'mail me at [email] or [number], see [link]');
});

test('parse keeps only valid votes and reasons, and drops reasons on a thumbs up', () => {
  assert.equal(parse({ vote: 'meh', question: 'q', answer: 'a' }), null);
  assert.equal(parse({ vote: 'up', question: '', answer: 'a' }), null);
  const up = parse({ vote: 'up', reasons: ['inaccurate'], comment: 'x', question: 'Can I eat lemon?', answer: 'Maybe' })!;
  assert.deepEqual([up.reasons, up.comment, up.topic, up.source], [[], null, 'food check', 'app']);
  const down = parse({ vote: 'down', reasons: ['inaccurate', 'bogus', 'inaccurate'], comment: ' wrong ', question: 'Breakfast ideas?', answer: 'Eggs', source: 'site' })!;
  assert.deepEqual([down.reasons, down.comment, down.topic, down.source], [['inaccurate'], 'wrong', 'meals', 'site']);
});

test('topics', () => {
  assert.equal(topicOf('I have hives after dinner'), 'meals');
  assert.equal(topicOf('my period is late'), 'cycle');
  assert.equal(topicOf('hello'), 'other');
});
