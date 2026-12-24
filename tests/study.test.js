import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { courses, prepare, weekly, moveFeedback } from '../public/study.js';

test('Named model lines are playable from the correct side and have one teaching note per decision', () => {
  assert.equal(new Set(courses.map((c) => c.id)).size, courses.length);
  for (const c of courses.map(prepare)) {
    const b = new Chess(c.fen);
    assert.equal(c.color[0], b.turn());
    assert.equal(c.line.length, 2 * c.notes.length - 1);
    assert.deepEqual(
      c.line.map((m) => b.move(m).san),
      c.san,
    );
    if (c.id.includes('mate') || c.id === 'ladder') assert.ok(b.isCheckmate());
    if (c.id === 'square') assert.ok(b.isInsufficientMaterial());
  }
});
test('Rolling practice days count local dates once and exclude skips and other time controls', () => {
  const now = new Date(2026, 11, 24, 13);
  const daysAgo = (d) => +new Date(2026, 11, 24 - d, 10);
  const attempts = [0, 0, 6, 7].map((d) => ({ track: 'rapid', at: daysAgo(d) }));
  attempts.push({ track: 'rapid', skipped: true, at: daysAgo(1) }, { track: 'blitz', at: daysAgo(2) });
  assert.deepEqual(
    weekly(
      { track: 'rapid', attempts },
      [0, 6, 7].map((d) => ({ endTime: daysAgo(d) / 1000 })),
      now,
    ),
    { days: 2, daysGoal: 4, games: 2, gamesGoal: 3 },
  );
});
test('Concise coach response identifies the verified reply and its consequence', () => {
  const b = new Chess();
  b.move('f3');
  b.move('e5');
  const m = b.move('g4');
  assert.match(moveFeedback(m, { playedMove: { lineSan: ['g4', 'Qh4#'] } }), /Qh4# for checkmate/);
  assert.equal(moveFeedback(m, {}, 'Compare checks.'), 'Compare checks.');
});
