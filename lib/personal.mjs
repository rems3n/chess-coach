import { Chess } from 'chess.js';
import { features, describeLine } from './board-facts.mjs';
import { cue, moveTip, inspect } from './instructor.mjs';

const names = { p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king' };
function resources(d) {
  const b = new Chess(d.fen);
  const m = b.move(d.playedMove.uci);
  const san = d.playedMove.lineSan[1];
  if (!san) return {};
  const reply = b.move(san);
  const attacks = b
    .board()
    .flat()
    .filter(
      (p) =>
        p &&
        p.color === m.color &&
        'qrbn'.includes(p.type) &&
        b.attackers(p.square, reply.color).includes(reply.to),
    );
  const target = attacks.sort((a, b) => 'qrbn'.indexOf(a.type) - 'qrbn'.indexOf(b.type))[0];
  const checkers = b.attackers(
    b
      .board()
      .flat()
      .find((x) => x?.type === 'k' && x.color === m.color).square,
    reply.color,
  );
  const discovered = checkers.find((sq) => sq !== reply.to);
  const check = b.isCheckmate()
    ? 'gives checkmate'
    : discovered
      ? 'uncovers check from the ' + names[b.get(discovered).type] + ' on ' + discovered
      : b.inCheck()
        ? 'gives check'
        : '';
  const capture = reply.captured
    ? 'captures the ' +
      names[reply.captured] +
      ' on ' +
      (reply.isEnPassant() ? reply.to[0] + reply.from[1] : reply.to)
    : '';
  const threat =
    target && !b.isGameOver() ? 'attacks the ' + names[target.type] + ' on ' + target.square : '';
  const result = [capture, check, threat].filter(Boolean);
  const description = result.length ? san + ' ' + result.slice(0, 2).join(' and ') + '.' : '';
  const question = b.isCheckmate()
    ? 'Your opponent has mate in one. Which move would prevent it?'
    : discovered
      ? 'Which line opens if the ' + names[reply.piece] + ' leaves ' + reply.from + '?'
      : capture
        ? 'Your opponent can take the ' +
          names[reply.captured] +
          ' on ' +
          (reply.isEnPassant() ? reply.to[0] + reply.from[1] : reply.to) +
          '. Is there a safe reply?'
        : check
          ? 'Look for a check by the ' +
            names[reply.piece] +
            ' on ' +
            reply.from +
            '. How would you answer it?'
          : threat
            ? 'Which reply attacks your ' + names[target.type] + ' on ' + target.square + '?'
            : 'If your opponent plays ' + san + ', what is your next move?';
  return { description, question, m, reply, check };
}
export function personalTip(d, student, error) {
  if (d.uncertain)
    return 'The searches disagree here. Compare both lines in review before drawing a conclusion.';
  if (!d.playedMove) return cue(d);
  const { description, question, m, reply, check } = resources(d);
  if (!reply) return moveTip(d);
  if (reply.san.endsWith('#')) return question;
  const focus = student?.focus;
  const f = features(d.fen, d.bestMove.uci);
  const advanced = student?.rating >= 1800;
  if (error) {
    if (focus === 'time' && student.seconds != null && student.seconds < 30)
      return 'Short clock. ' + question;
    if (focus === 'calculation' && !check)
      return (
        'Calculate through ' + reply.san + '. Which of your candidates holds up after the next exchange?'
      );
    if (focus === 'loose' && f.exposed.length)
      return (
        'Before ' + m.san + ', the piece on ' + f.exposed[0] + ' was attacked and undefended. ' + question
      );
    if (focus === 'pins' && f.pinned.length)
      return 'Before ' + m.san + ', the piece on ' + f.pinned[0] + ' was pinned to your king. ' + question;
    if (focus === 'conversion' && d.bestMove.score?.value >= 180)
      return 'Check for counterplay before committing. ' + question;
    if (focus === 'fork' && f.doubleAttack.length)
      return 'Before ' + m.san + ', a move attacked two targets. Can you find it?';
    if (focus === 'defense' || check || reply.captured) return question;
    return advanced
      ? 'After ' + m.san + ', calculate ' + reply.san + '. Which alternative limits counterplay?'
      : question;
  }
  if (focus === 'calculation')
    return 'After ' + m.san + ', calculate ' + reply.san + ' and one more move for each side. What changes?';
  if (focus === 'defense' && description)
    return 'One possible reply is ' + reply.san + '. ' + description + ' How would you respond?';
  if (focus === 'strategy' && !check && !reply.captured)
    return 'After ' + m.san + ' ' + reply.san + ', which piece would you improve first?';
  if (check || reply.captured)
    return 'After ' + m.san + ', consider this possibility. ' + description + ' How would you respond?';
  return moveTip(d);
}
// Only save a verdict backed by legal continuations from the displayed position.
export async function debrief({ fen, move, rating, prediction }) {
  const d = await inspect({ fen, uci: move, rating, depth: 14 });
  const line = d.playedMove;
  const b = new Chess(fen);
  b.move(move);
  const expected = prediction ? b.move(prediction) : null;
  const reply = line.lineSan[1];
  for (const path of [line, d.bestMove]) {
    const board = new Chess(fen);
    for (const u of path.lineUci) board.move(u);
  }
  const unsure = !!d.uncertain || ['forced_loss', 'unverified'].includes(d.classification);
  return {
    played: line.san,
    reply,
    predicted: expected?.san,
    matched: expected && reply ? expected.san === reply : null,
    line: line.lineSan.slice(0, 5),
    alternative: d.bestMove.lineSan.slice(0, 5),
    evaluation: unsure ? 'uncertain' : d.practical.reasonable ? 'sound' : 'review',
    consequence: [resources(d).description, describeLine(fen, { lineUci: line.lineUci.slice(0, 5) })]
      .filter(Boolean)
      .join(' '),
    priority: d.cpLoss ?? (d.practical.reasonable ? 0 : 1000),
    prompt: unsure ? 'The verdict is unclear. Try another position.' : cue(d, rating >= 1800),
  };
}

// Choose a concrete decision quickly. This is a sample, never a diagnosis of a recurring cause.
export async function preview(games) {
  const candidates = [];
  for (const g of games) {
    try {
      const b = new Chess();
      b.loadPgn(g.pgn);
      const h = b.history({ verbose: true });
      const value = { p: 1, n: 3, b: 3, r: 5, q: 9 };
      for (let i = 0; i < h.length - 1; i++) {
        const m = h[i],
          reply = h[i + 1];
        if (m.color !== g.color[0] || new Chess(m.before).moves().length < 2) continue;
        const cost =
          (value[reply.captured] || 0) - (value[m.captured] || 0) - (value[h[i + 2]?.captured] || 0);
        const score =
          (reply.san.endsWith('#') ? 100 : reply.san.endsWith('+') ? 3 : 0) + cost + (i > 10 ? 1 : 0);
        candidates.push({
          id: g.id,
          ply: i + 1,
          fen: m.before,
          move: m.lan,
          san: m.san,
          score,
          rating: g.rating,
        });
      }
    } catch {}
  }
  let first;
  for (const c of candidates.sort((a, b) => b.score - a.score).slice(0, 3)) {
    const result = await debrief(c);
    if (result.evaluation === 'uncertain') continue;
    first ??= c;
    if (result.evaluation === 'review') return { ...c, review: true };
  }
  return first;
}
