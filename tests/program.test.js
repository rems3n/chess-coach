import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { measure, program, selectScenario, simulationAction, startLesson } from '../public/program.js';
import { parseGame, profile } from '../public/training.js';
import { personalTip } from '../lib/personal.mjs';
const game = (id, seconds = 600, color = 'white') => {
  const g = parseGame(
    '[TimeControl "' +
      seconds +
      '"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 1-0',
    color,
  );
  const b = new Chess();
  b.loadPgn(g.pgn);
  const moves = b
    .history({ verbose: true })
    .map((m, i) => ({
      ply: i + 1,
      fen: m.before,
      color: m.color,
      playedUci: m.lan,
      bestUci: m.lan,
      clockBefore: 600 - i * 10,
      choice: true,
      uncertain: false,
      impact: 0.5,
      phase: 'opening',
      classification: i === 6 || i === 7 ? 'mistake' : 'best_or_near_best',
    }))
    .filter((m) => m.color === color[0]);
  return { ...g, id, rated: true, endTime: id, analysis: { version: 3, complete: true, moves } };
};
const state = () => ({
  track: 'rapid',
  games: [1, 2, 3, 11, 12, 13].map((n) => game(n)),
  notes: {},
  attempts: [],
  focus: {},
  settings: {},
});
test('Compare rated opportunities at the same clock and keep practice out of the comparison', () => {
  const s = state();
  s.games.push(
    game(14, 900),
    { ...game(15), assisted: true },
    { ...game(16), rated: false },
    { ...game(17), demo: true },
    { ...game(18), position: true },
  );
  startLesson(s, 'opening', 10000);
  startLesson(s, 'opening', 15000);
  assert.equal(s.cycles.rapid.opening, 10000);
  const a = measure(profile(s), 'opening', 10000);
  assert.deepEqual(a.before, { games: 3, n: 15, bad: 3 });
  assert.deepEqual(a.before, a.after);
  assert.equal(a.improved, false);
  assert.equal(a.ready, true);
  s.track = 'blitz';
  assert.equal(program(s).reports.length, 0);
});
test('Adaptive mode fades only on clean, new attempts in the same track', () => {
  const s = state();
  for (let i = 0; i < 10; i++)
    s.attempts.push({ topic: 'opening', clean: true, track: 'blitz', fresh: true });
  assert.equal(program(s).mode, 'frequent');
  s.attempts.forEach((a) => (a.track = 'rapid'));
  assert.equal(program(s).mode, 'minimal');
  s.attempts.forEach((a) => (a.clean = false));
  assert.equal(program(s).mode, 'regular');
});
test('Both colors get a legal timed lead-in and a deviation exits the script', () => {
  for (const color of ['white', 'black']) {
    const s = state();
    s.games = [game(1, 600, color)];
    const x = selectScenario(s, profile(s), () => 0.7);
    assert.equal(x.start.split(' ')[1], color[0]);
    assert.equal(x.seconds, 600 - 10 * x.offset);
    const b = new Chess(x.start);
    x.moves.push(b.move(x.script[0]).lan);
    assert.equal(simulationAction(x), x.script[1]);
    x.moves[0] = 'deviation';
    assert.equal(simulationAction(x), null);
    assert.ok(selectScenario(s, profile(s), () => 0).target < 7);
  }
});
test('Unknown clock uses a labeled fallback, never a later clock', () => {
  const s = state();
  for (const g of s.games) for (const m of g.analysis.moves) delete m.clockBefore;
  const x = selectScenario(s);
  assert.equal(x.originalClock, false);
  assert.equal(x.seconds, 90);
});
test('Disagreement never receives an unqualified verdict', () => {
  assert.match(personalTip({ uncertain: true }, { focus: 'calculation' }, true), /disagree/);
});

test('Review excerpt checks the reply and discovered check on the actual board', async (t) => {
  const { existsSync } = await import('node:fs');
  if (!existsSync(process.env.STOCKFISH_PATH || '/usr/games/stockfish')) return t.skip('Requires Stockfish');
  const { preview, debrief } = await import('../lib/personal.mjs');
  const { closePool } = await import('../lib/stockfish.mjs');
  t.after(closePool);
  const sample = await preview([
    { id: 'test', pgn: '1. f3 e5 2. g4 Qh4# 0-1', color: 'white', rating: 1400 },
  ]);
  assert.equal(sample.ply, 3);
  assert.equal(sample.review, true);
  const { moves } = await import('../public/landing/simulation.js');
  const b = new Chess();
  for (const san of moves.slice(0, 15)) b.move(san);
  const d = await debrief({ fen: b.fen(), move: 'f6g4', prediction: 'd5d6', rating: 1500 });
  assert.equal(d.reply, 'd6+');
  assert.match(d.consequence, /uncovers check from the bishop on c4 and attacks the bishop on e7/);
});
