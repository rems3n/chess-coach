import { Chess } from 'chess.js';
const piece = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const side = (c) => (c === 'w' ? 'White' : 'Black');
export const other = (c) => (c === 'w' ? 'b' : 'w');
export const names = (ms) => ms.map((m) => m.san).join(', ') || 'none';
export const legalMove = (board, san) =>
  board
    .moves({ verbose: true })
    .find((m) => m.lan === san || m.san.replace(/[+#]$/, '') === san?.replace(/[+#]$/, ''));
export function detail(board, m) {
  const copy = new Chess(board.fen());
  copy.move(m.lan);
  const targets = copy
    .board()
    .flat()
    .filter((x) => x && x.color !== m.color && copy.attackers(x.square, m.color).includes(m.to));
  const key = targets.filter((x) => x.type !== 'p');
  const effects = [];
  if (copy.isCheckmate()) return 'That is checkmate. The king has no legal escape.';
  if (copy.isStalemate()) return 'That leaves no legal reply and draws by stalemate.';
  if (m.captured)
    effects.push('takes the ' + piece[m.captured] + ' on ' + (m.isEnPassant() ? m.to[0] + m.from[1] : m.to));
  if (copy.inCheck()) effects.push('gives check');
  if (m.isKingsideCastle() || m.isQueensideCastle()) effects.push('castles and develops the rook');
  if (key.length >= 2)
    effects.push('attacks ' + key.map((x) => piece[x.type] + ' on ' + x.square).join(' and '));
  else if (key.length && key[0].type !== 'k')
    effects.push('attacks the ' + piece[key[0].type] + ' on ' + key[0].square);
  const center = ['e4', 'd4', 'e5', 'd5'].filter((s) => copy.attackers(s, m.color).includes(m.to));
  if (center.length) effects.push('controls ' + center.join(' and '));
  if (!effects.length && 'nb'.includes(m.piece) && '18'.includes(m.from[1]))
    effects.push('develops a ' + piece[m.piece]);
  if (!effects.length) effects.push('moves the ' + piece[m.piece] + ' from ' + m.from + ' to ' + m.to);
  return m.san + ' ' + effects.join(' and ') + '.';
}
export function pin(board, sq) {
  const p = board.get(sq);
  if (!p || p.type === 'k') return 'Select a piece other than the king.';
  const ks = board.findPiece({ color: p.color, type: 'k' })[0],
    old = board.attackers(ks, other(p.color));
  const copy = new Chess(board.fen());
  copy.remove(sq);
  const line = copy.attackers(ks, other(p.color)).filter((x) => !old.includes(x));
  return line.length
    ? 'Yes. Moving off the line would expose the king on ' +
        ks +
        ' to the ' +
        piece[copy.get(line[0]).type] +
        ' on ' +
        line[0] +
        '.'
    : 'No absolute pin on ' + sq + '. Moving it does not uncover an attack on its king.';
}
export function explain(d) {
  const b = new Chess(d.fen),
    first = d.playedMove || d.bestMove,
    branch = first.lineSan;
  const m = legalMove(b, first.uci);
  if (!m) return 'Choose a legal move.';
  const out = [detail(b, m)];
  b.move(m.lan);
  if (branch[1]) {
    const reply = legalMove(b, branch[1]);
    if (reply) out.push('After ' + m.san + ', ' + detail(b, reply));
    if (reply?.san.endsWith('#')) {
      for (const x of b
        .board()
        .flat()
        .filter((p) => p && p.color === m.color && p.type !== 'k')) {
        if (b.attackers(reply.to, m.color).includes(x.square)) {
          const why = pin(b, x.square);
          if (why.startsWith('Yes'))
            out.push('The ' + piece[x.type] + ' on ' + x.square + ' is pinned. ' + why.slice(5));
        }
      }
    }
  }
  return out.join(' ');
}

// Count observable positions. A threat alone does not establish a mental mistake.
export function features(fen, choice) {
  const b = new Chess(fen),
    us = b.turn(),
    them = other(us);
  const pieces = b.board().flat().filter(Boolean);
  const exposed = pieces
    .filter(
      (x) =>
        x.color === us &&
        'nbrq'.includes(x.type) &&
        b.isAttacked(x.square, them) &&
        !b.isAttacked(x.square, us),
    )
    .map((x) => x.square);
  const pinned = pieces
    .filter((x) => x.color === us && x.type !== 'k' && pin(b, x.square).startsWith('Yes.'))
    .map((x) => x.square);
  const m = b.move(choice);
  const targets = b
    .board()
    .flat()
    .filter(
      (x) => x && x.color === them && 'kqrbn'.includes(x.type) && b.attackers(x.square, us).includes(m.to),
    );
  return { exposed, pinned, doubleAttack: targets.length > 1 ? targets.map((x) => x.square) : [] };
}
export function describeLine(fen, line) {
  const b = new Chess(fen),
    us = b.turn();
  const values = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const balance = () =>
    b
      .board()
      .flat()
      .reduce((n, p) => (p ? n + (p.color === us ? 1 : -1) * values[p.type] : n), 0);
  const initial = balance();
  for (const u of line.lineUci) b.move(u);
  if (b.isCheckmate()) return side(b.turn()) + ' is checkmated.';
  if (b.isDraw()) return 'The line reaches a draw.';
  const swing = balance() - initial;
  const material = swing
    ? side(us) +
      ' is ' +
      Math.abs(swing) +
      ' material point' +
      (Math.abs(swing) > 1 ? 's' : '') +
      (swing > 0 ? ' up' : ' down') +
      ' relative to the start.'
    : 'Material balance is unchanged.';
  const urgent = b.inCheck() ? ' ' + side(b.turn()) + ' must answer check.' : '';
  return material + urgent;
}
