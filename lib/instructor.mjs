import { Chess } from 'chess.js';
import { withEngine } from './stockfish.mjs';
import { compare } from './game-analysis.mjs';

import { legalMove, side, other, names, pin, detail, explain, describeLine } from './board-facts.mjs';
import { question } from '../public/coaching.js';
export { explain };
export async function inspect({ fen, uci, rating, history, depth = 13 }) {
  const b = new Chess(fen);
  if (uci && !legalMove(b, uci)) throw Error('That move is not legal here.');
  return withEngine('coach', async (engine) => {
    const d = await compare(engine, fen, uci, rating, depth, history);
    if (uci && d.playedMove.uci !== d.bestMove.uci && (d.cpLoss == null || d.cpLoss < 120)) {
      const deep = await compare(engine, fen, uci, rating, Math.min(depth + 2, 16), history);
      deep.uncertain = deep.practical.reasonable !== d.practical.reasonable;
      return deep;
    }
    return d;
  });
}
export function cue(d, advanced = false) {
  if (d.playedMove?.lineSan[1]?.endsWith('#'))
    return 'Can your opponent give mate on the next move? Find the escape squares first.';
  if (new Chess(d.fen).inCheck())
    return 'You are in check. Compare captures, blocks and king moves. Which survives the next check?';
  if (d.playedMove?.lineSan[1]?.endsWith('+')) return 'Look for a check in reply. Where will your king go?';
  if (d.bestMove.san.includes('+'))
    return 'Which check limits the opponent’s choices? Calculate their best defense.';
  if (d.bestMove.san.includes('x'))
    return 'Compare the captures and calculate the recapture before choosing.';
  return advanced
    ? 'Compare two candidate plans. Which leaves the opponent the least counterplay?'
    : 'Which piece could do more? First look for a threat from the other side.';
}
export function moveTip(d) {
  const b = new Chess(d.fen),
    m = legalMove(b, d.playedMove.uci);
  const fact = detail(b, m);
  const reply = d.playedMove.lineSan[1];
  if (!reply) return fact;
  if (reply.endsWith('#')) return fact + ' Can you spot the mating reply?';
  if (reply.endsWith('+')) return fact + ' Find a check in reply. How would you meet it?';
  if (reply.includes('x'))
    return (
      fact +
      ' Calculate the possible capture on ' +
      reply.split('x')[1].slice(0, 2) +
      '. Who comes out ahead?'
    );
  if (m.captured || m.san.includes('+') || m.san.startsWith('O-O')) return fact + ' ' + question(m);
  return fact + ' If your opponent plays ' + reply + ', what would you do next?';
}
export async function teach(body) {
  const q = String(body.question || body.messages?.at(-1)?.text || '')
    .trim()
    .slice(0, 500);
  const prev = body.lastDecisionContext;
  let fen = body.currentFen || body.fen || body.fenBefore;
  const before =
    prev?.fenBefore &&
    (/my last|my previous|my move|previous move|just played|earlier|last decision/i.test(q) ||
      (/\bwas\b|instead of/i.test(q) && q.includes(prev.moveSan)));
  if (before) fen = prev.fenBefore;
  const b = new Chess(fen),
    p = body.studentProfile || {},
    r = Number(p.currentRating) || 1500;
  const response = (message, decision = null) => ({
    coach: { intervene: !!message, message, pause_game: false, profile_updates: [] },
    decision,
    model: 'Stockfish',
  });
  if (!q && body.event !== 'takeback' && !body.hint) return response('');
  if (body.event === 'takeback')
    return response('Choose a different candidate and predict the reply before moving.');
  if (b.isGameOver())
    return response(
      b.isCheckmate()
        ? side(b.turn()) + ' is checkmated. Rewind one move to examine the attack.'
        : 'The position is drawn.',
    );
  if (
    /my (weak|mistake|game|training|focus|pattern|progress)|work on|keep (missing|losing)|improve at/i.test(
      q,
    ) &&
    p.focus
  ) {
    const ev = p.pattern;
    const evidence = ev?.confirmed
      ? 'You missed ' + ev.misses + ' of ' + ev.count + ' opportunities across ' + ev.games + ' games. '
      : 'This is a starting exercise. I need more reviewed games before calling it a recurring issue. ';
    return response(
      'Your ' +
        p.track +
        ' focus is ' +
        p.focus.toLowerCase() +
        '. ' +
        evidence +
        p.action +
        ' Open Progress to revisit the moves.',
    );
  }
  const ms = b.moves({ verbose: true }),
    sq = q.match(/\b[a-h][1-8]\b/i)?.[0]?.toLowerCase();
  let fact = '';
  if (sq && /pinned|pin\b/i.test(q)) return response(pin(b, sq));
  if (sq && /attack|defend|protect|hang/i.test(q)) {
    const color = b.get(sq)?.color || b.turn(),
      op = other(color);
    const a = b.attackers(sq, op),
      protect = b.attackers(sq, color);
    const defending = /defend|protect/i.test(q);
    const attackers = a.length
      ? side(op) + ' attacks ' + sq + ' from ' + a.join(', ') + '. '
      : side(op) + ' has no attacks on ' + sq + '. ';
    const defenders = protect.length
      ? side(color) + ' covers ' + sq + ' from ' + protect.join(', ') + '. '
      : side(color) + ' has no defenders on ' + sq + '. ';
    fact =
      (/hang/i.test(q) ? '' : (defending ? protect : a).length ? 'Yes. ' : 'No. ') + attackers + defenders;
    if (!/choice|candidate|recommend|play|move|option/i.test(q)) return response(fact);
  }
  if (/castle|castling/i.test(q) && !/castled/i.test(q)) {
    const castle = ms.filter((m) => m.isKingsideCastle() || m.isQueensideCastle());
    return response(
      castle.length
        ? 'Available now: ' + names(castle) + '.'
        : b.inCheck()
          ? 'You cannot castle while in check.'
          : 'No castling move is legal. Check castling rights, the path to the rook and any attacks on the king’s path.',
    );
  }
  if (/legal|castle|castled/i.test(q) && /check|capture|legal/i.test(q) && !/is .{1,6} legal/i.test(q))
    return response(
      (/castled/i.test(q) && prev?.moveSan?.startsWith('O-O')
        ? detail(new Chess(prev.fenBefore), legalMove(new Chess(prev.fenBefore), prev.moveSan)) + ' '
        : '') +
        side(b.turn()) +
        ' to move. Legal checks: ' +
        names(ms.filter((m) => /[+#]/.test(m.san))) +
        '. Legal captures: ' +
        names(ms.filter((m) => m.captured)) +
        '.',
    );
  if (/take there|which piece\\?/i.test(q) && !sq)
    return response('Which capture do you mean? Enter the move in notation or play it on the board.');
  const tokens =
    q.match(/\b(?:[KQRBN][a-h1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?/g) ||
    [];
  const token = tokens[0];
  let candidate = body.uci || null;
  if (!candidate && token && !fact) {
    const captures = ms.filter((m) => m.to === token && m.captured);
    if (/take |capture /i.test(q) && captures.length === 1) candidate = captures[0].lan;
    else candidate = legalMove(b, token)?.lan;
    if (!candidate && prev?.moveSan === token) {
      fen = prev.fenBefore;
      candidate = prev.moveUci;
    }
    if (!candidate)
      return response(
        'I cannot match ' +
          token +
          ' to a legal move on this board. Select the position or enter the move with its starting square.',
      );
  }
  if (!candidate && before) candidate = prev.moveUci;
  if (candidate && /is .{1,6} legal/i.test(q))
    return response('Yes. ' + detail(new Chess(fen), legalMove(new Chess(fen), candidate)));
  if (/(compare|versus| vs | or |instead of)/i.test(q) && tokens.length >= 2 && candidate) {
    const otherCandidate = legalMove(new Chess(fen), tokens[1]);
    if (otherCandidate && otherCandidate.lan !== candidate) {
      const pair = [];
      for (const u of [candidate, otherCandidate.lan]) {
        const dec = await inspect({ fen, uci: u, rating: r, depth: 14 });
        const line = dec.playedMove;
        const verdict = dec.uncertain
          ? 'Unclear.'
          : dec.practical.reasonable
            ? 'Playable.'
            : 'Compare the reply against the engine’s first choice.';
        pair.push({ dec, text: line.lineSan.join(' ') + ' — ' + verdict + ' ' + describeLine(fen, line) });
      }
      return response(
        pair.map((x) => x.text).join('\n') +
          '\nBefore choosing, compare king safety and piece activity in the two final positions.',
        pair[0].dec,
      );
    }
  }
  if (/\b(mate|checkmate)\b/i.test(q) && !candidate) {
    const mates = ms.filter((m) => m.san.endsWith('#'));
    if (mates.length) return response('Mate in one: ' + names(mates) + '. The king has no legal escape.');
  }

  const d = await inspect({
    fen,
    uci: candidate,
    rating: r,
    history: fen === body.currentFen ? body.history : null,
  });
  if (body.hint || /hint|without telling|no spoiler/i.test(q)) return response(cue(d, r > 1850));
  const top = d.topCandidates;
  if (/\b(mate|checkmate)\b/i.test(q)) {
    const sc = (d.playedMove || d.bestMove).score;
    const label =
      sc?.type === 'mate'
        ? (sc.value < 0 ? side(other(b.turn())) : side(b.turn())) +
          ' has a forced mate in ' +
          Math.abs(sc.value) +
          '. '
        : 'I did not find a forced mate at this depth. ';
    return response(label + (d.playedMove || d.bestMove).lineSan.join(' '), d);
  }
  if (/how should i think|slightly worse/i.test(q))
    return response(
      'A small engine difference is rarely enough to discard a plan. Calculate the most forcing reply to each candidate, then prefer the position you can explain and play confidently. Compare ' +
        top
          .slice(0, 2)
          .map((x) => x.lineSan.slice(0, 3).join(' '))
          .join(' with ') +
        '.',
      d,
    );
  if (
    /tactical fact|tactically critical/i.test(q) &&
    !d.forcingOpportunity &&
    !d.bestMove.lineSan[1]?.match(/[+#x]/)
  )
    return response(
      'I see no immediate forcing move in the leading line. ' +
        explain(d) +
        ' Check the other side’s forcing replies before continuing development.',
      d,
    );
  const candidateBoard = new Chess(d.fen);
  const vulnerable = candidateBoard
    .board()
    .flat()
    .filter(
      (x) =>
        x &&
        x.color === candidateBoard.turn() &&
        x.type !== 'k' &&
        candidateBoard.isAttacked(x.square, other(x.color)),
    );
  const plan = /threat|danger|attack|thinking|plan|strateg|positional|tradeoff/i.test(q);
  const pressure = plan
    ? vulnerable.length
      ? 'Your pieces or pawns on ' +
        vulnerable.map((x) => x.square).join(', ') +
        ' are attacked. Check the defenders before changing the pawn structure. '
      : 'None of your pieces or pawns are under direct attack. Compare piece activity and the next pawn break. '
    : '';
  const lesson = /took back|retry/i.test(q)
    ? 'On a retry, predict the reply first. You will test this again without help. '
    : '';
  const lead =
    body.recentMoves?.length && !before && /just play|last move/i.test(q)
      ? 'Last move: ' + body.recentMoves.at(-1) + '. '
      : '';
  const intro = d.playedMove
    ? d.uncertain
      ? 'The searches disagree. Compare both lines. '
      : d.practical.reasonable
        ? 'That is a reasonable choice. '
        : d.practical.label === 'forced_loss'
          ? 'Both lines face forced mate. '
          : 'Check the opponent’s strongest reply. '
    : '';
  const limit = r < 1100 ? 2 : r < 1800 ? 4 : 7;
  const lines = top
    .slice(0, r >= 1800 ? 3 : 2)
    .map((x) => x.lineSan.slice(0, limit).join(' '))
    .join('  /  ');
  const focus = {
    'Defensive awareness': 'Before moving, name one threat you have ruled out.',
    Calculation: 'Calculate one move past the first capture.',
    Conversion: 'Which exchange would reduce counterplay?',
    'Endgame technique': 'Compare king activity at the end of both lines.',
    'Positional play': 'Which of your pieces has the fewest useful squares?',
    'Time pressure': 'Use a short check, capture and threat scan.',
    'Opening decisions': 'Where can you develop with tempo?',
    'Board vision': 'Count the attackers and defenders of your destination.',
    'Forcing moves': 'Look for a forcing move by either side.',
  }[p.focus];
  const follow =
    r < 1100
      ? 'Which piece is attacked after the reply?'
      : r < 1800
        ? 'Which reply would change your choice?'
        : 'Evaluate the final position of each line. What is the opponent’s most active plan?';
  return response(
    lead +
      fact +
      pressure +
      lesson +
      intro +
      explain(d) +
      (top.length > 1 ? ' Compare ' + lines + '. ' : ' ') +
      (focus || follow),
    d,
  );
}
