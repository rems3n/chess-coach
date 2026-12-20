import { studio } from './studio.js';
import { memberUI } from './member-ui.js';
import { program, startLesson } from './program.js';
import { levels, levelFor, scheduled, question } from './coaching.js';
import { loadCache, writeCache, forgetCache } from './storage.js';
import { foundations, syllabus, instruction } from './course.js';
import { Chess } from './vendor/chess.js';
import { Chessground } from './vendor/ground/chessground.js';
import icons from './vendor/icons.js';
import { emptyMastery, masteryStatus, recordMasteryAttempt } from './mastery.js';
import {
  side,
  hash,
  complete,
  fail,
  parseGame,
  replay,
  topics,
  tier,
  tiers,
  profile,
  rating,
  queue,
  drill,
  personal,
  repertoire,
  issue,
} from './training.js';

const $ = (s) => document.querySelector(s),
  app = $('#app'),
  modal = $('dialog');
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[k],
  );
const fmt = (n) => Number(n).toLocaleString('en-US'),
  icon = (k) => icons[k] || '';
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const uid = () => crypto.randomUUID(),
  now = () => Date.now(),
  other = (c) => (c === 'w' ? 'b' : 'w');
const act = (a, t, cl = '', i = '', attrs = '') =>
  `<button class="${cl}" data-act="${esc(a)}" ${attrs}>${icon(i)}${t}</button>`;
const link = (r, t, cl = '', i = '') => act('go:' + r, t, cl, i);
const options = (pairs, value) =>
  pairs
    .map(([k, v]) => `<option value="${esc(k)}" ${k == value ? 'selected' : ''}>${esc(v)}</option>`)
    .join('');
const select = (id, list, val) => `<select id="${id}">${options(list, val)}</select>`;
const num = (id, val, min = 100, max = 3200) =>
  `<input type="number" id="${id}" min="${min}" max="${max}" value="${val || ''}" inputmode="numeric">`;
let toastTimer;
function toast(t) {
  $('#toast').textContent = t;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('#toast').textContent = ''), 4200);
}
function dialog(title, text) {
  modal.innerHTML = `<div class="row"><h2>${title}</h2>${act('close', '', 'round', 'x', 'aria-label="Close"')}</div>${text}`;
  modal.showModal();
}
async function api(url, data, method = data ? 'POST' : 'GET', signal = AbortSignal.timeout(45000)) {
  const res = await fetch('/api/' + url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
    signal,
  });
  const out = await res.json();
  if (!res.ok) throw Object.assign(Error(out.error || 'Please try again.'), { status: res.status });
  return out;
}
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
let user = null,
  s,
  bank = [],
  prof,
  route,
  view,
  ground,
  bound,
  chart,
  activeView,
  session,
  rv,
  live,
  engine,
  flipped = false,
  mode = '',
  job = false,
  stopJobs = false,
  syncTimer,
  writing = Promise.resolve(),
  epoch = 0;
let member = { access: false },
  revision,
  conflict = false,
  queued = false;
const track = (name) => api('v1/activity', { name }).catch(() => {});
const shared = {
  state: () => ({ s, prof, route, user, engine, member, access: member.access }),
  api,
  act,
  link,
  esc,
  go,
  render,
  board,
  save,
  toast,
  track,
  select,
  openReview,
  dialog,
  sync,
  forget: async () => {
    clearTimeout(syncTimer);
    stopJobs = true;
    await forgetCache(key());
    user = null;
    s = null;
  },
};
const lab = studio(shared);
const accountUI = memberUI(shared);
function currentMode() {
  return s.settings.adaptive && member.access && s.settings.coachMode !== 'ask_only'
    ? program(s, prof).mode
    : s.settings.coachMode || 'normal';
}
function student() {
  const { focus, rating, skill, reason } = program(s, prof);
  return {
    focus,
    rating,
    skill,
    reason,
    seconds: live.control === '0' ? null : Math.ceil(left(live.side) / 1000),
  };
}
const noAccount = {
  track: 'rapid',
  rapid: 0,
  blitz: 0,
  goal: 1800,
  focus: {},
  games: [],
  notes: {},
  puzzleMastery: {},
  openingMastery: {},
  retryHistory: [],
  attempts: [],
  minutes: 15,
  settings: {},
  plan: [],
  threads: {},
  bookmarks: [],
  training: {},
  openSide: '',
  preferences: {},
};
const key = () => (user ? 'coach3:user:' + user.id : 'coach3:guest');
const persistent = () => ({
  ...s,
  live,
  session,
  review: rv ? { id: rv.g.id, ply: rv.ply, branch: rv.branch, shown: rv.shown } : null,
});
function save() {
  s.savedAt = now();
  const state = persistent();
  try {
    writeCache(key(), state).catch(() => toast('Storage full. Export games from Review.'));
    if (!user) {
      localStorage.setItem('cc_retry_history', JSON.stringify(s.retryHistory));
      localStorage.setItem('cc_allow_takebacks', JSON.stringify(s.settings.allowTakebacks !== false));
    }
  } catch {
    toast('Device storage full. Export games from Review before leaving.');
  }
  if (user) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(sync, 500);
  }
}
function sync() {
  if (!user || conflict) return false;
  const id = user.id,
    payload = structuredClone(persistent());
  writing = writing
    .then(async () => {
      if (user?.id === id && !conflict) {
        const result = await api('account/state', { userId: id, state: payload, revision }, 'PUT');
        revision = result.revision;
        return true;
      }
    })
    .catch((err) => {
      if (err.status === 409) {
        conflict = true;
        dialog(
          'Another device saved your progress',
          '<p>Cloud sync has paused. Download your local changes before reloading the latest cloud copy.</p>' +
            act('localExport', 'Download local changes', 'outline') +
            act('reloadCloud', 'Reload cloud copy', 'primary'),
        );
        return false;
      }
      toast('Saved locally. Cloud sync unavailable.');
      return false;
    });
  return writing;
}
function load(state) {
  s = { ...structuredClone(noAccount), ...state };
  if (s.settings.coachMode === 'guided') {
    s.settings.coachMode = 'normal';
    s.settings.pauseOnError = true;
  }
  if (s.pending?.length) {
    s.pending = s.pending.filter((id) =>
      s.games.some((g) => g.id === id && g.pgn && !complete(g) && ['white', 'black'].includes(g.color)),
    );
  }
  if (user && !state.goal) s.goal = user.goals?.next || s.goal;
  live = s.live || newGame({ elo: s.settings.opponentElo || 1450 });
  session = s.session || null;
  if (session) session.loading = false;
  rv = null;
  if (s.review) {
    const g = s.games.find((g) => g.id === s.review.id);
    if (g?.pgn)
      try {
        rv = { ...replay(g), g, ...s.review };
      } catch {}
  }
  prof = profile(s);
}
function legacy() {
  return {
    games: read('cc_games', []),
    puzzleMastery: read('cc_puzzle_mastery', {}),
    openingMastery: read('cc_opening_mastery', {}),
    settings: { allowTakebacks: read('cc_allow_takebacks', true) },
    retryHistory: read('cc_retry_history', []),
  };
}
async function boot() {
  let me;
  try {
    me = await api('auth/me');
  } catch {
    app.innerHTML =
      '<main>Could not verify your account. <button onclick="location.reload()">Retry</button></main>';
    return;
  }
  user = me.user;
  member = await api('v1/membership').catch(() => ({ access: false, unavailable: true }));
  track(user ? 'return' : 'visit');
  if (location.hash === '#/assessment' && !sessionStorage.getItem('assessmentName'))
    location.hash = '/welcome';

  let data = await loadCache(key()).catch(() => read(key(), null));
  if (user) {
    if (!localStorage.getItem('coach3:guest')) localStorage.setItem('coach3:guest', '{}');
    try {
      const cloud = await api('account/state');
      revision = cloud.revision;
      if (
        cloud.state &&
        Object.keys(cloud.state).length &&
        (!data || !data.savedAt || (data.savedAt > 0 && data.savedAt <= (cloud.state.savedAt || 0)))
      )
        data = cloud.state;
    } catch {
      if (!data) throw Error('Cloud unavailable. Reload to recover your account.');
      toast('Cloud unavailable. Using this account’s saved data.');
    }
  } else if (!data) data = legacy();
  load(data || {});
  if (
    user &&
    s.autoSync &&
    !s.pending?.length &&
    now() - (s.lastAuto || 0) > 3600000 &&
    user.chesscom_username &&
    member.access
  )
    refreshGames().catch(() => toast('Automatic import unavailable. Use Sync latest games.'));
  // Neither the public page nor the account forms depend on puzzles or engine health.
  if (!user && ['', '#/welcome', '#/login', '#/signup'].includes(location.hash)) navigate();
  await Promise.all([
    api('../health')
      .then((x) => (engine = x))
      .catch(() => {}),
    Promise.all(Array.from({ length: 6 }, (_, i) => fetch('/drills' + i + '.json').then((r) => r.json())))
      .then((xs) => (bank = xs.flat()))
      .catch(() => toast('Training positions unavailable. Reload to retry.')),
  ]);
  if (!['welcome', 'signup', 'login'].includes(route)) navigate();
  maybeReply();
  if (s.pending?.length) runJobs();
}
const nav = [
  ['home', 'Today', 'house'],
  ['play', 'Play', 'chess-knight'],
  ['analyze', 'Review', 'scan-eye'],
  ['train', 'Train', 'graduation-cap'],
  ['progress', 'Progress', 'chart-no-axes-combined'],
];
function go(page) {
  if (location.hash === '#/' + page) navigate();
  else location.hash = '/' + page;
}
const scrollPositions = new Map();
function navigate() {
  const firstVisit = !route;
  if (route) scrollPositions.set(route, window.scrollY);
  route = location.hash.slice(2) || (user ? 'home' : 'welcome');
  if (route.startsWith('reset/')) route = 'reset';
  if (route === 'plans') track('plans');
  if (user && ['signup', 'login', 'welcome'].includes(route)) {
    route = 'home';
    history.replaceState(null, '', '#/home');
  }
  if (route === 'learn') route = 'train';
  if (route === 'plan') {
    route = 'home';
    history.replaceState(null, '', '#/home');
    render();
    click('preset');
    return;
  }
  if (route === 'play') maybeReply();
  if (route === 'analyze' && s.pending?.length && !job && !stopJobs) runJobs();
  if (route === 'review' && !rv) route = 'analyze';
  if (route === 'puzzles' || route === 'opening-practice') {
    if (!session || session.opening !== (route === 'opening-practice'))
      begin(route === 'puzzles' ? 'mix' : 'opening', prof.focus, false);
  }
  flipped = false;
  mode = '';
  modal.close();
  render();
  if (firstVisit && route === 'welcome') return;
  window.scrollTo(
    0,
    ['home', 'analyze', 'train', 'progress'].includes(route) ? scrollPositions.get(route) || 0 : 0,
  );
}
window.addEventListener('hashchange', () => {
  if (s) navigate();
});
const current = () =>
  route === 'review'
    ? 'analyze'
    : ['puzzles', 'opening-practice', 'openings', 'simulator', 'decision', 'retry'].includes(route)
      ? 'train'
      : route;
function frame(html) {
  const tabs = nav.map(([id, t, i]) => link(id, t, current() === id ? 'active' : '', i)).join('');
  const name = user?.display_name || user?.email || 'Guest';
  return `<div class="shell"><aside class="rail"><div class="brand">${icon('chess-knight')} Chess Coach</div><nav>${tabs}</nav>
 <div class="asideFoot">${link('profile', esc(name), '', 'circle-user-round')}<small>${user ? 'Personal workspace' : 'Local progress'}</small></div></aside>
 <main><header><div class="mobBrand">${icon('chess-knight')} Chess Coach</div><div class="crumb">${nav.find((x) => x[0] === current())?.[1] || 'Account'}${route === 'review' ? ' / Game analysis' : ''}</div><div class="tools">${view && route !== 'home' && !silent() ? act('ask', 'Ask coach', 'quiet', 'circle-help') : ''}${link('profile', user ? 'Profile' : 'Sign in', 'quiet', 'circle-user-round')}</div></header>
 <div class="page ${view && route !== 'home' ? 'hasBoard' : ''}">${html}</div></main><nav class="mobile">${tabs}</nav></div>`;
}
function positionDescription(b) {
  const name = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', p: 'pawn', n: 'knight' };
  return ['w', 'b']
    .map(
      (c) =>
        cap(side(c)) +
        ' ' +
        b
          .board()
          .flat()
          .filter((x) => x?.color === c)
          .map((x) => name[x.type] + ' ' + x.square)
          .join(', '),
    )
    .join('. ');
}
function board(id, b, orientation, onMove, arrows = [], last) {
  view = { id, b, orientation: flipped ? other(orientation) : orientation, onMove, arrows, last };
  return `<div class="boardFrame"><div id="${id}" class="cg-wrap" role="group" aria-label="Chessboard, ${side(b.turn())} to move. ${positionDescription(b)}"></div></div>`;
}
function mount() {
  if (!view) return;
  const { id, b, orientation, onMove, arrows, last } = view;
  const el = $('#' + id),
    fen = b.fen(),
    m = last || b.history({ verbose: true }).at(-1)?.lan;
  const dests = new Map();
  if (onMove)
    for (const mv of b.moves({ verbose: true })) {
      if (!dests.has(mv.from)) dests.set(mv.from, []);
      dests.get(mv.from).push(mv.to);
    }
  const snap = view;
  const cfg = {
    fen,
    orientation: side(orientation),
    turnColor: side(b.turn()),
    coordinates: true,
    viewOnly: false,
    check: b.inCheck() ? side(b.turn()) : false,
    lastMove: m ? [m.slice(0, 2), m.slice(2, 4)] : undefined,
    animation: { enabled: !matchMedia('(prefers-reduced-motion:reduce)').matches, duration: 150 },
    movable: {
      free: false,
      color: onMove ? side(b.turn()) : undefined,
      dests,
      showDests: true,
      events: {
        after: (x, y) => {
          if (view?.b.fen() === fen && snap.id === view.id) attempt(x + y);
        },
      },
    },
    draggable: { enabled: !!onMove, showGhost: true },
    selectable: { enabled: !!onMove },
    premovable: { enabled: false },
  };
  if (bound?.id === id && ground) {
    el.replaceWith(bound);
    if (bound.dataset.fen === fen && ground.state.selected) cfg.selected = ground.state.selected;
    ground.set(cfg);
  } else {
    ground?.destroy();
    bound = el;
    ground = Chessground(el, cfg);
    el.__ground = ground;
  }
  bound.dataset.fen = fen;
  ground.setAutoShapes(
    arrows
      .filter(Boolean)
      .map((u, i) => ({ orig: u.slice(0, 2), dest: u.slice(2, 4), brush: i ? 'red' : 'green' })),
  );
}
function attempt(uci) {
  if (!view?.onMove) return;
  const { b, onMove } = view;
  const moves = b
    .moves({ verbose: true })
    .filter(
      (m) =>
        m.lan === uci || m.lan.slice(0, 4) === uci || m.san.replace(/[+#]/, '') === uci.replace(/[+#]/, ''),
    );
  if (!moves.length) {
    toast('Enter a legal move such as Nf3 or e2e4.');
    mount();
    return;
  }
  if (moves.length > 1) {
    mount();
    dialog(
      'Promote pawn',
      moves
        .map((m) =>
          act('promote:' + m.lan, { q: 'Queen', b: 'Bishop', n: 'Knight', r: 'Rook' }[m.promotion], 'wide'),
        )
        .join(''),
    );
    return;
  }
  onMove(moves[0]);
}
function render() {
  if (route === 'welcome' && app.querySelector('coach-welcome')) return;
  const focus = document.activeElement?.id,
    caret = document.activeElement?.selectionStart;
  const drafts = {};
  for (const e of app.querySelectorAll('input[type=text],textarea'))
    if (e.id && e.id !== 'reflection') drafts[e.id] = e.value;
  view = null;
  prof = profile(s);
  if (member.access) {
    const focus = program(s, prof).focus;
    prof.focus = focus;
    prof.focusRow = prof.rows.find((r) => r.id === focus);
  }
  const html = (
    {
      assessment: lab.assessment,
      decision: lab.decision,
      simulator: lab.simulator,
      retry: lab.retry,
      plans: accountUI.plans,
      terms: accountUI.terms,
      forgot: accountUI.recovery,
      reset: accountUI.recovery,
      welcome: () => '',
      signup: () => entry(true),
      login: () => entry(false),
      home,
      play,
      analyze,
      review,
      profile: account,
      train,
      progress,
      openings,
      puzzles: exercise,
      'opening-practice': exercise,
    }[route] || home
  )();
  if (!view && ground) {
    ground.destroy();
    ground = null;
    bound = null;
  }
  if (route === 'welcome') {
    app.replaceChildren(document.createElement('coach-welcome'));
    return;
  }
  if (route === 'signup' || route === 'login') {
    app.innerHTML = html;
    if (route === 'signup' && s.fromAssessment && $('#merge')) $('#merge').checked = true;
    return;
  }
  app.innerHTML = frame(html);
  mount();
  for (const [id, v] of Object.entries(drafts)) {
    const e = document.getElementById(id);
    if (e) e.value = v;
  }
  if (focus === 'involvement') $('#involvement')?.focus({ preventScroll: true });
  if (focus && drafts[focus] != null) {
    const e = document.getElementById(focus);
    e?.focus({ preventScroll: true });
    if (e && caret != null) e.setSelectionRange(caret, caret);
  }
  const feed = $('.feed');
  if (feed) feed.scrollTop = feed.scrollHeight;
}
const trackPicker = () =>
  `<div class="seg">${['rapid', 'blitz'].map((k) => act('track:' + k, cap(k), s.track === k ? 'on' : '')).join('')}</div>`;
const focusName = () => topics[prof.focus][0];
const due = () =>
  [...Object.values(s.puzzleMastery), ...Object.values(s.openingMastery)].filter(
    (x) => masteryStatus(x) === 'due',
  ).length;
const minutes = () =>
  `<div class="seg minutes">${[5, 15, 30].map((n) => act('time:' + n, n + ' min', s.minutes === n ? 'on' : '')).join('')}</div>`;
function home() {
  const r = prof.currentRating,
    g = prof.games.length,
    focus = prof.focusRow,
    cont = session && session.track === s.track && !session.done && session.items.length;
  const title = cont ? 'Continue your session' : g || r ? focusName() : 'Find your starting level';
  const why = cont
    ? 'Pick up where you left off. ' + topics[session.topic][1]
    : prof.repeated && prof.repeated.cause === prof.focus
      ? 'In multiple ' +
        s.track +
        ' games, your own notes flagged this skill. Revisit the decisions, then solve a new position.'
      : focus?.confirmed
        ? `${focus.misses.length} misses in ${focus.count} comparable decisions across ${prof.games.length} ${s.track} games.`
        : g
          ? 'Review a decision from your games, then test it in another position.'
          : r
            ? 'Start with a practice set at your level. Import games for a personal diagnosis.'
            : 'Try a short set of positions or import your games for a personal lesson.';
  const example = prof.focusRow?.misses.find(({ g, m }) => !s.notes[g.id + '-' + (m.ply - 1)]?.reviewedAt);
  const useLesson = !!(member.access && example?.m.playedUci && !cont);
  const row = cont ? session.items[session.i] : queue(s, bank, prof.focus, 'mix', 1)[0];
  const preview = useLesson ? new Chess(example.m.fen) : row ? new Chess(row.fen) : new Chess();
  return `<section class="welcome row"><div><div class="overline">${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</div><h1>${user?.display_name ? 'Welcome, ' + esc(user.display_name.split(' ')[0]) : 'Your training'}</h1></div>${trackPicker()}</section>
 <section class="hero"><div><div class="overline">${icon('target')} ${g ? 'Today’s focus' : 'Training session'}</div><h2>${title}</h2><p>${why}</p>
 ${cont ? `<p>Position ${session.i + 1} of ${session.items.length}</p>` : minutes()}
 <div class="line">${act(cont ? 'resume' : useLesson ? 'predict:' + s.games.indexOf(example.g) + ':' + example.m.ply : 'today', cont ? 'Resume training' : useLesson ? 'Start my lesson' : 'Start training', 'gold', 'play')}${link('analyze', 'Import games', 'glass', 'import')}</div></div>
 <div class="preview" aria-hidden="true">${board('preview', preview, preview.turn(), null, [], useLesson ? undefined : row?.last)}</div></section>
 <section class="stats">${stat(cap(s.track) + ' rating', r ? fmt(r) : 'Set level', s.track === 'rapid' ? '10 min and longer' : '3 and 5 min', 'go:profile')}${stat('Target', fmt(s.goal), r ? Math.max(0, s.goal - r) + ' points to goal' : 'Set in profile', 'go:profile')}${stat('Reviews due', due(), due() + ' due for review', 'due')}</section>
 ${job ? `<section class="connect row"><small>${s.pending.length} reviews pending · ${user && queued ? 'Analyzing in the background' : 'Check review status'}</small>${link('analyze', 'Review queue', 'text')}</section>` : ''}
 ${g || s.attempts.length ? accountUI.panel() : ''}
 ${r ? roadmap() : `<div class="line">${act('intro', 'Learn the rules', 'outline', 'book-open')}${act('preset', 'Set up my 1800 plan', 'outline', 'target')}</div>`}
 <div class="row"><h2>Practice options</h2>${link('train', 'All training', 'text', 'chevron-right')}</div>
 <div class="cards">${tile('go:play', 'swords', live.moves.length && !live.result ? 'Resume game' : 'Play a game', 'Practice with feedback or play a timed match.')}${tile('go:analyze', 'scan-eye', 'Review decisions', g ? g + ' complete ' + s.track + ' games' : 'Connect Chess.com or paste a PGN.')}${tile('go:openings', 'book-open', 'Opening Lab', 'Practice your own lines from both sides.')}</div>
 ${!r ? link('profile', 'Set my training ratings', 'outline', 'settings-2') : ''}`;
}
function roadmap() {
  const [name, description, skills] = syllabus(prof.currentRating);
  const rapid = s.track === 'rapid',
    target = rapid ? '10+0' : '5+0';
  const week = now() - 7 * 86400000;
  const sessions = new Set(
    s.attempts.filter((x) => x.track === s.track && x.at >= week).map((x) => new Date(x.at).toDateString()),
  ).size;
  const games = prof.games.filter((g) => g.endTime * 1000 >= week);
  const last = prof.games[0],
    example = prof.focusRow?.misses[0] || prof.repeated;
  const goal = Math.min(s.goal, 100 * (Math.floor(prof.currentRating / 100) + 1));
  return `<section class="card stack path"><div class="row"><div class="overline">${cap(s.track)} · ${s.goal > prof.currentRating ? 'Next milestone ' + fmt(goal) : 'Maintain and reassess'}</div>${link('progress', 'Progress', 'text', 'chevron-right')}</div>
 <h2>${name}</h2><p>${description}</p><div class="line">${prof.currentRating < 800 ? act('intro', 'Learn the rules', 'primary') : ''}${skills.map((k) => act('lesson:' + k, topics[k][0], 'outline')).join('')}</div>
 <details><summary>Weekly plan · ${sessions} practice days · ${games.length} games</summary>
 <p>${rapid ? 'Train on four days. Play three unassisted 10-minute games. Before each engine check, write two candidates and your expected reply.' : 'Train on three days. Play two pairs of 5-minute games. Review the first missed threat and the first rushed choice. Try 3-minute games once your scan is consistent.'}</p>
 <p>Finish the week by replaying a mistake against resistance. Test the same idea on an unfamiliar board. Counts cover the last seven days.</p>
 <div class="line">${act('assessment', 'Set up ' + target + ' match', 'primary')}${example ? act('example:' + s.games.indexOf(example.g) + ':' + (example.m.ply - 1), 'Review my decision', 'outline') : last ? act('open:' + s.games.indexOf(last), 'Review last game', 'outline') : link('analyze', 'Import games', 'outline')}${act('study:' + prof.focus, 'Test a new position', 'outline')}</div></details></section>`;
}
function tile(a, i, h, p) {
  return act(
    a,
    `<span class="tileIcon">${icon(i)}</span><strong>${esc(h)}</strong><span>${esc(p)}</span>`,
    'tile',
  );
}
function stat(t, v, n, a) {
  return act(a, `<small>${t}</small><b>${v}</b><small>${n}</small>`, 'stat');
}
function context() {
  return {
    currentRating: prof.currentRating || 1000,
    level: prof.level,
    track: s.track,
    goal: s.goal,
    focus: focusName(),
    action: topics[prof.focus][1],
    pattern: prof.focusRow
      ? {
          count: prof.focusRow.count,
          misses: prof.focusRow.misses.length,
          confirmed: prof.focusRow.confirmed,
          games: new Set(prof.focusRow.samples.map((x) => x.g.id)).size,
        }
      : null,
    sample: prof.games.length,
    examples: prof.focusRow?.misses.slice(0, 3).map((x) => [x.g.id, x.m.ply]),
  };
}
const helper = () =>
  `<div class="line controls">${act('flip', 'Flip', 'quiet', 'flip-vertical-2')}${act('notation', 'Move', 'quiet', 'list-checks')}${act('ask', 'Ask', 'quiet', 'circle-help')}</div>`;
function positionKey() {
  return route === 'play'
    ? live.id + ':' + hash(live.moves.join())
    : route === 'review'
      ? rv.g.id + ':' + rv.ply + ':' + hash(rv.branch.join())
      : session?.attemptId + ':' + session?.step;
}
function coach() {
  const msgs = s.threads[positionKey()] || [];
  return `<div class="coachBody"><div class="row"><b>Board coach</b>${act('speak', 'Listen', 'quiet', 'volume-2')}</div><div class="feed" aria-live="polite">
 ${msgs.length ? msgs.map((m) => `<div class="msg ${m.role}">${esc(m.text)}</div>`).join('') : `<div class="msg coach">${route === 'play' ? 'Play a move or ask me to compare candidates.' : 'Ask about a move, a threat or a specific square.'}</div>`}</div>
 <form class="compose" id="askForm">${act('mic', '', 'round', 'mic', 'type="button" aria-label="Dictate"')}<input type="text" id="coachInput" aria-label="Ask about the position" placeholder="Why not Nf3?" autocomplete="off"><button class="primary">Send</button></form></div>`;
}
async function ask(question) {
  if (!view || !question || silent()) return;
  const id = positionKey(),
    p = view.b,
    ref = epoch;
  const msgs = (s.threads[id] ??= []);
  msgs.push({ role: 'user', text: question });
  const waiting = { role: 'coach', text: 'Checking the board…' };
  msgs.push(waiting);
  const prev = p
    .history({ verbose: true })
    .filter(
      (m) =>
        m.color ===
        (route === 'play' ? live.side : route === 'review' ? rv.g.color?.[0] : new Chess(item().fen).turn()),
    )
    .at(-1);
  const body = {
    question,
    currentFen: p.fen(),
    history: route === 'play' ? historyLive() : null,
    recentMoves: p.history(),
    studentProfile: context(),
    lastDecisionContext: prev ? { fenBefore: prev.before, moveUci: prev.lan, moveSan: prev.san } : null,
  };
  render();
  try {
    const out = await api('coach', body);
    if (ref !== epoch) return;
    waiting.text = out.coach.message;
    if (session && ['puzzles', 'opening-practice'].includes(route) && id === positionKey()) session.hints++;
    if (route === 'play' && id === positionKey() && !live.result) live.assisted = true;
    if (s.preferences.readAloud && view && id === positionKey()) speak(waiting.text);
  } catch {
    waiting.text = 'Analysis unavailable. Your move is saved. Try again.';
  }
  if (ref !== epoch) return;
  save();
  if (view && id === positionKey()) render();
}
function speak(t) {
  if (!window.speechSynthesis) return toast('Audio unavailable in this browser.');
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(t);
  u.rate = 0.95;
  speechSynthesis.speak(u);
}
function listen() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) return toast('Dictation unavailable. Use your keyboard microphone.');
  const rec = new R(),
    id = positionKey();
  rec.lang = 'en-US';
  rec.onresult = (e) => {
    if (view && positionKey() === id && $('#coachInput')) $('#coachInput').value = e.results[0][0].transcript;
  };
  rec.onerror = () => toast('No speech captured. Try typing your question.');
  rec.start();
  toast('Listening…');
}

function newGame({
  side = 'w',
  kind = 'stockfish',
  elo = 1450,
  control = '0',
  type = 'practice',
  start,
} = {}) {
  const [minutes, inc = 0] = control.split('+').map(Number),
    base = minutes * 60000;
  return {
    id: uid(),
    start: new Chess(start).fen(),
    side: side === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : side,
    kind,
    elo,
    type,
    control,
    inc: inc * 1000,
    time: { w: base, b: base },
    snapshots: [],
    anchor: base ? now() : 0,
    moves: [],
    assisted: type !== 'match',
    paused: false,
    marks: [],
    coaching: {},
    revision: 0,
  };
}
const historyLive = () => ({ start: live.start, moves: live.moves });
const liveBoard = () => {
  const b = new Chess(live.start);
  for (const m of live.moves) b.move(m);
  return b;
};
const turn = () => (live.moves.length % 2 ? other(live.start.split(' ')[1]) : live.start.split(' ')[1]);
const silent = () => route === 'play' && live.type === 'match' && !live.result;
function left(c) {
  return live.time[c] - (live.anchor && turn() === c ? now() - live.anchor : 0);
}
function clock(c) {
  const t = Math.ceil(Math.max(0, left(c)) / 1000);
  return live.control === '0' ? 'Untimed' : Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}
let thinking,
  gate,
  problem = '',
  retry = null,
  playTab = 'coach';
function setup(fen) {
  dialog(
    'New game',
    `<form id="setup" class="stack">
 <label>Session${select(
   'type',
   [
     [fen ? 'position' : 'practice', fen ? 'Play this position' : 'Practice · hints and takebacks'],
     ['match', 'Match · silent assessment'],
   ],
   fen ? 'position' : 'practice',
 )}</label>
 <label>Your pieces${select(
   'color',
   [
     ['w', 'White'],
     ['b', 'Black'],
     ['random', 'Random'],
   ],
   fen ? new Chess(fen).turn() : live.side,
 )}</label>
 <label>Opponent${select('strength', [['s600', 'Training · introductory'], ['s1000', 'Training · developing'], ...[1350, 1450, 1600, 1800, 2000, 2300, 2600, 3000].map((n) => ['s' + n, 'Stockfish · ~' + n]), ...(engine?.maia ? [1100, 1500, 1900].map((n) => ['m' + n, 'Maia · ' + n + ' playing style']) : [])], (live.kind === 'maia' ? 'm' : 's') + live.elo)}</label>
 <small>Stockfish levels are approximate. Maia imitates common human moves at its training level.</small>
 <label>Clock${select(
   'timeControl',
   ['0', '3+0', '5+0', '10+0', '10+5', '15+10', '30+0'].map((n) => [n, n === '0' ? 'Untimed' : n]),
   live.control,
 )}</label>
 ${live.moves.length && !live.result ? '<small>The current game will be saved as unfinished.</small>' : ''}
 <button class="primary">Start game</button></form>`,
  );
  $('#setup').onsubmit = (e) => {
    e.preventDefault();
    const q = $('#strength').value,
      type = $('#type').value;
    const next = newGame({
      type,
      side: $('#color').value,
      kind: q[0] === 'm' ? 'maia' : 'stockfish',
      elo: Number(q.slice(1)),
      control: $('#timeControl').value,
      start: fen,
    });
    if (live.moves.length && !live.result) finish('unfinished', 'Saved', false);
    thinking?.abort();
    thinking = null;
    gate = null;
    problem = '';
    retry = null;
    live = next;
    flipped = false;
    modal.close();
    playTab = type === 'match' ? 'moves' : 'coach';
    save();
    if (route === 'play') {
      render();
      maybeReply();
    } else go('play');
  };
}
function involvement() {
  const level = levelFor(currentMode()),
    index = levels.indexOf(level),
    muted = s.settings.coachMode === 'ask_only',
    title = muted ? 'On request' : level.label;
  return `<div class="involvement">
    <div class="row"><label for="involvement">Coach involvement</label><b id="intensity">${title}</b></div>
    <input type="range" id="involvement" min="0" max="${levels.length - 1}" step="1" value="${index}" aria-valuetext="${title}" aria-describedby="frequency" ${muted ? 'disabled' : ''}>
    ${member.access ? `<label class="check"><input id="adaptive" type="checkbox" ${s.settings.adaptive ? 'checked' : ''} ${muted ? 'disabled' : ''}> Adaptive · ${esc(topics[program(s, prof).focus][0])}</label>` : ''}
    <small id="frequency">${muted ? 'Turn off “Only when asked” in Settings to adjust.' : frequency(level)}</small>
  </div>`;
}
function frequency(level) {
  if (level.help) return level.help;
  return level.interval === 1
    ? 'Feedback after every move you play.'
    : 'Every ' + level.interval + ' moves you play, plus mistakes and blunders.';
}
function tipText(note, analysis) {
  // A deeper search can overturn the initial verdict. Keep the original coaching
  // question unless it now conflicts with the review or there was no live check.
  if (analysis?.explanation && analysis.classification !== note.classification) return analysis.explanation;
  return note.text;
}
function savedTips(g) {
  const tips = Object.entries(g.coaching || {}).filter(([, note]) => !note.shown);
  if (!tips.length) return '';
  const analysis = new Map(g.analysis?.moves?.map((m) => [m.ply - 1, m]));
  const priority = { blunder: 3, mistake: 2, inaccuracy: 1 };
  const rank = ([ply, note]) => priority[analysis.get(+ply)?.classification || note.classification] || 0;
  const items = tips
    .sort((a, b) => rank(b) - rank(a))
    .map(([ply, note]) => {
      const m = analysis.get(+ply);
      return act('tip:' + ply, `<b>${esc(note.move)}</b><span>${esc(tipText(note, m))}</span>`, 'quiet');
    });
  return `<details class="savedTips"><summary>Saved for review · ${tips.length} ${tips.length === 1 ? 'tip' : 'tips'}</summary>
    <small>Select a move to revisit the position.</small><div>${items.join('')}</div></details>`;
}
function play() {
  const b = liveBoard(),
    c = live.side,
    o = other(c),
    playing = !live.result,
    can = playing && b.turn() === c && !live.paused && !thinking && !gate;
  const row = (col, t) =>
    `<div class="player ${playing && col === b.turn() ? 'activeTurn' : ''}"><span class="disc ${side(col)}"></span><b>${t}</b><span class="note">${cap(side(col))}</span><strong data-clock="${col}">${clock(col)}</strong></div>`;
  const foe = row(o, live.kind === 'maia' ? 'Maia ' + live.elo : 'Training opponent · ' + live.elo),
    me = row(c, 'You');
  const msg =
    live.reason ||
    problem ||
    (live.paused
      ? 'Paused'
      : gate
        ? 'Checking your move…'
        : thinking
          ? 'Opponent thinking…'
          : can
            ? b.inCheck()
              ? 'Your move · Check'
              : 'Your move'
            : 'Waiting for reply');
  const h = b.history();
  return `<div class="row compact"><h1>${cap(live.type)}</h1><div class="line">${act('setup', 'New game', 'outline', 'plus')}${act('gameMenu', 'Options', 'quiet', 'settings-2')}</div></div>
 <section class="workspace"><article class="boardCard">${flipped ? me : foe}${board('play-board', b, c, can ? playerMove : null)}${flipped ? foe : me}
 <div class="line controls">${!silent() ? act('undo', 'Undo / Try again', 'quiet', 'rotate-ccw', !playing || !h.length || s.settings.allowTakebacks === false || !b.history({ verbose: true }).some((x) => x.color === c) ? 'disabled' : '') : ''}${act('flip', 'Flip', 'quiet', 'flip-vertical-2')}${act('notation', 'Move', 'quiet', 'list-checks')}
 ${!silent() && playing ? act('pause', live.paused ? 'Resume' : 'Pause', 'quiet', live.paused ? 'play' : 'pause') : ''}</div>
 <div class="row status" aria-live="polite"><b>${esc(msg)}</b>${problem ? act('retryReply', 'Retry', 'primary') : live.result && h.length ? act('postgame', 'Review game', 'primary') : live.paused ? act('pause', 'Continue', 'primary') : act('mark', 'Bookmark', 'quiet', 'bookmark')}</div>
 </article><aside class="card coach">
 ${!silent() && live.cue ? `<div class="cue" role="status">${esc(live.cue)} ${live.paused && s.settings.allowTakebacks !== false ? act('undo', 'Try again', 'text') : ''}</div>` : ''}
 ${!playing ? savedTips(live) : silent() ? '' : involvement()}
 <div class="tabs">${silent() ? '' : act('playTab:coach', 'Coach', playTab === 'coach' ? 'under' : '')}${act('playTab:moves', 'Moves · ' + h.length, playTab === 'moves' || silent() ? 'under' : '')}${!silent() ? act('playTab:settings', 'Settings', playTab === 'settings' ? 'under' : '') : ''}</div>
 ${
   silent() || playTab === 'moves'
     ? `<div class="scroll"><h3>${silent() ? 'Silent match' : 'Move history'}</h3>${notation(b)}<p>${silent() ? 'Coaching starts after the game.' : ''}</p></div>`
     : playTab === 'settings'
       ? `<label class="check"><input type="checkbox" id="onlyAsked" ${s.settings.coachMode === 'ask_only' ? 'checked' : ''}> Only when asked</label>
 <label class="check"><input type="checkbox" id="pauseOnError" ${s.settings.pauseOnError ? 'checked' : ''} ${s.settings.coachMode === 'ask_only' ? 'disabled' : ''}> Pause on flagged errors</label>`
       : coach()
 }
 ${!silent() ? `<label class="check"><input type="checkbox" id="takebackToggle" ${s.settings.allowTakebacks === false ? '' : 'checked'}> Takebacks</label>` : ''}</aside></section>`;
}
function notation(b) {
  return `<div class="notation">${
    b
      .history({ verbose: true })
      .map(
        (m, i) =>
          `<span>${m.color === 'w' || i === 0 ? m.before.split(' ')[5] + (m.color === 'w' ? '. ' : '... ') : ''}${esc(m.san)}</span>`,
      )
      .join('') || 'No moves yet'
  }</div>`;
}
function updatePlay() {
  save();
  if (route === 'play') render();
}
function finish(result, reason, analyze = true) {
  if (live.result) return;
  live.time[turn()] = Math.max(0, left(turn()));
  live.anchor = 0;
  live.result = result;
  live.reason = reason;
  live.cue = '';
  live.revision++;
  thinking?.abort();
  thinking = null;
  gate = null;
  const b = liveBoard(),
    white = live.side === 'w',
    opp = (live.kind === 'maia' ? 'Maia ' : 'Stockfish ') + live.elo;
  if (live.moves.length) {
    const score =
      result === 'draw'
        ? '1/2-1/2'
        : result === 'unfinished'
          ? '*'
          : (result === 'win') === white
            ? '1-0'
            : '0-1';
    const [min, inc] = live.control.split('+').map(Number);
    b.header(
      'Event',
      'Coach ' + live.type,
      'White',
      white ? 'Student' : opp,
      'Black',
      white ? opp : 'Student',
      'Result',
      score,
      'TimeControl',
      min ? min * 60 + '+' + inc : '-',
    );
    if (min) {
      const clockBoard = new Chess(live.start);
      for (const [i, u] of live.moves.entries()) {
        const m = clockBoard.move(u),
          t = Math.max(0, Math.round((live.snapshots[i][m.color] + live.inc) / 1000));
        clockBoard.setComment(
          '[%clk ' +
            Math.floor(t / 3600) +
            ':' +
            String(Math.floor(t / 60) % 60).padStart(2, '0') +
            ':' +
            String(t % 60).padStart(2, '0') +
            ']',
        );
      }
      clockBoard.header(...Object.entries(b.getHeaders()).flat());
      b.loadPgn(clockBoard.pgn());
    }
    const record = {
      id: live.id,
      pgn: b.pgn(),
      color: side(live.side),
      opponent: opp,
      local: true,
      position: live.start !== new Chess().fen(),
      assisted: live.assisted,
      result,
      endTime: now() / 1000,
      marks: live.marks,
      coaching: live.coaching,
      timeClass: !min ? 'practice' : min < 10 ? 'blitz' : 'rapid',
    };
    s.games.unshift(record);
    if (analyze && b.history({ verbose: true }).some((m) => m.color === live.side)) enqueue([record]);
  }
  updatePlay();
}
function tick() {
  if (!live?.anchor || live.result) return;
  if (left(turn()) <= 0) {
    const b = liveBoard(),
      foe = other(turn());
    const bare =
      b
        .board()
        .flat()
        .filter((p) => p?.color === foe && p.type !== 'k').length === 0;
    finish(
      bare ? 'draw' : turn() === live.side ? 'loss' : 'win',
      bare ? 'Draw · no mating material' : turn() === live.side ? 'You lost on time' : 'You won on time',
    );
    return;
  }
  document.querySelectorAll('[data-clock]').forEach((el) => (el.textContent = clock(el.dataset.clock)));
}
setInterval(tick, 200);
function commitMove(m) {
  tick();
  if (live.result) return false;
  const c = turn(),
    b = liveBoard();
  b.move(m.lan);
  live.time[c] = left(c);
  live.snapshots.push({ ...live.time });
  if (live.anchor) {
    live.time[c] += live.inc;
    live.anchor = now();
  }
  if (c === live.side && live.type !== 'match') {
    (live.coaching ??= {})[live.moves.length] = {
      move: m.before.split(' ')[5] + (c === 'w' ? '. ' : '…') + m.san,
      text: question(m),
      shown: false,
    };
  }
  live.moves.push(m.lan);
  live.revision++;
  problem = '';
  if (b.isGameOver()) {
    const mate = b.isCheckmate(),
      won = c === live.side;
    finish(
      mate ? (won ? 'win' : 'loss') : 'draw',
      mate
        ? won
          ? 'You won by checkmate'
          : 'Checkmate · opponent won'
        : b.isStalemate()
          ? 'Draw · stalemate'
          : b.isThreefoldRepetition()
            ? 'Draw · repetition'
            : b.isInsufficientMaterial()
              ? 'Draw · insufficient material'
              : 'Draw · fifty moves',
    );
    return false;
  }
  return true;
}
async function maybeReply() {
  if (!live || live.paused || live.result || turn() === live.side || gate || thinking || problem) return;
  const id = live.id,
    rev = live.revision,
    ctrl = (thinking = new AbortController());
  const timer = setTimeout(() => ctrl.abort(), 12000);
  updatePlay();
  try {
    const r = await api(
      'opponent-move',
      { fen: liveBoard().fen(), history: historyLive(), elo: live.elo, kind: live.kind },
      'POST',
      ctrl.signal,
    );
    if (id !== live.id || rev !== live.revision || ctrl !== thinking) return;
    const m = liveBoard()
      .moves({ verbose: true })
      .find((x) => x.lan === r.move);
    if (!m) throw Error('Invalid reply');
    commitMove(m);
  } catch {
    if (id === live.id && rev === live.revision && thinking === ctrl) problem = 'Reply unavailable.';
  } finally {
    clearTimeout(timer);
    if (thinking === ctrl) {
      thinking = null;
      updatePlay();
    }
  }
}
function pause() {
  if (live.type === 'match' || live.result) return;
  if (live.anchor) live.time[turn()] = left(turn());
  live.paused = !live.paused;
  live.anchor = live.paused || live.control === '0' ? 0 : now();
  live.revision++;
  thinking?.abort();
  thinking = null;
  gate = null;
  updatePlay();
  maybeReply();
}
async function playerMove(m) {
  const original = retry,
    history = { start: live.start, moves: [...live.moves] };
  retry = null;
  live.cue = '';
  if (!commitMove(m)) return;
  if (original)
    s.retryHistory.push({
      ...original,
      retryMoveSan: m.san,
      changedMove: m.lan !== original.originalMoveUci,
      at: now(),
    });
  const mode = live.type === 'match' ? 'assessment' : currentMode(),
    ply = history.moves.length,
    note = live.coaching?.[ply],
    guided = !!s.settings.pauseOnError && !['assessment', 'ask_only'].includes(mode),
    id = live.id,
    rev = live.revision;
  if (note && scheduled(mode, ply)) {
    live.cue = m.san + ' · ' + note.text;
    note.shown = true;
  }
  if (guided) gate = rev;
  updatePlay();
  if (!guided) maybeReply();
  if (['ask_only', 'assessment'].includes(mode)) return;
  try {
    const r = await api('coach-gate', {
      history,
      fenBefore: m.before,
      lastMoveUci: m.lan,
      lastMoveSan: m.san,
      mode,
      rating: prof.currentRating || 1500,
      student: member.access ? student() : undefined,
      retryContext: original,
    });
    // An undo followed by the same move must not inherit an earlier request.
    if (id !== live.id || live.result || live.coaching?.[ply] !== note) return;
    const error = r.errorMove ?? (r.shouldIntervene && ['mistake', 'blunder'].includes(r.classification));
    if (r.prompt) note.text = r.prompt;
    if (!r.decision?.uncertain) note.classification = r.classification;
    if (live.moves.length > ply + 2 || mode !== currentMode()) {
      note.shown = false;
      return;
    }
    if (r.shouldIntervene && r.prompt) {
      if (error) live.marks.push(ply);
      live.cue = error ? cap(r.classification) + ' · Revisit ' + m.san + '. ' + r.prompt : r.prompt;
      note.shown = true;
      if (error && guided && gate === rev && s.settings.pauseOnError) pause();
    }
  } catch {
    // The local question remains available until full-game analysis runs.
    if (id === live.id && !live.result && live.coaching?.[ply] === note) note.shown = false;
  } finally {
    if (id === live.id && !live.result && live.coaching?.[ply] === note) {
      if (gate === rev) gate = null;
      updatePlay();
      if (guided) maybeReply();
    }
  }
}
function undo() {
  if (live.type === 'match' || live.result || s.settings.allowTakebacks === false) return;
  const h = liveBoard().history({ verbose: true }),
    i = h.findLastIndex((m) => m.color === live.side);
  if (i < 0) return;
  thinking?.abort();
  thinking = null;
  gate = null;
  problem = '';
  live.revision++;
  live.time = live.snapshots[i];
  live.moves.length = i;
  live.snapshots.length = i;
  live.marks = live.marks.filter((x) => x < i);
  for (const ply in live.coaching) if (+ply >= i) delete live.coaching[ply];
  live.paused = false;
  live.anchor = live.control === '0' ? 0 : now();
  retry = { originalMoveSan: h[i].san, originalMoveUci: h[i].lan, fen: h[i].before };
  live.cue = 'Takeback: ' + h[i].san + ' was rewound. Try the position again.';
  updatePlay();
  api('coach', {
    event: 'takeback',
    retryContext: retry,
    currentFen: h[i].before,
    studentProfile: context(),
  }).catch(() => {});
}

function status(g) {
  const a = g.analysis;
  if (g.error) return 'Retry analysis';
  if (g.queueStatus && !complete(g)) return g.queueStatus;
  if (!a) return 'Awaiting review';
  if (a.version !== 3) return 'Recheck full game';
  return (a.complete ? 'Reviewed · ' : 'Analyzing · ') + a.analyzedMoves + '/' + a.total;
}
function gameRow(g) {
  return act(
    'open:' + s.games.indexOf(g),
    `<span class="disc ${g.color === 'black' ? 'black' : 'white'}"></span><span><strong>${esc(g.opponent)}</strong><small>${esc(cap(g.timeClass || 'game'))} · ${esc(g.result)}${g.assisted ? ' · assisted' : ''}</small></span><small>${esc(status(g))}</small>${icon('chevron-right')}`,
    'listrow',
  );
}
function analyze() {
  const username = user?.chesscom_username || s.username,
    remaining = s.games.filter((g) => !complete(g) && g.pgn).length;
  return `<div class="row"><h1>Game review</h1>${act('import', 'Import PGN', 'primary', 'import')}</div>
 <section class="connect row"><div>${icon('scan-eye')}<b>${username ? 'Chess.com connected' : 'Chess.com games'}</b><small>${username ? esc(username) : 'Import completed games by username.'}</small></div>${act('connect', username ? 'Sync latest games' : 'Connect Chess.com', 'outline', 'refresh-cw')}</section>
 <div class="row"><h2>Games · ${s.games.length}</h2><div class="line">${s.games.length ? act('export', 'Export', 'text') : ''}${remaining ? act(job ? 'stop' : 'batch', job ? 'Pause queue' : 'Analyze all · ' + remaining, 'outline') : ''}</div></div>
 ${job ? `<p>${s.pending.length} queued · ${user && member.access ? (queued ? 'Server is analyzing. You can close this tab.' : 'Saving your queue. Keep this tab open until sync finishes.') : 'Keep this tab open. Analysis resumes when you return.'}</p>` : ''}
 <div class="card gameList">${s.games.length ? s.games.map(gameRow).join('') : `<div class="empty"><h2>Start with a game</h2><p>Import one of your games or try a seven-move example. Sample games stay separate from your ratings.</p>${act('sample', 'Review sample', 'outline', 'play')}</div>`}</div>`;
}
function enqueue(games) {
  s.pending = [
    ...new Set([
      ...(s.pending || []),
      ...games.filter((g) => g.pgn && ['white', 'black'].includes(g.color) && !complete(g)).map((g) => g.id),
    ]),
  ];
  save();
  stopJobs = false;
  queued = false;
  if (job && user && member.access) {
    clearTimeout(syncTimer);
    sync().then((ok) => {
      queued = !!ok;
      redrawJob();
    });
  } else runJobs();
}
function redrawJob() {
  if (route === 'review' && rv && rv.branch.length) return;
  if (
    ['analyze', 'progress', 'review'].includes(route) &&
    !modal.open &&
    !document.activeElement?.matches('input,textarea')
  ) {
    const scroll = $('.savedTips[open] > div')?.scrollTop;
    render();
    const tips = $('.savedTips');
    if (tips && scroll != null) {
      tips.open = true;
      tips.querySelector('div').scrollTop = scroll;
    }
  }
}
async function refreshGames() {
  const data = await api('account/chesscom', { username: user.chesscom_username });
  s.lastAuto = now();
  s.chessStats = data.stats;
  const fresh = data.games
    .filter((g) => g.rated && ['rapid', 'blitz'].includes(g.timeClass) && !s.games.some((x) => x.id === g.id))
    .slice(0, 15);
  if (fresh.length) {
    s.games.unshift(...fresh);
    enqueue(fresh);
    redrawJob();
  } else save();
}
async function backgroundJobs() {
  const ver = epoch;
  job = true;
  try {
    clearTimeout(syncTimer);
    if (!(await sync())) return;
    queued = true;
    redrawJob();
    while (s?.pending?.length && !stopJobs && ver === epoch && !conflict) {
      const data = await api('v1/jobs');
      if (!s || stopJobs || ver !== epoch) break;
      let finished = false;
      for (const row of data.jobs) {
        const g = s.games.find((g) => g.id === row.id && g.color === row.color);
        if (!g || !s.pending.includes(row.id)) continue;
        if (row.analysis || row.failed) {
          delete g.queueStatus;
          if (row.failed) g.error = 'Review failed after three tries. Retry analysis.';
          else {
            delete g.error;
            g.analysis = row.analysis;
          }
          s.pending = s.pending.filter((id) => id !== row.id);
          finished = true;
        } else
          g.queueStatus = row.tries
            ? 'Retrying…'
            : row.done
              ? 'Analyzing · ' + row.done + '/' + row.total
              : 'Queued';
      }
      if (finished) save();
      if (finished && route === 'home' && !modal.open) render();
      redrawJob();
      if (s.pending.length) await new Promise((resolve) => setTimeout(resolve, 3500));
    }
  } catch {
    toast('Unable to refresh reviews. Reopen Review to check progress.');
  } finally {
    job = false;
    queued = false;
    redrawJob();
    if (s && route === 'home' && !modal.open) render();
  }
}
async function runJobs() {
  if (job) return;
  if (user && member.unavailable) {
    toast('Server review is unavailable. Reopen the app to sync.');
    return;
  }
  if (user && member.access) return backgroundJobs();
  job = true;
  const ver = epoch;
  while (s.pending?.length && !stopJobs && ver === epoch) {
    const g = s.games.find((x) => x.id === s.pending[0]);
    if (!g || complete(g)) {
      s.pending.shift();
      continue;
    }
    delete g.error;
    try {
      const prior = g.analysis?.version === 3 ? g.analysis.moves : [];
      const a = await api('analyze-game', {
        pgn: g.pgn,
        color: g.color,
        username: user?.chesscom_username,
        chunk: true,
        offset: prior.length,
        rating: g.rating || rating(s, g.timeClass),
      });
      if (ver !== epoch) return;
      const moves = prior.concat(a.moves);
      const cp = moves.map((x) => x.cpLoss).filter(Number.isFinite);
      g.color = a.playerColor;
      g.analysis = {
        ...a,
        moves,
        criticalPositions: moves
          .filter(fail)
          .sort((x, y) => y.impact - x.impact)
          .slice(0, 12),
        averageCpLoss: cp.length ? Math.round(cp.reduce((a, b) => a + b, 0) / cp.length) : null,
        counts: moves.reduce((r, m) => ((r[m.classification] = (r[m.classification] || 0) + 1), r), {}),
        missedForcing: moves.filter((m) => fail(m) && m.forcingOpportunity).length,
      };
      delete g.analysis.phaseLoss;
      if (a.complete && s.pending[0] === g.id) s.pending.shift();
    } catch (e) {
      g.error = e.message;
      if (s.pending[0] === g.id) s.pending.shift();
      toast('Analysis paused for ' + g.opponent + '. ' + e.message);
    }
    save();
    redrawJob();
  }
  job = false;
  save();
  redrawJob();
}
function importBox() {
  dialog(
    'Import games',
    `<form class="stack" id="importForm"><label>PGN file<input type="file" accept=".pgn,.txt" id="file"></label><label>Game notation<textarea id="pgn" required rows="6" placeholder="1. e4 e5 2. Nf3 …"></textarea></label><label>Your side${select(
      'pgnSide',
      [
        ['auto', 'Detect from my username'],
        ['white', 'White'],
        ['black', 'Black'],
      ],
      'auto',
    )}</label><label>Time category if missing${select(
      'pgnTrack',
      [
        ['unclassified', 'Unspecified'],
        ['rapid', 'Rapid'],
        ['blitz', 'Blitz'],
      ],
      'unclassified',
    )}</label><button class="primary">Import and analyze</button></form>`,
  );
  $('#file').onchange = async (e) => ($('#pgn').value = await e.target.files[0].text());
  $('#importForm').onsubmit = (e) => {
    e.preventDefault();
    try {
      const gs = $('#pgn')
        .value.trim()
        .split(/(?=^\[Event\s)/m)
        .filter((x) => x.trim())
        .map((t) => parseGame(t, $('#pgnSide').value, user?.chesscom_username || s.username));
      for (const g of gs) if (g.timeClass === 'unclassified') g.timeClass = $('#pgnTrack').value;
      modal.close();
      addGames(gs);
    } catch (e) {
      toast(e.message);
      modal.querySelector('small')?.remove();
      modal.insertAdjacentHTML('beforeend', '<small>' + esc(e.message) + '</small>');
    }
  };
}
function addGames(gs) {
  const seen = new Set(s.games.map((g) => g.id)),
    newGames = [];
  for (const g of gs)
    if (!seen.has(g.id)) {
      newGames.push(g);
      seen.add(g.id);
    }
  s.games.unshift(...newGames);
  enqueue(newGames);
  render();
  toast(newGames.length + ' new games imported');
  if (newGames.length === 1) openReview(newGames[0]);
}
async function connect() {
  const name = $('#profileChessUser')?.value.trim() || user?.chesscom_username || s.username;
  if (!name) {
    dialog(
      'Connect Chess.com',
      `<form id="connection" class="stack"><label>Public username<input id="profileChessUser" required></label><button class="primary">Import recent games</button></form>`,
    );
    $('#connection').onsubmit = (e) => {
      e.preventDefault();
      connect().catch((err) => {
        modal.close();
        toast(err.message);
      });
    };
    return;
  }
  modal.close();
  toast('Importing your latest games…');
  const data = await api(
    user ? 'account/chesscom' : 'chesscom?username=' + encodeURIComponent(name),
    user ? { username: name } : undefined,
  );
  if (user) user = data.user;
  s.chessStats = data.stats;
  s.username = name;
  s.chessProfile = data.profile;
  const recent = data.games.filter((g) => ['rapid', 'blitz'].includes(g.timeClass));
  const ordered = recent.filter((g) => g.timeClass === s.track),
    otherGames = recent.filter((g) => g.timeClass !== s.track);
  addGames(
    Array.from({ length: Math.max(ordered.length, otherGames.length) }, (_, i) => [ordered[i], otherGames[i]])
      .flat()
      .filter(Boolean)
      .slice(0, 80),
  );
}
function openReview(g, ply) {
  if (!g?.pgn) return toast('No game notation available.');
  rv = {
    g,
    ...replay(g),
    ply:
      ply ?? (complete(g) && g.analysis.criticalPositions?.[0] ? g.analysis.criticalPositions[0].ply - 1 : 0),
    branch: [],
    shown: false,
  };
  save();
  go('review');
}
const label = (m) =>
  m.uncertain
    ? 'Unclear'
    : m.label === 'allows_mate' && m.playedScore?.value === -1
      ? 'Allows mate in one'
      : {
          allows_mate: 'Allows mate',
          misses_mate: 'Missed forced mate',
          retains_mate: 'Maintains forced mate',
          forced_loss: 'Forced mate against you',
        }[m.label] ||
        { best_or_near_best: 'Sound choice', small_inaccuracy: 'Playable', uncertain: 'Unclear' }[
          m.classification
        ] ||
        cap(m.classification);
const prefix = (m) => m.moveNumber + (m.color === 'black' ? '…' : '. ');
const atPly = () => rv.g.analysis?.moves?.find((x) => x.ply === rv.ply + 1);
function review() {
  const { g, ply, h, branch } = rv,
    b = new Chess(rv.start);
  for (const m of h.slice(0, ply)) b.move(m.lan);
  for (const u of branch) b.move(u);
  const a = g.analysis?.version === 3 ? g.analysis : null,
    m = a ? atPly() : null,
    show = rv.shown,
    first = a?.criticalPositions?.[0],
    success = a?.moves?.find((x) => !fail(x) && x.choice && x.playedSan === x.bestSan && x.moveNumber > 4);
  const key = g.id + '-' + ply;
  const selected = [
    ...new Set([
      ...(first ? [first.ply - 1] : []),
      ...(success ? [success.ply - 1] : []),
      ...(g.marks || []),
      ...(a?.criticalPositions?.map((x) => x.ply - 1) || []),
    ]),
  ].slice(0, 8);
  const clues = m?.features;
  const facts = [
    clues?.exposed?.length ? 'Attacked and undefended before the move: ' + clues.exposed.join(', ') : '',
    clues?.pinned?.length ? 'Pinned to your king: ' + clues.pinned.join(', ') : '',
    clues?.doubleAttack?.length
      ? 'After ' + m.bestSan + ', the moved piece attacks ' + clues.doubleAttack.join(' and ') + '.'
      : '',
  ].filter(Boolean);
  const note = s.notes[key];
  const moves = h
    .map((x, i) =>
      act(
        'ply:' + (i + 1),
        esc(
          (x.color === 'w' || i === 0 ? x.before.split(' ')[5] + (x.color === 'w' ? '. ' : '... ') : '') +
            x.san,
        ),
        i + 1 === ply ? 'on' : '',
      ),
    )
    .join('');
  return `<div class="row compact"><h1>${esc(g.opponent)}</h1>${link('analyze', 'All games', 'quiet', 'chevron-left')}</div>
 <div class="workspace"><article class="boardCard"><div class="row player"><b>${cap(side(b.turn()))} ${b.isGameOver() ? '· game over' : 'to move'}</b>${branch.length ? 'Variation' : 'Move ' + b.moveNumber()}</div>
 ${board('review-board', b, (g.color || 'white')[0], !b.isGameOver() ? explore : null, show && !branch.length && m ? [m.bestUci] : [])}
 <div class="line controls">${act('ply:0', '', 'round', 'chevrons-left', 'aria-label="First move"')}${act('back', '', 'round', 'chevron-left', 'aria-label="Previous move"')}${act('ply:' + (ply + 1), '', 'round', 'chevron-right', 'aria-label="Next move"')}${act('ply:' + h.length, '', 'round', 'chevrons-right', 'aria-label="Last move"')}${act('flip', 'Flip', 'quiet', 'flip-vertical-2')}</div>
 ${branch.length ? `<div class="cue">${esc(b.history().slice(-branch.length).join(' '))} ${act('ply:' + ply, 'Return to game', 'text')}</div>` : ''}
 <details><summary>Move list · ${ply} / ${h.length} half-moves</summary><div class="notation">${moves}</div></details>
 </article><aside class="card sidepanel">
 <div class="row"><div class="overline">${esc(status(g))}</div>${!complete(g) && !s.pending?.includes(g.id) ? act('analyze', 'Analyze', 'primary') : ''}</div>
 ${g.error ? `<div class="cue">${esc(g.error)}</div>` : ''}
 ${first && ply === 0 && first.ply !== 1 ? act('ply:' + (first.ply - 1), 'Review key decision', 'primary', 'target') : ''}
 ${savedTips(g)}
 ${m?.playedUci && !branch.length ? act('predict:' + s.games.indexOf(g) + ':' + m.ply, 'Predict their reply', 'outline') : ''}
 ${rv.feedback ? `<div class="cue">${esc(rv.feedback)}</div>` : ''}
 ${
   m
     ? `<h2>${show ? esc(prefix(m) + m.playedSan + ' · ' + label(m)) : 'What would you play?'}</h2>
 ${
   show
     ? `${facts.map((x) => '<div class="cue">' + esc(x) + '</div>').join('')}${note?.text ? `<p>Your prediction · ${esc(note.text)} ${note.confidence ? '(' + esc(note.confidence) + ' confidence)' : ''}</p>` : ''}<p>${esc(m.playedLineSan?.join(' '))}</p><p>${esc(m.explanation)}</p>${m.bestSan !== m.playedSan ? `<b>Stockfish alternative</b><p>${esc(m.bestLineSan?.join(' '))}</p><p>${esc(m.improvement)}</p>` : ''}<div class="line">${act('line', 'Play line', 'outline', 'play')}${act('retryReview', 'Retry', 'outline')}${act('duel', 'Compare two moves', 'outline')}</div>
 <label>What happened?${select(
   'cause',
   [
     ['', 'Choose if known'],
     ['tactics', 'I missed a candidate'],
     ['defense', 'I missed a threat'],
     ['calculation', 'I calculated the reply incorrectly'],
     ['strategy', 'I misjudged the final position'],
     ['time', 'I rushed'],
     ['other', 'I found the idea'],
   ],
   s.notes[key]?.cause,
 )}</label>
 ${s.notes[key]?.cause && topics[s.notes[key].cause] ? act('study:' + s.notes[key].cause, 'Train this skill', 'primary') : ''}`
     : `<p>Play a candidate on the board. Predict the strongest reply before revealing the game.</p><textarea id="reflection" rows="2" placeholder="My candidates and expected reply…" aria-label="Decision notes">${esc(s.notes[key]?.text)}</textarea><label>Confidence${select(
         'confidence',
         [
           ['', 'Unrated'],
           ['low', 'Guessing'],
           ['medium', 'Somewhat sure'],
           ['high', 'Confident'],
         ],
         s.notes[key]?.confidence,
       )}</label>${act('reveal', 'Compare with game', 'primary')}${act('duel', 'Compare two moves', 'outline')}`
 }`
     : '<p>Play a move to explore a different continuation or choose a decision below.</p>'
 }
 <div class="line">${act('notation', 'Enter move', 'quiet')}${act('position', 'Play from here', 'quiet', 'swords')}</div>
 ${selected.length ? `<b>Decisions to revisit</b><div class="line">${selected.map((n) => act('ply:' + n, 'Move ' + h[n]?.before.split(' ')[5], ply === n ? 'primary' : 'outline')).join('')}</div>` : ''}
 ${coach()}</aside></div>`;
}
function jump(n) {
  rv.ply = Math.min(Math.max(n, 0), rv.h.length);
  rv.shown = false;
  rv.branch = [];
  rv.feedback = '';
  save();
  render();
}
async function explore(m) {
  rv.branch.push(m.lan);
  rv.feedback = 'Checking this line…';
  const id = positionKey();
  save();
  render();
  try {
    const r = await api('compare', { fen: m.before, uci: m.lan, rating: prof.currentRating || 1500 });
    if (route !== 'review' || id !== positionKey()) return;
    rv.feedback =
      (r.decision.uncertain
        ? 'Unclear. '
        : r.decision.practical.reasonable
          ? 'Sound candidate. '
          : 'Look at the reply. ') + r.explanation;
  } catch {
    if (route !== 'review' || id !== positionKey()) return;
    rv.feedback = 'Analysis unavailable. Continue exploring the line.';
  }
  render();
}
function account() {
  const u = user?.chesscom_username || s.username || '';
  return `<section class="accountPage"><div class="row"><h1>${user ? 'Profile' : 'Account'}</h1>${user ? act('logout', 'Sign out', 'outline') : ''}</div>
 <div class="columns"><div class="card stack"><h2>Training goals</h2>
 <p>Each time control has its own baseline. A connected rating takes precedence over your estimate.</p>
 ${act('preset', 'Use 1200 blitz · 1500 rapid · 1800 goal', 'outline', 'target')}
 <label>Rapid estimate · 10 min${num('rapid', s.rapid)}</label><label>Blitz estimate · 3 or 5 min${num('blitz', s.blitz)}</label><label>Next rating goal${num('goal', s.goal)}</label>
 <label class="check"><input type="checkbox" id="aloud" ${s.preferences.readAloud ? 'checked' : ''}> Read coach answers aloud</label>
 ${act('saveProfile', 'Save profile', 'primary')}</div>
 <div class="stack"><div class="card stack"><h2>Chess.com</h2><label>Username<input id="profileChessUser" value="${esc(u)}"></label>
 ${u ? `<div class="row">Rapid <strong>${rating(s, 'rapid') || '—'}</strong> Blitz <strong>${rating(s, 'blitz') || '—'}</strong></div>` : ''}
 ${act('connect', u ? 'Sync latest games' : 'Connect Chess.com', 'outline')}${u ? act('disconnect', 'Disconnect', 'text') : ''}</div>
 ${
   !user
     ? `<form id="accountForm" class="card stack"><h2>Save across devices</h2><label>Email<input type="email" id="authEmail" autocomplete="email" required></label><label>Password<input type="password" id="authPassword" autocomplete="current-password" required></label>
 <label class="check"><input type="checkbox" id="merge"> Copy guest games into this account</label><div class="line"><button class="primary">Sign in</button><button value="register" class="outline">Create account</button></div></form>`
     : `<div class="card stack"><label>Display name<input id="displayName" value="${esc(user.display_name)}"></label><small>${esc(user.email)}</small>${act('sync', 'Sync progress', 'outline')}</div>`
 }
 </div></div>${accountUI.profile()}</section>`;
}
function entry(create) {
  return `<main class="entry">
  <a href="/" class="entryBrand">${icon('chess-knight')}Chess Coach</a>
  <form id="accountForm" class="stack">
   <h1>${create ? 'Create your account' : 'Sign in'}</h1>
   ${create ? '<p>Save your games and track your progress for free.</p>' : ''}
   <label>Email<input type="email" id="authEmail" autocomplete="email" required></label>
   <label>Password<input type="password" id="authPassword" autocomplete="${create ? 'new-password' : 'current-password'}" ${create ? 'minlength="8" maxlength="200"' : ''} required>
   ${create ? '<small>Use at least 8 characters.</small>' : ''}</label>
   ${s.games.length ? '<label class="check"><input type="checkbox" id="merge"> Copy guest games into this account</label>' : ''}
   <button class="primary" value="${create ? 'register' : 'login'}">${create ? 'Create free account' : 'Sign in'}</button>
   <p>${create ? 'Already have an account? <a href="#/login">Sign in</a>' : 'New to Chess Coach? <a href="#/signup">Create a free account</a>'}</p>
  </form>
  ${create ? '' : '<a href="#/forgot">Forgot password?</a>'}
  <a href="#/terms">Terms & privacy</a>
  <a href="#/play">Play as a guest</a>
 </main>`;
}
async function auth(e) {
  e.preventDefault();
  const merge = $('#merge')?.checked,
    old = s.games;
  const { user: u } = await api(
    'auth/' + (e.submitter?.value || (route === 'signup' ? 'register' : 'login')),
    {
      email: $('#authEmail').value,
      password: $('#authPassword').value,
    },
  );
  if (route === 'signup') track('signup');
  if (merge) {
    const cloud = await api('account/state');
    const existing = cloud.state || {};
    const games = existing.games || [];
    existing.savedAt = now();
    existing.games = [...games, ...old.filter((g) => !games.some((x) => x.id === g.id))];
    if (s.fromAssessment) {
      existing.notes = { ...s.notes, ...existing.notes };
      existing.track ??= s.track;
      existing.username ??= s.username;
      existing.chessStats ??= s.chessStats;
      existing.pending = [
        ...new Set([
          ...(existing.pending || []),
          ...old
            .filter(
              (g) =>
                !complete(g) &&
                g.pgn &&
                ['black', 'white'].includes(g.color) &&
                !games.some((x) => x.id === g.id && complete(x)),
            )
            .map((g) => g.id),
        ]),
      ];
      if (!u.chesscom_username) await api('account/profile', { chesscomUsername: s.username }, 'PATCH');
    }
    await api('account/state', { state: existing, userId: u.id, revision: cloud.revision }, 'PUT');
  }
  location.reload();
}

function train() {
  return `<div class="row"><h1>Training</h1>${minutes()}</div>
 <section class="connect row"><div><b>Game simulator</b><small>Four decisions under the clock. No hints.</small></div>${act('simulate', 'Play simulation', 'primary')}</section>
 <section class="connect row"><div><div class="overline">${prof.level}</div><h2>${focusName()}</h2><p>${topics[prof.focus][1]}</p></div>${act('today', 'Start session', 'primary', 'play')}</section>
 <div class="row"><h2>Your positions</h2>${link('openings', 'Opening Lab', 'text', 'book-open')}</div>
 <div class="cards">${tile('begin:all', 'puzzle', 'Game puzzles', personal(s).length + ' positions from review')}${tile('due', 'refresh-cw', 'Spaced review', due() + ' due for review')}${tile('positionTest', 'swords', 'Position practice', 'Play against Stockfish from a FEN.')}</div>
 <div class="row"><h2>Lessons</h2>${act('intro', 'Learn the rules', 'outline', 'book-open')}</div><div class="cards">${Object.entries(
   topics,
 )
   .map(([k, [t, d]], i) =>
     tile(
       'lesson:' + k,
       [
         'scan-eye',
         'target',
         'crosshair',
         'chess-knight',
         'target',
         'crosshair',
         'puzzle',
         'scan-eye',
         'trophy',
         'flag',
         'timer',
         'book-open',
       ][i],
       t,
       d,
     ),
   )
   .join('')}</div>
 <details><summary>Training levels</summary>${tiers.map(([n, t, d, k]) => `<div class="row"><div><b>${t}</b><p>${d}</p></div>${act('lesson:' + k, 'Study', 'outline')}</div>`).join('')}</details>
 <p class="fine">Practice includes ${fmt(bank.length)} positions from the <a href="https://database.lichess.org/#puzzles">Lichess open puzzle database</a>. Difficulty is a puzzle rating, separate from your game rating.</p>`;
}
function openings() {
  const list = repertoire(s).filter((x) => !s.openSide || x.color === s.openSide),
    d = list.filter((x) => masteryStatus(s.openingMastery[x.id]) === 'due').length;
  return `<div class="row"><h1>Opening Lab</h1>${select(
    'openSide',
    [
      ['', 'Both sides'],
      ['white', 'White'],
      ['black', 'Black'],
    ],
    s.openSide,
  )}</div>
 <div class="connect row"><div><h2>Due for review</h2><p>${list.length} positions · ${list.filter((x) => x.corrected).length} corrections</p></div><div class="line">${d ? act('begin:opening-due', 'Review ' + d + ' due', 'primary') : ''}${list.length ? act('begin:opening', 'Practice', 'outline') : link('analyze', 'Import games', 'primary')}</div></div>
 ${
   list.length
     ? `<h2>Repertoire</h2><div class="card">${list
         .slice(0, 60)
         .map((x, i) =>
           act(
             'recall:' + i,
             `<span class="disc ${x.color}"></span><span><b>${prefix(x) + esc(x.expectedSan)}</b><small>${x.corrected ? 'Correction for ' + esc(x.sourceMove) : 'Played line'}</small></span><small>${x.examples} games</small>${icon('chevron-right')}`,
             'listrow',
           ),
         )
         .join('')}</div>`
     : `<p>Analyze your games to build a repertoire. Practice center control and development while you collect examples.</p>${act('study:opening', 'Opening decisions', 'outline')}`
 }`;
}
function begin(filter = 'mix', topic = prof.focus, open = true, override = null) {
  const opening = filter.startsWith('opening'),
    n = s.minutes === 5 ? 3 : s.minutes === 15 ? 6 : 12;
  const items = override || queue(s, bank, topic, filter, n);
  session = { id: uid(), track: s.track, filter, topic, items, opening, i: 0, scores: [], started: now() };
  resetItem(false);
  save();
  if (open) go(opening ? 'opening-practice' : 'puzzles');
}
function resetItem(retry) {
  Object.assign(session, {
    path: [],
    step: 0,
    startedAt: now(),
    result: '',
    feedback: '',
    loading: false,
    hints: retry ? session.hints + 1 : 0,
    attemptId: uid(),
    retry,
  });
}
const item = () => session.items[session.i];
const drillBoard = () => {
  const b = new Chess(item().fen);
  for (const u of session.path) b.move(u);
  return b;
};
function exercise() {
  const q = session,
    p = item(),
    op = q.opening,
    all = op ? repertoire(s) : personal(s),
    mem = op ? s.openingMastery : s.puzzleMastery;
  const d =
    all.filter((x) => masteryStatus(mem[x.id]) === 'due').length +
    (op ? 0 : bank.filter((x) => masteryStatus(mem['lc:' + x[0]]) === 'due').length);
  const filters = `<div class="line filters">${[
    ['mix', 'For you'],
    ['due', 'Due (' + d + ')'],
    ['new', 'New'],
    ['mastered', 'Mastered'],
    ['all', 'All'],
  ]
    .map(([f, t]) =>
      act('begin:' + (op ? 'opening' + (['all', 'mix'].includes(f) ? '' : '-' + f) : f), t, 'quiet'),
    )
    .join('')}</div>`;
  const top = `<div class="row compact"><h1>${op ? 'Opening Practice' : 'Puzzles'}</h1>${link('train', 'Training', 'quiet', 'chevron-left')}</div>`;
  if (!p || q.done)
    return (
      top +
      filters +
      `<div class="card empty"><h2>${q.done ? 'Session complete' : 'No positions in this set'}</h2><p>${q.done ? q.scores.filter((x) => x.clean).length + ' of ' + q.scores.length + ' correct without help. ' + topics[q.topic][1] : 'Import a game or choose a lesson to start practicing.'}</p><div class="line">${q.done && prof.games.length && member.access && !op ? act('simulate', 'Play a simulation', 'primary') : act('study:' + q.topic, 'Practice new positions', 'primary')}${link(q.done ? 'progress' : 'analyze', q.done ? 'See progress' : 'Import games', 'outline')}</div></div>`
    );
  const b = drillBoard(),
    root = new Chess(p.fen),
    done = !!q.result,
    answer = new Chess(b.fen());
  let san = '';
  try {
    if (!done || q.result === 'miss') san = answer.move(p.line[q.step]).san;
  } catch {}
  const hint =
    q.hints === 1
      ? topics[p.topic][1]
      : q.hints === 2
        ? 'Look at the piece on ' + p.line[q.step]?.slice(0, 2) + '.'
        : 'Try ' + san + '.';
  return (
    top +
    `<div class="workspace"><article class="boardCard"><div class="row player"><b>${done ? (q.result === 'miss' ? 'Try again' : 'Position complete') : cap(side(b.turn())) + ' to move'}</b><span>${q.i + 1} / ${q.items.length}</span></div>
 ${board(op ? 'opening-board' : 'puzzle-board', b, root.turn(), !done && !q.loading ? tryMove : null, !done && q.hints >= 3 ? [p.line[q.step]] : [], q.path.at(-1) || p.last)}
 <div class="line controls">${!done ? act('hint', 'Hint', 'quiet', 'lightbulb') + act('notation', 'Move', 'quiet', 'list-checks') : act('retryDrill', 'Retry', 'outline', 'rotate-ccw')}
 ${act('next', q.i === q.items.length - 1 ? 'Finish' : 'Next puzzle', done ? 'primary' : 'quiet', 'arrow-right', q.loading ? 'disabled' : '')}</div></article>
 <aside class="card sidepanel"><div class="row"><div class="overline">${p.intro ? 'Rules' : op ? 'Repertoire' : p.gameId ? 'Game review' : 'Calculation'}</div><span class="masteryChip">${mem[p.id]?.mastery || 0}% mastery</span></div>
 <h2>${p.intro && !done ? p.name : q.loading ? 'Checking your move…' : done ? { miss: 'Check the reply', correct: 'Well played', alternative: 'Sound alternative', outside: 'Outside your line' }[q.result] : q.step ? 'Find the continuation' : op ? 'Recall your move' : 'Choose your move'}</h2>
 <div aria-live="polite">${q.feedback ? `<div class="cue">${esc(q.feedback)}</div>` : `<p>${p.prompt || (prof.currentRating >= 1800 ? 'Calculate to a stable position. Compare your evaluation against the best defense.' : 'What will your opponent play in response?')}</p>`}</div>
 ${!done && q.hints ? `<div class="cue">${hint}</div>` : ''}
 ${done ? `${p.intro ? '' : `<p>${topics[p.topic][1]}</p>`}${p.gameId ? act('source', 'View game', 'quiet', 'scan-eye') : p.theme ? `<a href="https://lichess.org/training/${p.id.slice(3)}" target="_blank" rel="noopener">Lichess · ${p.theme} · ${p.difficulty}</a>` : ''}<div class="line">${act('playout', 'Play this position', 'outline')}${act('solution', 'Show line', 'outline')}</div>` : ''}
 ${filters}${coach()}</aside></div>`
  );
}
function record(correct, feedback, result) {
  const q = session,
    p = item(),
    mem = q.opening ? s.openingMastery : s.puzzleMastery;
  q.loading = false;
  q.feedback = feedback;
  q.result = result;
  const clean = correct && !q.hints && !q.retry,
    prior = mem[p.id];
  const event = {
    at: now(),
    id: p.id,
    topic: p.topic,
    fresh: !prior && !!p.theme,
    clean,
    hints: q.hints,
    correct,
    track: q.track || s.track,
  };
  if (p.intro) {
    if (!q.retry) q.scores.push(event);
    save();
    render();
    return;
  }
  if (!q.retry) {
    q.scores.push(event);
    if (!q.opening) {
      startLesson(s, event.topic);
      track('practice');
    }
    s.attempts.push(event);
    s.attempts = s.attempts.slice(-2000);
    mem[p.id] = recordMasteryAttempt(prior || emptyMastery(p.id), {
      correct,
      firstTry: clean,
      hints: q.hints,
      responseMs: now() - q.startedAt,
    });
  }
  save();
  render();
}
async function tryMove(m) {
  const q = session,
    p = item(),
    id = q.attemptId;
  if (q.loading || q.result) return;
  const expected = p.line[q.step];
  if (m.lan !== expected) {
    if (p.intro) {
      q.feedback = 'That is legal. For this exercise, ' + p.prompt;
      q.hints++;
      save();
      render();
      return;
    }
    q.loading = true;
    render();
    try {
      const r = await api('compare', { fen: m.before, uci: m.lan, rating: prof.currentRating || 1500 });
      if (session !== q || id !== q.attemptId) return;
      const d = r.decision;
      if (d.uncertain) {
        q.loading = false;
        q.feedback = 'The searches disagree. No score recorded. Compare another candidate.';
        render();
        return;
      }
      if (d.practical.reasonable) {
        q.path.push(m.lan);
        if (q.opening) {
          q.result = 'outside';
          q.feedback = 'A playable choice. Your saved line is ' + p.expectedSan + '. Recall score unchanged.';
          q.loading = false;
          save();
          render();
          return;
        }
        record(true, r.explanation, 'alternative');
      } else record(false, r.explanation + ' Retry before looking at the solution.', 'miss');
    } catch {
      if (session === q) {
        q.loading = false;
        q.feedback = 'Could not verify this alternative. No score recorded.';
        render();
      }
    }
    return;
  }
  q.path.push(m.lan);
  q.step++;
  if (p.line[q.step] && p.line[q.step + 1]) {
    q.path.push(p.line[q.step++]);
    q.feedback = 'Good. Now respond to ' + drillBoard().history().at(-1) + '.';
    save();
    render();
    return;
  }
  record(
    true,
    p.why ||
      p.improvement ||
      'You found ' +
        m.san +
        '. ' +
        (q.retry
          ? 'Use the same idea in a different position.'
          : q.hints
            ? 'Review this again tomorrow.'
            : 'Test this idea in your next game.'),
    'correct',
  );
}
function progress() {
  const r = rating(s),
    tests = s.attempts.filter((x) => x.fresh && x.track === s.track),
    recent = tests.slice(-20);
  return `<div class="row"><h1>Progress</h1>${trackPicker()}</div>
 ${accountUI.panel(true)}
 <section class="stats">${stat('Current ' + s.track, r ? fmt(r) : 'Set level', 'Goal ' + fmt(s.goal), 'go:profile')}${stat('Games studied', prof.games.length, 'Unassisted · last 50', 'go:analyze')}${stat('Unseen positions', recent.filter((x) => x.clean).length + ' / ' + recent.length, 'First try, no hints', 'go:train')}</section>
 <div class="connect row"><div><div class="overline">${prof.repeated?.cause === prof.focus ? 'Your observations' : prof.focusRow?.confirmed ? 'Recurring pattern' : s.focus[s.track] ? 'Chosen focus' : 'Starting focus'}</div><h2>${focusName()}</h2><p>${topics[prof.focus][1]}</p></div>${act('today', 'Train now', 'primary', 'play')}</div>
 <div class="row"><h2>Decisions by skill</h2>${select('focus', [['', 'Automatic'], ...Object.entries(topics).map(([k, v]) => [k, v[0]])], s.focus[s.track])}</div>
 <p>One miss per error sequence. A recurring label needs 10 opportunities and misses in 3 games. Assisted games and repeated drills stay separate.</p>
 ${
   prof.rows.length
     ? prof.rows
         .map((x) => {
           const rate = (xs) => (xs.length ? xs.filter((a) => a.bad).length + '/' + xs.length : '—');
           const cutoff = Math.ceil(prof.games.length / 2),
             first = x.samples.filter((a) => prof.games.indexOf(a.g) < cutoff),
             prev = x.samples.filter((a) => prof.games.indexOf(a.g) >= cutoff);
           return `<details class="card skill"><summary>${topics[x.id][0]} · ${x.misses.length} / ${x.count} misses ${x.confirmed ? '· recurring' : ''}</summary>
 <p>Recent ${rate(first)} · Earlier ${rate(prev)} · ${x.distinct} games with misses</p><p>${first.length < 10 || prev.length < 10 ? 'Too few opportunities to assess change.' : first.filter((a) => a.bad).length / first.length < prev.filter((a) => a.bad).length / prev.length ? 'Lower recent miss rate.' : 'No reduction in the recent miss rate.'} ${prof.games.at(-1)?.endTime ? new Date(prof.games.at(-1).endTime * 1000).toLocaleDateString() + ' – ' + new Date(prof.games[0].endTime * 1000).toLocaleDateString() : ''}</p>
 <div class="line">${[...x.misses.slice(0, 4), ...x.samples.filter((a) => !a.bad).slice(0, 2)].map((a) => act('example:' + s.games.indexOf(a.g) + ':' + (a.m.ply - 1), esc(a.g.opponent) + ' · ' + prefix(a.m) + (a.bad ? ' Review' : ' Sound'), 'outline')).join('')}${act('study:' + x.id, 'Train', 'primary')}</div></details>`;
         })
         .join('')
     : `<div class="card empty"><h2>No complete ${s.track} games yet</h2><p>Import completed games to measure which decisions cost you points.</p>${link('analyze', 'Import games', 'primary')}</div>`
 }
 <h2>My observations</h2>${
   Object.entries(s.notes)
     .filter(([k, v]) => v.text || v.cause)
     .slice(-8)
     .reverse()
     .map(([k, v]) => {
       const g = s.games.find((g) => k.startsWith(g.id + '-'));
       return g
         ? act(
             'example:' + s.games.indexOf(g) + ':' + k.split('-').at(-1),
             esc(g.opponent + ' · ' + (topics[v.cause]?.[0] || 'Notes') + ' · ' + (v.text || '')),
             'listrow',
           )
         : '';
     })
     .join('') || '<p>Save your thinking in Game review.</p>'
 }`;
}

async function click(code) {
  const [a, k, v] = code.split(':');
  if (modal.open) modal.close();
  if ((await lab.action(a, k, v)) || (await accountUI.action(a, k, v))) return;
  switch (a) {
    case 'localExport': {
      const el = document.createElement('a');
      el.href = URL.createObjectURL(new Blob([JSON.stringify(persistent())], { type: 'application/json' }));
      el.download = 'Chess-Coach-local.json';
      el.click();
      setTimeout(() => URL.revokeObjectURL(el.href), 1500);
      return;
    }
    case 'reloadCloud':
      clearTimeout(syncTimer);
      await forgetCache(key());
      s = null;
      location.reload();
      return;
    case 'go':
      return go(k);
    case 'close':
      return;
    case 'track':
      s.track = k;
      break;
    case 'time':
      s.minutes = +k;
      break;
    case 'today':
      return begin();
    case 'resume':
      return go(session.opening ? 'opening-practice' : 'puzzles');
    case 'begin':
      return begin(k);
    case 'lessonDrills': {
      const topic = Object.hasOwn(topics, k) ? k : prof.focus;
      const items = queue(s, bank, topic, 'study', s.minutes === 5 ? 2 : s.minutes === 15 ? 4 : 8);
      return begin('study', topic, true, items);
    }
    case 'study':
      return begin('study', k);
    case 'intro':
      return begin('intro', 'basics', true, foundations);
    case 'assessment':
      setup();
      $('#type').value = 'match';
      $('#timeControl').value = s.track === 'rapid' ? '10+0' : '5+0';
      $('#strength').value = engine?.maia
        ? 'm' + (prof.currentRating < 1300 ? 1100 : prof.currentRating < 1700 ? 1500 : 1900)
        : 's' +
          [600, 1000, 1350, 1450, 1600, 1800, 2000, 2300, 2600, 3000].reduce((a, b) =>
            Math.abs(a - prof.currentRating) < Math.abs(b - prof.currentRating) ? a : b,
          );
      return;
    case 'lesson':
      return dialog(
        topics[k][0],
        `<p>${instruction[k][0]}</p><h3>${instruction[k][1]}</h3><div class="cue">${prof.currentRating >= 1800 ? 'Write down your evaluation and a second line. Play both against the engine before checking.' : 'Choose a move, predict a reply and verify it on the board. Use the smallest hint you need.'}</div>${act('study:' + k, 'Practice · ' + s.minutes + ' min', 'primary', 'play')}`,
      );
    case 'due': {
      if (!due()) {
        toast('Nothing due yet. Starting a new set.');
        return begin();
      }
      const list = personal(s).filter((x) => masteryStatus(s.puzzleMastery[x.id]) === 'due');
      for (const row of bank)
        if (masteryStatus(s.puzzleMastery['lc:' + row[0]]) === 'due')
          list.push(drill(row, s.attempts.find((t) => t.id === 'lc:' + row[0])?.topic || prof.focus));
      if (list.length) return begin('due', prof.focus, true, list.slice(0, 12));
      return begin('opening-due', 'opening');
    }
    case 'recall':
      return begin('opening', 'opening', true, [
        repertoire(s).filter((x) => !s.openSide || x.color === s.openSide)[+k],
      ]);
    case 'next':
      if (session.loading) return;
      if ((!session.result || session.result === 'outside') && !session.retry) {
        const p = item(),
          a = {
            clean: false,
            skipped: true,
            at: now(),
            id: p.id,
            topic: p.topic,
            track: session.track,
            fresh: !!p.theme && !s.puzzleMastery[p.id],
          };
        session.scores.push(a);
        if (a.fresh) {
          s.attempts.push(a);
          s.puzzleMastery[p.id] = recordMasteryAttempt(emptyMastery(p.id), {
            correct: false,
            firstTry: false,
            hints: session.hints,
          });
        }
      }
      session.i++;
      if (!item()) session.done = true;
      else resetItem(false);
      window.scrollTo(0, 0);
      break;
    case 'retryDrill':
      resetItem(true);
      break;
    case 'hint':
      session.hints++;
      break;
    case 'source':
      return openReview(
        s.games.find((g) => g.id === item().gameId),
        item().ply - 1,
      );
    case 'solution': {
      const b = new Chess(item().fen),
        line = (item().bestLineUci || item().line).map((u) => b.move(u).san).join(' ');
      return dialog('Continuation', '<p>' + esc(line) + '</p>' + act('retryDrill', 'Try again', 'primary'));
    }
    case 'playout':
      return setup(item().fen);
    case 'position':
      return setup(view.b.fen());
    case 'positionTest': {
      dialog(
        'Position practice',
        '<form id="pos" class="stack"><label>Starting FEN<textarea rows="4" required></textarea></label><button class="primary">Set up game</button></form>',
      );
      $('#pos').onsubmit = (e) => {
        e.preventDefault();
        try {
          const b = new Chess($('#pos textarea').value.trim());
          if (b.isGameOver()) throw Error('The position is finished.');
          modal.close();
          setup(b.fen());
        } catch (e) {
          modal
            .querySelector('label')
            .insertAdjacentHTML('afterend', '<small>' + esc(e.message) + '</small>');
        }
      };
      return;
    }
    case 'setup':
      return setup();
    case 'gameMenu':
      return dialog(
        'Game options',
        `<div class="stack">${live.result ? '' : act('resign', 'Resign', 'outline', 'flag')}${act('setup', 'New game', 'outline')}${act('exportLive', 'Download PGN', 'outline')}</div>`,
      );
    case 'resign':
      return finish('loss', 'Resigned');
    case 'mark':
      live.marks.push(Math.max(0, live.moves.length - (turn() === live.side ? 0 : 1)));
      toast('Bookmarked for review');
      break;
    case 'postgame':
      return openReview(s.games.find((g) => g.id === live.id));
    case 'retryReply':
      problem = '';
      return maybeReply();
    case 'undo':
      return undo();
    case 'playTab':
      playTab = k;
      break;
    case 'pause':
      return pause();
    case 'flip':
      flipped = !flipped;
      break;
    case 'promote':
      return attempt(k);
    case 'notation': {
      if (!view?.onMove) return toast('Wait for your turn or resume the game.');
      dialog(
        'Enter a move',
        `<form id="notationForm" class="stack"><label>Algebraic or coordinate notation<input autocomplete="off" placeholder="Nf3 or g1f3" required></label><button class="primary">Play move</button></form><p>Legal moves: ${view.b.moves().join(', ')}</p>`,
      );
      $('#notationForm').onsubmit = (e) => {
        e.preventDefault();
        const u = $('#notationForm input').value.trim();
        modal.close();
        attempt(u);
      };
      return;
    }
    case 'ask':
      if (silent()) return toast('Coaching resumes after the match.');
      if (route === 'play') {
        playTab = 'coach';
        render();
      }
      $('#coachInput')?.focus();
      return;
    case 'mic':
      return listen();
    case 'speak':
      return speak(s.threads[positionKey()]?.at(-1)?.text || $('.msg.coach')?.textContent);
    case 'open':
      return openReview(s.games[+k]);
    case 'example':
      return openReview(s.games[+k], +v);
    case 'import':
      return importBox();
    case 'sample': {
      const sample = parseGame(
        '[White "Student"]\n[Black "Practice game"]\n[Result "0-1"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1',
        'white',
      );
      sample.demo = true;
      sample.opponent = 'Sample · Italian Game';
      const old = s.games.find((x) => x.id === sample.id);
      if (old) return openReview(old, 12);
      addGames([sample]);
      rv.ply = 12;
      break;
    }
    case 'batch':
      enqueue(s.games);
      break;
    case 'stop':
      stopJobs = true;
      s.pending = [];
      for (const g of s.games) delete g.queueStatus;
      if (user && member.access) {
        save();
        clearTimeout(syncTimer);
        await sync();
        render();
        return;
      }
      break;
    case 'analyze':
      if (!['white', 'black'].includes(rv.g.color))
        return dialog(
          'Which side did you play?',
          act('recheck:white', 'White', 'primary') + act('recheck:black', 'Black', 'outline'),
        );
      enqueue([rv.g]);
      break;
    case 'recheck':
      rv.g.color = k;
      delete rv.g.analysis;
      enqueue([rv.g]);
      break;
    case 'tip': {
      const g = route === 'play' ? s.games.find((g) => g.id === live.id) : rv.g;
      const tip = g?.coaching?.[k];
      if (!tip) return;
      openReview(g, +k);
      rv.feedback = tip.move + ' · ' + tipText(tip, atPly());
      if (route === 'review') render();
      return;
    }
    case 'ply':
      return jump(+k);
    case 'back':
      if (rv.branch.length) {
        rv.branch.pop();
        rv.feedback = '';
        break;
      }
      return jump(rv.ply - 1);
    case 'retryReview':
      return jump(rv.ply);
    case 'duel': {
      const b = view.b,
        legal = b.moves({ verbose: true }).map((m) => [m.lan, m.san]);
      if (legal.length < 2) return toast('This position has fewer than two choices.');
      const start = positionKey();
      dialog(
        'Compare candidates',
        `<form id="duelForm" class="stack"><p>Choose two moves for ${side(b.turn())}. Predict the strongest reply before checking.</p><label>Candidate A${select('candidateA', legal, legal[0][0])}</label><label>Candidate B${select('candidateB', legal, legal[1][0])}</label><button class="primary">Check both lines</button><div role="status" id="comparison"></div></form>`,
      );
      $('#duelForm').onsubmit = async (e) => {
        e.preventDefault();
        const node = $('#comparison'),
          a = $('#candidateA').value,
          c = $('#candidateB').value;
        if (a === c) {
          node.textContent = 'Choose two different moves.';
          return;
        }
        const button = $('#duelForm button');
        button.disabled = true;
        node.textContent = 'Checking both lines…';
        try {
          const moves = [a, c].map((u) => legal.find((x) => x[0] === u)[1]);
          const out = await api('coach', {
            currentFen: b.fen(),
            question: 'Compare ' + moves.join(' versus '),
            studentProfile: context(),
          });
          if (start !== positionKey()) return;
          node.textContent = out.coach.message;
          (s.threads[start] ??= []).push(
            { role: 'user', text: 'Compare ' + moves.join(' and ') },
            { role: 'coach', text: out.coach.message },
          );
          save();
        } catch {
          node.textContent = 'Analysis unavailable. Try again.';
        } finally {
          button.disabled = false;
        }
      };
      return;
    }
    case 'reveal':
      rv.shown = true;
      rv.branch = [];
      rv.feedback = '';
      break;
    case 'line':
      rv.branch = atPly().bestLineUci.slice(0, 4);
      rv.feedback = 'Stockfish line. Use the left arrow to go back one move.';
      break;
    case 'connect':
      return connect();
    case 'disconnect':
      s.autoSync = false;
      if (user) user = (await api('account/profile', { chesscomUsername: null }, 'PATCH')).user;
      s.username = '';
      s.chessStats = null;
      s.chessProfile = null;
      break;
    case 'preset':
      return dialog(
        'Your 1800 plan',
        `<p>Use starting estimates of 1200 for blitz and 1500 for rapid. Your connected ratings will take priority. Review the two formats separately.</p>${act('applyPreset', 'Use these estimates', 'primary')}${link('profile', 'Set other ratings', 'quiet')}`,
      );
    case 'applyPreset':
      s.rapid = 1500;
      s.blitz = 1200;
      s.goal = 1800;
      s.track = 'rapid';
      s.settings.opponentElo = 1450;
      if (!live.moves.length && !live.result && !live.anchor) live = newGame();
      toast('Rapid 1500 · Blitz 1200 · Goal 1800');
      break;
    case 'saveProfile': {
      for (const id of ['blitz', 'rapid', 'goal']) if (!$('#' + id).reportValidity()) return;
      s.blitz = +$('#blitz').value;
      s.rapid = +$('#rapid').value;
      s.goal = +$('#goal').value || 1800;
      s.preferences.readAloud = $('#aloud').checked;
      if (user)
        user = (
          await api(
            'account/profile',
            {
              displayName: $('#displayName').value,
              goals: { next: s.goal, longTerm: user.goals?.longTerm || 2000 },
            },
            'PATCH',
          )
        ).user;
      toast('Profile saved');
      break;
    }
    case 'sync':
      if (await sync()) toast('Progress synced.');
      return;
    case 'logout':
      clearTimeout(syncTimer);
      if (!(await sync()))
        return dialog(
          'Cloud sync unavailable',
          act('signoutOffline', 'Sign out and keep local copy', 'outline'),
        );
      await forgetCache(key());
      await api('auth/logout', {});
      location.reload();
      return;
    case 'signoutOffline':
      await api('auth/logout', {});
      location.reload();
      return;
    case 'export':
    case 'exportLive': {
      const url = URL.createObjectURL(
        new Blob([a === 'export' ? s.games.map((g) => g.pgn).join('\n\n') : liveBoard().pgn()], {
          type: 'application/x-chess-pgn',
        }),
      );
      const el = document.createElement('a');
      el.href = url;
      el.download = 'Chess-Coach.pgn';
      el.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return;
    }
  }
  save();
  render();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  e.preventDefault();
  click(b.dataset.act).catch((err) => toast(err.message));
});
app.addEventListener('input', (e) => {
  if (e.target.id === 'involvement') {
    const level = levels[+e.target.value];
    if (s.settings.adaptive) {
      s.settings.adaptive = false;
      if ($('#adaptive')) $('#adaptive').checked = false;
    }
    if (s.settings.coachMode === level.mode) {
      save();
      render();
      return;
    }
    s.settings.coachMode = level.mode;
    $('#intensity').textContent = level.label;
    $('#frequency').textContent = frequency(level);
    e.target.setAttribute('aria-valuetext', level.label);
    save();
  }
  if (e.target.id === 'reflection') {
    (s.notes[rv.g.id + '-' + rv.ply] ??= {}).text = e.target.value;
    save();
  }
});
app.addEventListener('change', (e) => {
  const { id, value, checked } = e.target;
  if (id === 'adaptive') s.settings.adaptive = checked;
  else if (id === 'autoSync') s.autoSync = checked;
  else if (id === 'whyDecision') {
    const d = s.decision;
    (s.notes[d.id + '-' + (d.ply - 1)] ??= {}).cause = value;
  } else if (id === 'takebackToggle') s.settings.allowTakebacks = checked;
  else if (id === 'pauseOnError') s.settings.pauseOnError = checked;
  else if (id === 'onlyAsked') {
    if (checked) {
      s.settings.previousMode = levelFor(s.settings.coachMode).mode;
      live.cue = '';
    }
    s.settings.coachMode = checked ? 'ask_only' : levelFor(s.settings.previousMode).mode;
  } else if (id === 'focus') s.focus[s.track] = value;
  else if (id === 'openSide') s.openSide = value;
  else if (['cause', 'confidence'].includes(id)) {
    (s.notes[rv.g.id + '-' + rv.ply] ??= {})[id] = value;
  } else return;
  save();
  render();
});
app.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'accountForm') auth(e).catch((e) => toast(e.message));
  if (e.target.id === 'askForm') {
    const t = $('#coachInput').value.trim();
    $('#coachInput').value = '';
    ask(t);
  }
});
document.addEventListener('visibilitychange', () => {
  if (!s) return;
  if (document.hidden) {
    save();
    sync();
  } else tick();
});
window.addEventListener('online', () => {
  if (s) {
    sync();
    if (s.pending?.length && !job) runJobs();
  }
});
window.addEventListener('error', () => track('error'));
boot().catch((e) => {
  app.innerHTML =
    '<main><p>' + esc(e.message) + '</p><button onclick=\"location.reload()\">Retry</button></main>';
});
