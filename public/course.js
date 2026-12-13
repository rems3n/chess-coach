// Each position teaches one mechanic. Validate the entire line in the regression suite.
export const foundations = [
  [
    'Rook',
    'Rooks move along a rank or file. Capture the undefended bishop on a6.',
    '7k/8/b7/8/8/8/8/R5K1 w - - 0 1',
    'a1a6',
    'The open a-file lets the rook reach a6 in a single move.',
  ],
  [
    'Bishop',
    'A bishop stays on its square color. Take the rook along a diagonal.',
    '7k/8/7r/8/8/8/8/2B3K1 w - - 0 1',
    'c1h6',
    'Follow the diagonal through d2, e3, f4 and g5 to h6.',
  ],
  [
    'Knight',
    'Knights move two squares and one sideways. Jump over the pawns to attack the king and queen together.',
    '4k3/8/8/1qPP4/2N5/8/8/6K1 w - - 0 1',
    'c4d6',
    'The knight on d6 checks e8 and attacks the queen on b5. The check forces the king to respond.',
  ],
  [
    'Pawn',
    'A pawn moves forward but captures diagonally. Take the rook.',
    '7k/8/8/4r3/3P4/8/8/6K1 w - - 0 1',
    'd4e5',
    'The pawn travels diagonally to e5 to capture. It could also have advanced to the empty d5 square.',
  ],
  [
    'King',
    'Your king is in check along the e-file. Capture the checking rook.',
    '7k/8/8/8/8/8/4r3/4K3 w - - 0 1',
    'e1e2',
    'The rook was undefended. A king can capture only if the destination is safe.',
  ],
  [
    'Castling',
    'Castle on the kingside. Move your king two squares toward the rook.',
    '4k3/8/8/8/8/8/8/4K2R w K - 0 1',
    'e1g1',
    'The rook moves to f1. You cannot castle out of, through or into check. Both pieces must be unmoved.',
  ],
  [
    'En passant',
    'Black just advanced from d7 to d5. Capture the pawn as though it had stopped on d6.',
    '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2',
    'e5d6',
    'The opportunity lasts for one turn only. The pawn disappears from d5.',
  ],
  [
    'Promotion',
    'Promote to a queen. Move the pawn to the final rank, then select Queen.',
    '7k/2P5/8/8/8/8/8/6K1 w - - 0 1',
    'c7c8q',
    'You can also choose rook, bishop or knight. The new queen gives check along the eighth rank.',
  ],
  [
    'Checkmate',
    'The black pawns block their own king. Give checkmate with your rook.',
    '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
    'a1a8',
    'The rook attacks the entire back rank. No piece can capture it or block the check, and the king has no escape.',
  ],
].map(([name, prompt, fen, move, why], i) => ({
  name,
  prompt,
  fen,
  line: [move],
  why,
  id: 'intro:' + i,
  topic: 'basics',
  intro: true,
}));

export const curriculum = [
  [
    'First games',
    'Learn legal moves and checkmate. In every position identify whose turn it is, whether the king is in check and which pieces can be taken.',
    ['basics', 'tactics', 'defense'],
  ],
  [
    'Protect your pieces',
    'Before each move, mark an undefended piece and look for a double attack. Review your first material loss before looking at a later mate.',
    ['defense', 'tactics', 'opening'],
  ],
  [
    'Build consistency',
    'After every opposing move, ask what changed. In rapid, compare two candidates at each critical decision. In blitz, run a quick check for threats before moving.',
    ['defense', 'tactics', 'calculation'],
  ],
  [
    'Convert advantages',
    'Predict the strongest reply, including quiet defenses. Replay one favorable position from each side and identify where the defender found counterplay.',
    ['calculation', 'conversion', 'endgame'],
  ],
  [
    'Improve planning',
    'Compare pawn breaks against the opponent’s best plan. Annotate one quiet decision before seeing the engine. Reassess after every exchange.',
    ['strategy', 'endgame', 'defense'],
  ],
  [
    'Test your analysis',
    'Write a main line and a defensive alternative. Evaluate both end positions without moving pieces. Search for a refutation and test the ending against resistance.',
    ['calculation', 'strategy', 'endgame'],
  ],
  [
    'Independent preparation',
    'Annotate an entire slow game before checking it. Compare human candidate choices against deep analysis, defend the worst ending and take unresolved evaluations to a titled trainer.',
    ['strategy', 'calculation', 'endgame'],
  ],
];
export function syllabus(r) {
  const i = [800, 1200, 1500, 1800, 2100, 2400, Infinity].findIndex((v) => (r || 1000) < v);
  return curriculum[i];
}
export const instruction = {
  loose: [
    'A piece under attack with no defender needs your attention. Check whether moving it opens a line to your king or leaves a second piece loose. Then look for a forcing move that gives you time.',
    'If you ignore the threat, what happens after the capture?',
  ],
  pins: [
    'Look from the king along ranks, files and diagonals. If one friendly piece stands between the king and a long-range enemy piece, moving off that line is illegal.',
    'Can you move along the line, block it again or remove the attacker?',
  ],
  fork: [
    'Look for two targets and work backward to a square that attacks both. If a knight checks the king while attacking a rook, make sure the opponent cannot take that knight.',
    'Which target forces a response first?',
  ],
  basics: [
    'Identify the attacking piece and trace its path. A defended piece may still be lost when its defender is pinned.',
    'Which enemy piece can capture your intended destination?',
  ],
  defense: [
    'Imagine passing for one move. Look for the most dangerous check, capture or threat. Compare removing the attacker, blocking a line and creating a stronger threat.',
    'Which of those options still works after the opponent’s best reply?',
  ],
  tactics: [
    'Line up the enemy king and high-value pieces. Search for a checking move that attacks a second target. If a defender prevents it, see if you can draw that defender away.',
    'What happens if the opponent declines the capture?',
  ],
  calculation: [
    'Pick a forcing move and a quiet alternative. For each, calculate the opponent’s strongest resource. Stop at a position with no urgent reply and evaluate material, king safety and activity.',
    'Which reply did you initially omit?',
  ],
  strategy: [
    'Compare pawn structure, open files and weak squares. Find the least effective piece on each side. Test whether improving yours allows a useful pawn break for the opponent.',
    'What would you play if you were on the other side?',
  ],
  conversion: [
    'Identify the source of your advantage first. With extra material, calculate the resulting pawn ending before trading rooks. With a safer king, compare keeping queens with simplifying.',
    'What is the opponent’s last source of counterplay?',
  ],
  endgame: [
    'Calculate both promotion races including checks. With kings and pawns, identify the entry squares and which side can lose a tempo. With rooks, compare activity before counting pawns.',
    'Can the defender force a draw by checks, opposition or stalemate?',
  ],
  time: [
    'Recognize a critical moment when a capture changes the structure, a king is exposed or a decision is irreversible. Spend time there. On routine moves, use a brief threat scan.',
    'Which earlier decision deserved more of your clock?',
  ],
  opening: [
    'Name the purpose of the last move. Develop with tempo where possible and choose a safe place for your king. After a deviation, check the new threat before recalling your preparation.',
    'What changes if your opponent plays a central pawn break?',
  ],
};
