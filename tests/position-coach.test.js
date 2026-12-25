import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { Chess } from 'chess.js';
import { teach } from '../lib/instructor.mjs';
import { lesson } from '../lib/live-lesson.mjs';
import { withReply } from '../public/lesson-chat.js';
import { closePool } from '../lib/stockfish.mjs';
import { opponent } from '../lib/opponent.mjs';
const engine = { skip: !existsSync(process.env.STOCKFISH_PATH || '/usr/games/stockfish') };
after(closePool);
function replay(sans) {
  const b = new Chess();
  const m = sans.split(' ').map((s) => b.move(s));
  const own = m.at(-2);
  return {
    b,
    currentFen: b.fen(),
    history: { start: m[0].before, moves: m.map((m) => m.lan) },
    lastDecisionContext: { fenBefore: own.before, moveSan: own.san, moveUci: own.lan },
  };
}
function chatLine(sans, rating = 1500, recent = []) {
  const { b, history, lastDecisionContext: prev } = replay(sans);
  const ctx = { rating, recent };
  const plan = lesson(
    { fen: prev.fenBefore, playedMove: { uci: prev.moveUci, lineSan: [prev.moveSan] } },
    ctx,
  );
  return withReply(
    plan,
    b,
    history.start,
    history.moves,
    recent.slice(-3).some((x) => x.question),
    ctx,
  );
}

test('The same Sicilian decision teaches a beginner, club player and advanced player differently', () => {
  const line = 'e4 c5 Nf3 d6';
  const messages = [850, 1500, 2100].map((n) => chatLine(line, n).text);
  assert.equal(new Set(messages).size, 3);
  assert.match(messages[0], /pawn from d2 to d4/);
  assert.match(messages[1], /recapture.*queen/);
  assert.match(messages[2], /Bb5\+ Bd7/);
  replay(line + ' Bb5+ Bd7');
  assert.doesNotMatch(chatLine(line, 1500, [{ question: true }]).text, /\?/);
});
test('The real reply determines the lesson across the sample Sicilian, including the fork in the opening', () => {
  const line = 'e4 c5 Nf3 d6 d4 Nc6 Nc3 cxd4 Nxd4 Nf6 Be3 g6 Qd2 Bg7 O-O-O O-O'.split(' ');
  const recent = [];
  for (let i = 2; i <= line.length; i += 2) {
    const tip = chatLine(line.slice(0, i).join(' '), 1500, recent);
    assert.doesNotMatch(tip.text, /stop defending|what would you do next|undefined|moving off/i);
    assert.ok(!recent.some((x) => x.text === tip.text));
    recent.push(tip);
  }
  assert.match(recent[2].text, /d5.*knight on c6/);
  assert.match(recent[3].text, /knight on c3.*Nxd4/);
  assert.match(chatLine('e4 c5 Nf3 d6 d4 cxd4').text, /traded.*recapture on d4/);
});
test('New pins, checks, and unpinned lookalikes are verified for either color', () => {
  assert.match(chatLine('d4 Nf6 c4 e6 Nc3 Bb4').text, /pins your knight on c3.*king on e1/);
  assert.notEqual(chatLine('e4 e5 Nf3 Nc6 Bb5').topic, 'pins');
  assert.match(chatLine('e4 d5 Nf3 Nc6 Bb5').text, /pins your knight on c6.*king on e8/);
  const tip = chatLine('e4 d5 Bb5+');
  assert.match(tip.text, /gave check.*Bb5\+/);
});
test('Repeated topics rotate, but an actual forced mate overrides every focus and repetition', () => {
  const b = new Chess();
  const d = { fen: b.fen(), playedMove: { uci: 'g1f3', lineSan: ['Nf3', 'd5', 'd4', 'Nf6'] } };
  const high = lesson(d, { rating: 2000 });
  assert.match(high.text, /d5.*d4.*Nf6/);
  assert.notEqual(lesson(d, { rating: 2000, recent: [high] }).text, high.text);
  assert.equal(lesson(d, { rating: 2000, focus: 'opening', confirmed: true }).topic, 'opening');
  b.move('f3');
  b.move('e5');
  const mate = lesson(
    {
      fen: b.fen(),
      playedMove: { uci: 'g2g4', lineSan: ['g4', 'Qh4#'] },
      bestMove: { lineSan: ['e4'] },
      practical: { label: 'allows_mate' },
    },
    { error: true, paused: true, focus: 'opening', recent: Array(3).fill({ topic: 'mate' }) },
  );
  assert.match(mate.text, /mate in one.*queen.*d8/);
  assert.doesNotMatch(mate.text, /Qh4|e4/);
});
test('Why c6, why my move and a follow-up refer to three different decisions', engine, async () => {
  const base = replay('e4 c6');
  const reply = await teach({ ...base, question: 'Why c6?' });
  assert.match(reply.coach.message, /Black played c6.*Caro-Kann.*d5/);
  assert.doesNotMatch(reply.coach.message, /your c-pawn|cannot match/i);
  const mine = await teach({ ...base, question: 'Why my last move?' });
  assert.equal(mine.decision.playedMove.san, 'e4');
  const follow = await teach({
    ...base,
    question: 'Why?',
    followUp: { fen: base.currentFen, uci: reply.decision.bestMove.uci },
  });
  assert.equal(follow.decision.playedMove.uci, reply.decision.bestMove.uci);
  assert.match(follow.coach.message, /One line/);
  await assert.rejects(teach({ ...base, currentFen: new Chess().fen(), question: 'Why c6?' }), /disagree/);
});
test('Do not reveal the winning move when asked for a mate hint', engine, async () => {
  const b = new Chess();
  for (const san of ['f3', 'e5', 'g4']) b.move(san);
  const ask = (question) => teach({ currentFen: b.fen(), question });
  assert.doesNotMatch((await ask('Hint for mate in one?')).coach.message, /Qh4/);
  assert.match((await ask('Is there mate?')).coach.message, /Qh4#/);
});
test('Stockfish opponent returns a legal move at 1600 and rejects mismatched history', engine, async () => {
  const { history, currentFen: fen } = replay('e4 c5 Nf3');
  const r = await opponent({ fen, history, elo: 1600 });
  assert.equal(r.effectiveElo, 1600);
  assert.ok(new Chess(fen).move(r.move));
  await assert.rejects(opponent({ fen: new Chess().fen(), history, elo: 1600 }), /disagree/);
});
test('An actual reply can allow mate or a better move than a recapture', () => {
  const { b, history } = replay('f3 e5 g4');
  const plan = { expected: 'g4', continuation: ['Qh4#'], priority: 50 };
  const mate = withReply(plan, b, history.start, history.moves, false, { rating: 850 });
  assert.match(mate.text, /mate in one.*queen on d8/);
  assert.doesNotMatch(mate.text, /Qh4/);
  const sicilian = replay('e4 c5 Nf3 Nc6 d4 cxd4');
  const explain = (expected) =>
    withReply(
      { topic: 'position', text: 'Move', priority: 40, expected, continuation: ['Nxd4', 'Nf6', 'Nc3'] },
      sicilian.b,
      sicilian.history.start,
      sicilian.history.moves,
      false,
      { rating: 1900 },
    );
  assert.match(explain('cxd4').text, /Nxd4.*Nf6.*Nc3/);
  assert.doesNotMatch(explain('Nc6').text, /Nf6/);
});
