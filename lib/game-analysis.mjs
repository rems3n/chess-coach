import { explain, features } from './board-facts.mjs';
import { Chess } from 'chess.js';
import { withEngine } from './stockfish.mjs';
import { buildDecisionPacket } from './decision-packet.mjs';

export const version = 3;
const level = { blunder: 3, mistake: 2, inaccuracy: 1 };
function phase(board) {
  const material = board
    .board()
    .flat()
    .reduce((n, p) => n + ({ n: 3, b: 3, r: 5, q: 9 }[p?.type] || 0), 0);
  return material <= 20 ? 'endgame' : board.moveNumber() <= 10 ? 'opening' : 'middlegame';
}
export async function compare(engine, fen, uci, rating = 1500, depth = 11, history) {
  const { lines } = await engine.analyze(fen, { depth, multiPv: 3, history });
  if (!lines.length) throw Error('Position has no playable continuation');
  let played = lines.find((l) => l.pv[0] === uci);
  if (uci && !played)
    played = (await engine.analyze(fen, { depth, multiPv: 1, searchMoves: [uci], history })).lines[0];
  if (uci && played?.pv[0] !== uci) throw Error('Candidate unavailable');
  const packet = buildDecisionPacket({ fen, topLines: lines, playedLine: played, playedUci: uci, rating });
  packet.engine = engine.name;
  packet.depth = depth;
  return packet;
}
export function summarize(moves) {
  const counts = {},
    phaseLoss = [];
  const avg = (xs) => {
    const vals = xs.map((m) => m.cpLoss).filter(Number.isFinite);
    return vals.length ? Math.round(vals.reduce((n, v) => n + v, 0) / vals.length) : null;
  };
  for (const m of moves) counts[m.classification] = (counts[m.classification] || 0) + 1;
  for (const p of ['opening', 'middlegame', 'endgame']) {
    const xs = moves.filter((m) => m.phase === p);
    phaseLoss.push({ phase: p, moves: xs.length, avgCpLoss: avg(xs) });
  }
  const criticalPositions = moves
    .filter((m) => level[m.classification] && !m.uncertain)
    .sort((a, b) => b.impact - a.impact);
  return {
    counts,
    phaseLoss,
    averageCpLoss: avg(moves),
    missedForcing: criticalPositions.filter((m) => m.forcingOpportunity).length,
    criticalPositions,
  };
}
export async function analyzeGame({ pgn, color, username, rating, offset = 0, chunk = false }) {
  if (typeof pgn !== 'string' || !pgn.trim()) throw Error('Select a PGN game');
  const parsed = new Chess();
  parsed.loadPgn(pgn, { strict: false });
  const h = parsed.getHeaders(),
    all = parsed.history({ verbose: true });
  const who = ['white', 'black'].includes(color)
    ? color
    : ['White', 'Black']
        .find((k) => username && h[k]?.toLowerCase() === username.toLowerCase())
        ?.toLowerCase();
  if (!who) throw Error('Select your color before analysis');
  const student = all.map((m, i) => ({ m, i })).filter(({ m }) => m.color === who[0]);
  if (!student.length) throw Error('No decisions for this side');
  if (!Number.isInteger(offset) || offset < 0 || offset >= student.length) throw Error('Invalid progress');
  const moves = [],
    start = all[0].before,
    path = all.map((m) => m.lan);
  const clocks = new Map();
  for (const row of parsed.getComments()) {
    const t = row.comment.match(/\[%clk (\d+):(\d+):([\d.]+)/);
    if (t) clocks.set(row.fen, +t[1] * 3600 + +t[2] * 60 + +t[3]);
  }
  const base = Number(h.TimeControl?.split('+')[0]) || null;
  let engineName;
  for (const { m, i } of student.slice(offset, chunk ? offset + 6 : undefined)) {
    const board = new Chess(m.before),
      part = phase(board);
    const history = { start, moves: path.slice(0, i) };
    const { d, uncertain } = await withEngine('review', async (engine) => {
      engineName = engine.name;
      const read = (dep) =>
        compare(
          engine,
          m.before,
          m.lan,
          Number(rating) || Number(h[who === 'white' ? 'WhiteElo' : 'BlackElo']) || 1500,
          dep,
          history,
        );
      const fast = await read(10);
      if (fast.cpLoss !== null && fast.cpLoss < 30 && fast.playedMove.candidateRank) return { d: fast };
      const deep = await read(14);
      if (!!level[fast.classification] === !!level[deep.classification]) return { d: deep };
      const last = await read(16);
      return { d: last, uncertain: !!level[deep.classification] !== !!level[last.classification] };
    });
    const a = d.bestMove,
      b = d.playedMove;
    const raw = d.practical.reasonable ? 'best_or_near_best' : d.classification;
    const classification = uncertain ? 'uncertain' : raw;
    const before = a.score?.value,
      after = b.score?.value;
    const impact =
      d.cpLoss == null
        ? d.practical.label === 'allows_mate' && before < -350
          ? 0.1
          : 1
        : Math.max(0, Math.tanh(before / 330) - Math.tanh(after / 330)) / 2;
    moves.push({
      ply: i + 1,
      moveNumber: board.moveNumber(),
      color: who,
      fen: m.before,
      playedSan: m.san,
      playedUci: m.lan,
      bestSan: a.san,
      bestUci: a.uci,
      cpLoss: d.cpLoss,
      features: features(m.before, a.uci),
      explanation: explain(d),
      improvement: a.uci !== b.uci ? explain({ ...d, playedMove: null }) : null,
      classification,
      uncertain,
      phase: part,
      bestScore: a.score,
      playedScore: b.score,
      depth: d.depth,
      bestLineSan: a.lineSan.slice(0, 7),
      bestLineUci: a.lineUci.slice(0, 7),
      playedLineSan: b.lineSan.slice(0, 7),
      forcingOpportunity: d.forcingOpportunity,
      reasonType: d.reasonType,
      label: d.practical.label,
      impact,
      inCheck: board.inCheck(),
      choice: board.moves().length > 1,
      clock: clocks.get(m.after) ?? null,
      clockBefore: i < 2 ? base : (clocks.get(all[i - 2].after) ?? null),
    });
  }
  const analyzedMoves = offset + moves.length;
  return {
    version,
    engine: { name: engineName, depths: [10, 14, 16] },
    moves,
    playerColor: who,
    analyzedMoves,
    total: student.length,
    complete: analyzedMoves === student.length,
    ...summarize(moves),
  };
}
