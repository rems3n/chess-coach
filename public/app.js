import { courses, prepare, themeLabels, weekly, moveFeedback } from './study.js';
import { withReply, compose } from './lesson-chat.js';
import { levels, levelFor } from './coaching.js';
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
  pace,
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
  followUp,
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
  if (!res.ok) throw Error(out.error || 'Please try again.');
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
  studies: {},
  savedSets: {},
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
  if (!user) return;
  const id = user.id,
    payload = structuredClone(persistent());
  writing = writing
    .then(async () => {
      if (user?.id === id) {
        await api('account/state', { userId: id, state: payload }, 'PUT');
        return true;
      }
    })
    .catch(() => {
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
  if (user && !state.goal) s.goal = user.goals?.next || s.goal;
  live = s.live || newGame({ elo: s.settings.opponentElo || 1450 });
  for (const [id, thread] of Object.entries(s.threads))
    if (thread.some((m) => m.pending)) s.threads[id] = thread.filter((m) => !m.pending);
  restoreGameChat();
  session = s.session || null;
  if (session) session.loading = false;
  for (const q of [session, ...Object.values(s.savedSets)]) {
    if (q?.chat) q.chat = q.chat.filter((msg) => !msg.pending);
  }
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
  let data = await loadCache(key()).catch(() => read(key(), null));
  if (user) {
    if (!localStorage.getItem('coach3:guest')) localStorage.setItem('coach3:guest', '{}');
    try {
      const cloud = await api('account/state');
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
const symbol = (name) =>
  `<svg aria-hidden="true" width="24" height="24"><use href="/symbols.svg#${name}"/></svg>`;
const nav = [
  ['home', 'Today'],
  ['play', 'Play'],
  ['analyze', 'Review'],
  ['train', 'Train'],
  ['progress', 'Progress'],
];
function go(page) {
  if (location.hash === '#/' + page) navigate();
  else location.hash = '/' + page;
}
const scrollPositions = new Map();
function navigate() {
  const firstVisit = !route;
  const previous = route;
  if (route) scrollPositions.set(route, window.scrollY);
  route = location.hash.slice(2) || (user ? 'home' : 'welcome');
  if (user && ['signup', 'login', 'welcome'].includes(route)) {
    route = 'home';
    history.replaceState(null, '', '#/home');
  }
  if (route === 'learn') route = 'train';
  if (route === 'plan' && (user || prof.currentRating)) route = 'train';
  if (route === 'plan') {
    route = 'home';
    history.replaceState(null, '', '#/home');
    render();
    click('preset');
    return;
  }
  if (route === 'play') maybeReply();
  if (route === 'review' && !rv) route = 'analyze';
  if (route === 'puzzles' || route === 'opening-practice') {
    if (!session || session.track !== s.track || session.opening !== (route === 'opening-practice')) {
      const prior = savedSet(route === 'puzzles' ? 'mix' : 'repertoire');
      if (prior) activate(prior, false);
      else begin(route === 'puzzles' ? 'mix' : 'opening', prof.focus, false);
    }
  }
  flipped = false;
  mode = '';
  modal.close();
  render();
  if (firstVisit && route === 'welcome') return;
  window.scrollTo(
    0,
    ['analyze', 'home', 'progress'].includes(route) ||
      (['opening-practice', 'puzzles'].includes(previous) && categories.some(([k]) => k === route))
      ? scrollPositions.get(route) || 0
      : 0,
  );
}
window.addEventListener('hashchange', () => {
  if (s) navigate();
});
const current = () =>
  route === 'review'
    ? 'analyze'
    : ['puzzles', 'opening-practice', 'openings', 'lessons', 'tactics', 'endgames'].includes(route)
      ? 'train'
      : route;
function frame(html) {
  const tabs = nav
    .map(([id, t]) =>
      act(
        'go:' + id,
        symbol(id) + t,
        current() === id ? 'active' : '',
        '',
        current() === id ? 'aria-current="page"' : '',
      ),
    )
    .join('');
  const name = user?.display_name || user?.email || 'Guest';
  const brand = (cl) =>
    `<a class="${cl}" href="#/home" aria-label="Chess Coach"><img width="36" height="36" src="/mark.svg" alt="">Chess Coach</a>`;
  const theme = (compact) => {
    const dark = document.documentElement.dataset.theme === 'dark';
    const label = dark ? 'Light mode' : 'Dark mode';
    return act(
      'appearance',
      compact ? '' : label,
      'appearance quiet',
      dark ? 'sun' : 'moon',
      `aria-label="${label}"`,
    );
  };
  return `<div class="shell"><aside class="rail">${brand('brand')}<nav aria-label="Main">${tabs}</nav>
 <div class="asideFoot">${theme(false)}${link('profile', '<span>' + esc(name) + '<small>' + (user ? 'Profile' : 'Profile & sign in') + '</small></span>', current() === 'profile' ? 'active' : '', 'circle-user-round')}</div></aside>
 <main><header>${brand('mobBrand')}<div class="tools">${theme(true)}${act('go:profile', '', 'quiet', 'circle-user-round', 'aria-label="Profile"')}</div></header>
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
  const section = categories.find((x) => x[0] === route) || nav.find((x) => x[0] === route);
  document.title = (section?.[1] || (inExercise() ? setName(session) : cap(route))) + ' · Chess Coach';
  const focus = document.activeElement?.id,
    caret = document.activeElement?.selectionStart;
  const drafts = {};
  for (const e of app.querySelectorAll('input[type=text],textarea'))
    if (e.id && e.id !== 'reflection') drafts[e.id] = e.value;
  view = null;
  prof = profile(s);
  const html = (
    {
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
      endgames,
      lessons,
      tactics,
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
  if (feed) {
    feed.scrollTop = feed.scrollHeight;
    if (inExercise() && matchMedia('(max-width:740px)').matches && session.chat?.length > 1) {
      const edge = phone ? window.innerHeight : $('.mobile').getBoundingClientRect().top;
      const bottom = feed.getBoundingClientRect().bottom;
      if (edge > 0 && bottom > edge) window.scrollBy(0, bottom - edge + 8);
    }
  }
}
const trackPicker = () =>
  `<div class="seg">${['rapid', 'blitz'].map((k) => act('track:' + k, cap(k), s.track === k ? 'on' : '', '', 'aria-pressed="' + (s.track === k) + '"')).join('')}</div>`;
const focusName = () => topics[prof.focus][0];
const due = () =>
  [...Object.values(s.puzzleMastery), ...Object.values(s.openingMastery)].filter(
    (x) => masteryStatus(x) === 'due',
  ).length;
const minutes = () =>
  `<div class="seg minutes">${[5, 15, 30].map((n) => act('time:' + n, n + ' min', s.minutes === n ? 'on' : '', '', 'aria-pressed="' + (s.minutes === n) + '"')).join('')}</div>`;
const categories = [
  ['train', 'My plan'],
  ['openings', 'Openings'],
  ['endgames', 'Endgames'],
  ['tactics', 'Puzzles'],
  ['lessons', 'Lessons'],
];
function studyNav() {
  return (
    '<nav class="studyNav" aria-label="Training sections">' +
    categories
      .map(
        ([id, label]) =>
          '<a href="#/' + id + '"' + (route === id ? ' aria-current="page"' : '') + '>' + label + '</a>',
      )
      .join('') +
    '</nav>'
  );
}
function nextGoal(r) {
  return !r
    ? 'Set your rating'
    : r >= s.goal
      ? 'Goal reached'
      : 'Next milestone ' + fmt(Math.min(s.goal, 100 * (Math.floor(r / 100) + 1)));
}
function ratingSource() {
  if (s.chessStats?.['chess_' + s.track]?.last?.rating) return 'Chess.com';
  if (s.games.some((g) => g.timeClass === s.track && g.rating && !g.local)) return 'Imported game';
  return prof.currentRating ? 'Your estimate' : 'Add an estimate';
}
const stats = () => {
  const r = prof.currentRating;
  return (
    '<section class="stats">' +
    stat(cap(s.track) + ' rating', r ? fmt(r) : 'Set level', ratingSource(), 'go:profile') +
    stat('Goal', fmt(s.goal), nextGoal(r), 'go:profile') +
    stat('Reviews due', due(), due() ? due() + ' due for review' : 'All caught up', 'due') +
    '</section>'
  );
};
function weeklyPlan() {
  const w = weekly(s, prof.games);
  const meter = (name, value, goal, action, label) =>
    `<div class="weekItem"><div class="row"><b>${name}</b><strong>${value} / ${goal}</strong></div>
    <progress value="${Math.min(value, goal)}" max="${goal}" aria-label="${name}"></progress>
    ${act(action, label, 'text', 'arrow-right')}</div>`;
  return `<section class="card week"><div class="row"><h2>Last 7 days</h2>${link('progress', 'See progress', 'text', 'chart-no-axes-combined')}</div>
    <div class="columns">${meter('Practice days', w.days, w.daysGoal, 'go:tactics', 'Choose puzzles')}
    ${meter('Unassisted games', w.games, w.gamesGoal, 'assessment', 'Play ' + (s.track === 'rapid' ? '15+10' : '3+2'))}</div>
    <p class="fine">Complete a puzzle or lesson to count a day. Games count after analysis in ${s.track}, without coaching or takebacks.</p></section>`;
}
function planDescription() {
  const focus = prof.focusRow;
  if (s.focus[s.track]) return 'You chose this focus for ' + s.track + '.';
  if (prof.repeated?.cause === prof.focus) return 'You marked this in at least two ' + s.track + ' games.';
  if (focus?.confirmed)
    return (
      focus.misses.length +
      ' misses in ' +
      focus.count +
      ' decisions across ' +
      focus.distinct +
      ' games with misses.'
    );
  return prof.currentRating
    ? 'Based on your ' + s.track + ' rating. Reviewed games can change this suggestion.'
    : 'Start here or set your rating in Profile to adjust the difficulty.';
}
function planCard(preview = false) {
  const q = savedSet('mix'),
    topic = q?.topic || prof.focus;
  const row = preview && (q ? q.items[q.i] : planItems(topic, 1)[0]);
  const b = row && new Chess(row.fen);
  if (b && q) for (const u of q.path) b.move(u);
  return `<section class="hero planHero ${b ? '' : 'noPreview'}"><div>
    <div class="overline">${icon('target')} ${q ? 'In progress' : 'Coach’s pick'} · ${cap(s.track)}</div>
    <h2>${topics[topic][0]}</h2>
    <p>${q ? 'Position ' + (q.i + 1) + ' of ' + q.items.length + ' · ' + (q.topic === 'opening' ? q.scores.filter((x) => x.correct).length + ' lines practiced' : q.scores.filter((x) => x.clean).length + ' correct on the first try') : planDescription()}</p>
    ${q ? `<progress aria-label="Positions finished" value="${q.i + Number(!!q.result)}" max="${q.items.length}"></progress>` : minutes()}
    <div class="line">${act(q ? 'resume:mix' : 'today', q ? 'Resume training' : 'Start training', 'gold', 'play')}
    ${preview ? link('train', 'My plan', 'glass', 'list-checks') : act('editFocus', 'Change focus', 'glass', 'settings-2')}</div></div>
    ${b ? `<div class="preview" aria-hidden="true">${board('preview', b, new Chess(row.fen).turn(), null, [], q?.path.at(-1) || row.last)}</div>` : ''}</section>`;
}
function shortcuts() {
  return `<section class="stack"><div class="row"><h2>Choose what to study</h2>${link('lessons', 'All lessons', 'text', 'chevron-right')}</div>
  <div class="cards">${tile('go:openings', 'book-open', 'Openings', 'Learn a line as White or Black.')}
  ${tile('go:endgames', 'flag', 'Endgames', 'Practice mates, pawns and rooks.')}
  ${tile('go:tactics', 'puzzle', 'Puzzles', 'Choose a theme or revisit a mistake.')}</div></section>`;
}
function replayCard() {
  const follow = followUp(s, prof);
  if (!follow) return '';
  const { card, game, skill, since, later, misses } = follow;
  const b = new Chess(card.fen),
    color = side(b.turn());
  const match = s.games.indexOf(game);
  const games = new Set(later.map((x) => x.g.id)).size;
  const message = !since
    ? 'Can you find a better move? Try the position with your coach, then see how you handle this skill in later games.'
    : later.length
      ? `Since practice, you missed ${misses} of ${later.length} decisions for this skill in ${games} unassisted ${s.track} game${games === 1 ? '' : 's'}. ${later.length < 10 ? 'Still a small sample.' : ''}`
      : `No new decisions for this skill yet. Play an unassisted ${s.track} match or import a newer game for review.`;
  return `<section class="card followUp">${positionDiagram(b, color)}
    <div><div class="overline">From your games · ${cap(s.track)}</div>
      <h2>${topics[skill][0]}</h2>
      <b>vs. ${esc(game.opponent)} · Move ${b.moveNumber()} · ${cap(color)} to play</b>
      <p>${message}</p>
      <div class="line">${act('replayDecision:' + match + ':' + card.ply, 'Retry position', 'outline', 'rotate-ccw')}
      ${since ? act('assessment', 'Play a match', 'text', 'swords') : act('example:' + match + ':' + (card.ply - 1), 'View game', 'text', 'chevron-right')}</div>
    </div></section>`;
}
function home() {
  return `<section class="welcome row"><div><div class="overline">${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</div><h1>${user?.display_name ? 'Welcome, ' + esc(user.display_name.split(' ')[0]) : 'Your training'}</h1></div>${trackPicker()}</section>
  ${planCard(true)}${resumes()}${replayCard()}${shortcuts()}${stats()}
  <div class="line">${link('analyze', 'Import games', 'outline', 'import')}${!prof.currentRating ? act('intro', 'Learn the rules', 'outline', 'book-open') + act('preset', 'Set up my 1800 plan', 'outline', 'target') : ''}</div>`;
}
function train() {
  const r = prof.currentRating,
    [title, desc, skills] = syllabus(r);
  return `${studyNav()}<div class="row welcome"><h1>My plan</h1>${trackPicker()}</div>${stats()}
  <div class="planGrid">${planCard()}${weeklyPlan()}</div>
  ${resumes()}
  <section class="stack"><div class="row"><h2>${r ? prof.level : 'Getting started'}</h2>${link('lessons', 'All lessons', 'text', 'book-open')}</div>
  <p><b>${title}.</b> ${desc}</p>
  <div class="line">${skills.map((k) => act('lesson:' + k, topics[k][0], 'outline')).join('')}</div></section>
  <div class="line">${act('intro', 'Learn the rules', 'outline', 'graduation-cap')}${act('positionTest', 'Practice from FEN', 'outline', 'swords')}${link('analyze', 'Import games', 'outline', 'import')}</div>`;
}

function tile(a, i, h, p) {
  return act(
    a,
    `<span class="tileIcon">${['book-open', 'flag', 'puzzle'].includes(i) ? symbol(i) : icon(i)}</span><strong>${esc(h)}</strong><span>${esc(p)}</span>`,
    'tile',
  );
}
function stat(t, v, n, a) {
  return act(a, `<small>${t}</small><b>${v}</b><small>${n}</small>`, 'stat');
}
// Coaching follows the game clock even if the dashboard shows another track.
function coachingProfile(inGame = route === 'play') {
  const [min, inc = 0] = live.control.split('+').map(Number);
  const speed =
    inGame && min ? pace(min * 60 + '+' + inc) : !inGame && route === 'review' ? rv?.g.timeClass : null;
  const track = ['rapid', 'blitz'].includes(speed) ? speed : s.track;
  return { track, player: track === s.track ? prof : profile({ ...s, track }) };
}
function context() {
  const { track, player } = coachingProfile();
  return {
    currentRating: player.currentRating || 1000,
    level: player.level,
    track,
    goal: s.goal,
    focus: topics[player.focus][0],
    focusId: player.focus,
    action: topics[player.focus][1],
    pattern: player.focusRow
      ? {
          count: player.focusRow.count,
          misses: player.focusRow.misses.length,
          confirmed: player.focusRow.confirmed,
          games: new Set(player.focusRow.samples.map((x) => x.g.id)).size,
        }
      : null,
    sample: player.games.length,
    examples: player.focusRow?.misses.slice(0, 3).map((x) => [x.g.id, x.m.ply]),
  };
}
const helper = () =>
  `<div class="line controls">${act('flip', 'Flip', 'quiet', 'flip-vertical-2')}${act('notation', 'Move', 'quiet', 'list-checks')}${act('ask', 'Ask', 'quiet', 'circle-help')}</div>`;
const reviewKey = () => rv.g.id + ':' + rv.ply + ':' + hash(rv.branch.join());
function positionKey() {
  return route === 'play'
    ? live.id + ':' + hash(live.moves.join())
    : route === 'review'
      ? reviewKey()
      : session?.id + ':' + session?.i;
}
// Questions and automatic tips share one conversation for the active game.
// Retain the position of each exchange so an undo removes the abandoned line.
const predictedReply = /If your opponent plays [^,]+, what would you do next\?$/;
function withActualReply(text, reply) {
  if (!reply) return text;
  return text.replace(
    predictedReply,
    cap(side(other(live.side))) + ' played ' + reply + '. What would you do next?',
  );
}
function restoreGameChat() {
  if (live.chat) {
    live.chat = live.chat.filter((m) => !m.pending);
    return;
  }
  live.chat = [];
  const h = liveBoard().history({ verbose: true });
  for (let i = 0; i <= h.length; i++) {
    const key = live.id + ':' + hash(live.moves.slice(0, i).join());
    const note = live.coaching?.[i - 1];
    if (note?.shown) {
      const text = live.cue?.endsWith(note.text) && i >= h.length - 1 ? live.cue : note.text;
      if (h[i]) note.reply = h[i].san;
      live.chat.push({
        role: 'coach',
        at: i,
        move: note.move,
        tip: true,
        text: withActualReply(text, note.reply),
        error: ['mistake', 'blunder'].includes(note.classification),
      });
    }
    for (const msg of s.threads[key] || []) {
      if (!msg.pending) live.chat.push({ ...msg, at: i });
    }
    delete s.threads[key];
  }
  if (live.cue && !live.chat.some((m) => m.tip && m.at >= h.length - 1 && !live.cue.startsWith('Takeback:')))
    live.chat.push({ role: 'coach', at: h.length, text: live.cue });
  delete live.cue;
}
function teachingContext() {
  const { player, track } = coachingProfile(true);
  const recent = live.chat
    .filter((m) => m.tip)
    .slice(-6)
    .map((m) => ({
      topic: m.topic,
      text: m.text,
      question: m.text.includes('?'),
    }));
  return {
    recent,
    track,
    focus: player.focus,
    confirmed: !!player.focusRow?.confirmed,
    rating: player.currentRating || 1000,
  };
}
async function publishLesson(ply) {
  const game = live,
    note = game.coaching?.[ply];
  if (!note?.pendingLesson || note.shown || game.result) return;
  const { plan, mode } = note.pendingLesson;
  if (!note.reply) return;
  delete note.pendingLesson;
  const ctx = teachingContext();
  let result = withReply(
    plan,
    liveBoard(),
    game.start,
    game.moves,
    ctx.recent.slice(-3).some((x) => x.question),
    ctx,
  );
  if (globalThis.LanguageModel) result = await compose(result, ctx);
  if (ctx.recent.some((x) => x.text === result.text) && plan.priority < 300) {
    const alternative = [plan, ...(plan.alternatives || []), plan.fallback].find(
      (x) =>
        x &&
        !x.question &&
        !['calculation', 'comparison'].includes(x.topic) &&
        !ctx.recent.some((prev) => prev.text === x.text),
    );
    if (alternative) result = alternative;
    else
      result = {
        topic: 'repetition',
        text:
          note.move +
          ' led back to a familiar pattern after ' +
          note.reply +
          '. Compare your alternatives in review.',
      };
  }
  if (
    live !== game ||
    game.result ||
    game.coaching[ply] !== note ||
    game.moves.length > ply + 2 ||
    mode !== (s.settings.coachMode || 'normal') ||
    note.shown
  )
    return;
  note.text = result.text;
  note.topic = result.topic;
  note.source = result.source || 'engine';
  gameTip(ply, note.text);
  updatePlay();
}
function gameTip(ply, text, error = false) {
  const note = live.coaching[ply];
  if (note.shown || !text) return;
  live.chat.push({ role: 'coach', at: ply + 1, move: note.move, topic: note.topic, tip: true, text, error });
  note.shown = true;
  if (playTab !== 'coach') live.unread = true;
}
function conversation() {
  if (route === 'play') return live.chat;
  if (inExercise()) return drillThread();
  return (s.threads[positionKey()] ??= []);
}
function bubble(m) {
  const retryHere =
    route === 'play' &&
    m.error &&
    m.at === live.moves.length &&
    live.paused &&
    s.settings.allowTakebacks !== false;
  return `<div class="msg ${m.role === 'user' ? 'user' : 'coach'}">${m.move ? '<strong class="chatMove">' + esc(m.move) + '</strong>' : ''}${esc(m.text)}${retryHere ? act('undo', 'Try again', 'text', 'rotate-ccw') : ''}</div>`;
}
function coach() {
  const msgs = conversation();
  return `<div class="coachBody"><div class="row"><b class="coachName">${icon('messages-square')}Board coach</b>${act('speak', 'Listen', 'quiet', 'volume-2')}</div><div class="feed" role="log" aria-label="Coach conversation" aria-live="polite">
 ${msgs.length ? msgs.map(bubble).join('') : `<div class="msg coach">${route === 'play' ? 'Play a move or ask me to compare candidates.' : 'Ask about a move, a threat or a specific square.'}</div>`}${inExercise() && session.loading ? '<div class="msg coach">Checking your move…</div>' : ''}</div>
 <form class="compose" id="askForm">${act('mic', '', 'round', 'mic', 'type="button" aria-label="Dictate"')}<input type="text" id="coachInput" aria-label="Ask about the position" placeholder="Ask about this position…" autocomplete="off"><button class="primary">Send</button></form></div>`;
}
async function ask(question) {
  if (!view || !question || silent()) return;
  const id = positionKey(),
    p = view.b,
    ref = epoch;
  const practice = inExercise() ? session : null;
  const msgs = conversation();
  const game = route === 'play' ? live : null;
  const at = game?.moves.length;
  const previousAnswer = msgs.findLast((m) => m.role === 'coach' && !m.pending && m.at === at);
  if (practice && !practice.result) practice.hints++;
  msgs.push({ role: 'user', text: question, at });
  const waiting = { role: 'coach', text: 'Checking the board…', pending: true, at };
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
    question:
      practice?.decision &&
      /^(why[?!. ]*$|why (was )?(that|it|this)\b|what did i miss|what went wrong)/i.test(question)
        ? 'Explain my move ' + practice.decision.moveSan + '. ' + question
        : question,
    currentFen: p.fen(),
    followUp: previousAnswer?.anchor,
    recent: game ? teachingContext().recent : undefined,
    history: route === 'play' ? historyLive() : null,
    recentMoves: p.history(),
    studentProfile: practice
      ? {
          ...context(),
          focus: topics[item().topic][0],
          action: topics[item().topic][1],
          pattern: item().topic === prof.focus ? context().pattern : null,
        }
      : context(),
    lastDecisionContext:
      practice?.decision || (prev ? { fenBefore: prev.before, moveUci: prev.lan, moveSan: prev.san } : null),
  };
  render();
  try {
    const out = await api('coach', body);
    if (ref !== epoch) return;
    waiting.text = out.coach.message;
    const line = out.decision?.playedMove || out.decision?.bestMove;
    if (line) waiting.anchor = { fen: out.decision.fen, uci: line.uci };

    if (route === 'play' && id === positionKey() && !live.result) live.assisted = true;
    if (s.preferences.readAloud && view && id === positionKey()) speak(waiting.text);
  } catch {
    waiting.text = 'Analysis unavailable. Your move is saved. Try again.';
  }
  if (ref !== epoch) return;
  delete waiting.pending;
  save();
  if (view && (id === positionKey() || (route === 'play' && game === live && live.chat.includes(waiting))))
    render();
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
    chat: [],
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
const presets = [
  ['Bullet', ['1+0', '1+1', '2+1']],
  ['Blitz', ['3+0', '3+2', '5+0', '5+3', '5+5']],
  ['Rapid', ['10+0', '10+5', '15+10', '30+0', '30+20']],
  ['Classical', ['45+15', '60+0', '90+30']],
  ['Other', ['0', 'custom']],
];
function clockPicker(control) {
  const custom = !presets.some(([, times]) => times.includes(control));
  const [base, inc] = (control === '0' ? '10+5' : control).split('+').map(Number);
  const choice = (time) =>
    `<label><input type="radio" name="clock" value="${time}" ${time === (custom ? 'custom' : control) ? 'checked' : ''}><span>${time === '0' ? 'Untimed' : time === 'custom' ? 'Custom' : time}</span></label>`;
  return `<fieldset id="timeControl"><legend>Time control</legend>
    <small>Minutes per side + seconds added after each move</small>
    ${presets.map(([label, times]) => `<div class="clockRow"><b>${label}</b>${times.map(choice).join('')}</div>`).join('')}
    <fieldset id="customClock" ${custom ? '' : 'disabled hidden'}>
      <label>Minutes<input id="base" type="number" required min="1" max="180" value="${base}"></label>
      <label>Seconds per move<input id="inc" type="number" required min="0" max="180" value="${inc}"></label>
    </fieldset>
    <output id="clockDetail" aria-live="polite"></output></fieldset>`;
}
function selectedTime() {
  const chosen = $('#setup').elements.clock.value;
  return chosen === 'custom' ? Number($('#base').value) + '+' + Number($('#inc').value) : chosen;
}
function explainClock() {
  const custom = $('#setup').elements.clock.value === 'custom';
  $('#customClock').hidden = $('#customClock').disabled = !custom;
  const [base, inc] = selectedTime().split('+').map(Number);
  $('#clockDetail').textContent =
    custom && (!$('#base').validity.valid || !$('#inc').validity.valid)
      ? 'Use 1–180 minutes and 0–180 seconds.'
      : !base
        ? 'Play at your own pace.'
        : cap(pace(base * 60 + '+' + inc)) +
          ' · ' +
          base +
          ' min per side' +
          (inc ? ' + ' + inc + ' sec per move' : ' · no increment');
}
function setup(fen, control = live.control) {
  dialog(
    'New game',
    `<form id="setup" class="stack">
 <div class="setupPair"><label>Session${select(
   'type',
   [
     [fen ? 'position' : 'practice', fen ? 'From position' : 'Practice'],
     ['match', 'Match'],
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
 )}</label></div>
 <small id="sessionDetail"></small>
 <label>Opponent${select('strength', [['s600', 'Training · introductory'], ['s1000', 'Training · developing'], ...[1350, 1450, 1600, 1800, 2000, 2300, 2600, 3000].map((n) => ['s' + n, 'Stockfish · ~' + n]), ...(engine?.maia ? [1100, 1500, 1900].map((n) => ['m' + n, 'Maia · ' + n + ' playing style']) : [])], (live.kind === 'maia' ? 'm' : 's') + live.elo)}</label>
 <small>Stockfish deliberately varies its moves. Its strength setting is approximate and uses a different scale from Chess.com and Lichess. Maia imitates human play.</small>
 ${clockPicker(control)}
 ${live.moves.length && !live.result ? '<small>The current game will be saved as unfinished.</small>' : ''}
 <button class="primary">Start game</button></form>`,
  );
  const sessionDetail = () => {
    $('#sessionDetail').textContent =
      $('#type').value === 'match'
        ? 'Play without hints or takebacks. Review with your coach afterward.'
        : 'Ask for hints, retry moves and choose how often you get feedback.';
  };
  $('#type').onchange = sessionDetail;
  sessionDetail();
  $('#timeControl').oninput = explainClock;
  explainClock();
  $('#setup').onsubmit = (e) => {
    e.preventDefault();
    const q = $('#strength').value,
      type = $('#type').value;
    const next = newGame({
      type,
      side: $('#color').value,
      kind: q[0] === 'm' ? 'maia' : 'stockfish',
      elo: Number(q.slice(1)),
      control: selectedTime(),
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
  const level = levelFor(s.settings.coachMode),
    index = levels.indexOf(level),
    muted = s.settings.coachMode === 'ask_only',
    title = muted ? 'On request' : level.label;
  return `<div class="involvement">
    <div class="row"><label for="involvement">Coach involvement</label><b id="intensity">${title}</b></div>
    <input type="range" id="involvement" min="0" max="${levels.length - 1}" step="1" value="${index}" aria-valuetext="${title}" aria-describedby="frequency" ${muted ? 'disabled' : ''}>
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
  const tips = Object.entries(g.coaching || {}).filter(([, note]) => !note.shown && note.text);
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
  const foe = row(
      o,
      live.kind === 'maia'
        ? 'Maia ' + live.elo
        : 'Training opponent · ' + (live.elo >= 1320 ? 'Stockfish ~' : '') + (live.effectiveElo || live.elo),
    ),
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
  return `<div class="row compact"><h1>${cap(live.type)}${live.control === '0' ? '' : `<span class="clockLabel">${esc(live.control)}</span>`}</h1><div class="line">${act('setup', 'New game', 'primary', 'plus')}${act('gameMenu', 'Options', 'quiet', 'settings-2')}</div></div>
 <section class="workspace"><article class="boardCard">${flipped ? me : foe}${board('play-board', b, c, can ? playerMove : null)}${flipped ? foe : me}
 <div class="line controls">${!silent() ? act('undo', 'Undo / Try again', 'quiet', 'rotate-ccw', !playing || !h.length || s.settings.allowTakebacks === false || !b.history({ verbose: true }).some((x) => x.color === c) ? 'disabled' : '') : ''}${act('flip', 'Flip', 'quiet', 'flip-vertical-2')}${act('notation', 'Move', 'quiet', 'list-checks')}
 ${!silent() && playing ? act('pause', live.paused ? 'Resume' : 'Pause', 'quiet', live.paused ? 'play' : 'pause') : ''}</div>
 <div class="row status" aria-live="polite"><b>${esc(msg)}</b>${problem ? act('retryReply', 'Retry', 'primary') : live.result && h.length ? act('postgame', 'Review game', 'primary') : live.paused ? act('pause', 'Continue', 'primary') : act('mark', 'Bookmark', 'quiet', 'bookmark')}</div>
 </article><aside class="card coach">
 ${!playing ? savedTips(live) : silent() ? '' : involvement()}
 <div class="tabs">${silent() ? '' : act('playTab:coach', live.unread ? 'Coach · New' : 'Coach', playTab === 'coach' ? 'under' : '')}${act('playTab:moves', 'Moves · ' + h.length, playTab === 'moves' || silent() ? 'under' : '')}${!silent() ? act('playTab:settings', 'Settings', playTab === 'settings' ? 'under' : '') : ''}</div>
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
  live.revision++;
  thinking?.abort();
  thinking = null;
  gate = null;
  const b = liveBoard(),
    white = live.side === 'w',
    opp =
      (live.kind === 'maia' ? 'Maia ' : live.elo < 1320 ? 'Training ' : 'Stockfish ') +
      (live.effectiveElo || live.elo);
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
      timeClass: min ? pace(min * 60 + '+' + inc) : 'practice',
      rating: coachingProfile(true).player.currentRating || null,
      timeControl: min ? min * 60 + '+' + inc : '-',
      clockLabel: live.control,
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
      text: '',
      shown: false,
    };
  }
  if (c !== live.side && live.coaching?.[live.moves.length - 1]) {
    const ply = live.moves.length - 1;
    const note = live.coaching[ply];
    note.reply = m.san;
    if (note.pendingLesson)
      queueMicrotask(() => {
        if (live.coaching?.[ply] === note) publishLesson(ply);
      });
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
    if (Number.isFinite(r.effectiveElo)) live.effectiveElo = r.effectiveElo;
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
  if (!commitMove(m)) return;
  if (original)
    s.retryHistory.push({
      ...original,
      retryMoveSan: m.san,
      changedMove: m.lan !== original.originalMoveUci,
      at: now(),
    });
  const mode = live.type === 'match' ? 'assessment' : s.settings.coachMode || 'normal',
    ply = history.moves.length,
    note = live.coaching?.[ply],
    guided = !!s.settings.pauseOnError && !['assessment', 'ask_only'].includes(mode),
    id = live.id,
    rev = live.revision;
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
      ...teachingContext(),
      paused: guided,
      retryContext: original,
    });
    // An undo followed by the same move must not inherit an earlier request.
    if (id !== live.id || live.result || live.coaching?.[ply] !== note) return;
    const error = r.errorMove ?? (r.shouldIntervene && ['mistake', 'blunder'].includes(r.classification));
    if (r.prompt) note.text = r.prompt;
    if (!r.decision?.uncertain) note.classification = r.classification;
    if (live.moves.length > ply + 2 || mode !== (s.settings.coachMode || 'normal')) {
      note.shown = false;
      return;
    }
    if (r.shouldIntervene && r.prompt) {
      if (error) live.marks.push(ply);
      note.topic = r.lesson?.topic;
      if (!error && r.lesson) {
        note.pendingLesson = { plan: r.lesson, mode };
        publishLesson(ply);
      } else {
        const variation =
          error && r.lesson?.expected && !guided && note.reply !== r.lesson.expected
            ? (note.reply ? 'The game continued with ' + note.reply + '. ' : '') +
              'Stockfish’s line after ' +
              m.san +
              ' starts with ' +
              r.lesson.expected +
              '. '
            : '';
        gameTip(ply, error ? cap(r.classification) + ' · ' + variation + r.prompt : r.prompt, error);
      }
      if (error && guided && gate === rev && s.settings.pauseOnError) {
        playTab = 'coach';
        live.unread = false;
        pause();
      }
    }
  } catch {
    // Keep playing if analysis is offline. Never substitute a made-up warning.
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
  live.chat = live.chat.filter((m) => m.at <= i);
  live.chat.push({
    role: 'coach',
    at: i,
    text: 'Takeback: ' + h[i].san + ' was rewound. Try the position again.',
  });
  playTab = 'coach';
  live.unread = false;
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
  if (!a) return 'Awaiting review';
  if (a.version !== 3) return 'Recheck full game';
  return (a.complete ? 'Reviewed · ' : 'Analyzing · ') + a.analyzedMoves + '/' + a.total;
}
function gameRow(g) {
  return act(
    'open:' + s.games.indexOf(g),
    `<span class="disc ${g.color === 'black' ? 'black' : 'white'}"></span><span><strong>${esc(g.opponent)}</strong><small>${esc(cap(g.timeClass || 'game'))}${g.clockLabel && g.clockLabel !== '0' ? ' ' + esc(g.clockLabel) : ''} · ${esc(g.result)}${g.assisted ? ' · assisted' : ''}</small></span><small>${esc(status(g))}</small>${icon('chevron-right')}`,
    'listrow',
  );
}
function analyze() {
  const username = user?.chesscom_username || s.username,
    remaining = s.games.filter((g) => !complete(g) && g.pgn).length;
  return `<div class="row"><h1>Game review</h1>${act('import', 'Import PGN', 'primary', 'import')}</div>
 <section class="connect row"><div>${icon('scan-eye')}<b>${username ? 'Chess.com connected' : 'Chess.com games'}</b><small>${username ? esc(username) : 'Import completed games by username.'}</small></div>${act('connect', username ? 'Sync latest games' : 'Connect Chess.com', 'outline', 'refresh-cw')}</section>
 <div class="row"><h2>Games · ${s.games.length}</h2><div class="line">${s.games.length ? act('export', 'Export', 'text') : ''}${remaining ? act(job ? 'stop' : 'batch', job ? 'Pause queue' : 'Analyze all · ' + remaining, 'outline') : ''}</div></div>
 ${job ? `<p>${s.pending.length} queued · Review continues while you train.</p>` : ''}
 <div class="card gameList">${s.games.length ? s.games.map(gameRow).join('') : `<div class="empty"><h2>Start with a game</h2><p>Import one of your games or try a seven-move example. Sample games stay separate from your ratings.</p>${act('sample', 'Review sample', 'outline', 'play')}</div>`}</div>`;
}
function enqueue(games) {
  s.pending = [
    ...new Set([...(s.pending || []), ...games.filter((g) => g.pgn && !complete(g)).map((g) => g.id)]),
  ];
  save();
  stopJobs = false;
  runJobs();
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
async function runJobs() {
  if (job) return;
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
  save();
  render();
}
async function explore(m) {
  rv.branch.push(m.lan);
  const id = positionKey();
  const reply = { role: 'coach', text: 'Checking this line…', pending: true };
  const thread = conversation();
  thread.push({ role: 'user', text: m.san }, reply);
  save();
  render();
  try {
    const r = await api('compare', { fen: m.before, uci: m.lan, rating: prof.currentRating || 1500 });
    reply.text =
      (r.decision.uncertain
        ? 'Unclear. '
        : r.decision.practical.reasonable
          ? 'Sound candidate. '
          : 'Look at the reply. ') + r.explanation;
  } catch {
    reply.text = 'Analysis unavailable. Continue exploring the line.';
  }
  delete reply.pending;
  save();
  if (route === 'review' && id === positionKey()) render();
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
 </div></div></section>`;
}
function entry(create) {
  return `<main class="entry">
  <a href="/" class="entryBrand"><img src="/mark.svg" width="36" height="36" alt="">Chess Coach</a>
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
  if (merge) {
    const existing = (await api('account/state')).state || {};
    const games = existing.games || [];
    existing.savedAt = now();
    existing.games = [...games, ...old.filter((g) => !games.some((x) => x.id === g.id))];
    await api('account/state', { state: existing, userId: u.id }, 'PUT');
  }
  location.reload();
}

function lessons() {
  return (
    studyNav() +
    `<div class="row"><h1>Lessons</h1>${act('intro', 'Learn the rules', 'outline', 'book-open')}</div>
  ${[
    ['Board vision and tactics', ['basics', 'loose', 'pins', 'fork', 'tactics']],
    ['Thinking ahead', ['defense', 'calculation', 'strategy', 'time']],
    ['Opening and endgame', ['opening', 'conversion', 'endgame']],
  ]
    .map(
      ([label, keys]) =>
        `<section class="stack"><h2>${label}</h2><div class="card catalog">${keys
          .map((k) =>
            act(
              'lesson:' + k,
              '<span><b>' +
                topics[k][0] +
                '</b><small>' +
                instruction[k][1] +
                '</small></span>' +
                icon('chevron-right'),
              'listrow',
            ),
          )
          .join('')}</div></section>`,
    )
    .join('')}
  <details><summary>Training levels</summary>${tiers.map(([n, t, d, k]) => `<div class="row"><div><b>${t}</b><p>${d}</p></div>${act('lesson:' + k, 'Study', 'outline')}</div>`).join('')}</details>`
  );
}
const endThemes = ['pawnEndgame', 'rookEndgame', 'endgame', 'promotion'];
function themePicker(keys) {
  return `<div class="themeGrid">${keys
    .map((key) => {
      const count = bank.filter((row) => row[4] === key).length;
      return count
        ? act(
            'theme:' + key,
            '<span>' + themeLabels[key] + '</span><small>' + count + '</small>' + icon('chevron-right'),
            'theme',
          )
        : '';
    })
    .join('')}</div>`;
}
function tactics() {
  const count = personal(s).length;
  return `${studyNav()}<div class="row"><h1>Puzzles</h1>${minutes()}</div>${resumes('puzzles')}
    <div class="cards">${tile('mixPuzzle', 'puzzle', 'Mixed puzzles', 'All themes at your level.')}
    ${tile(count ? 'begin:all' : 'go:analyze', 'scan-eye', 'From my games', count ? count + ' positions to replay' : 'Import a game to get started.')}
    ${tile('due', 'refresh-cw', 'Reviews due', due() ? due() + ' ready to practice' : 'No positions due yet.')}</div>
    <section class="stack"><h2>Choose a theme</h2>${themePicker(Object.keys(themeLabels).filter((k) => !endThemes.includes(k)))}</section>
    <section class="stack"><div class="row"><h2>Endgame puzzles</h2>${link('endgames', 'Learn endgames', 'text', 'flag')}</div>${themePicker(endThemes)}</section>
    <p class="fine">${fmt(bank.length)} positions from the <a href="https://database.lichess.org/#puzzles">Lichess open puzzle database</a>. Puzzle difficulty is separate from your game rating.</p>`;
}
function diagram(c) {
  return positionDiagram(new Chess(prepare(c).diagram), c.color);
}
function positionDiagram(b, color) {
  const names = { r: 'rook', b: 'bishop', n: 'knight', k: 'king', q: 'queen', p: 'pawn' };
  const squares = b.board().flat();
  if (color === 'black') squares.reverse();
  return (
    '<div aria-hidden="true" class="cg-wrap miniature">' +
    squares
      .map((p) => (p ? '<piece class="' + names[p.type] + ' ' + side(p.color) + '"></piece>' : '<i></i>'))
      .join('') +
    '</div>'
  );
}
function courseList(topic) {
  const list = courses.filter(
    (c) => c.topic === topic && (topic !== 'opening' || !s.openSide || c.color === s.openSide),
  );
  return `<div class="columns">${list
    .map((c) => {
      const status = s.studies[c.id];
      const pending = savedSet('course-' + c.id);
      const label =
        pending && !pending.result
          ? 'In progress'
          : status?.recall
            ? 'Recalled'
            : status?.learn
              ? 'Practiced'
              : cap(c.color) + ' · ' + c.notes.length + (c.notes.length === 1 ? ' move' : ' moves');
      return `<article class="card course">${diagram(c)}<div><small>${label}</small><h3>${c.name}</h3>
    <p>${
      topic === 'opening'
        ? c.moves
            .split(' ')
            .map((m, i) => (i % 2 ? m : 1 + i / 2 + '. ' + m))
            .join(' ')
        : c.notes[0]
    }</p>
    <div class="line">${pending && !pending.result ? act('resume:course-' + c.id, 'Resume', 'primary') : act('course:' + c.id + ':learn', 'Learn', 'primary')}
    ${act('course:' + c.id + ':recall', pending?.recall && !pending.result ? 'Restart test' : 'Test yourself', 'outline')}</div></div></article>`;
    })
    .join('')}</div>`;
}
function endgames() {
  return `${studyNav()}<h1>Endgames</h1><section class="stack"><h2>Learn a technique</h2>
    <p>Follow the coach on the board or try the position without prompts.</p>${courseList('endgame')}</section>
    <section class="stack"><div class="row"><h2>Practice puzzles</h2>${minutes()}</div>${themePicker(endThemes)}</section>
    ${act('positionTest', 'Practice from FEN', 'outline', 'swords')}`;
}

function openings() {
  const list = repertoire(s).filter((x) => !s.openSide || x.color === s.openSide),
    d = list.filter((x) => masteryStatus(s.openingMastery[x.id]) === 'due').length;
  return (
    studyNav() +
    `<div class="row"><h1>Openings</h1><label>Play as ${select(
      'openSide',
      [
        ['', 'Both sides'],
        ['white', 'White'],
        ['black', 'Black'],
      ],
      s.openSide,
    )}</label></div>
 <section class="stack"><div class="row"><h2>Learn a line</h2>${list.length ? act('myLines', 'My repertoire · ' + list.length, 'text', 'book-open') : ''}</div><p>Learn the ideas behind each move, then test yourself from memory. Each lesson shows one possible line.</p>
 ${courseList('opening')}</section>
 <section class="stack" id="myLines" tabindex="-1"><h2>Opening Lab</h2>${resumes('repertoire')}
 <div class="connect row"><div><h3>Due for review</h3><p>${list.length} positions · ${list.filter((x) => x.corrected).length} corrections</p></div><div class="line">${d ? act('begin:opening-due', 'Review ' + d + ' due', 'primary') : ''}${list.length ? act('begin:opening', 'Practice', 'outline') : link('analyze', 'Import games', 'primary')}</div></div>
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
     : '<p>Import a game to practice your own opening moves here.</p>'
 }</section>`
  );
}
// An independent activity must never replace a learner's unfinished plan.
function setKey(q) {
  return (
    q.track +
    ':' +
    (q.filter === 'decision'
      ? 'decision'
      : q.course
        ? 'course-' + q.course
        : q.filter === 'mix'
          ? 'mix'
          : q.opening
            ? 'repertoire'
            : q.filter === 'intro'
              ? 'intro'
              : 'puzzles')
  );
}
function pending(q) {
  return q && !q.done && q.items[q.i];
}
function savedSet(key) {
  const id = s.track + ':' + key;
  const found = session && setKey(session) === id ? session : s.savedSets[id];
  return pending(found) ? found : null;
}
function setName(q) {
  return q.course
    ? q.items[0].name
    : q.filter === 'intro'
      ? 'Learn the rules'
      : q.opening
        ? 'My repertoire'
        : q.theme
          ? themeLabels[q.theme]
          : { decision: 'Game decision', due: 'Review', all: 'Game puzzles', random: 'Mixed puzzles' }[
              q.filter
            ] || topics[q.topic][0];
}
function resumes(only) {
  const keys = only
    ? [only]
    : ['decision', 'puzzles', 'repertoire', 'intro', ...courses.map((c) => 'course-' + c.id)];
  const active = keys
    .map(savedSet)
    .filter((q) => q && !(q.course && q.result))
    .sort((a, b) => b.started - a.started);
  if (!active.length) return '';
  const row = (q) =>
    act(
      'resume:' + setKey(q).split(':')[1],
      '<b>Resume ' +
        esc(setName(q)) +
        '</b><small>' +
        (q.course ? (q.recall ? 'Self-test' : 'Lesson') : 'Position ' + (q.i + 1) + ' of ' + q.items.length) +
        '</small>' +
        icon('chevron-right'),
      'listrow',
    );
  return (
    '<section class="card saved">' +
    row(active[0]) +
    (active.length > 1
      ? '<details><summary>Other saved activities (' +
        (active.length - 1) +
        ')</summary>' +
        active.slice(1).map(row).join('') +
        '</details>'
      : '') +
    '</section>'
  );
}
function activate(q, open) {
  if (pending(session) && setKey(session) !== setKey(q)) {
    if (session.loading) {
      session.attemptId = uid();
      session.loading = false;
      say('Analysis paused. Play the move again to check it.');
    }
    s.savedSets[setKey(session)] = session;
  }
  session = q;
  delete s.savedSets[setKey(q)];
  if (!q.attemptId) resetItem(false);
  save();
  if (open) go(q.opening ? 'opening-practice' : 'puzzles');
}
function planItems(topic, n) {
  if (topic !== 'opening') return queue(s, bank, topic, 'mix', n);
  const lines = courses.filter((c) => c.topic === 'opening' && (!s.openSide || c.color === s.openSide));
  return lines
    .sort((a, b) => Number(!!s.studies[a.id]?.learn) - Number(!!s.studies[b.id]?.learn))
    .slice(0, n)
    .map((c) => ({ ...prepare(c), course: true, courseId: c.id, id: 'course:' + c.id }));
}
function begin(filter = 'mix', topic = prof.focus, open = true, override = null, meta = {}) {
  const opening = filter.startsWith('opening'),
    n = s.minutes === 5 ? 3 : s.minutes === 15 ? 6 : 12;
  const items = override || (filter === 'mix' ? planItems(topic, n) : queue(s, bank, topic, filter, n));
  activate(
    { id: uid(), track: s.track, filter, topic, items, opening, i: 0, scores: [], started: now(), ...meta },
    open,
  );
}
function startCourse(id, mode) {
  const course = courses.find((x) => x.id === id);
  const p = { ...prepare(course), id: 'course:' + id, course: true };
  begin(course.topic === 'opening' ? 'opening-course' : 'course', course.topic, true, [p], {
    course: id,
    recall: mode === 'recall',
  });
}
function thematic(theme) {
  const topic = endThemes.includes(theme)
    ? 'endgame'
    : {
        fork: 'fork',
        pin: 'pins',
        hangingPiece: 'loose',
        defensiveMove: 'defense',
        trappedPiece: 'defense',
        quietMove: 'strategy',
        sacrifice: 'calculation',
        deflection: 'calculation',
        attraction: 'calculation',
        advantage: 'conversion',
        crushing: 'conversion',
      }[theme] || 'tactics';
  const rows = theme ? bank.filter((x) => x[4] === theme) : bank;
  const items = queue(s, rows, topic, 'thematic', s.minutes === 5 ? 3 : s.minutes === 15 ? 6 : 12);
  begin(theme ? 'theme' : 'random', topic, true, items, { theme });
}

function resetItem(retry) {
  Object.assign(session, {
    path: [],
    step: 0,
    startedAt: now(),
    result: '',
    feedback: '',
    loading: false,
    hints: 0,
    hintStep: 0,
    chat: retry ? session.chat : null,
    decision: null,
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
const inExercise = () => ['puzzles', 'opening-practice'].includes(route);
function drillPrompt() {
  const p = item();
  if (session.filter === 'decision' && !session.step)
    return 'Against ' + p.source + ', you played ' + p.playedSan + '. What would you try now?';
  if (!p.course)
    return (
      p.prompt ||
      (p.opening
        ? 'Which move belongs to your repertoire?'
        : 'Find your move. What is your opponent’s strongest reply?')
    );
  const move = session.step,
    name = p.san[move];
  return session.recall ? 'Play the next move from memory.' : p.notes[move / 2] + ' Play ' + name + '.';
}
function drillThread() {
  const q = session;
  if (!q.chat) {
    // Preserve the current position's conversation and feedback from older saves.
    q.chat = [
      { role: 'coach', text: item().name ? item().name + ' · ' + drillPrompt() : drillPrompt() },
      ...(s.threads[q.attemptId + ':' + q.step] || []),
    ];
    if (q.feedback) {
      q.chat.push({ role: 'coach', text: q.feedback });
      // Older saves stored the last attempted move only in the explanation.
      const token = q.feedback.split(' ')[0];
      const m = drillBoard()
        .moves({ verbose: true })
        .find((m) => m.san === token);
      if (q.result === 'miss' && m) q.decision = { fenBefore: m.before, moveUci: m.lan, moveSan: m.san };
    }
  }
  return q.chat;
}
function say(text, role = 'coach') {
  const chat = drillThread();
  chat.push({ role, text });
  if (chat.length > 50) chat.splice(1, chat.length - 50);
}
function giveHint() {
  const q = session,
    p = item();
  if (q.result || q.loading) return;
  q.hints++;
  q.hintStep = Math.min(3, (q.hintStep || 0) + 1);
  const u = p.line[q.step];
  const text =
    q.hintStep === 1
      ? p.notes?.[q.step / 2] || p.prompt || topics[p.topic][1]
      : q.hintStep === 2
        ? 'Look at the piece on ' + u.slice(0, 2) + '.'
        : 'Try ' + drillBoard().move(u).san + '. Follow the arrow on the board.';
  say('Hint ' + q.hintStep, 'user');
  say(text);
}
function exercise() {
  const q = session,
    p = item(),
    op = q.opening;
  const dest = op
    ? 'openings'
    : q.course || endThemes.includes(q.theme)
      ? 'endgames'
      : q.filter === 'mix'
        ? 'train'
        : q.filter === 'intro'
          ? 'lessons'
          : 'tactics';
  const back = link(dest, categories.find((x) => x[0] === dest)[1], 'quiet', 'chevron-left');
  const title = q.course
    ? q.items[0].name
    : op
      ? 'Opening Practice'
      : q.filter === 'intro'
        ? 'Learn the rules'
        : q.theme
          ? themeLabels[q.theme]
          : q.filter === 'random'
            ? 'Mixed puzzles'
            : 'Puzzles';
  const top = `<div class="row compact drillTop"><h1>${esc(title)}</h1>${back}</div>`;
  if (!p || q.done) {
    const clean = q.scores.filter((x) => x.clean).length;
    const passed = q.scores.filter((x) => x.correct).length;
    const action =
      q.filter === 'decision'
        ? link('home', 'Back to Today', 'primary')
        : q.course
          ? act(
              'course:' + q.course + ':' + (passed ? 'recall' : 'learn'),
              passed ? 'Test yourself' : 'Learn this line',
              'primary',
            )
          : q.theme
            ? act('theme:' + q.theme, 'More ' + themeLabels[q.theme].toLowerCase(), 'primary')
            : op
              ? link('openings', 'Choose an opening', 'primary')
              : q.filter === 'intro'
                ? link('lessons', 'Browse lessons', 'primary')
                : q.topic === 'opening' && q.filter === 'mix'
                  ? link('openings', 'Choose an opening', 'primary')
                  : link('tactics', 'Choose puzzles', 'primary');
    return (
      top +
      `<div class="card empty"><h2>${q.done ? 'Session complete' : 'No positions in this set'}</h2>
      <p>${
        !q.done
          ? 'Try another theme or import a game for personal practice.'
          : q.course
            ? passed
              ? q.recall && clean
                ? 'You recalled the whole line without help.'
                : 'You completed the line. Try it from memory next.'
              : 'You skipped this line. You can try it again anytime.'
            : q.topic === 'opening' && q.filter === 'mix'
              ? passed + ' of ' + q.items.length + ' lines practiced. Test yourself in Openings.'
              : clean +
                ' of ' +
                q.items.length +
                ' correct on the first try without help · ' +
                q.scores.filter((x) => x.skipped).length +
                ' skipped.'
      }</p>
      <div class="line">${action}${link('train', 'My plan', 'outline')}${link(q.done ? 'progress' : 'analyze', q.done ? 'See progress' : 'Import games', 'outline')}</div></div>`
    );
  }
  const b = drillBoard(),
    root = new Chess(p.fen),
    done = !!q.result;
  const mem = op ? s.openingMastery : s.puzzleMastery;
  const count = op
    ? repertoire(s).filter(
        (x) => (!s.openSide || x.color === s.openSide) && masteryStatus(mem[x.id]) === 'due',
      ).length
    : Object.values(mem).filter((x) => masteryStatus(x) === 'due').length;
  const label = q.course
    ? q.recall
      ? 'Self-test'
      : 'Guided lesson'
    : p.intro || p.course
      ? p.name
      : op
        ? 'My repertoire'
        : p.gameId
          ? 'From my games'
          : q.theme
            ? themeLabels[q.theme]
            : topics[p.topic][0];
  const number = q.course
    ? 'Move ' + Math.min(p.notes.length, 1 + Math.floor(q.step / 2)) + ' of ' + p.notes.length
    : q.i + 1 + ' / ' + q.items.length;
  const showArrow = !done && (q.hintStep >= 3 || (p.course && !q.recall));
  return (
    top +
    `<div class="workspace drill"><article class="boardCard"><div class="row player"><b>${
      q.loading
        ? 'Checking your move…'
        : done
          ? q.result === 'miss'
            ? 'Try again'
            : q.result === 'outside'
              ? 'Outside your line'
              : 'Position complete'
          : cap(side(b.turn())) + ' to move'
    }</b><span>${number}</span></div>
    ${board(op ? 'opening-board' : 'puzzle-board', b, root.turn(), !done && !q.loading ? tryMove : null, showArrow ? [p.line[q.step]] : [], q.path.at(-1) || p.last)}
    <div class="line controls">${
      !done
        ? act('hint', 'Hint', 'quiet', 'lightbulb', q.loading ? 'disabled' : '') +
          act('notation', 'Move', 'quiet', 'list-checks')
        : act('retryDrill', 'Retry', q.result === 'miss' ? 'primary' : 'outline', 'rotate-ccw') +
          act('solution', 'Show line', 'quiet')
    }
    ${act('next', q.i === q.items.length - 1 ? (done ? 'Finish' : 'Skip') : done ? (p.course ? 'Next line' : p.intro ? 'Next lesson' : 'Next puzzle') : 'Skip', done && q.result !== 'miss' ? 'primary' : 'quiet', 'arrow-right', q.loading ? 'disabled' : '')}</div></article>
    <aside class="card sidepanel drillChat">
      <div class="row drillMeta"><div class="overline">${esc(label)}</div>${p.course || p.intro ? '' : `<span class="masteryChip">${mem[p.id]?.mastery || 0}% mastery</span>`}</div>
      ${coach()}
      ${done ? `<div class="line">${p.gameId ? act('source', 'View game', 'quiet', 'scan-eye') : p.theme ? `<a href="https://lichess.org/training/${esc(p.id.slice(3))}" target="_blank" rel="noopener">Lichess · ${esc(themeLabels[p.theme] || p.theme)} · ${p.difficulty}</a>` : ''}${act('playout', 'From position', 'quiet')}${q.course && !q.recall ? act('course:' + q.course + ':recall', 'Test yourself', 'outline') : ''}</div>` : ''}
      ${p.course || p.intro ? '' : `<div class="line filters">${act('begin:' + (op ? 'opening-due' : 'due'), 'Due (' + count + ')', 'quiet')}${link(op ? 'openings' : 'tactics', op ? 'Choose opening' : 'Choose puzzles', 'quiet')}${act('collections', 'More sets', 'quiet')}</div>`}
    </aside></div>`
  );
}

function record(correct, feedback, result) {
  const q = session,
    p = item(),
    mem = q.opening ? s.openingMastery : s.puzzleMastery;
  q.loading = false;
  say((correct ? (result === 'alternative' ? 'Sound alternative. ' : 'Well played. ') : '') + feedback);
  q.result = result;
  const clean = correct && !q.hints && !q.retry && (!p.course || !!q.recall),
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
  if (p.course) {
    if (!q.retry) {
      q.scores.push(event);
      s.attempts.push(event);
      s.attempts = s.attempts.slice(-2000);
    }
    const status = (s.studies[q.course || p.courseId] ??= {});
    if (correct) status.learn = true;
    if (clean) status.recall = true;
    save();
    render();
    return;
  }
  if (p.intro) {
    if (!q.retry) q.scores.push(event);
    save();
    render();
    return;
  }
  if (!q.retry) {
    q.scores.push(event);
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
  say(m.san, 'user');
  q.decision = { fenBefore: m.before, moveUci: m.lan, moveSan: m.san };
  if (m.lan !== expected) {
    if (p.intro || p.course) {
      say(
        p.course
          ? 'That’s legal, but it’s outside this example. ' +
              (q.recall ? 'Try another move or ask for a hint.' : drillPrompt())
          : 'That is legal. For this exercise, ' + p.prompt,
      );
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
        say('The searches disagree. No score recorded. Compare another candidate.');
        save();
        render();
        return;
      }
      if (d.practical.reasonable) {
        q.path.push(m.lan);
        if (q.opening) {
          q.result = 'outside';
          say('A playable choice. Your saved line is ' + p.expectedSan + '. Recall score unchanged.');
          q.loading = false;
          save();
          render();
          return;
        }
        record(true, r.explanation, 'alternative');
      } else record(false, moveFeedback(m, d, r.explanation) + ' Try again.', 'miss');
    } catch {
      if (session === q && id === q.attemptId) {
        q.loading = false;
        say('I couldn’t verify that move. No score recorded. Try again or choose another move.');
        save();
        render();
      }
    }
    return;
  }
  q.path.push(m.lan);
  q.step++;
  if (p.line[q.step] && p.line[q.step + 1]) {
    q.path.push(p.line[q.step++]);
    q.hintStep = 0;
    const reply = drillBoard().history().at(-1);
    say(
      'Good. ' +
        cap(side(other(m.color))) +
        ' played ' +
        reply +
        '. ' +
        (p.course ? drillPrompt() : 'What’s your next move?'),
    );
    save();
    render();
    return;
  }
  record(
    true,
    (p.course && p.notes.at(-1)) ||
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
function learningProgress() {
  return `<section class="stack"><h2>Independent study</h2><div class="columns">${['opening', 'endgame']
    .map((topic) => {
      const all = courses.filter((c) => c.topic === topic);
      const learned = all.filter((c) => s.studies[c.id]?.learn).length;
      const passed = all.filter((c) => s.studies[c.id]?.recall).length;
      return act(
        'go:' + topic + 's',
        '<strong>' +
          cap(topic) +
          's</strong><progress aria-label="Lessons practiced" value="' +
          learned +
          '" max="' +
          all.length +
          '"></progress><span>' +
          learned +
          ' of ' +
          all.length +
          ' practiced · ' +
          passed +
          ' recalled without help</span>',
        'tile',
      );
    })
    .join('')}</div>
  <p class="fine">Lessons count across both time controls. Pass a self-test without hints or mistakes to mark a line as recalled.</p></section>`;
}
function progress() {
  const r = rating(s),
    tests = s.attempts.filter((x) => x.fresh && x.track === s.track),
    recent = tests.slice(-20);
  return `<div class="row"><h1>Progress</h1>${trackPicker()}</div>
 <section class="stats">${stat('Current ' + s.track, r ? fmt(r) : 'Set level', 'Goal ' + fmt(s.goal), 'go:profile')}${stat('Games studied', prof.games.length, 'Unassisted · last 50', 'go:analyze')}${stat('New puzzles', recent.length ? recent.filter((x) => x.clean).length + ' / ' + recent.length : '—', 'First try · last 20', 'go:tactics')}</section>
 <div class="connect row"><div><div class="overline">${prof.repeated?.cause === prof.focus ? 'Your observations' : prof.focusRow?.confirmed ? 'Recurring pattern' : s.focus[s.track] ? 'Chosen focus' : 'Starting focus'}</div><h2>${focusName()}</h2><p>${topics[prof.focus][1]}</p></div>${link('train', 'My plan', 'primary', 'list-checks')}</div>
 ${replayCard()}
 ${learningProgress()}
 <h2>Decisions by skill</h2>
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

function changeFocus(value) {
  s.focus[s.track] = value;
  delete s.savedSets[s.track + ':mix'];
  if (session?.track === s.track && session.filter === 'mix') session = null;
}
async function click(code) {
  const [a, k, v] = code.split(':');
  if (modal.open) modal.close();
  switch (a) {
    case 'appearance': {
      const root = document.documentElement;
      root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      const dark = root.dataset.theme === 'dark';
      $('meta[name="theme-color"]').content = dark ? '#10131c' : '#ffffff';
      try {
        localStorage.setItem('coach:appearance', root.dataset.theme);
      } catch {}
      for (const button of document.querySelectorAll('.appearance')) {
        const label = dark ? 'Light mode' : 'Dark mode';
        button.setAttribute('aria-label', label);
        button.innerHTML = icon(dark ? 'sun' : 'moon') + (button.closest('.rail') ? label : '');
      }
      return;
    }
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
    case 'replayDecision': {
      const card = personal({ ...s, games: [s.games[+k]] }).find((p) => p.ply === +v);
      if (!card) return toast('This position is no longer available.');
      const pending = savedSet('decision');
      if (pending && pending.items[0].id === card.id && !pending.result) return activate(pending, true);
      return begin('decision', card.topic, true, [card]);
    }
    case 'today':
      if (savedSet('mix')) return activate(savedSet('mix'), true);
      return begin();
    case 'resume':
      if (savedSet(k)) return activate(savedSet(k), true);
      return go('train');
    case 'editFocus':
      return dialog(
        'Choose your focus',
        '<p>Changing focus starts a new plan session for ' +
          s.track +
          '.</p>' +
          [['', 'Automatic'], ...Object.entries(topics).map(([id, [t]]) => [id, t])]
            .map(([id, label]) =>
              act('setFocus:' + id, label, 'wide', (s.focus[s.track] || '') === id ? 'check' : ''),
            )
            .join(''),
      );
    case 'setFocus':
      if ((s.focus[s.track] || '') !== k) changeFocus(k);
      break;
    case 'course':
      return startCourse(k, v);
    case 'theme':
      return thematic(k);
    case 'mixPuzzle':
      return thematic();
    case 'myLines':
      $('#myLines').focus();
      $('#myLines').scrollIntoView({ block: 'start' });
      return;
    case 'collections':
      return dialog(
        'Choose a set',
        [
          ['new', 'New'],
          ['mastered', 'Mastered'],
          ['all', 'All'],
        ]
          .map(([id, label]) =>
            act(
              'begin:' + (session.opening ? 'opening' + (id === 'all' ? '' : '-' + id) : id),
              label +
                (session.opening ? ' repertoire moves' : id === 'mastered' ? ' puzzles' : ' game puzzles'),
              'wide',
            ),
          )
          .join(''),
      );
    case 'begin':
      return begin(k, k.startsWith('opening') ? 'opening' : prof.focus);
    case 'study':
      return k === 'opening' ? go('openings') : begin('study', k);
    case 'intro':
      return begin('intro', 'basics', true, foundations);
    case 'assessment':
      setup(undefined, s.track === 'rapid' ? '15+10' : '3+2');
      $('#type').value = 'match';
      $('#type').onchange();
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
        return toast('You’re caught up. Missed puzzles return in 10 minutes.');
      }
      const list = personal(s).filter((x) => masteryStatus(s.puzzleMastery[x.id]) === 'due');
      for (const row of bank)
        if (masteryStatus(s.puzzleMastery['lc:' + row[0]]) === 'due')
          list.push(drill(row, s.attempts.find((t) => t.id === 'lc:' + row[0])?.topic || prof.focus));
      if (list.length) return begin('due', prof.focus, true, list.slice(0, 12));
      return begin(
        'opening-due',
        'opening',
        true,
        repertoire(s)
          .filter((x) => masteryStatus(s.openingMastery[x.id]) === 'due')
          .slice(0, 12),
      );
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
      say('Let’s try again. ' + drillPrompt());
      break;
    case 'hint':
      giveHint();
      break;
    case 'source':
      return openReview(
        s.games.find((g) => g.id === item().gameId),
        item().ply - 1,
      );
    case 'solution': {
      const b = new Chess(item().fen),
        line = (item().bestLineUci || item().line).map((u) => b.move(u).san).join(' ');
      say('Show line', 'user');
      say(
        'From the starting position: ' +
          line +
          '. ' +
          (item().notes?.at(-1) || item().why || topics[item().topic][1]),
      );
      break;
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
      if (k === 'coach') live.unread = false;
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
        live.unread = false;
        render();
      }
      $('#coachInput')?.focus();
      return;
    case 'mic':
      return listen();
    case 'speak':
      return speak(conversation().findLast((m) => m.role === 'coach')?.text || $('.msg.coach')?.textContent);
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
      const key = reviewKey();
      const thread = (s.threads[key] ??= []);
      const text = tip.move + ' · ' + tipText(tip, atPly());
      if (thread.at(-1)?.text !== text) thread.push({ role: 'coach', text });
      save();
      if (route === 'review') render();
      return;
    }
    case 'ply':
      return jump(+k);
    case 'back':
      if (rv.branch.length) {
        rv.branch.pop();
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
      break;
    case 'line': {
      rv.branch = atPly().bestLineUci.slice(0, 4);
      const thread = conversation();
      const text = 'Stockfish line. Use the left arrow to go back one move.';
      if (thread.at(-1)?.text !== text) thread.push({ role: 'coach', text });
      break;
    }
    case 'connect':
      return connect();
    case 'disconnect':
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
      const pgn = a === 'export' ? s.games.map((g) => g.pgn).join('\n\n') : liveBoard().pgn();
      if (phone) return phone.postMessage(JSON.stringify({ version: 1, type: 'pgn', text: pgn }));
      const url = URL.createObjectURL(
        new Blob([pgn], {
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
    if (s.settings.coachMode === level.mode) return;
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
  if (id === 'takebackToggle') s.settings.allowTakebacks = checked;
  else if (id === 'pauseOnError') s.settings.pauseOnError = checked;
  else if (id === 'onlyAsked') {
    if (checked) {
      s.settings.previousMode = levelFor(s.settings.coachMode).mode;
    }
    s.settings.coachMode = checked ? 'ask_only' : levelFor(s.settings.previousMode).mode;
  } else if (id === 'openSide') s.openSide = value;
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
  if (s) sync();
});
// The iPhone renderer is a second view of this session. No new rules, timers,
// coaching policy, credentials or copies of account state cross the boundary.
const phone = window.webkit?.messageHandlers?.chessCoach;
if (phone && window.self === window.top) {
  const tabs = [...nav.map(([id]) => id), 'profile'];
  const actions = new Set([
    'setup',
    'flip',
    'notation',
    'retryReply',
    'postgame',
    'appearance',
    'mark',
    'resign',
  ]);
  const stateKey = () => live.id + ':' + live.revision;
  const emit = (payload) => phone.postMessage(JSON.stringify({ version: 1, ...payload }));
  const canUndo = () =>
    !silent() &&
    !live.result &&
    s.settings.allowTakebacks !== false &&
    view.b.history({ verbose: true }).some((m) => m.color === live.side);
  const snapshot = () => {
    if (!s || !route) return;
    const state = {
      route,
      tab: current(),
      modal: modal.open,
      dark: document.documentElement.dataset.theme === 'dark',
    };
    if (route === 'play' && view?.id === 'play-board') {
      const b = view.b;
      const legal = view.onMove ? b.moves({ verbose: true }).map((m) => m.lan) : [];
      state.game = {
        key: stateKey(),
        id: live.id,
        type: live.type,
        side: live.side,
        orientation: view.orientation,
        turn: b.turn(),
        control: live.control,
        anchor: live.anchor,
        white: live.time.w,
        black: live.time.b,
        opponent:
          live.kind === 'maia'
            ? 'Maia ' + live.elo
            : (live.elo < 1320 ? 'Training ' : 'Stockfish ~') + (live.effectiveElo || live.elo),
        pieces: Object.fromEntries(
          b
            .board()
            .flat()
            .filter(Boolean)
            .map((x) => [x.square, x.color + x.type]),
        ),
        last: live.moves.at(-1),
        legal,
        moves: b.history(),
        paused: live.paused,
        silent: silent(),
        status: $('.boardCard .status b')?.textContent || '',
        result: live.result,
        problem: !!problem,
        checked: b.inCheck() ? b.findPiece({ color: b.turn(), type: 'k' })[0] : null,
        canUndo: canUndo(),
        mode: s.settings.coachMode || 'normal',
        levels,
        pauseOnError: !!s.settings.pauseOnError,
        takebacks: s.settings.allowTakebacks !== false,
        messages: silent()
          ? []
          : live.chat.map(({ role, text, move, error, pending, at }) => ({
              role,
              text,
              move,
              error: !!error,
              pending: !!pending,
              retry: !!error && at === live.moves.length && live.paused && canUndo(),
            })),
      };
    }
    emit({ type: 'state', state });
  };
  // Observe completed renders only, never the 200 ms web clock text changes.
  const changes = new MutationObserver(snapshot);
  changes.observe(app, { childList: true });
  changes.observe(modal, { attributes: true, attributeFilter: ['open'] });
  changes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  new MutationObserver(() => emit({ type: 'notice', text: $('#toast').textContent })).observe($('#toast'), {
    childList: true,
  });
  window.chessCoachV1 = async ({ action, value, key }) => {
    if (action === 'refresh') {
      tick();
      snapshot();
      return;
    }
    if (!s || !route || modal.open) return;
    if (action === 'tab' && tabs.includes(value)) {
      go(value);
      return;
    }
    if (route !== 'play' || view?.id !== 'play-board' || key !== stateKey()) {
      snapshot();
      return;
    }
    if (action === 'move' && view.onMove && view.b.moves({ verbose: true }).some((m) => m.lan === value)) {
      attempt(value);
    } else if (action === 'ask' && !silent() && typeof value === 'string' && value.trim()) {
      await ask(value.trim().slice(0, 500));
    } else if (
      action === 'mode' &&
      !silent() &&
      (value === 'ask_only' || levels.some((l) => l.mode === value))
    ) {
      s.settings.coachMode = value;
      updatePlay();
    } else if (
      ['pauseOnError', 'allowTakebacks'].includes(action) &&
      !silent() &&
      typeof value === 'boolean'
    ) {
      s.settings[action] = value;
      updatePlay();
    } else if (action === 'share') {
      emit({ type: 'pgn', text: liveBoard().pgn() });
    } else if (
      (action === 'undo' && canUndo()) ||
      (action === 'pause' && !silent() && !live.result) ||
      actions.has(action)
    ) {
      await click(action);
    }
    snapshot();
  };
  document.documentElement.classList.add('iphone');
}

boot().catch((e) => {
  app.innerHTML =
    '<main><p>' + esc(e.message) + '</p><button onclick=\"location.reload()\">Retry</button></main>';
});
