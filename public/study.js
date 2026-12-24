import { Chess } from './vendor/chess.js';

// A model line is one way to play the position. It is never graded as the only sound move.
const openings = [
  [
    'italian',
    'Italian Game',
    'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4',
    [
      'Occupy the center and clear the diagonal for your light-squared bishop.',
      'Develop a knight with an attack on e5.',
      'Aim your bishop at f7, the pawn defended only by the king.',
      'Support a future d4 with the c-pawn.',
      'Strike in the center. The pawn attacks both the bishop and the e5 pawn.',
    ],
  ],
  [
    'spanish',
    'Ruy Lopez',
    'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O',
    [
      'Make room for your bishop and claim space in the center.',
      'Attack the e5 pawn as you develop.',
      'Put pressure on the knight that defends e5.',
      'Keep the bishop on the diagonal toward c6.',
      'Castle before fighting for the center. The rook can come to e1.',
    ],
  ],
  [
    'scotch',
    'Scotch Game',
    'e4 e5 Nf3 Nc6 d4 exd4 Nxd4',
    [
      'Open a path for your king’s bishop.',
      'Develop a knight toward the center and attack e5.',
      'Challenge e5 immediately with your other center pawn.',
      'Recapture with a knight and keep the queen at home.',
    ],
  ],
  [
    'queens-gambit',
    'Queen’s Gambit',
    'd4 d5 c4 e6 Nc3 Nf6 Bg5',
    [
      'Control e5 with a pawn protected by your queen.',
      'Offer a wing pawn to challenge the d5 pawn.',
      'Increase the pressure on d5 with the queenside knight.',
      'Pin the f6 knight against the queen before playing e3.',
    ],
  ],
  [
    'london',
    'London System',
    'd4 d5 Bf4 Nf6 e3 e6 Nf3 c5 c3',
    [
      'Put a pawn in the center on a dark square.',
      'Develop the dark-squared bishop outside your future pawn chain.',
      'Support d4 and release your other bishop.',
      'Bring a knight toward e5 and prepare to castle.',
      'Reinforce d4 against the c5 pawn and build a pawn triangle.',
    ],
  ],
  [
    'sicilian',
    'Sicilian Defense',
    'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6',
    [
      'Challenge d4 from the flank with your c-pawn.',
      'Cover e5 and open a diagonal for the bishop on c8.',
      'Trade the c-pawn for a central pawn to open the c-file.',
      'Attack e4 with your kingside knight.',
      'Enter the Najdorf. Keep White’s pieces off b5 and prepare queenside expansion.',
    ],
  ],
  [
    'caro',
    'Caro-Kann Defense',
    'e4 c6 d4 d5 e5 Bf5 Nf3 e6',
    [
      'Prepare a protected advance to d5 with your c-pawn.',
      'Challenge White’s center and attack e4.',
      'Develop the light-squared bishop outside the pawn chain.',
      'Now support d5 and free your dark-squared bishop.',
    ],
  ],
  [
    'french',
    'French Defense',
    'e4 e6 d4 d5 e5 c5 c3 Nc6',
    [
      'Prepare to support your d-pawn with the e-pawn.',
      'Challenge e4 with a protected pawn.',
      'Attack d4, the base of White’s advanced center.',
      'Add pressure to d4 by developing your queenside knight.',
    ],
  ],
  [
    'qgd',
    'Queen’s Gambit Declined',
    'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O',
    [
      'Meet White in the center and control e4.',
      'Support d5 with your e-pawn instead of taking on c4.',
      'Develop a knight that adds a defender to d5.',
      'Break the pin on your knight by interposing a bishop.',
      'Castle to move your king away from the center.',
    ],
  ],
  [
    'kings-indian',
    'King’s Indian Defense',
    'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O',
    [
      'Control e4 with a knight while keeping your central pawns flexible.',
      'Make a home for your bishop on the long diagonal.',
      'Develop your bishop so it can pressure the center once the knight moves.',
      'Guard e5 and prepare to challenge White’s pawn center.',
      'Castle before choosing a central pawn break.',
    ],
  ],
].map(([id, name, moves, notes]) => ({ id, name, moves, notes, topic: 'opening' }));

const endings = [
  [
    'queen-mate',
    'Queen and king mate',
    '7k/8/5KQ1/8/8/8/8/8 w - - 0 1',
    'Qg7#',
    ['Place the queen next to the enemy king on a square your king protects. Cover both escape squares.'],
  ],
  [
    'rook-mate',
    'Rook and king mate',
    '7k/8/6K1/8/8/8/8/R7 w - - 0 1',
    'Ra8#',
    ['Your king covers g7 and h7. Use the rook to cut off the entire back rank.'],
  ],
  [
    'ladder',
    'Two-rook ladder',
    '4k3/R7/1R6/8/8/8/8/6K1 w - - 0 1',
    'Rb8#',
    ['One rook seals the seventh rank. Slide the other past it to give check on the eighth.'],
  ],
  [
    'square',
    'Catch a passed pawn',
    '8/8/8/4p3/8/8/8/K6k w - - 0 1',
    'Kb2 e4 Kc3 e3 Kd3 e2 Kxe2',
    [
      'Stay inside the pawn’s square. Move diagonally toward the pawn so you can reach it before it promotes.',
      'Close the distance while staying on the pawn’s path to promotion.',
      'Step beside the pawn and keep its next square under control.',
      'Capture the pawn to draw by insufficient material.',
    ],
  ],
  [
    'escort',
    'Escort a passed pawn',
    '8/2P5/2K5/8/8/8/8/7k w - - 0 1',
    'c8=Q',
    ['The enemy king is too far away to catch your pawn. Promote to a queen.'],
  ],
  [
    'cutoff',
    'Cut off the king',
    '8/7k/8/4P3/4K3/8/8/R7 w - - 0 1',
    'Rf1 Kg6 e6',
    [
      'Use the rook on the f-file to stop the enemy king from approaching the e-pawn.',
      'The rook holds the barrier. Advance the passed pawn while the king is cut off.',
    ],
  ],
].map(([id, name, fen, moves, notes]) => ({ id, name, fen, moves, notes, topic: 'endgame' }));

export const courses = [...openings, ...endings].map((course) => ({
  ...course,
  color: course.moves.split(' ').length % 2 ? 'white' : 'black',
}));
// Build legal positions only when a learner visits the relevant section.
const compiled = new Map();
export function prepare(course) {
  if (compiled.has(course.id)) return compiled.get(course.id);
  const board = new Chess(course.fen);
  const moves = course.moves.split(' ').map((san) => board.move(san));
  const start = moves.length % 2 ? 0 : 1;
  const line = {
    ...course,
    fen: moves[start].before,
    diagram: course.fen || board.fen(),
    last: moves[start - 1]?.lan,
    color: moves[start].color === 'w' ? 'white' : 'black',
    line: moves.slice(start).map((m) => m.lan),
    san: moves.slice(start).map((m) => m.san),
  };
  compiled.set(course.id, line);
  return line;
}

export const themeLabels = {
  mateIn1: 'Mate in one',
  mateIn2: 'Mate in two',
  hangingPiece: 'Hanging pieces',
  fork: 'Forks',
  pin: 'Pins',
  discoveredAttack: 'Discovered attacks',
  trappedPiece: 'Trapped pieces',
  defensiveMove: 'Defensive moves',
  quietMove: 'Quiet moves',
  sacrifice: 'Sacrifices',
  deflection: 'Deflection',
  attraction: 'Attraction',
  advantage: 'Gain an advantage',
  crushing: 'Win decisively',
  pawnEndgame: 'Pawn endings',
  rookEndgame: 'Rook endings',
  endgame: 'Mixed endings',
  promotion: 'Promotion',
};

export function weekly(s, games, now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6);
  const recent = (t) => t >= +start && t <= +now;
  const dates = new Set(
    s.attempts
      .filter((x) => x.track === s.track && !x.skipped && recent(x.at))
      .map((x) => new Date(x.at).toDateString()),
  );
  return {
    days: dates.size,
    daysGoal: s.track === 'rapid' ? 4 : 3,
    games: games.filter((g) => recent(g.endTime * 1000)).length,
    gamesGoal: s.track === 'rapid' ? 3 : 4,
  };
}

export function moveFeedback(m, decision, explanation) {
  const reply = decision.playedMove?.lineSan?.[1];
  if (!reply) return explanation;
  const b = new Chess(m.after);
  const response = b.moves({ verbose: true }).find((x) => x.san === reply);
  if (!response) return explanation;
  b.move(response.lan);
  const piece = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const who = m.color === 'w' ? 'Black' : 'White';
  if (b.isCheckmate())
    return who + ' can play ' + reply + ' for checkmate. Can you stop that check before it happens?';
  const facts = [];
  if (response.captured) facts.push('takes your ' + piece[response.captured]);
  if (response.promotion) facts.push('promotes to a ' + piece[response.promotion]);
  if (b.inCheck()) facts.push('gives check');
  const target = b
    .board()
    .flat()
    .filter(
      (p) =>
        p?.color === m.color &&
        'qrbn'.includes(p.type) &&
        b.attackers(p.square, response.color).includes(response.to),
    )
    .sort((x, y) => 'qrbn'.indexOf(x.type) - 'qrbn'.indexOf(y.type))[0];
  const attack = target ? ' Your ' + piece[target.type] + ' on ' + target.square + ' is under attack.' : '';
  return (
    who +
    ' can reply with ' +
    reply +
    '.' +
    (facts.length ? ' That ' + facts.join(' and ') + '.' : '') +
    attack +
    (attack && b.inCheck()
      ? ' Can you prevent that double attack?'
      : ' What would you change to meet that reply?')
  );
}
