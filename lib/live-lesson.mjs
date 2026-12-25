import { Chess } from 'chess.js';
import { detail, features, legalMove, side, other } from './board-facts.mjs';

const names = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const weight = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const pieces = (b) => b.board().flat().filter(Boolean);
const short = (b) => b.fen().split(' ').slice(0, 4).join(' ');
const book = new Map();
function register(moves, text) {
  const b = new Chess();
  for (const san of moves.split(' ')) b.move(san);
  book.set(short(b), text);
}
// Match actual positions, including transpositions. Never assume a book reply.
register('e4', 'Your pawn controls d5 and f5. Moving it also clears the diagonal for your bishop on f1.');
register(
  'e4 c5',
  'The Sicilian Defense challenges d4 from the flank. If White plays d4, your c-pawn can trade for a central pawn.',
);
register(
  'e4 c5 Nf3',
  'In the Sicilian, your knight on f3 supports d4. If the c-pawn takes there after d4, the knight can recapture without bringing your queen out.',
);
register(
  'e4 c5 Nf3 d6',
  'Your pawn on d6 covers e5 and opens the diagonal for your bishop on c8. Watch for White to challenge c5 with d4.',
);
register(
  'e4 c5 Nf3 d6 d4',
  'You’ve challenged the c5 pawn. After ...cxd4, Nxd4 would put your knight in the center and keep your queen at home.',
);
register(
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4',
  'In this Open Sicilian position, your knight is active on d4. Black still has both central pawns, so watch for a pawn push that could drive the knight away.',
);
register(
  'd4',
  'Your d-pawn controls e5 and opens a path for the bishop on c1. The queen still protects the pawn along the d-file.',
);
register(
  'e4 e5',
  'Your pawn mirrors White’s control of the center. Developing a knight to c6 would defend e5 if White attacks it.',
);
register(
  'e4 e5 Nf3',
  'Your knight develops with a threat against e5. Look at how Black protects the pawn before choosing where to put your bishop.',
);
register(
  'e4 e5 Nf3 Nc6',
  'Your knight defends e5 while developing. That leaves the d-pawn free to move later.',
);
register(
  'e4 e5 Nf3 Nc6 Bc4',
  'In the Italian Game your bishop points at f7, defended only by the king. You’ve also cleared the path to castle.',
);
register(
  'e4 e5 Nf3 Nc6 Bb5',
  'In the Ruy Lopez your bishop attacks the knight that protects e5. Before trading, check how Black could recover a pawn.',
);
register(
  'd4 d5 c4',
  'The Queen’s Gambit challenges d5 with a flank pawn. If Black takes on c4, the d-pawn no longer controls e4.',
);
register(
  'e4 e6',
  'In the French Defense your e-pawn supports a future ...d5. The trade-off is a narrower diagonal for your bishop on c8.',
);
register(
  'e4 c6',
  'In the Caro-Kann your c-pawn prepares ...d5 while keeping the c8 bishop’s diagonal open once the d-pawn moves.',
);
// The book describes the mover. Use neutral language in chat about the opponent.
export function movePurpose(m) {
  const text = book.get(short(new Chess(m.after)));
  if (!text) return detail(new Chess(m.before), m);
  return text
    .replace(/\byour\b/gi, side(m.color) + '’s')
    .replace(/You’ve/g, side(m.color) + ' has')
    .replace(/\byou\b/gi, side(m.color));
}
function lineMoves(fen, line) {
  const b = new Chess(fen),
    list = [];
  for (const san of line?.lineSan?.slice(0, 6) || []) {
    try {
      list.push(b.move(san, { strict: true }));
    } catch {
      break;
    }
  }
  return list;
}
function attacks(b, color, from) {
  return pieces(b)
    .filter((p) => p.color !== color && p.type !== 'k' && b.attackers(p.square, color).includes(from))
    .sort((a, b) => weight[b.type] - weight[a.type]);
}
function describeCapture(m) {
  return m.san + ' takes your ' + names[m.captured] + ' on ' + (m.isEnPassant() ? m.to[0] + m.from[1] : m.to);
}
function correction(d, m, pv, best, paused, rating) {
  const reply = pv[1],
    target = best[0],
    them = side(other(m.color));
  if (reply?.san.endsWith('#'))
    return [
      'mate',
      paused
        ? 'There’s a mate in one. Trace the ' +
          names[reply.piece] +
          ' on ' +
          reply.from +
          ' to your king before trying again.'
        : 'After ' + m.san + ', ' + reply.san + ' would give checkmate. Compare ' + target.san + ' instead.',
    ];
  if (d.practical.label === 'misses_mate')
    return [
      'mate',
      paused
        ? 'A forced mate was available. Start with the ' + names[target.piece] + ' on ' + target.from + '.'
        : 'You had a forced mate. Start with ' +
          best
            .slice(0, 4)
            .map((x) => x.san)
            .join(' ') +
          '.',
    ];
  if (d.practical.label === 'allows_mate') {
    const n = Math.abs(d.playedMove.score.value);
    return [
      'mate',
      paused
        ? 'There is a forced mate in ' +
          n +
          ' against your king. Look for a defense with the ' +
          names[target.piece] +
          ' on ' +
          target.from +
          '.'
        : 'After ' +
          m.san +
          ', ' +
          them +
          ' can force mate in ' +
          n +
          '. The attack starts with ' +
          pv
            .slice(1, rating < 1100 ? 2 : 6)
            .map((x) => x.san)
            .join(' ') +
          '. Compare ' +
          target.san +
          '.',
    ];
  }
  // Walk the actual line instead of inferring the consequence from the move type.
  const lost = pv.find((v, i) => i % 2 === 1 && v.captured && weight[v.captured] >= 3);
  let topic = 'calculation',
    why = '';
  if (reply?.san.endsWith('+') && lost && lost !== reply) {
    topic = 'defense';
    const captureBoard = new Chess(lost.before);
    const answered = pv[2];
    const defended =
      answered && new Chess(answered.before).attackers(lost.to, m.color).includes(answered.from);
    if (defended && !captureBoard.isAttacked(lost.to, m.color)) {
      why =
        reply.san +
        ' forces you to answer the check. After ' +
        answered.san +
        ', the ' +
        names[answered.piece] +
        ' no longer guards ' +
        lost.to +
        ', so ' +
        describeCapture(lost) +
        '.';
    } else
      why =
        reply.san +
        ' forces a response to check. In the line ' +
        pv
          .slice(1, pv.indexOf(lost) + 1)
          .map((v) => v.san)
          .join(' ') +
        ', ' +
        them +
        ' takes your ' +
        names[lost.captured] +
        ' on ' +
        lost.to +
        '.';
  } else if (reply?.captured) {
    topic = 'loose';
    why =
      (m.san.endsWith('+') ? 'The check can be answered by a capture. ' : '') + describeCapture(reply) + '.';
    if (pv[2]?.captured && pv[2].to === reply.to) why += ' Your recapture would be ' + pv[2].san + '.';
  } else if (reply) {
    const branch = pv
      .slice(1, lost ? pv.indexOf(lost) + 1 : 4)
      .map((v) => v.san)
      .join(' ');
    why = 'One continuation after ' + m.san + ' is ' + branch + '.';
    if (lost) why += ' In that line you give up the ' + names[lost.captured] + ' on ' + lost.to + '.';
  }
  if (paused) return [topic, why + ' Try again with the ' + names[target.piece] + ' on ' + target.from + '.'];
  if (rating < 1100)
    return [
      topic,
      why + ' Try ' + target.san + ' with the ' + names[target.piece] + ' on ' + target.from + '.',
    ];
  const alternative = best
    .slice(0, rating >= 1800 ? 5 : 3)
    .map((x) => x.san)
    .join(' ');
  return [topic, why + ' Compare ' + alternative + ' instead.'];
}
export function lesson(d, context = {}) {
  const b = new Chess(d.fen),
    m = legalMove(b, d.playedMove.uci),
    after = new Chess(b.fen());
  after.move(m.lan);
  const pv = lineMoves(d.fen, d.playedMove),
    best = lineMoves(d.fen, d.bestMove);
  const us = m.color,
    them = other(us),
    all = pieces(after),
    material = all.reduce((n, x) => n + (x.type === 'p' ? 0 : weight[x.type]), 0);
  const phase = material <= 20 ? 'endgame' : b.moveNumber() <= 10 ? 'opening' : 'middlegame';
  const recent = Array.isArray(context.recent) ? context.recent.slice(-6) : [];
  const rating = Number(context.rating) || 1500;
  const asked = recent.slice(-3).some((x) => x?.question);
  const focus = context.focus,
    options = [];
  const add = (topic, priority, text, question = false) => {
    if (!text || (question && asked)) return;
    const duplicate = recent.some((x) => x?.text === text);
    if (duplicate && priority < 300) return;
    const repeated = recent.slice(-3).filter((x) => x?.topic === topic).length;
    const boost = focus === topic ? (context.confirmed ? 25 : 12) : 0;
    options.push({ topic, priority: priority + boost - 14 * repeated, text, question });
  };
  const reply = pv[1],
    first = best[0],
    forced = d.practical?.label === 'forced_loss';
  if (after.isCheckmate()) add('mate', 500, 'Checkmate. ' + m.san + ' leaves the king no legal escape.');
  else if (after.isDraw()) add('draw', 500, 'The game is drawn after ' + m.san + '.');
  else if (d.uncertain && first && first.san !== m.san)
    add(
      'comparison',
      450,
      'The searches disagree. Compare ' + m.san + ' with ' + first.san + ' before drawing a conclusion.',
    );
  else if (forced && reply?.san.endsWith('#'))
    add(
      'mate',
      450,
      reply.san + ' is mate. Stockfish also finds a forced mate against the best defense here.',
    );
  else if (forced && reply)
    add(
      'mate',
      450,
      'Stockfish finds a forced mate even against the best defense. After ' +
        m.san +
        ', look at ' +
        reply.san +
        '. Rewind to find an earlier defense.',
    );
  else if (context.error && first && first.san !== m.san) {
    const [topic, text] = correction(d, m, pv, best, context.paused, rating);
    add(topic, 450, text);
  } else if (d.practical?.label === 'retains_mate') {
    add(
      'mate',
      410,
      'You still have a forced mate after ' +
        m.san +
        '. ' +
        (reply ? 'Calculate how to continue against ' + reply.san + '.' : ''),
    );
  }
  if (book.has(short(after))) add('opening', 165, book.get(short(after)));
  if (b.inCheck() && m.piece !== 'k') {
    const king = b.findPiece({ color: us, type: 'k' })[0];
    const action = m.captured ? 'capture while escaping check' : 'block the check on ' + m.to;
    add(
      'defense',
      115,
      'You ' +
        action +
        '. ' +
        (after.attackers(m.to, them).length
          ? 'The ' + names[m.piece] + ' is still under attack.'
          : 'Your king stays on ' + king + '.'),
    );
  }
  const targets = attacks(after, us, m.to),
    victim = targets[0];
  const before = features(d.fen, m.lan);
  if (before.pinned.includes(m.from)) {
    add(
      'pins',
      110,
      'Your ' +
        names[m.piece] +
        ' on ' +
        m.from +
        ' was pinned to your king. ' +
        m.san +
        (m.captured ? ' captures along the pin.' : ' stays on the line of the pin.'),
    );
  }
  if (before.doubleAttack.length >= 2)
    add(
      'fork',
      115,
      'Your ' +
        names[m.promotion || m.piece] +
        ' attacks ' +
        before.doubleAttack.join(' and ') +
        '. Check whether one reply can cover both targets.',
    );
  if (before.exposed.includes(m.from))
    add(
      'loose',
      100,
      'Your ' +
        names[m.piece] +
        ' was attacked and undefended on ' +
        m.from +
        '. ' +
        (after.isAttacked(m.to, them)
          ? 'It is still attacked on ' + m.to + '.'
          : 'It is out of attack on ' + m.to + '.'),
    );
  for (const sq of before.exposed)
    if (sq !== m.from && after.isAttacked(sq, us) && after.isAttacked(sq, them)) {
      add(
        'defense',
        99,
        'You added protection to the ' +
          names[b.get(sq).type] +
          ' on ' +
          sq +
          '. It was attacked with no defender before ' +
          m.san +
          '.',
      );
    }
  if (m.isKingsideCastle() || m.isQueensideCastle())
    add(
      'strategy',
      95,
      'Castling brings your rook to ' +
        (m.to[0] === 'g' ? 'f' : 'd') +
        m.to[1] +
        '. Check which pawn move would give it an open file.',
    );
  if (m.promotion)
    add('endgame', 105, 'Your pawn reached ' + m.to + ' and became a ' + names[m.promotion] + '.');
  if (victim && weight[victim.type] >= 3)
    add(
      'tactics',
      90,
      'Your ' +
        names[m.promotion || m.piece] +
        ' now attacks the ' +
        names[victim.type] +
        ' on ' +
        victim.square +
        '. ' +
        (after.isAttacked(victim.square, them)
          ? 'It has protection, so calculate the recapture.'
          : 'It has no defender.'),
    );
  if (!m.promotion && !reply?.promotion && m.captured && reply?.captured && m.to === reply.to) {
    const delta = weight[m.captured] - weight[reply.captured];
    add(
      'calculation',
      86,
      'After ' +
        m.san +
        ' ' +
        reply.san +
        ', you trade a ' +
        names[reply.captured] +
        ' for a ' +
        names[m.captured] +
        '. ' +
        (delta === 0
          ? 'That exchange is even in material.'
          : 'That pair of captures leaves you ' +
            Math.abs(delta) +
            ' point' +
            (Math.abs(delta) === 1 ? '' : 's') +
            (delta > 0 ? ' ahead' : ' behind') +
            ' in the exchange.'),
    );
  }
  const center = ['e4', 'd4', 'e5', 'd5'].filter((s) => after.attackers(s, us).includes(m.to));
  if (
    phase === 'opening' &&
    'bn'.includes(m.piece) &&
    m.from[1] === (us === 'w' ? '1' : '8') &&
    m.from[1] !== m.to[1]
  ) {
    const rest = all
      .filter((x) => x.color === us && 'bn'.includes(x.type) && x.square[1] === m.from[1])
      .map((x) => x.square);
    add(
      'opening',
      75,
      'You developed your ' +
        names[m.piece] +
        (center.length ? ' toward ' + center.join(' and ') : ' to ' + m.to) +
        '. ' +
        (rest.length
          ? 'Your remaining minor pieces on the back rank are on ' + rest.join(', ') + '.'
          : 'Your minor pieces are off the back rank.'),
    );
  }
  if (m.piece === 'p' && !m.promotion) {
    const file = m.to.charCodeAt(0),
      rank = Number(m.to[1]),
      distance = us === 'w' ? 8 - rank : rank - 1;
    const passed = !all.some(
      (x) =>
        x.color === them &&
        x.type === 'p' &&
        Math.abs(x.square.charCodeAt(0) - file) <= 1 &&
        (Number(x.square[1]) - rank) * (us === 'w' ? 1 : -1) > 0,
    );
    if (passed)
      add(
        'endgame',
        85,
        'Your passed pawn is ' +
          distance +
          ' rank' +
          (distance === 1 ? '' : 's') +
          ' from promotion. ' +
          (after.isAttacked(m.to, us)
            ? 'It has support on ' + m.to + '.'
            : 'Check how to protect it on ' + m.to + '.'),
      );
  }
  if (
    first &&
    !d.uncertain &&
    first.san !== m.san &&
    !forced &&
    d.classification !== 'already_lost' &&
    d.cpLoss > 40 &&
    !d.practical?.reasonable
  )
    add(
      'comparison',
      110,
      'Consider ' +
        first.san +
        ' instead. ' +
        detail(b, first) +
        (reply ? ' After ' + m.san + ', ' + side(them) + ' can answer with ' + reply.san + '.' : ''),
    );
  if (reply && /[+#x]/.test(reply.san) && !forced && !context.error) {
    if (reply.san.endsWith('+'))
      add('defense', 70, 'If ' + side(them) + ' checks with ' + reply.san + ', how would you answer?', true);
    if (
      reply.captured &&
      new Chess(reply.after).moves({ verbose: true }).some((x) => x.to === reply.to && x.captured)
    )
      add(
        'calculation',
        69,
        'After ' + reply.san + ', which of your pieces could respond to the capture on ' + reply.to + '?',
        true,
      );
  }
  if (phase === 'endgame' && m.piece === 'k') {
    const pawns = all.filter((x) => x.type === 'p' && after.attackers(x.square, us).includes(m.to));
    if (pawns.length)
      add(
        'endgame',
        80,
        'From ' +
          m.to +
          ' your king ' +
          (pawns[0].color === us ? 'supports' : 'attacks') +
          ' the pawn on ' +
          pawns[0].square +
          '.',
      );
  }
  if (
    first &&
    !d.uncertain &&
    first.san === m.san &&
    !forced &&
    !context.error &&
    d.classification !== 'already_lost'
  )
    add('reinforce', 45, 'That matches Stockfish’s first choice. ' + detail(b, m));
  if (reply && !forced && rating >= 1100)
    add(
      'calculation',
      37,
      'One line to visualize is ' +
        pv
          .slice(0, Math.min(4, pv.length))
          .map((x) => x.san)
          .join(' ') +
        '.',
    );

  if (phase === 'endgame' && m.piece === 'k') {
    const targets = all.filter((x) => x.color === them && x.type === 'p').map((x) => x.square);
    const distance = (from, to) =>
      Math.max(Math.abs(from.charCodeAt(0) - to.charCodeAt(0)), Math.abs(+from[1] - +to[1]));
    const closer = targets
      .filter((s) => distance(m.from, s) > distance(m.to, s))
      .sort((a, b) => distance(m.to, a) - distance(m.to, b))[0];
    if (closer)
      add(
        'endgame',
        65,
        'Your king moved closer to the pawn on ' +
          closer +
          '. It is now ' +
          distance(m.to, closer) +
          ' square' +
          (distance(m.to, closer) === 1 ? '' : 's') +
          ' away.',
      );
  }
  if (
    m.piece === 'p' &&
    !m.promotion &&
    ['6', '7', '2', '3'].includes(m.to[1]) &&
    (us === 'w' ? +m.to[1] >= 6 : +m.to[1] <= 3)
  ) {
    const advance = m.to[0] + (+m.to[1] + (us === 'w' ? 1 : -1));
    const defenders = after.attackers(advance, them);
    if (defenders.length)
      add(
        'endgame',
        76,
        'Your next advance to ' +
          advance +
          ' runs into control from ' +
          defenders.join(' and ') +
          '. Look for support before pushing again.',
      );
  }
  const protectedNow = all
    .filter(
      (x) =>
        x.color === us &&
        x.type !== 'k' &&
        after.attackers(x.square, us).includes(m.to) &&
        !b.attackers(x.square, us).includes(m.from),
    )
    .sort((a, b) => weight[b.type] - weight[a.type])[0];
  if (protectedNow)
    add(
      'coordination',
      48,
      'From ' +
        m.to +
        ' your ' +
        names[m.promotion || m.piece] +
        ' adds support to the ' +
        names[protectedNow.type] +
        ' on ' +
        protectedNow.square +
        '.',
    );
  if (m.piece === 'r') {
    const filePawns = all.filter((x) => x.type === 'p' && x.square[0] === m.to[0]);
    if (!filePawns.some((x) => x.color === us))
      add(
        'strategy',
        71,
        'Your rook has a ' +
          (filePawns.length ? 'half-open' : 'fully open') +
          ' file on ' +
          m.to[0] +
          '. Look down the file for the first square you could occupy safely.',
      );
  }
  if (phase === 'endgame' && !m.captured && !m.san.endsWith('+')) {
    const race = all
      .filter(
        (x) =>
          x.type === 'p' &&
          x.color === them &&
          !all.some(
            (y) =>
              y.type === 'p' &&
              y.color === us &&
              Math.abs(y.square.charCodeAt(0) - x.square.charCodeAt(0)) <= 1 &&
              (+y.square[1] - +x.square[1]) * (them === 'w' ? 1 : -1) > 0,
          ),
      )
      .map((x) => ({ square: x.square, distance: Math.abs((them === 'w' ? 8 : 1) - Number(x.square[1])) }))
      .sort((a, b) => a.distance - b.distance)[0];
    if (race && race.distance <= 4)
      add(
        'race',
        64,
        'Watch the passed pawn on ' +
          race.square +
          '. Count how many moves it would take to get your ' +
          names[m.promotion || m.piece] +
          ' in front of it.',
      );
  }
  // An alternative line is explicitly hypothetical and is never a claim about the reply played.
  if (rating >= 1800 && pv.length >= 3 && !forced && !d.uncertain && !context.error) {
    const response = pv[2];
    add(
      'calculation',
      92,
      'Test ' +
        m.san +
        ' against ' +
        reply.san +
        '. ' +
        (new Chess(response.after).isGameOver()
          ? response.san + ' ends the game. ' + detail(new Chess(response.before), response)
          : detail(new Chess(response.before), response)) +
        (pv[3] ? ' Calculate through ' + pv[3].san + '.' : ''),
    );
  }
  if (rating < 1100 && center.length && !m.captured && !m.promotion)
    add(
      'basics',
      79,
      'Your ' +
        names[m.promotion || m.piece] +
        ' on ' +
        m.to +
        ' controls ' +
        center.join(' and ') +
        '. Watch for a piece landing there.',
    );
  add('position', 25, detail(b, m));
  if (!options.length)
    options.push({
      topic: 'position',
      priority: 25,
      text: 'This position has come up again. ' + detail(b, m),
    });
  options.sort((a, b) => b.priority - a.priority);
  const chosen = options[0];
  const fallback = options.find(
    (x) => !x.question && x.topic !== 'calculation' && x.topic !== 'comparison',
  ) || { topic: 'position', text: detail(b, m) };
  return {
    ...chosen,
    phase,
    fallback,
    expected: reply?.san,
    continuation: d.uncertain ? [] : pv.slice(2, 5).map((x) => x.san),
    alternatives: options.filter((x) => x.priority >= chosen.priority - 15 && x !== chosen).slice(0, 2),
  };
}
