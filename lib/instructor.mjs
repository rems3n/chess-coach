import { Chess } from 'chess.js';
import { withEngine } from './stockfish.mjs';
import { compare } from './game-analysis.mjs';

import { legalMove, side, other, names, pin, detail, explain, describeLine } from './board-facts.mjs';
import { lesson as liveLesson, movePurpose } from './live-lesson.mjs';
export { explain };
export async function inspect({ fen, uci, rating, history, depth = 13 }) {
  const b = new Chess(fen);
  if (uci && !legalMove(b, uci)) throw Error('That move is not legal here.');
  return withEngine('coach', async (engine) => {
    const d = await compare(engine, fen, uci, rating, depth, history);
    if (uci && d.playedMove.uci !== d.bestMove.uci && d.classification !== 'already_lost') {
      const deep = await compare(engine, fen, uci, rating, Math.min(depth + 2, 16), history);
      const warning = (x) => ['mistake', 'blunder'].includes(x.classification);
      deep.uncertain = deep.practical.reasonable !== d.practical.reasonable || warning(deep) !== warning(d);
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
  if (d.bestMove.san.endsWith('#')) {
    const target = legalMove(new Chess(d.fen), d.bestMove.uci);
    return (
      'There is mate in one. Look for a check from the piece on ' + target.from + ' that leaves no escape.'
    );
  }
  if (d.bestMove.san.includes('+'))
    return 'Which check limits the opponent’s choices? Calculate their best defense.';
  if (d.bestMove.san.includes('x'))
    return 'Compare the captures and calculate the recapture before choosing.';
  const piece = legalMove(new Chess(d.fen), d.bestMove.uci);
  const names = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  return (
    'Look at the ' +
    names[piece.piece] +
    ' on ' +
    piece.from +
    '. ' +
    (advanced
      ? 'Compare two candidate squares and calculate the strongest reply to each.'
      : 'Which available square would make it more useful?')
  );
}
function lastMove(history, current) {
  if (!history?.moves?.length) return null;
  const b = new Chess(history.start);
  let m;
  for (const u of history.moves) m = b.move(u);
  if (b.fen() !== current) throw Error('Position and history disagree');
  return m;
}
function historyAt(history, fen) {
  if (!history?.moves?.length) return;
  const b = new Chess(history.start);
  if (b.fen() === fen) return { start: history.start, moves: [] };
  for (const [i, u] of history.moves.entries()) {
    b.move(u);
    if (b.fen() === fen) return { ...history, moves: history.moves.slice(0, i + 1) };
  }
}
export async function teach(body) {
  const q = String(body.question || body.messages?.at(-1)?.text || '')
    .trim()
    .slice(0, 500);
  const prev = body.lastDecisionContext;
  const current = body.currentFen || body.fen || body.fenBefore;
  const p = body.studentProfile || {},
    r = Number(p.currentRating) || 1000;
  const teaching = { rating: r, focus: p.focusId, confirmed: !!p.pattern?.confirmed, recent: body.recent };
  const hint = body.hint || /hint|without telling|no spoiler|don.t tell me/i.test(q);
  const follow =
    /^(?:why|why (?:is )?(?:that|it|this)|explain(?: that| more)?|what happens next|then what|show me the line)[?!. ]*$/i.test(
      q,
    );
  const tokens =
    q.match(
      /\b(?:[a-h][1-8][a-h][1-8][qrbn]?|[KQRBN][a-h1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?(?!\w)/g,
    ) || [];
  const token = tokens[0];
  const last = lastMove(body.history, current);
  const anchor = follow && body.followUp;
  const scoped =
    anchor &&
    [current, prev?.fenBefore, last?.before].includes(anchor.fen) &&
    legalMove(new Chess(anchor.fen), anchor.uci);
  const before =
    !scoped &&
    prev?.fenBefore &&
    (/my last|my previous|my move|last decision|what did i miss|what went wrong|why was that (bad|wrong)|why (?:a )?(?:mistake|blunder)/i.test(
      q,
    ) ||
      (prev.moveSan && tokens.includes(prev.moveSan) && /\bwas\b|instead of|earlier|why|explain/i.test(q)) ||
      (follow && !token));
  let fen = scoped ? anchor.fen : before ? prev.fenBefore : current;
  const b = new Chess(fen);
  const response = (message, decision = null) => ({
    coach: { intervene: !!message, message, pause_game: false, profile_updates: [] },
    decision,
    model: 'Stockfish',
  });
  if (!q && body.event !== 'takeback' && !body.hint) return response('');
  if (body.event === 'takeback')
    return response('Choose a different candidate and predict the reply before moving.');
  // Resolve historical SAN on the position before the move, not the next turn.
  const lastNamed = last && [last.lan, last.san.replace(/[+#]$/, '')].includes(token?.replace(/[+#]$/, ''));
  const askingAboutReply =
    /\b(?:opponent|black|white|they|he|she)\b.*(?:play|move|do|mean)|last move|just play|previous move/i.test(
      q,
    );
  if (
    !before &&
    !scoped &&
    !hint &&
    last &&
    ((lastNamed && /why|explain|purpose|point|mean|just play/i.test(q) && !/why not|instead of/i.test(q)) ||
      (!token && askingAboutReply && !/should|could|will|would/i.test(q)))
  ) {
    const intro = side(last.color) + ' played ' + last.san + '. ' + movePurpose(last);
    if (b.isGameOver()) return response(intro);
    const answer = await inspect({ fen: current, history: body.history, rating: r, depth: 11 });
    const line = answer.bestMove.lineSan.slice(0, r >= 1800 ? 5 : r < 1100 ? 1 : 3).join(' ');
    return response(
      intro + (r < 1100 ? ' Now look at ' : ' One possible continuation is ') + line + '.',
      answer,
    );
  }
  if (b.isGameOver())
    return response(
      b.isCheckmate()
        ? side(b.turn()) + ' is checkmated. Rewind one move to examine the attack.'
        : 'The position is drawn.',
    );
  if (hint && !token && !body.uci) {
    const d = await inspect({ fen, rating: r, history: historyAt(body.history, fen) });
    return response(cue(d, r >= 1800));
  }
  if (
    !before &&
    !token &&
    /my (weak|mistakes|games|training|focus|pattern|progress)|work on|keep (missing|losing)|improve at/i.test(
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
  if (sq && !tokens.some((t) => t !== sq) && /attack|defend|protect|hang/i.test(q)) {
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
  if (/take there|which piece\?/i.test(q) && !sq)
    return response('Which capture do you mean? Enter the move in notation or play it on the board.');
  let candidate = scoped ? scoped.lan : body.uci || null;
  if (!candidate && token && !fact) {
    const captures = ms.filter((m) => m.to === token && m.captured);
    if (/take |capture /i.test(q) && captures.length > 1)
      return response(
        'You can capture on ' + token + ' with ' + names(captures) + '. Which capture should we examine?',
      );
    if (/take |capture /i.test(q) && captures.length === 1) candidate = captures[0].lan;
    else candidate = legalMove(b, token)?.lan;
    if (!candidate && prev?.moveSan === token && !/legal|now|here/i.test(q)) {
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
  if (!hint && /(compare|versus| vs | or |instead of)/i.test(q) && tokens.length >= 2 && candidate) {
    const otherCandidate = legalMove(new Chess(fen), tokens[1]);
    if (!otherCandidate)
      return response(
        tokens[1] + ' is not legal in this position. Choose a second move to compare with ' + token + '.',
      );
    if (otherCandidate.lan !== candidate) {
      const pair = [];
      for (const u of [candidate, otherCandidate.lan]) {
        const dec = await inspect({
          fen,
          uci: u,
          rating: r,
          depth: 12,
          history: historyAt(body.history, fen),
        });
        const line = dec.playedMove;
        const verdict = dec.uncertain
          ? 'Unclear.'
          : dec.practical.reasonable
            ? 'Playable.'
            : 'Compare the reply against the engine’s first choice.';
        const n = r < 1100 ? 2 : r < 1800 ? 4 : 7;
        const shown = { ...line, lineUci: line.lineUci.slice(0, n) };
        pair.push({
          dec,
          text:
            line.lineSan.slice(0, n).join(' ') +
            ' — ' +
            verdict +
            ' ' +
            (r < 1100 ? movePurpose(legalMove(new Chess(fen), u)) : describeLine(fen, shown)),
        });
      }
      return response(
        pair.map((x) => x.text).join('\n') +
          '\nBefore choosing, compare king safety and piece activity in the two final positions.',
        pair[0].dec,
      );
    }
  }
  if (!hint && /\b(mate|checkmate)\b/i.test(q) && !candidate) {
    const mates = ms.filter((m) => m.san.endsWith('#'));
    if (mates.length) return response('Mate in one: ' + names(mates) + '. The king has no legal escape.');
  }

  const d = await inspect({
    fen,
    uci: candidate,
    rating: r,
    history: historyAt(body.history, fen),
  });
  if (hint) return response(cue(d, r >= 1800));
  if (scoped) {
    const line = d.playedMove;
    const n = r < 1100 ? 2 : r < 1800 ? 4 : 7;
    const moves = line.lineSan.slice(0, n);
    const result = describeLine(fen, { ...line, lineUci: line.lineUci.slice(0, n) });
    return response(explain(d) + ' One line is ' + moves.join(' ') + '. ' + result, d);
  }
  if (before && d.playedMove && !/compare|alternatives|mate\b|how should i think|slightly worse/i.test(q)) {
    const error =
      !d.uncertain && !d.practical.reasonable && ['blunder', 'mistake'].includes(d.classification);
    const plan = liveLesson(d, { ...teaching, error });
    const reply = last && last.before === new Chess(fen).move(candidate).after ? last : null;
    const contrast =
      reply && plan.expected && plan.expected !== reply.san
        ? ' In the game, ' +
          side(reply.color) +
          ' played ' +
          reply.san +
          '. Stockfish examined ' +
          plan.expected +
          ' instead.'
        : '';
    const san = d.playedMove.san;
    const verdict = d.uncertain
      ? 'The evaluation of ' + san + ' is uncertain. '
      : d.practical.reasonable
        ? san + ' was a reasonable choice. '
        : error
          ? san + ' was a ' + d.classification + '. '
          : d.classification === 'inaccuracy'
            ? san + ' was inaccurate. '
            : 'After ' + san + ', consider the position. ';
    return response(verdict + plan.text + contrast, d);
  }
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
  // Prioritize undefended targets, then higher-value pieces. Report attacks,
  // not a material loss, since a pin or counterattack may change the outcome.
  const priority = (x) => (candidateBoard.isAttacked(x.square, x.color) ? 0 : 10) + 'pnbrq'.indexOf(x.type);
  const target = vulnerable.sort((a, b) => priority(b) - priority(a))[0];
  let pressure = '';
  if (plan && b.inCheck()) pressure = side(b.turn()) + ' must answer check first. ';
  else if (plan && target) {
    const sq = target.square;
    const attackers = candidateBoard.attackers(sq, other(target.color));
    const defenders = candidateBoard.attackers(sq, target.color);
    pressure =
      side(other(target.color)) +
      ' attacks ' +
      sq +
      ' from ' +
      attackers.join(', ') +
      '. ' +
      (defenders.length
        ? side(target.color) + ' covers it from ' + defenders.join(', ') + '. '
        : 'It has no defender. ');
  } else if (plan) pressure = 'No piece or pawn is under direct attack for ' + side(b.turn()) + '. ';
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
  const line = d.playedMove || d.bestMove;
  const error =
    d.playedMove &&
    !d.uncertain &&
    !d.practical.reasonable &&
    ['blunder', 'mistake'].includes(d.classification);
  if (error) return response(liveLesson(d, { ...teaching, error: true }).text, d);
  const purpose = movePurpose(legalMove(candidateBoard, line.uci));
  const limit = r < 1100 ? 2 : r < 1800 ? 4 : 7;
  const choices = /compare|alternative|candidate|option/i.test(q) || (r >= 1800 && !candidate);
  const otherLine = top.find((x) => x.uci !== line.uci);
  const continuation = line.lineSan.slice(0, limit).join(' ');
  const extra =
    choices && otherLine ? ' Compare with ' + otherLine.lineSan.slice(0, limit).join(' ') + '.' : '';
  const reason = r < 1100 || plan ? purpose : explain(d);
  return response(
    lead +
      fact +
      pressure +
      lesson +
      intro +
      reason +
      (line.lineSan.length > 1 ? ' One line is ' + continuation + '.' : '') +
      extra,
    d,
  );
}
