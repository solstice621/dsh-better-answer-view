import test from 'node:test';
import assert from 'node:assert/strict';
import {copyScope, findCopyCard, mountCopyCard, wholeAnswerText} from '../src/answer-copy.js';

const id = '10000000-0000-4000-8000-000000000001';
const card = {id, title: 'Card', summary: 'Summary'};
const markerFor = id => `:::web-answer ${id}\n:::`;
const marker = markerFor(id);
const step = (step, text) => ({
  step, blocks: [{kind: 'reasoning', text: 'private'}, {kind: 'text', text}]
});

test('copies public steps and actual card text in display order, preserving code and skipping repeated references', () => {
  const answer = {views: [card], inlineOwners: [[id, 1]]};
  const steps = [step(0, '    indented code'), step(1, `Before\n\n${marker}\nAfter`), step(2, `${marker}\nClosing`)];
  const text = wholeAnswerText(steps, answer, () => 'Current value 42');
  assert.deepEqual(text.split(/\n+/), ['    indented code', 'Before', 'Current value 42', 'After', 'Closing']);
  const code = ['```', marker, '```'].join('\n');
  assert.equal(wholeAnswerText([step(1, code)], {}, () => ''), code);
});

test('orders multiple cards by their markers across steps even if receipts arrived in another order', () => {
  const second = {...card, id: '10000000-0000-4000-8000-000000000002', title: 'Second card'};
  const answer = {views: [second, card], inlineOwners: [[card.id, 2], [second.id, 3]]};
  const steps = [step(1, 'Opening'), step(2, marker), step(3, `Middle\n${markerFor(second.id)}\nEnd`)];
  const text = wholeAnswerText(steps, answer, view => view.title);
  assert.deepEqual(text.split(/\n+/), ['Opening', 'Card', 'Middle', 'Second card', 'End']);
});

test('appends unreferenced cards once, keeps adjacent text blocks contiguous', () => {
  const steps = [{step: 1, blocks: [{kind: 'text', text: 'hel'}, {kind: 'text', text: 'lo'}]}];
  assert.equal(wholeAnswerText(steps, {views: [card]}, () => '42'), 'hello\n\n42');
});

test('keeps fallback previews and selected revisions scoped to their displayed turn', () => {
  const scope = copyScope('session', 1);
  const preview = mountCopyCard({}, scope, card, true);
  preview.update('latest');
  const live = mountCopyCard({}, scope, card);
  assert.equal(findCopyCard(scope, id).text, null);
  live.update('historical');
  assert.equal(findCopyCard(scope, id).text, 'historical');
  assert.equal(findCopyCard(copyScope('session', 2), id), undefined);
  live.dispose();
  assert.equal(findCopyCard(scope, id).text, 'latest');
  preview.dispose();
  assert.equal(findCopyCard(scope, id), undefined);
});
