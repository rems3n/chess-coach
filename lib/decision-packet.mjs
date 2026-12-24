import { Chess } from 'chess.js';
import { scoreNumber } from './stockfish.mjs';

export function uciToSan(fen, uci) {
  if (!uci || uci === '(none)') return null;
  try {
    const game = new Chess(fen);
    return game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' })?.san || null;
  } catch {
    return null;
  }
}

export function pvToSan(fen, pv = [], limit = 10) {
  const game = new Chess(fen),
    out = [];
  for (const uci of pv.slice(0, limit)) {
    try {
      const move = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' });
      if (!move) break;
      out.push(move.san);
    } catch {
      break;
    }
  }
  return out;
}

export function classifyLoss(cpLoss) {
  if (cpLoss == null) return 'unverified';
  if (cpLoss <= 25) return 'best_or_near_best';
  if (cpLoss <= 60) return 'small_inaccuracy';
  if (cpLoss <= 120) return 'inaccuracy';
  if (cpLoss <= 250) return 'mistake';
  return 'blunder';
}

function forcingSan(san = '') {
  return /[x+#]/.test(san);
}

function lineHasForcingMoves(lineSan = [], plies = 4) {
  return lineSan.slice(0, plies).some(forcingSan);
}

function inferReason(best, played, cpLoss) {
  const bestLine = best?.lineSan || [];
  const playedLine = played?.lineSan || [];
  const bestForcing = forcingSan(best?.san) || lineHasForcingMoves(bestLine, 4);
  const playedForcing = lineHasForcingMoves(playedLine, 4);
  if (bestForcing && cpLoss >= 50) return 'tactical';
  if (cpLoss >= 180 && (bestForcing || playedForcing)) return 'tactical';
  if (cpLoss <= 40) return 'none';
  return 'positional_or_practical';
}

export function compareScores(best, played, rating = 1500) {
  const a = scoreNumber(best),
    b = scoreNumber(played);
  const cpLoss = a != null && b != null ? Math.max(0, a - b) : null;
  const mate = (x) => (x?.type === 'mate' ? Math.sign(x.value) : 0);
  const m = mate(best),
    n = mate(played);
  const label =
    !best || !played
      ? 'unverified'
      : m === 1 && n === 1
        ? 'retains_mate'
        : m === -1 && n === -1
          ? 'forced_loss'
          : n === -1
            ? 'allows_mate'
            : m === 1
              ? 'misses_mate'
              : cpLoss == null
                ? 'unverified'
                : 'evaluation';
  const tolerance = rating < 1100 ? 80 : rating < 1600 ? 55 : rating < 2000 ? 40 : 30;
  // A large raw swing between two clearly winning scores can still retain the win.
  const held = label === 'retains_mate' || (b != null && b >= 400 && (a >= 400 || m === 1));
  // Large centipawn swings in a position already lost on both lines
  // are unstable. Don't teach them as the moment the game was lost.
  const lost = a != null && a <= -600 && (n === -1 || (b != null && b <= -600));
  const reasonable = n === 1 || held || (label === 'evaluation' && cpLoss <= tolerance);
  const classification = lost ? 'already_lost' : held
    ? 'best_or_near_best'
    : label === 'evaluation'
      ? classifyLoss(cpLoss)
      : label === 'allows_mate' || label === 'misses_mate'
        ? 'blunder'
        : label;
  return { cpLoss, label, classification, reasonable, tolerance };
}

export function buildDecisionPacket({
  fen,
  topLines = [],
  playedLine = null,
  playedUci = null,
  rating = 1500,
  maxCandidates = 5,
}) {
  const normalized = topLines.slice(0, maxCandidates).map((line, index) => ({
    rank: line.multipv || index + 1,
    uci: line.pv?.[0] || null,
    san: uciToSan(fen, line.pv?.[0]),
    score: line.score || null,
    lineUci: (line.pv || []).slice(0, 10),
    lineSan: pvToSan(fen, line.pv || [], 10),
    depth: line.depth || null,
  }));
  const best = normalized[0] || null;
  const result = compareScores(best?.score, playedLine?.score, rating);
  const { cpLoss } = result;
  const playedSan = playedUci ? uciToSan(fen, playedUci) : null;
  const rankMatch = playedUci ? normalized.find((x) => x.uci === playedUci) : null;
  const played = playedUci
    ? {
        uci: playedUci,
        san: playedSan,
        score: playedLine?.score || null,
        cpLoss,
        candidateRank: rankMatch?.rank || null,
        lineUci: (playedLine?.pv || []).slice(0, 10),
        lineSan: pvToSan(fen, playedLine?.pv || [], 10),
      }
    : null;
  const classification = played ? result.classification : null;
  const reasonType = played
    ? result.label === 'evaluation'
      ? inferReason(best, played, cpLoss)
      : result.label
    : null;
  const practical = played
    ? {
        reasonable: result.reasonable,
        label: result.label,
        rationale:
          result.label === 'evaluation'
            ? result.reasonable
              ? 'The move preserves a practical result.'
              : 'Compare the strongest reply to each move.'
            : result.label.replaceAll('_', ' '),
      }
    : null;
  return {
    fen,
    bestMove: best,
    topCandidates: normalized,
    playedMove: played,
    cpLoss,
    classification,
    reasonType,
    practical,
    forcingOpportunity: !!best?.san && forcingSan(best.san),
    comparison: {
      bestContinuation: best?.lineSan || [],
      playedContinuation: played?.lineSan || [],
      explanationGuardrail:
        reasonType === 'tactical'
          ? 'Any tactical explanation must be supported by the verified continuations above.'
          : 'Do not call this a tactical mistake unless a verified continuation demonstrates a concrete tactic.',
    },
  };
}
