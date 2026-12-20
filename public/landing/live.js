import { moves, notes, quizNotes, headers } from './simulation.js';
import { Chess } from '../vendor/chess.js';
const svg = (n) => `<svg aria-hidden="true"><use href="/landing/icons.svg#${n}"/></svg>`;
const external = (route, text, style = 'cta') => `<a class="${style}" href="#/${route}">${text}</a>`;
const signup = (text = 'Create account') => external('signup', text);
const jump = (id, text, style = '') => `<button class="${style}" data-jump="${id}">${text}</button>`;
const brand = `<button data-jump="top" class="brand"><span>${svg('chess-knight')}</span>Chess Coach</button>`;
function nav(links, cta = 'Get started') {
  return `<div id="top" class="bar wrap">${brand}<nav>${links.map(([id, t]) => jump(id, t)).join('')}</nav><div>${external('login', 'Sign in', 'signin')}${signup(cta)}</div></div>`;
}
function footer() {
  return `<footer><div class="wrap">${brand}<nav>${external('plans','Plans','')}${external('terms','Terms & privacy','')}${external('play', 'Play as guest', '')}${external('login', 'Sign in', '')}${external('signup', 'Create account', '')}</nav></div></footer>`;
}
export const landing = () => `
<div class="field">
 ${nav(
   [
     ['lesson', 'Try the lesson'],
     ['method', 'Full game'],
     ['control', 'Set the pace'],
   ],
   'Sign up free',
 )}
 <section class="cover wrap">
  <div class="pitch">
   <h1>Find out why<br><em>you’re stuck.</em></h1>
   <p>See a decision from your own games. Learn what you missed and try it again under the clock.</p>
   <form id="diagnose"><input aria-label="Chess.com username" placeholder="Chess.com username" autocomplete="off" autocapitalize="none" spellcheck="false" required minlength="2" maxlength="50"><button class="cta" type="submit">Analyze for free</button></form>
   <small>No account required. Uses your public games.</small>
   <div class="invite">${external('signup','Start training free','')}${jump('lesson', svg('circle-play') + 'Watch the lesson', 'watch')}</div>

  </div>
  <section id="lesson" data-scene="8" aria-label="Find the discovered check in a simulated game">
   <div class="trainer">
    <div class="filmbar"><strong>Simulated game</strong>
     <div><button id="pauseFilm" aria-label="Play lesson">${svg('play')}</button><button id="replayFilm" aria-label="Replay lesson" title="Replay lesson">${svg('rotate-ccw')}</button><button id="advance" aria-label="Next move" title="Next move">${svg('step-forward')}</button></div>
    </div>
    <div class="track"></div><div class="desk">
     <div class="sheetboard cg-wrap" id="picture" role="img" aria-label="Black to move">${squares(frames[15])}</div>
     <div id="notes" aria-hidden="true">${annot(8)}</div>
     <div class="move"><span>White</span>${script[8][1]}</div>
    </div>
   </div>
   <div class="talk">
    <div class="talktop"><b>Coach</b><strong class="verdict">${script[8][0]}</strong></div>
    <p id="line" aria-live="polite">${script[8][2]}</p>
    <div class="talkfoot"><div id="answers"></div><button id="tryNow">Try the move</button>${jump('method', 'Full replay', 'allMoves')}</div>
   </div>
  </section>
 </section>
</div>
<section id="method" class="walk wrap">
 <div><div class="slug">Game review</div>
  <h2>Use your own games.</h2>
  <p>Import a game from Chess.com or upload a PGN file. Stockfish checks your moves. Your coach finds mistakes you make often.</p>
  ${external('analyze', 'Import a game', 'solid')}
 </div>
 <div class="lessonbook">
  <div class="bookhead">Full game <span>Maia 1100 vs. Stockfish 1600</span></div>
  <div class="paperrow">
   <div id="detailBoard" role="img" class="cg-wrap">${squares()}<div class="arrows"></div></div>
   <div class="reading">
    <h3 id="currentMove">Starting position</h3><small id="turn">White to move</small>
    <p id="reviewText" class="scoreSheet" aria-live="polite">${replayIntro}</p>
    <div class="replaybuttons"><button id="backOne" aria-label="Previous game move">${svg('step-forward')}</button><button id="fullPlay">${svg('play')}Play</button><button id="nextOne" aria-label="Next game move">${svg('step-forward')}</button></div>
   </div>
  </div>
  <input id="seek" aria-label="Game position" type="range" min="0" step="1" value="0">
  <div class="jumpRow"><button id="testLine">Blunder</button><button id="mate">Mate in one</button><a download="Maia-Stockfish.pgn" id="pgn">Download PGN</a></div>
  <small class="source">Simulated game with selected notes from Chess Coach.</small>
 </div>

</section>
<section id="control" class="pace"><div class="wrap">
 <div><div class="slug">Practice settings</div><h2>Choose when to get help.</h2><p>Move the slider. Get a tip after each move or wait for a blunder. Read the other tips after the game.</p></div>
 <div class="settingsPreview">
  <div><label for="amount">Coach involvement</label><b id="level">${values[3][0]}</b></div>
  <input type="range" min="0" max="4" id="amount" value="3"><p id="help">${values[3][1]}</p>
  <div class="coachNote">${svg('messages-square')}<span id="example">${example(values[3][2])}</span></div>
 </div>
</div></section>
<section class="howGrid wrap"><article><small>01 / REVIEW</small><h3>Spot the pattern</h3><p>Review your rapid and blitz games separately. Find the decisions that cost you the most.</p></article><article><small>02 / PRACTICE</small><h3>Replay under pressure</h3><p>Start a few moves earlier. Play without hints and see how your opponent responds.</p></article><article><small>03 / PROGRESS</small><h3>Check your next games</h3><p>Compare your decisions before and after practice in rated games at the same time control.</p></article></section>
<section class="lastPitch wrap"><h2>Play your first game.</h2><p>Create a free account to save your games, lessons and progress.</p>${signup('Create free account')}${external('play', 'Play as a guest', 'guest')}</section>
${footer()}`;

const types = { k: 'king', q: 'queen', r: 'rook', p: 'pawn', b: 'bishop', n: 'knight' };
const position = (s) => [104 - s.charCodeAt(0), Number(s[1]) - 1];
const cssPos = (s) => {
  const [x, y] = position(s);
  return `--x:${x};--y:${y}`;
};
const game = new Chess();
const initial = {
  fen: game.fen(),
  pieces: game
    .board()
    .flat()
    .filter(Boolean)
    .map((p) => ({ ...p, id: p.square })),
};
// Track identities across captures, promotion, castling, rewind and the two variations.
function advance(prev, san) {
  const chess = new Chess(prev.fen);
  const move = chess.move(san, { strict: true });
  const victim = move.flags.includes('e') ? move.to[0] + move.from[1] : move.to;
  const pieces = prev.pieces
    .filter((p) => p.square !== victim)
    .map((p) => {
      if (p.square === move.from) return { ...p, square: move.to, type: move.promotion || p.type };
      const rank = move.from[1];
      if (move.flags.includes('k') && p.square === 'h' + rank) return { ...p, square: 'f' + rank };
      if (move.flags.includes('q') && p.square === 'a' + rank) return { ...p, square: 'd' + rank };
      return p;
    });
  return { pieces, move, fen: chess.fen() };
}
export const frames = [initial];
for (const san of moves) frames.push(advance(frames.at(-1), san));
const knight = advance(frames[15], 'Nxd5'),
  queen = advance(frames[15], 'Qxd5');
const bishopTakes = advance(knight, 'Bxd5+');
const scenes = [
  frames[16],
  frames[17],
  frames[19],
  frames[15],
  knight,
  queen,
  frames[15],
  frames[18],
  frames[15],
  bishopTakes,
  advance(bishopTakes, 'Qxd5'),
];
const script = [
  ['Blunder', '8… Ng4', notes[16]],
  ['Discovered check', '9. d6+', notes[17] + ' ' + quizNotes.check],
  ['Bishop lost', '10. dxe7', notes[19]],
  ['Pick the safer capture', 'Black to move', quizNotes.choices],
  ['Safer capture', '8… Nxd5', quizNotes.knight],
  ['Try again', '8… Qxd5', quizNotes.queen],
  ['Hint', 'Black to move', quizNotes.hint],
  ['King moves', '9… Kh8', notes[18]],
  ['Before the blunder', '8. exd5', notes[15]],
  ['Trade · Check', '9. Bxd5+', quizNotes.trade],
  ['Knight for bishop', '9… Qxd5', quizNotes.recapture],
];
const values = [
  ['Major errors', 'Get help only after a blunder.', 16],
  ['Key moves', 'Get help after a mistake or a blunder.', 11],
  ['Every 5 moves', 'Get a tip every five moves and after mistakes or blunders.', 10],
  ['Every 3 moves', 'Get a tip every three moves and after mistakes or blunders.', 18],
  ['Every move', 'Get a tip after each move you make.', 44],
];
function squares(start = initial) {
  return (
    Array.from({ length: 64 }, (_, i) => {
      const f = i % 8,
        r = Math.floor(i / 8),
        file = 'hgfedcba'[f],
        rank = r + 1;
      return `<div class="tile ${(f + r) % 2 ? 'dark' : ''}${[start.move?.from, start.move?.to].includes(file + rank) ? ' lastSq' : ''}" data-sq="${file + rank}">${!f ? '<small>' + rank + '</small>' : ''}${r === 7 ? '<i>' + file + '</i>' : ''}</div>`;
    }).join('') +
    start.pieces
      .map(
        (p) =>
          `<piece data-id="${p.id}" class="${p.color === 'b' ? 'black' : 'white'} ${types[p.type]}" style="${cssPos(p.square)}"></piece>`,
      )
      .join('')
  );
}
function draw(el, frame) {
  el.querySelectorAll('piece').forEach((p) => {
    const at = frame.pieces.find((item) => item.id === p.dataset.id);
    if (at) {
      p.className =
        (at.color === 'b' ? 'black ' : 'white ') +
        types[at.type] +
        (at.square === frame.move?.to ? ' moving' : '');
      p.style.cssText = cssPos(at.square);
    } else p.classList.add('taken');
  });
  el.querySelectorAll('.tile').forEach((tile) =>
    tile.classList.toggle('lastSq', [frame.move?.from, frame.move?.to].includes(tile.dataset.sq)),
  );
}

const locationOf = (s) => position(s).map((x) => x * 100 + 50);
function arrow(a, b, tone) {
  const [x, y] = locationOf(a),
    [u, v] = locationOf(b);
  const dist = Math.hypot(u - x, v - y);
  return `<g transform="translate(${x},${y}) rotate(${(Math.atan2(v - y, u - x) * 180) / Math.PI})" style="color:${tone}"><path class="streak" d="M27 0 H${dist - 48}" stroke-width="14" pathLength="1"/><path class="head" stroke="none" fill="currentColor" d="M${dist - 64} -21l40 21 -40 21 7 -21z"/></g>`;
}
function ring(s, tone) {
  const [x, y] = locationOf(s);
  return `<path transform="translate(${x} ${y})" class="streak" stroke-width="7" d="M-29 -38C-93 0 -28 82 30 36C87 -12 28 -73 -29 -38L-40 -27" style="color:${tone}" pathLength="1"/>`;
}
const red = '#ed391f',
  yellow = '#ffcf0f',
  green = '#008049';
function annot(n) {
  const marks = [
    arrow('f6', 'g4', red) + ring('g4', red),
    arrow('c4', 'g8', red) + arrow('d6', 'e7', red) + ring('g8', red),
    arrow('e7', 'f8', red) + ring('e7', yellow),
    ring('f6', yellow) + ring('d7', yellow) + ring('d5', yellow),
    arrow('c4', 'd5', red) + arrow('d7', 'd5', green),
    arrow('c4', 'd5', red) + ring('d5', red),
    arrow('c4', 'd5', yellow) + ring('c4', yellow),
    arrow('d6', 'e7', red) + ring('e7', red),
    ring('d5', yellow),
    arrow('d7', 'd5', green) + arrow('d5', 'g8', red),
    ring('d5', green),
  ];
  return `<svg class="marks" viewBox="0 0 800 800" aria-hidden="true">${marks[n] || ''}</svg>`;
}
const labelFor = (ply) =>
  ply ? Math.ceil(ply / 2) + (ply % 2 ? '. ' : '… ') + moves[ply - 1] : 'Starting position';
export function annotatedGame() {
  const replay = new Chess();
  for (const [index, san] of moves.entries()) {
    replay.move(san);
    if (notes[index + 1]) replay.setComment(notes[index + 1]);
  }
  return (
    headers +
    '\n\n' +
    replay
      .pgn()
      .split('\n\n')
      .at(-1)
      .replace(/\*\s*$/, '1-0') +
    '\n'
  );
}
const replayIntro = 'Play all 23 moves or jump to the blunder on move 8.';
const example = (ply) => `<strong>${labelFor(ply)}</strong> ${notes[ply]}`;
function setupExamples(root) {
  const $ = (s) => root.querySelector(s),
    range = $('#amount');
  range.oninput = () => {
    const [title, how, ply] = values[range.value];
    $('#level').textContent = title;
    $('#help').textContent = how;
    $('#example').innerHTML = example(ply);
    range.setAttribute('aria-valuetext', title);
  };
  range.oninput();
  const detail = $('#detailBoard'),
    play = $('#fullPlay'),
    seek = $('#seek'),
    back = $('#backOne'),
    next = $('#nextOne');
  const pgn = URL.createObjectURL(new Blob([annotatedGame()], { type: 'application/x-chess-pgn' }));
  $('#pgn').href = pgn;
  let ply = 0,
    playing = false,
    timer;
  seek.max = moves.length;
  function show(n) {
    clearTimeout(timer);
    ply = Math.max(0, Math.min(n, moves.length));
    if (ply === moves.length) playing = false;
    draw(detail, frames[ply]);
    const scene = { 15: 8, 16: 0, 17: 1, 18: 7, 19: 2 }[ply];
    detail.querySelector('.arrows').innerHTML = scene === undefined ? '' : annot(scene);
    const label = labelFor(ply);
    const status = ply === moves.length ? 'White wins · 1–0' : ply % 2 ? 'Black to move' : 'White to move';
    detail.setAttribute('aria-label', label + '. ' + status);
    $('#currentMove').textContent = label;
    const box = $('#reviewText');
    box.classList.toggle('scoreSheet', !notes[ply]);
    if (notes[ply]) {
      box.innerHTML = '<b>Coach</b>' + notes[ply];
    } else if (!ply) {
      box.textContent = replayIntro;
    } else {
      const recent = [];
      for (let j = Math.max(1, Math.ceil(ply / 2) - 2); j <= Math.ceil(ply / 2); j++) {
        recent.push(
          '<span>' +
            j +
            '.</span><span>' +
            moves[2 * j - 2] +
            '</span><span>' +
            (2 * j <= ply ? moves[2 * j - 1] : '') +
            '</span>',
        );
      }
      box.innerHTML = '<span class="scoreLines">' + recent.join('') + '</span>';
    }
    $('#turn').textContent = status;
    seek.value = ply;
    seek.setAttribute('aria-valuetext', label);
    back.disabled = !ply;
    next.disabled = ply === moves.length;
    play.innerHTML =
      svg(playing ? 'pause' : ply === moves.length ? 'rotate-ccw' : 'play') +
      (playing ? 'Pause' : ply === moves.length ? 'Replay' : 'Play');
    if (playing && !document.hidden)
      timer = setTimeout(() => show(ply + 1), notes[ply] ? Math.max(3700, notes[ply].length * 68) : 1150);
  }
  function seekTo(n) {
    playing = false;
    show(n);
  }
  play.onclick = () => {
    playing = !playing;
    show(ply === moves.length ? 0 : ply);
  };
  back.onclick = () => seekTo(ply - 1);
  next.onclick = () => seekTo(ply + 1);
  seek.oninput = () => seekTo(+seek.value);
  $('#testLine').onclick = () => seekTo(16);
  $('#mate').onclick = () => seekTo(44);
  const visibility = () => {
    if (document.hidden && playing) seekTo(ply);
  };
  document.addEventListener('visibilitychange', visibility);
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting && playing) seekTo(ply);
    },
    { root: null },
  );
  observer.observe(detail);
  show(0);
  return () => {
    clearTimeout(timer);
    observer.disconnect();
    document.removeEventListener('visibilitychange', visibility);
    URL.revokeObjectURL(pgn);
  };
}

function initLesson(root) {
  const cleanupReplay = setupExamples(root);
  const $ = (s) => root.querySelector(s),
    lesson = $('#lesson'),
    board = $('#picture'),
    pause = $('#pauseFilm'),
    answers = $('#answers');
  const steps = [8, 0, 1, 7, 2],
    durations = [3600, 4300, 5400, 3800, 4200];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let scene = 8,
    stopped = reduce,
    offscreen = true,
    elapsed = 0,
    start = 0,
    raf = 0,
    closed = false;
  const label = (el, icon, name) => {
    el.innerHTML = svg(icon);
    el.setAttribute('aria-label', name);
    el.title = name;
  };
  function buttons() {
    const end = !steps.includes(scene);
    label(
      pause,
      stopped || offscreen ? 'play' : 'pause',
      stopped || offscreen ? 'Play lesson' : 'Pause lesson',
    );
    pause.hidden = end;
    $('#advance').hidden = end;
    lesson.classList.toggle('paused', stopped || offscreen);
    $('#tryNow').hidden = end;
    $('.allMoves').hidden = end;
    lesson.querySelector('.filmbar strong').textContent = end ? 'Variation' : 'Simulated game';
  }
  function tick(t) {
    const i = steps.indexOf(scene);
    if (stopped || offscreen || i < 0 || closed || document.hidden) return;
    elapsed += Math.max(0, t - start);
    start = t;
    if (elapsed >= durations[i]) {
      go(steps[i + 1] ?? 3);
      return;
    }
    lesson.style.setProperty('--progress', ((i + elapsed / durations[i]) / steps.length) * 100 + '%');
    raf = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(raf);
    buttons();
    if (stopped || offscreen || document.hidden || !steps.includes(scene)) return;
    start = performance.now();
    raf = requestAnimationFrame(tick);
  }
  function go(n, firstPaint = false) {
    cancelAnimationFrame(raf);
    elapsed = 0;
    scene = n;
    const [tag, move, words] = script[n];
    lesson.dataset.scene = n;
    const i = steps.indexOf(n);
    lesson.style.setProperty('--progress', (i < 0 ? 100 : (i / steps.length) * 100) + '%');
    lesson.querySelector('.verdict').textContent = tag;
    const notation = lesson.querySelector('.move');
    const reply = [3, 6].includes(n) ? '' : scenes[n].move.color === 'b' ? 'Black' : 'White';
    const variation = [4, 5, 9, 10].includes(n);
    notation.innerHTML = reply ? `<span>${variation ? 'What if' : reply}</span>${move}` : move;
    $('#line').textContent = words;
    if (!firstPaint) $('#notes').innerHTML = annot(n);
    board.setAttribute('aria-label', move + '. ' + words);
    draw(board, scenes[n]);
    if (!reduce && !firstPaint) {
      for (const el of [notation, lesson.querySelector('.talk')]) {
        el.getAnimations().forEach((a) => a.cancel());
        el.animate(
          [
            { opacity: 0.6, translate: '0 6px' },
            { opacity: 1, translate: '0 0' },
          ],
          { duration: 240, easing: 'ease-out' },
        );
      }
    }
    answers.replaceChildren();
    if ([3, 6].includes(n)) {
      answers.innerHTML = `<button data-pick="knight">${svg('chess-knight')}Knight</button><button data-pick="queen">${svg('chess-queen')}Queen</button><button data-pick="hint">${svg('lightbulb')}Hint</button>`;
      answers
        .querySelectorAll('button')
        .forEach((b) => (b.onclick = () => go({ knight: 4, queen: 5, hint: 6 }[b.dataset.pick])));
    } else if (n === 5) {
      answers.innerHTML = '<button id="retryIt">Try again</button>';
      $('#retryIt').onclick = () => go(3);
    } else if (n === 4 || n === 9) {
      answers.innerHTML =
        '<button id="continueLine">' +
        (n === 4 ? 'See the trade' : 'Take the bishop') +
        '</button><button id="retryIt">Try again</button>';
      $('#continueLine').onclick = () => go(n === 4 ? 9 : 10);
      $('#retryIt').onclick = () => go(3);
    } else if (n === 10) {
      answers.innerHTML = `<a href="#/signup">Start training free</a><button id="retryIt">Try again</button>`;
      $('#retryIt').onclick = () => go(3);
    }
    sync();
  }
  function restart() {
    stopped = false;
    go(8);
  }
  pause.onclick = () => {
    if (offscreen) {
      lesson.scrollIntoView({ block: 'center' });
      stopped = false;
    } else stopped = !stopped;
    sync();
  };
  $('#replayFilm').onclick = () => {
    if (offscreen) {
      lesson.scrollIntoView({ block: 'center' });
    }
    restart();
  };
  $('#advance').onclick = () => {
    stopped = true;
    go(steps[steps.indexOf(scene) + 1] ?? 3);
  };
  $('.watch').addEventListener('click', restart);
  root.querySelector('.bar [data-jump=lesson]').addEventListener('click', () => go(3));
  $('#tryNow').onclick = () => go(3);
  const quiz = [3, 6];
  board.onclick = (e) => {
    if (!quiz.includes(scene)) return;
    const sq = e.target.closest('[data-sq]')?.dataset.sq;
    if (sq === 'f6') go(4);
    if (sq === 'd7') go(5);
    if (sq === 'd5') go(6);
  };
  const observer = new IntersectionObserver(
    ([entry]) => {
      // In landscape, the full lesson can be taller than the visible area.
      offscreen =
        entry.intersectionRect.height <
        0.91 * Math.min(entry.rootBounds?.height || Infinity, entry.boundingClientRect.height);
      sync();
    },
    { root: null, threshold: Array.from({ length: 101 }, (_, i) => i / 100) },
  );
  const visibility = () => sync();
  document.addEventListener('visibilitychange', visibility);
  observer.observe(lesson);
  go(8, true);
  return () => {
    closed = true;
    cleanupReplay();
    cancelAnimationFrame(raf);
    observer.disconnect();
    document.removeEventListener('visibilitychange', visibility);
  };
}

// Keep the demonstration independent of the player's board, clocks and session.
export function mountLanding(root) {
  root.querySelectorAll('[data-jump]').forEach((button) => {
    button.addEventListener('click', () => {
      root.getElementById(button.dataset.jump).scrollIntoView({
        block: 'start',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      });
    });
  });
  return initLesson(root);
}
