import { Chess } from 'chess.js';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { analyzeFen } from './stockfish.mjs';
const dir = process.env.MAIA_DIR || '/opt/maia';
export function maiaReady() {
  return (
    existsSync(dir + '/lc0') && [1100, 1500, 1900].every((n) => existsSync(dir + '/maia-' + n + '.pb.gz'))
  );
}
let active = 0;
function maia(board, tier, history) {
  if (active >= 2) throw Error('Maia busy. Retry in a moment.');
  if (!maiaReady()) throw Error('Maia unavailable. Select Stockfish in game settings.');
  const level = [1100, 1500, 1900].includes(tier) ? tier : 1500;
  let pos = 'fen ' + board.fen();
  if (history?.moves?.length) {
    const c = new Chess(history.start),
      root = c.fen(),
      moves = history.moves.map((u) => c.move(u).lan);
    if (c.fen() !== board.fen()) throw Error('Game changed');
    pos = 'fen ' + root + ' moves ' + moves.join(' ');
  }
  return new Promise((resolve, reject) => {
    active++;
    const proc = spawn(
      dir + '/lc0',
      ['--weights=' + dir + '/maia-' + level + '.pb.gz', '--threads=1', '--nncache=0'],
      { stdio: ['pipe', 'pipe', 'ignore'] },
    );
    const timeout = setTimeout(() => proc.kill('SIGKILL'), 8000);
    let buf = '';
    proc.stdin.on('error', () => {});
    proc.on('error', reject);
    proc.on('close', () => {
      active--;
      clearTimeout(timeout);
      reject(Error('Maia could not respond. Retry or change opponent.'));
    });
    proc.stdout.on('data', (chunk) => {
      buf += chunk;
      const hit = buf.match(/bestmove ([a-h][1-8][a-h][1-8][qrbn]?)(?:\s|$)/);
      if (hit) {
        proc.kill();
        let move = hit[1];
        if (board.get(move.slice(0, 2))?.type === 'k')
          move = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' }[move] || move;
        if (board.moves({ verbose: true }).some((m) => m.lan === move))
          resolve({ move, engine: 'Maia ' + level });
      }
    });
    proc.stdin.write('uci\nisready\nposition ' + pos + '\ngo nodes 1\n');
  });
}
export async function opponent({ fen, elo = 1450, history, kind }) {
  const b = new Chess(fen);
  if (b.isGameOver()) return { move: null };
  if (kind === 'maia') return maia(b, Number(elo), history);
  const safe = Math.max(300, Math.min(3200, Number(elo) || 1450));
  const novice = safe < 1320;
  const result = await analyzeFen(fen, {
    history,
    multiPv: 1,
    elo: Math.max(safe, 1320),
    movetime: safe >= 2400 ? 650 : 190,
  });
  if (novice && Math.random() < (1320 - safe) / 1350) {
    const candidates = b
      .moves({ verbose: true })
      .filter((m) => m.captured || m.san.includes('+') || m.piece !== 'k');
    if (candidates.length)
      return { move: candidates[Math.floor(Math.random() * candidates.length)].lan, engine: 'Training' };
  }
  return { move: result.bestmove, engine: 'Stockfish', effectiveElo: novice ? null : result.effectiveElo };
}
