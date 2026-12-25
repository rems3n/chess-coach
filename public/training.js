import { Chess } from './vendor/chess.js';
import { prioritizeItems, masteryStatus } from './mastery.js';
import { buildOpeningItems } from './opening-training.js';
export const hash = (t) => {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
};
export const side = (c) => (c === 'w' ? 'white' : 'black');
export const fail = (m) => ['inaccuracy', 'mistake', 'blunder'].includes(m.classification) && !m.uncertain;
export const complete = (g) => g.analysis?.version === 3 && g.analysis.complete;
export const topics = {
  loose: [
    'Undefended pieces',
    'Find an attacked piece with no defender. Compare moving, covering or creating a stronger threat.',
    'hangingPiece trappedPiece defensiveMove',
  ],
  pins: [
    'Absolute pins',
    'Trace each line leading to your king. Which pieces cannot leave that line?',
    'pin defensiveMove',
  ],
  fork: [
    'Double attacks',
    'Scan for moves attacking two pieces. Check whether your opponent can answer both threats.',
    'fork',
  ],
  basics: [
    'Board vision',
    'Identify checks and attacks. Before moving, count the defenders of the destination square.',
    'mateIn1 hangingPiece',
  ],
  defense: [
    'Defensive awareness',
    'What changed with the last move? Test your candidate against the strongest check, capture or direct threat.',
    'defensiveMove trappedPiece',
  ],
  tactics: [
    'Forcing moves',
    'List checks and captures. Look for two targets on a single square or line. Calculate the reply before you commit.',
    'fork pin discoveredAttack hangingPiece mateIn2',
  ],
  calculation: [
    'Calculation',
    'Choose two candidates. For each, visualize the best defense, then evaluate the position when the forcing moves stop.',
    'deflection attraction sacrifice mateIn2',
  ],
  strategy: [
    'Positional play',
    'Find a weakness, identify your opponent’s plan and improve your least active piece. Ask which pawn break changes the position.',
    'quietMove advantage',
  ],
  conversion: [
    'Conversion',
    'When ahead, compare a direct threat with simplification. Check that the resulting ending is still won before trading.',
    'crushing promotion advantage',
  ],
  endgame: [
    'Endgame technique',
    'Count passed-pawn races, activate the king and test counterplay. In rook endings, check whether the defender can give checks from afar.',
    'pawnEndgame rookEndgame endgame promotion',
  ],
  time: [
    'Time pressure',
    'On a short clock, check the opponent’s threat first. Pick a safe candidate, then scan once for a forcing reply.',
    'defensiveMove fork hangingPiece',
  ],
  opening: [
    'Opening decisions',
    'Compare development, control of the center and king safety. Recognize the opponent’s threat before recalling your line.',
    'quietMove pin hangingPiece',
  ],
};
export const tiers = [
  [800, 'Foundations', 'Checks, legal escapes and undefended pieces', 'basics'],
  [1200, 'Club fundamentals', 'Double attacks, pins and safe development', 'tactics'],
  [1500, 'Practical play', 'Threat detection and candidate selection', 'defense'],
  [1800, 'The road to 1800', 'Calculation against resistance and conversion', 'calculation'],
  [2100, 'Advanced play', 'Prophylaxis and technical endings', 'strategy'],
  [2400, 'Expert study', 'Quiet moves, deep calculation and defensive resources', 'calculation'],
  [Infinity, 'Master study', 'Independent annotations, critical testing and practical endings', 'endgame'],
];
export const tier = (r) => tiers.find((t) => r < t[0]);
export function rating(s, track = s.track) {
  return (
    Number(s.chessStats?.['chess_' + track]?.last?.rating) ||
    Number(s.games.find((g) => g.timeClass === track && g.rating && !g.local)?.rating) ||
    Number(s[track]) ||
    0
  );
}
export const pace = (t) => {
  const [base, inc] = String(t || '')
      .split('+')
      .map(Number),
    v = base + 40 * (inc || 0);
  return !v ? 'unclassified' : v < 180 ? 'bullet' : v < 600 ? 'blitz' : v < 3600 ? 'rapid' : 'classical';
};
export function parseGame(pgn, color, username = '') {
  const b = new Chess();
  b.loadPgn(pgn, { strict: false });
  const h = b.getHeaders(),
    moves = b.history({ verbose: true });
  if (!moves.length) throw Error('The PGN has no moves.');
  const key = ['White', 'Black'].find((k) => username && h[k]?.toLowerCase() === username.toLowerCase());
  const me = color === 'auto' ? key?.toLowerCase() : color;
  if (!['white', 'black'].includes(me)) throw Error('Select White or Black to identify your moves.');
  const white = me === 'white';
  const sig = [h.White, h.Black, h.Date, h.Round, h.FEN, moves.map((m) => m.lan).join(' ')].join('|');
  return {
    id: 'pgn-' + hash(sig),
    pgn,
    color: me,
    opponent: h[white ? 'Black' : 'White'] || 'Opponent',
    rating: Number(h[white ? 'WhiteElo' : 'BlackElo']) || null,
    result:
      h.Result === '1/2-1/2'
        ? 'draw'
        : !['1-0', '0-1'].includes(h.Result)
          ? 'unfinished'
          : (h.Result === '1-0') === white
            ? 'win'
            : 'loss',
    timeClass: pace(h.TimeControl),
    timeControl: h.TimeControl,
    endTime: Date.parse(h.Date?.replaceAll('.', '-')) / 1000 || null,
  };
}
export function replay(g) {
  const b = new Chess();
  b.loadPgn(g.pgn, { strict: false });
  const h = b.history({ verbose: true });
  return { start: h[0]?.before || b.fen(), h };
}
const rules = {
  defense: (m) => m.inCheck,
  loose: (m) => m.features?.exposed?.length,
  pins: (m) => m.features?.pinned?.length,
  fork: (m) => m.features?.doubleAttack?.length,
  tactics: (m) => m.forcingOpportunity,
  endgame: (m) => m.phase === 'endgame',
  opening: (m) => m.phase === 'opening',
  strategy: (m) => m.phase === 'middlegame' && !m.inCheck && !m.forcingOpportunity,
  conversion: (m) => m.bestScore?.type === 'cp' && m.bestScore.value >= 180 && m.bestScore.value < 700,
  time: (m) => m.clock != null && m.clock < 30,
};
export const issue = (m) =>
  m.features?.doubleAttack?.length
    ? 'fork'
    : m.features?.exposed?.length
      ? 'loose'
      : m.features?.pinned?.length
        ? 'pins'
        : m.inCheck || m.label === 'allows_mate'
          ? 'defense'
          : m.phase === 'endgame'
            ? 'endgame'
            : m.forcingOpportunity
              ? 'tactics'
              : m.phase === 'opening'
                ? 'opening'
                : 'strategy';
export function profile(s) {
  const r = rating(s),
    games = s.games
      .filter(
        (g) =>
          complete(g) &&
          g.timeClass === s.track &&
          !g.assisted &&
          !g.demo &&
          g.result !== 'unfinished' &&
          !g.position,
      )
      .sort((a, b) => (b.endTime || 0) - (a.endTime || 0))
      .slice(0, 50);
  const rows = Object.entries(rules)
    .map(([id, test]) => {
      const samples = [];
      for (const g of games) {
        let last = -10;
        for (const m of g.analysis.moves) {
          if (
            !test(m) ||
            !m.choice ||
            m.uncertain ||
            ['forced_loss', 'already_lost', 'unverified'].includes(m.classification)
          )
            continue;
          const bad = fail(m);
          if (bad && m.ply - last <= 4) {
            last = m.ply;
            continue;
          }
          if (bad) last = m.ply;
          samples.push({ g, m, bad });
        }
      }
      const misses = samples.filter((x) => x.bad),
        distinct = new Set(misses.map((x) => x.g.id)).size;
      const count = samples.length,
        score =
          misses.reduce((n, x) => n + (x.m.impact + 0.06) * (games.indexOf(x.g) < 10 ? 1 : 0.65), 0) /
          (count + 8);
      return { id, samples, misses, count, distinct, score, confirmed: distinct >= 3 && count >= 10 };
    })
    .filter((x) => x.count)
    .sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || b.score - a.score);
  const suggested = rows.find((x) => x.confirmed);
  const observations = games
    .flatMap((g) =>
      g.analysis.moves.filter(fail).map((m) => ({ g, m, cause: s.notes?.[g.id + '-' + (m.ply - 1)]?.cause })),
    )
    .filter((x) => topics[x.cause]);
  const repeated = observations.find(
    (x) => new Set(observations.filter((o) => o.cause === x.cause).map((o) => o.g.id)).size >= 2,
  );
  const focus = s.focus?.[s.track] || repeated?.cause || suggested?.id || tier(r || 1000)[3];
  return {
    games,
    rows,
    focus,
    repeated,
    focusRow: rows.find((x) => x.id === focus),
    currentRating: r,
    level: tier(r || 1000)[1],
  };
}
export function personal(s) {
  const seen = new Set(),
    out = [];
  for (const g of s.games)
    for (const m of g.analysis?.criticalPositions || []) {
      if (
        g.demo ||
        g.result === 'unfinished' ||
        (g.analysis?.version && g.analysis.version !== 3) ||
        !m?.fen ||
        !m.bestUci ||
        seen.has(m.fen) ||
        g.analysis?.complete === false ||
        m.uncertain
      )
        continue;
      seen.add(m.fen);
      out.push({
        ...m,
        id: g.id + ':' + m.ply + ':' + hash(m.fen),
        gameId: g.id,
        topic: topics[s.notes?.[g.id + '-' + (m.ply - 1)]?.cause]
          ? s.notes[g.id + '-' + (m.ply - 1)].cause
          : issue(m),
        source: g.opponent,
        track: g.timeClass,
        line: m.bestLineUci?.length >= 3 ? m.bestLineUci.slice(0, 3) : [m.bestUci],
      });
    }
  return out;
}
// Connect a retry to later play in the same skill. Use the same verified,
// unassisted sample as Progress. Repeated drills never count as game decisions.
export function followUp(s, prof) {
  if (!prof.games.length) return;
  // Deduplicate positions within each game only. The same opening can recur
  // after a retry and must not displace the original decision.
  const cards = new Map();
  for (const game of prof.games)
    for (const card of personal({ games: [game], notes: s.notes }))
      cards.set(game.id + ':' + card.ply, card);
  const practiced = new Map();
  for (const event of s.attempts) {
    if (!event.skipped && event.track === s.track && !practiced.has(event.id))
      practiced.set(event.id, event.at);
  }
  const candidates = [];
  for (const row of prof.rows) {
    for (const { g, m } of row.misses) {
      const card = cards.get(g.id + ':' + m.ply);
      if (!card || !g.pgn || card.topic !== row.id || !card.playedSan) continue;
      const since = practiced.get(card.id);
      candidates.push({ card, game: g, row, since });
    }
  }
  // Keep the most recently practiced skill visible as fresh games arrive.
  candidates.sort(
    (a, b) =>
      (b.since || 0) - (a.since || 0) ||
      Number(b.row.id === prof.focus) - Number(a.row.id === prof.focus) ||
      (b.game.endTime || 0) - (a.game.endTime || 0) ||
      b.card.impact - a.card.impact,
  );
  if (!candidates.length) return;
  const { card, game, row, since } = candidates[0];
  const later = since ? row.samples.filter((x) => x.g.id !== game.id && x.g.endTime * 1000 > since) : [];
  return { card, game, skill: row.id, since, later, misses: later.filter((x) => x.bad).length };
}
export function repertoire(s) {
  return buildOpeningItems(
    s.games.filter((g) => !g.demo && g.result !== 'unfinished' && g.analysis?.complete !== false),
  ).map((x) => ({ ...x, opening: true, topic: 'opening', line: [x.expectedUci] }));
}
export function drill(row, topic) {
  const [key, fen, moves, difficulty, theme] = row;
  const b = new Chess(fen),
    line = moves.split(' ');
  b.move(line.shift());
  return {
    id: 'lc:' + key,
    fen: b.fen(),
    line,
    difficulty,
    theme,
    topic,
    source: 'Lichess',
    last: b.history({ verbose: true })[0].lan,
  };
}
export function queue(s, bank, topic, filter = 'mix', n = 5) {
  const openings = filter.startsWith('opening'),
    cards = openings ? repertoire(s) : personal(s);
  const mastery = openings ? s.openingMastery : s.puzzleMastery;
  if (!openings && filter !== 'new' && filter !== 'all') {
    for (const row of bank) {
      const id = 'lc:' + row[0],
        mem = mastery[id];
      if (mem && ['due', 'mastered'].includes(masteryStatus(mem)))
        cards.push(drill(row, s.attempts.find((a) => a.id === id)?.topic || topic));
    }
  }
  const chosen = cards.filter((x) => !openings || !s.openSide || x.color === s.openSide);
  const list = prioritizeItems(chosen, mastery);
  if (openings || ['due', 'new', 'mastered', 'all'].includes(filter))
    return list
      .filter(
        (x) =>
          ['opening', 'all'].includes(filter) ||
          masteryStatus(mastery[x.id]) === filter.replace('opening-', ''),
      )
      .slice(0, n);
  const r = rating(s) || 1000,
    recent = s.attempts.filter((x) => x.fresh && x.topic === topic && x.track === s.track).slice(-8);
  const target = Math.min(
    2800,
    r +
      Math.max(
        -240,
        Math.min(
          260,
          recent.reduce((v, a) => v + (a.clean ? 40 : -60), 0),
        ),
      ),
  );
  const themes = topics[topic][2].split(' ');
  const rank = (x) => Math.abs(x[3] - target) + (mastery['lc:' + x[0]] ? 4000 : 0);
  const fresh = bank
    .filter((x) => filter === 'thematic' || themes.includes(x[4]))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, n)
    .map((x) => drill(x, topic));
  if (filter === 'study' || filter === 'thematic') return fresh;
  const due = list.filter((x) => masteryStatus(mastery[x.id]) === 'due');
  const picks = [
    ...due,
    ...list.filter((x) => x.gameId && x.topic === topic && x.track === s.track),
    ...list.filter((x) => x.gameId && x.track === s.track),
    ...list.filter((x) => x.gameId && !['blitz', 'rapid'].includes(x.track)),
  ];
  const unique = [...new Map(picks.map((x) => [x.id, x])).values()].slice(0, Math.ceil(n / 2));
  const out = [];
  while (out.length < n && (unique.length || fresh.length)) {
    if (unique.length) out.push(unique.shift());
    if (fresh.length) out.push(fresh.shift());
  }
  return [...new Map(out.map((o) => [o.id, o])).values()].slice(0, n);
}
