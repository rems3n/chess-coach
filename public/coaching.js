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
