import { profile, topics, fail, replay, issue } from './training.js';
const day = 86400000;
const controls = (g) => String(g.timeControl || '').replace(/\+0$/, '');
const scores = (list) => ({ n: list.length, bad: list.filter((x) => x.bad).length });
export const independent = (g) =>
  !g.local && !g.demo && !g.assisted && !g.position && g.rated === true && g.endTime > 0 && !!controls(g);
export function measure(p, topic, start) {
  const row = p.rows.find((x) => x.id === topic);
  if (!row || !start) return null;
  const rows = row.samples.filter((x) => independent(x.g));
  const controlsSeen = rows.filter((x) => x.g.endTime * 1000 < start).map((x) => controls(x.g));
  const counts = new Map();
  for (const clock of controlsSeen) counts.set(clock, (counts.get(clock) || 0) + 1);
  const control = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!control) return null;
  const subset = rows.filter((x) => controls(x.g) === control);
  const sample = (before) => {
    const xs = subset.filter((x) => x.g.endTime * 1000 < start === before);
    return { ...scores(xs), games: new Set(xs.map((x) => x.g.id)).size };
  };
  const before = sample(true),
    after = sample(false);
  const ready = [before, after].every((x) => x.games >= 3 && x.n >= 10);
  return { before, after, control, ready, improved: ready && after.bad / after.n < before.bad / before.n };
}
export function startLesson(s, topic, t = Date.now()) {
  if (!Object.hasOwn(topics, topic)) return;
  const plan = ((s.cycles ??= {})[s.track] ??= {});
  plan[topic] ??= t;
}
export function program(s, p = profile(s), now = Date.now()) {
  const cycles = s.cycles?.[s.track] || {};
  const attempts = (s.attempts || []).filter((a) => a.track === s.track);
  const lab = (s.simulations || []).filter((x) => x.track === s.track);
  const reports = Object.entries(cycles).map(([topic, start]) => ({
    topic,
    start,
    result: measure(p, topic, start),
  }));
  const earned = (topic) => {
    const fresh = attempts.filter((x) => x.topic === topic && x.fresh).slice(-10);
    const trials = lab.filter((x) => x.topic === topic && !x.repeat);
    const field = reports.find((x) => x.topic === topic)?.result;
    const stage =
      fresh.length < 3
        ? 0
        : fresh.filter((x) => x.clean).length < Math.ceil(0.75 * fresh.length)
          ? 1
          : fresh.length < 6
            ? 2
            : trials.filter((x) => x.passed).length < 2
              ? 3
              : field?.improved
                ? 5
                : 4;
    return {
      stage,
      tested: fresh.length,
      clean: fresh.filter((x) => x.clean).length,
      played: trials.length,
      passed: trials.filter((x) => x.passed).length,
    };
  };
  const alternatives = p.rows.filter((r) => r.confirmed && earned(r.id).stage < 5);
  const focus = (!s.focus?.[s.track] && earned(p.focus).stage === 5 && alternatives[0]?.id) || p.focus;
  const skill = earned(focus);
  const week = attempts.filter((x) => x.at >= now - 7 * day && x.fresh);
  const notes = p.games
    .flatMap((g) => g.analysis.moves.map((m) => s.notes?.[g.id + '-' + (m.ply - 1)]))
    .filter(Boolean);
  const causes = Object.keys(topics)
    .map((k) => [k, notes.filter((n) => n.cause === k).length])
    .filter((x) => x[1])
    .sort((a, b) => b[1] - a[1]);
  const decisions = p.games.flatMap((g) => g.analysis.moves.filter((m) => m.choice && !m.uncertain));
  const winning = p.games.filter(
    (g) =>
      independent(g) &&
      g.analysis.moves.some((m) => m.bestScore?.type === 'cp' && m.bestScore.value >= 200 && !m.uncertain),
  );
  const time = decisions.filter((m) => m.clockBefore != null && m.clockBefore < 30);
  const replies = notes.filter((x) => typeof x.matched === 'boolean');
  const plans = [
    focus,
    ...alternatives.map((x) => x.id),
    'defense',
    'calculation',
    'conversion',
    'strategy',
    'endgame',
  ];
  const weeklyGames = p.games.filter((g) => independent(g) && g.endTime * 1000 >= now - 7 * day);
  return {
    track: s.track,
    focus,
    goal: s.goal,
    rating: p.currentRating,
    skill,
    mode: ['frequent', 'regular', 'normal', 'minimal', 'minimal', 'minimal'][skill.stage],
    steps: [...new Set(plans)].map((topic) => ({ topic, ...earned(topic) })),
    causes,
    reports,
    week: {
      from: now - 7 * day,
      fresh: week.length,
      clean: week.filter((x) => x.clean).length,
      games: weeklyGames.length,
      simulations: lab.filter((x) => x.at >= now - 7 * day).length,
      minutes: s.minutes,
    },
    signals: {
      conversions: [winning.filter((g) => g.result === 'win').length, winning.length],
      clock: [time.filter(fail).length, time.length],
      predictions: [replies.filter((x) => x.matched).length, replies.length],
      confident: [
        replies.filter((x) => !x.matched && x.confidence === 'high').length,
        replies.filter((x) => x.confidence === 'high').length,
      ],
    },
    evidence: p.rows.map((r) => ({
      topic: r.id,
      confirmed: r.confirmed,
      n: r.count,
      bad: r.misses.length,
      games: r.distinct,
    })),
    reason:
      p.repeated?.cause === focus
        ? 'reflection'
        : p.rows.some((r) => r.id === focus && r.confirmed)
          ? 'recurring'
          : 'practice',
  };
}

export function selectScenario(s, p = profile(s), random = Math.random) {
  const focus = program(s, p).focus;
  const past = new Set((s.simulations || []).map((x) => x.key));
  const candidates = [];
  const focusMoves = new Set(p.rows.find((r) => r.id === focus)?.samples.map((x) => x.m));
  for (const g of p.games) {
    const moves = g.analysis.moves;
    for (const [i, m] of moves.entries()) {
      if (i < 1 || !m.choice || m.uncertain || !m.playedUci || !m.bestUci) continue;
      const bad = fail(m);
      if (
        !bad &&
        (m.classification !== 'best_or_near_best' || moves.slice(Math.max(0, i - 2), i + 2).some(fail))
      )
        continue;
      const key = g.id + '-' + m.ply;
      const relevant = focusMoves.has(m) || s.notes?.[g.id + '-' + (m.ply - 1)]?.cause === focus;
      candidates.push({
        key,
        bad,
        g,
        m,
        i,
        relevant,
        repeat: past.has(key),
        rank: random() + Number(relevant) * 2 + Number(m.impact || 0),
      });
    }
  }
  if (!candidates.length) return null;
  const wantMistake = random() >= 0.25;
  const fresh = candidates.some((x) => !x.repeat) ? candidates.filter((x) => !x.repeat) : candidates;
  const pool = fresh.some((x) => x.bad === wantMistake) ? fresh.filter((x) => x.bad === wantMistake) : fresh;
  const { g, m, i, key, repeat, relevant } = pool.sort((a, b) => b.rank - a.rank)[0];
  const start = g.analysis.moves[Math.max(0, i - 1 - Math.floor(random() * 2))];
  const { h } = replay(g);
  const inc = Number(controls(g).split('+')[1]) || 0;
  const seconds =
    start.clockBefore ??
    (start.ply > 2 ? g.analysis.moves.find((x) => x.ply === start.ply - 2)?.clock : null);
  return {
    gameId: g.id,
    key,
    track: s.track,
    topic: relevant ? focus : issue(m),
    target: m.ply,
    start: start.fen,
    offset: start.ply - 1,
    script: h.slice(start.ply - 1, m.ply - 1).map((x) => x.lan),
    moves: [],
    seconds: seconds > 0 ? seconds : 90,
    remaining: seconds > 0 ? seconds : 90,
    increment: seconds > 0 ? inc : 0,
    originalClock: seconds > 0,
    repeat,
    elo: p.currentRating || 1400,
    limit: 4,
  };
}
export function simulationAction(sim) {
  // Preserve the lead-in while the student follows the actual game. Branch immediately on deviation.
  const i = sim.moves.length;
  return sim.script[i] && sim.moves.every((m, k) => m === sim.script[k]) ? sim.script[i] : null;
}
