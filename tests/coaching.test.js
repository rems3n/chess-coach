import test from 'node:test';
import assert from 'node:assert/strict';
import { intervention, scheduled } from '../public/coaching.js';
import { lesson } from '../lib/live-lesson.mjs';
import { compose } from '../public/lesson-chat.js';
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

test('A quiet knight move teaches development without suggesting a loose piece', () => {
  const plan = lesson({ fen: new Chess().fen(), playedMove: { uci: 'g1f3', lineSan: ['Nf3', 'd5'] } });
  assert.match(plan.text, /developed.*knight.*d4 and e5/i);
  assert.doesNotMatch(plan.text, /undefended/);
});

test('Only verified options can reach chat even if the language model makes a claim', async () => {
  const plan = { text: 'Verified lesson', priority: 50, alternatives: [{ text: 'Verified alternative' }] };
  const ai = (answer) => ({
    availability: async () => 'available',
    create: async () => ({ prompt: async () => answer, destroy() {} }),
  });
  assert.equal((await compose(plan, {}, ai('{"id":1,"text":"fake mate"}'))).text, 'Verified alternative');
  assert.equal(await compose(plan, {}, ai('{"id":99}')), plan);
  assert.equal(await compose(plan, {}, ai('Invalid')), plan);
  assert.equal(await compose(plan, {}, null), plan);
});

test('Checking deflection identifies the defender, target and concrete alternative', () => {
  const plan = lesson(
    {
      fen: '4r2k/1p1b2pp/p7/2qn1pN1/8/2N5/PPPQ2PP/R4K2 w - - 0 21',
      playedMove: { uci: 'd2d5', lineSan: ['Qxd5', 'Bb5+', 'Nxb5', 'Qxd5'] },
      bestMove: { lineSan: ['Nf7+', 'Kg8', 'Nh6+'] },
      practical: { label: 'evaluation' },
    },
    { error: true },
  );
  assert.match(plan.text, /Bb5\+.*Nxb5.*knight no longer guards d5.*queen on d5.*Nf7\+/);
});

test('Losing a rook with check gets a concrete explanation even in a repeated topic', () => {
  const plan = lesson(
    {
      fen: '8/1p5k/6pP/p7/2q5/6NP/PP3RK1/8 w - - 4 38',
      playedMove: { uci: 'f2f7', lineSan: ['Rf7+', 'Qxf7'] },
      bestMove: { lineSan: ['b3', 'Qd5+'] },
      practical: { label: 'evaluation' },
    },
    { error: true, recent: [{ topic: 'loose', question: true }] },
  );
  assert.match(plan.text, /Qxf7 takes your rook on f7.*b3/);
});

test('A generated question is limited to verified anchors, with a safe fallback', async () => {
  const plan = { text: 'Your knight now supports d4.', priority: 90, topic: 'opening' };
  const model = (question) => ({
    availability: async () => 'available',
    create: async () => ({ prompt: async () => JSON.stringify({ id: 0, question }), destroy() {} }),
  });
  const safe = 'How could you support d4?';
  assert.equal((await compose(plan, {}, model(safe))).text, plan.text + ' ' + safe);
  for (const q of ['How could you support g7?', 'You lost a queen!', 'Why is your knight hanging?']) {
    assert.equal((await compose(plan, {}, model(q))).text, plan.text);
  }
  assert.equal((await compose(plan, { recent: [{ question: true }] }, model(safe))).text, plan.text);
});
