import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import fs from 'node:fs';
import { analyzeGame } from '../lib/game-analysis.mjs';
import { compareScores } from '../lib/decision-packet.mjs';
import { closePool } from '../lib/stockfish.mjs';
import { teach } from '../lib/instructor.mjs';
import { opponent, maiaReady } from '../lib/opponent.mjs';
import { personal, parseGame, profile, queue, drill } from '../public/training.js';
import { foundations } from '../public/course.js';
const bank = Array.from({ length: 6 }, (_, i) =>
  JSON.parse(fs.readFileSync('public/drills' + i + '.json')),
).flat();
const sf = { skip: !fs.existsSync(process.env.STOCKFISH_PATH || '/usr/games/stockfish') };
const short = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1';
const long =
  '1. e4 e5 2. f4 exf4 3. Bc4 Qh4+ 4. Kf1 b5 5. Bxb5 Nf6 6. Nf3 Qh6 7. d3 Nh5 8. Nh4 Qg5 9. Nf5 c6 10. g4 Nf6 11. Rg1 cxb5 12. h4 Qg6 13. h5 Qg5 14. Qf3 Ng8 15. Bxf4 Qf6 16. Nc3 Bc5 17. Nd5 Qxb2 18. Bd6 Bxg1 19. e5 Qxa1+ 20. Ke2 Na6 21. Nxg7+ Kd8 22. Qf6+ Nxf6 23. Be7# 1-0';
after(closePool);
test('Every training sequence is legal, unique and ends on the student’s move', () => {
  const ids = new Set();
  for (const p of [...foundations, ...bank.map((r) => drill(r, 'tactics'))]) {
    assert(!ids.has(p.id));
    ids.add(p.id);
    const b = new Chess(p.fen);
    assert.equal(p.line.length % 2, 1);
    for (const u of p.line) b.move(u);
  }
  assert(ids.size > 1300);
});
test('Side confirmation, result and stable PGN identity', () => {
  assert.throws(() => parseGame(short, 'auto', 'unknown'));
  const a = parseGame(short, 'black');
  assert.equal(a.result, 'win');
  assert.equal(a.id, parseGame(short, 'black').id);
  assert.equal(parseGame('1. e4 e5 *', 'white').result, 'unfinished');
});
test('Decisive scores and insufficient evidence remain distinct', () => {
  const mate = (value) => ({ type: 'mate', value }),
    cp = (value) => ({ type: 'cp', value });
  assert(compareScores(mate(3), mate(6)).reasonable);
  assert(compareScores(mate(3), cp(500)).reasonable);
  assert.equal(compareScores(cp(200), mate(-1)).cpLoss, null);
  assert.equal(compareScores(null, cp(0)).classification, 'unverified');
  assert.equal(compareScores(cp(50), cp(-120)).reasonable, false);
});
test('Only independently observed patterns count and self-reports are distinct', () => {
  const games = Array.from({ length: 6 }, (_, i) => ({
    id: 'g' + i,
    result: 'win',
    timeClass: i === 3 ? 'blitz' : 'rapid',
    assisted: i === 4,
    demo: i === 5,
    analysis: {
      version: 3,
      complete: true,
      moves: Array.from({ length: 6 }, (_, n) => ({
        inCheck: true,
        ply: 2 * n + 1,
        choice: true,
        impact: 0.1,
        classification: n < 2 ? 'mistake' : 'best_or_near_best',
      })),
    },
  }));
  const s = { games, track: 'rapid', notes: {}, rapid: 1500 };
  let p = profile(s);
  assert.equal(p.games.length, 3);
  assert.equal(p.rows[0].count, 15);
  assert.equal(p.rows[0].misses.length, 3);
  assert(p.rows[0].confirmed);
  s.notes = { 'g0-0': { cause: 'time' }, 'g1-0': { cause: 'time' } };
  assert.equal(profile(s).focus, 'time');
  assert(!profile({ ...s, track: 'blitz' }).rows[0].confirmed);
  assert.deepEqual(personal(s), []);
});
test('Spaced practice includes due bank problems exactly once', () => {
  const id = 'lc:' + bank[0][0];
  const s = {
    track: 'rapid',
    games: [],
    attempts: [],
    puzzleMastery: { [id]: { nextReviewAt: 1, attempts: 1 } },
  };
  const q = queue(s, bank, 'defense', 'mix');
  assert.equal(q[0].id, id);
  assert.equal(new Set(q.map((p) => p.id)).size, q.length);
});
test('Board coach verifies e4 after 1.e4 c6', async () => {
  const b = new Chess();
  b.move('e4');
  b.move('c6');
  const r = await teach({ question: 'Is e4 attacked?', currentFen: b.fen() });
  assert.match(r.coach.message, /^No\./);
});
test('Underpromotions, castling, en passant and stalemate', () => {
  for (const x of 'nrbq') assert.equal(new Chess(foundations[7].fen).move('c7c8' + x).promotion, x);
  assert(new Chess(foundations[5].fen).move('O-O').isKingsideCastle());
  assert(new Chess(foundations[6].fen).move('exd6').isEnPassant());
  assert(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').isStalemate());
});
test('All three Maia strengths respond legally', { skip: !maiaReady() }, async () => {
  const b = new Chess();
  for (const elo of [1100, 1500, 1900]) {
    const { move } = await opponent({ fen: b.fen(), kind: 'maia', elo });
    b.move(move);
  }
});
test('Forced mate is explained without a centipawn sentinel', sf, async () => {
  const a = await analyzeGame({ pgn: short, color: 'white' });
  const last = a.moves.at(-1);
  assert(a.complete);
  assert.equal(a.analyzedMoves, 7);
  assert.equal(last.cpLoss, null);
  assert.equal(last.label, 'allows_mate');
  assert.match(last.explanation, /checkmate/i);
  assert(a.averageCpLoss < 1000);
});
test('Chunked analysis includes final 23.Be7#', sf, async () => {
  let offset = 0,
    last;
  do {
    last = await analyzeGame({ pgn: long, color: 'white', chunk: true, offset });
    offset = last.analyzedMoves;
  } while (!last.complete);
  assert.equal(offset, 23);
  assert.equal(last.moves.at(-1).playedSan, 'Be7#');
});
test('Long game can resume at decision 70', sf, async () => {
  const b = new Chess();
  let seed = 3;
  for (let n = 0; n < 140; n++) {
    const legal = b.moves({ verbose: true }).filter((m) => !/[+#]/.test(m.san));
    seed = (seed * 16807) % 2147483647;
    b.move(legal[seed % legal.length].lan);
  }
  const last = await analyzeGame({ pgn: b.pgn(), color: 'black', chunk: true, offset: 69 });
  assert.equal(last.analyzedMoves, 70);
  assert.equal(last.moves[0].moveNumber, 70);
  assert(last.complete);
});

test('Board features distinguish an absolute pin and a knight fork', async () => {
  const { features } = await import('../lib/board-facts.mjs');
  assert.deepEqual(features(foundations[2].fen, 'c4d6').doubleAttack.sort(), ['b5', 'e8']);
  const x = features('4r2k/8/8/8/8/8/4N3/4K3 w - - 0 1', 'e1d1');
  assert.deepEqual(x.pinned, ['e2']);
});
test('Explicit comparisons cover both requested legal moves', sf, async () => {
  const { coach } = await teach({ currentFen: new Chess().fen(), question: 'Compare e4 versus d4' });
  assert.match(coach.message, /^e4 /);
  assert.match(coach.message, /\nd4 /);
});
test('Goal-specific training advice distinguishes provisional evidence', async () => {
  const studentProfile = {
    track: 'rapid',
    focus: 'Calculation',
    action: 'Check a second reply.',
    pattern: { confirmed: true, misses: 4, count: 18, games: 6 },
  };
  const ask = () =>
    teach({ currentFen: new Chess().fen(), question: 'What should I work on?', studentProfile });
  assert.match((await ask()).coach.message, /4 of 18/);
  studentProfile.pattern.confirmed = false;
  assert.match((await ask()).coach.message, /more reviewed games/);
});
