export const levels = [
  { mode: 'minimal', label: 'Major errors', help: 'Blunders only. Other tips wait for review.' },
  { mode: 'normal', label: 'Key moves', help: 'Mistakes and blunders. Other tips wait for review.' },
  { mode: 'regular', label: 'Every 5 moves', interval: 5 },
  { mode: 'frequent', label: 'Every 3 moves', interval: 3 },
  { mode: 'every', label: 'Every move', interval: 1 },
];
export function levelFor(mode) {
  return levels.find((x) => x.mode === mode) || levels[1];
}
export function scheduled(mode, ply) {
  // Each pair of half-moves contains exactly one student turn, even from a custom position.
  const { interval } = levelFor(mode);
  return !!interval && (Math.floor(ply / 2) + 1) % interval === 0;
}
export function intervention(mode, ply, d) {
  if (!d.playedMove || ['assessment', 'ask_only'].includes(mode))
    return { shouldIntervene: false, error: false };
  const error =
    !d.uncertain &&
    !d.practical.reasonable &&
    (d.classification === 'blunder' ||
      (mode !== 'minimal' && d.classification === 'mistake') ||
      (mode === 'guided' && d.classification === 'inaccuracy'));
  return { shouldIntervene: error || scheduled(mode, ply), error };
}

// Available immediately, including when analysis is delayed or on request only.
export function question(m) {
  if (m.san.endsWith('#')) return 'Which pieces cover the king’s escape squares?';
  if (m.san.endsWith('+')) return 'Which legal reply to the check is strongest?';
  if (m.san.startsWith('O-O')) return 'How could your opponent open a file near your king?';
  if (m.captured) return 'Count attackers and defenders on ' + m.to + '. Who wins a trade there?';
  if (m.piece === 'p') return 'Which squares did your pawn stop defending when it left ' + m.from + '?';
  if (m.piece === 'k') return 'Which checks are possible with your king on ' + m.to + '?';
  return 'Did you leave anything undefended by moving off ' + m.from + '?';
}
