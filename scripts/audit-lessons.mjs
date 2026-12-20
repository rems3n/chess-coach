// Reproducible sample of both plausible moves and actual mistakes from open puzzle positions.
// Pass a private JSON array of {fen, move, rating, focus} to evaluate consented decisions instead.
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { inspect } from '../lib/instructor.mjs';
import { personalTip } from '../lib/personal.mjs';
import { closePool } from '../lib/stockfish.mjs';

const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
function sample() {
  const bank = Array.from({ length: 6 }, (_, i) => read('public/drills' + i + '.json')).flat();
  return Array.from({ length: 100 }, (_, i) => {
    const [, fen, line] = bank[(i * 139 + 17) % bank.length];
    const b = new Chess(fen);
    const [a, c] = line.split(' ');
    if (i % 2) b.move(a);
    const move = i % 2 ? c : a;
    return {
      fen: b.fen(),
      move,
      rating: [800, 1200, 1500, 1800, 2100][i % 5],
      focus: ['calculation', 'loose', 'defense', 'pins', 'conversion', 'fork', 'strategy'][i % 7],
    };
  });
}
const source = process.argv[2] ? read(process.argv[2]) : sample();
let passed = 0,
  uncertain = 0;
for (const [i, { fen, move, rating, focus }] of source.entries()) {
  try {
    const d = await inspect({ fen, uci: move, rating, depth: 11 });
    if (d.uncertain) uncertain++;
    for (const l of [d.bestMove, d.playedMove]) {
      const board = new Chess(fen);
      if (!l.lineUci.length || l.lineUci[0] !== l.uci) throw Error('Incomplete variation');
      for (const [k, u] of l.lineUci.entries())
        if (board.move(u).san !== l.lineSan[k]) throw Error('Move notation mismatch');
    }
    const prompt = personalTip(d, { rating, focus }, !d.practical.reasonable);
    console.log(
      JSON.stringify({
        id: i + 1,
        fen,
        rating,
        move,
        focus,
        prompt,
        played: d.playedMove.lineSan,
        alternative: d.bestMove.lineSan,
        accurate: null,
        relevant: null,
        appropriateLevel: null,
        actionable: null,
        reviewerNotes: '',
      }),
    );
    passed++;
  } catch (e) {
    console.error(i + 1, e.message);
  }
}
closePool();
console.error({ passed, total: source.length, uncertain });
if (passed !== source.length) process.exitCode = 1;
