import test from 'node:test';
import assert from 'node:assert/strict';
import { intervention, scheduled } from '../public/coaching.js';
import { moveTip } from '../lib/instructor.mjs';
import { Chess } from 'chess.js';

const decision = (classification, reasonable = false) => ({
  classification,
  playedMove: {},
  practical: { reasonable },
});

test('Quiet coaching reserves interruptions for verified blunders', () => {
  const mistake = decision('mistake'),
    blunder = decision('blunder');
  assert.equal(intervention('minimal', 0, mistake).shouldIntervene, false);
  assert.equal(intervention('minimal', 0, blunder).shouldIntervene, true);
  assert.equal(intervention('normal', 0, mistake).shouldIntervene, true);
  for (const mode of ['normal', 'minimal', 'regular', 'frequent']) {
    assert.equal(intervention(mode, 0, decision('blunder', true)).shouldIntervene, false);
    assert.equal(intervention(mode, 0, { ...blunder, uncertain: true }).shouldIntervene, false);
  }
  for (const mode of ['ask_only', 'assessment'])
    assert.equal(intervention(mode, 0, blunder).shouldIntervene, false);
});

test('Frequent feedback follows student turns on either side and only flags errors for pauses', () => {
  for (const first of [0, 1]) {
    for (let n = 1; n <= 15; n++) {
      const ply = first + (n - 1) * 2;
      assert.equal(scheduled('frequent', ply), n % 3 === 0);
      assert.equal(scheduled('regular', ply), n % 5 === 0);
      assert.deepEqual(intervention('every', ply, decision('best_or_near_best', true)), {
        shouldIntervene: true,
        error: false,
      });
      assert.equal(intervention('frequent', ply, decision('mistake')).error, true);
    }
  }
});

test('Feedback describes a concrete move and keeps the engine reply hypothetical', () => {
  const prompt = moveTip({ fen: new Chess().fen(), playedMove: { uci: 'g1f3', lineSan: ['Nf3', 'd5'] } });
  assert.match(prompt, /Nf3 controls d4 and e5/);
  assert.match(prompt, /If your opponent plays d5/);
});
