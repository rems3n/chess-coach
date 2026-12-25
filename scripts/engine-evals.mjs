import { Chess } from 'chess.js';
import fs from 'node:fs';
import { teach } from '../lib/instructor.mjs';
import { closePool } from '../lib/stockfish.mjs';
import assert from 'node:assert/strict';
const cases = JSON.parse(fs.readFileSync(new URL('../evals/coach-cases.json', import.meta.url))).cases;
let failed = 0;
for (const t of cases) {
  try {
    const b = new Chess(t.fen);
    let lastDecisionContext;
    for (const san of t.moves || []) {
      const m = b.move(san);
      if (san === t.lastDecisionMove || (!t.lastDecisionMove && m.color === (t.studentColor || 'w')[0]))
        lastDecisionContext = { fenBefore: m.before, moveSan: m.san, moveUci: m.lan };
    }
    const { coach, decision } = await teach({ ...t, currentFen: b.fen(), lastDecisionContext });
    if (['assessment', 'ask_only'].includes(t.mode) && !t.question) assert(!coach.intervene);
    if (t.question) {
      assert(coach.message.length > 10);
      assert.doesNotMatch(coach.message, /cannot match/i);
    } else assert(!coach.intervene);
    if (['opening-reasonable-e4', 'retry-awareness'].includes(t.id))
      assert.equal(decision?.playedMove.san, 'Nf3');
    if (t.id === 'opening-reasonable-e4') {
      assert.match(coach.message, /reasonable|uncertain/i);
      assert.match(coach.message, /e5/);
    }
    if (t.id === 'opening-pin-claim') assert.match(coach.message, /No absolute pin/);
    if (t.id === 'direct-clarification') assert.match(coach.message, /Which capture/);
    if (t.challengeSan) assert.equal(decision?.playedMove?.san, t.challengeSan);
    if (t.expect?.noPause) assert(!coach.pause_game);
    if (decision)
      for (const line of [...decision.topCandidates, decision.playedMove].filter(Boolean)) {
        const board = new Chess(decision.fen);
        for (const move of line.lineSan) board.move(move);
      }
    console.log('PASS', t.id, coach.message.slice(0, 75));
  } catch (e) {
    failed++;
    console.error('FAIL', t.id, e.message);
  }
}
closePool();
console.log({ suite: 'Engine grounding and response smoke tests', total: cases.length, failed });
if (failed) process.exitCode = 1;
