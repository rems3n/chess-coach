import { Chess } from './vendor/chess.js';
import { topics, side, complete } from './training.js';
import { selectScenario, simulationAction, startLesson } from './program.js';

const causes = [
  ['defense', 'I overlooked a threat'],
  ['tactics', 'I missed a candidate'],
  ['calculation', 'I miscalculated'],
  ['strategy', 'I misjudged the position'],
  ['time', 'I rushed'],
  ['other', 'I’m not sure'],
];
export function studio({
  state,
  act,
  link,
  esc,
  go,
  render,
  board,
  save,
  api,
  toast,
  track,
  select,
  dialog,
}) {
  let sample,
    waiting = false,
    error = '',
    busy = false;
  function repaint() {
    save();
    if (['simulator', 'assessment', 'decision'].includes(state().route)) render();
  }
  async function assess() {
    if (waiting || sample) return;
    const name = sessionStorage.getItem('assessmentName');
    if (!name || state().user) return;
    track('assessment');
    waiting = true;
    try {
      const r = await api('v1/diagnostic', { username: name });
      if (!r.sample) throw Error('No suitable rated rapid or blitz decision found. Try a PGN instead.');
      sample = { ...r, name };
      track('result');
    } catch (e) {
      error = e.message;
    } finally {
      waiting = false;
      if (state().route === 'assessment') render();
    }
  }
  function assessment() {
    const { user } = state();
    if (user) return link('analyze', 'Import games', 'primary');
    if (!sample && !error && !waiting && sessionStorage.getItem('assessmentName')) queueMicrotask(assess);
    if (!sample)
      return `<section class="card stack focusPanel"><span class="overline">Free assessment</span><h1>${error ? 'Try another game' : 'Checking your games'}</h1><p role="status">${esc(error || 'Stockfish is checking a decision from your recent rapid or blitz games.')}</p><div class="line">${act('resetSample', 'Another username', 'outline')}${link('analyze', 'Import a PGN', 'outline')}</div></section>`;
    const { sample: m, track: pace, games } = sample;
    const g = games.find((x) => x.id === m.id),
      b = new Chess(m.fen);
    return `<div class="row"><h1>Your first lesson</h1>${act('resetSample', 'Start over', 'text')}</div>
   <div class="workspace"><div class="boardCard">${board('assessmentBoard', b, b.turn(), null)}</div><section class="card stack">
   <span class="overline">${esc(pace)} · ${side(b.turn())} vs ${esc(g.opponent)}</span>
   <h2>Move ${b.moveNumber()} · You played ${esc(m.san)}</h2>
   <p>${m.review ? 'Stockfish found a stronger option. Can you find the reply that makes your move risky?' : 'Can you anticipate how your opponent could respond?'}</p>
   ${act('sampleLesson', 'Try the decision', 'primary', 'play')}
   <small>One decision from ${games.length} recent rated game${games.length === 1 ? '' : 's'}. Complete more reviews to identify patterns. Your results stay on this device until you choose to save them to an account.</small>
   </section></div>`;
  }
  function decision() {
    const { s, user, prof } = state();
    const d = s.decision;
    if (!d) return link('analyze', 'Choose a game', 'outline');
    const b = new Chess(d.fen);
    b.move(d.move);
    const color = d.fen.split(' ')[1];
    const r = d.result;
    const saved = s.notes[d.id + '-' + (d.ply - 1)] || {};
    let msg;
    if (!r) {
      msg = `<div class="overline">You played ${esc(d.san)}</div><h2>What reply did you expect?</h2>
    <p>Play your opponent’s move on the board. Then compare your idea with Stockfish.</p>
    <label>Your plan<input type="text" id="intention" maxlength="200" placeholder="What did you want to do?" value="${esc(saved.plan)}"></label>
    <label>Confidence${select(
      'certainty',
      [
        ['', 'Choose'],
        ['low', 'Unsure'],
        ['medium', 'Likely'],
        ['high', 'Confident'],
      ],
      saved.confidence,
    )}</label>
    ${busy ? '<p role="status">Checking the line…</p>' : act('skipPrediction', b.isGameOver() ? 'See result' : 'I’m not sure', 'outline')}`;
    } else {
      const changed = r.played !== r.alternative[0];
      msg = `<div class="overline">Stockfish · ${r.evaluation === 'sound' ? 'Playable' : r.evaluation === 'review' ? 'Reconsider this move' : 'Close or unclear'}</div>
    <h2>${r.matched ? 'You saw the reply.' : r.reply ? 'Consider ' + esc(r.reply) + '.' : 'Check the final position.'}</h2>
    ${saved.plan ? `<p>Your plan · ${esc(saved.plan)}</p>` : ''}
    ${r.predicted && !r.matched ? `<p>You expected ${esc(r.predicted)}. Other replies may also work.</p>` : ''}
    <div class="cue">${esc(r.line.join(' '))}<br>${esc(r.consequence)}</div>
    ${changed ? `<p>Compare with ${esc(r.alternative.join(' '))}</p>` : ''}
    <div class="line">${act('lineShow:actual', 'Play response', 'outline')}${changed ? act('lineShow:better', 'Play alternative', 'outline') : ''}</div>
    <label>What happened?${select('whyDecision', [['', 'Choose if known'], ...causes], saved.cause)}</label>
    ${topics[saved.cause] ? `<p>${esc(topics[saved.cause][1])}</p>` : ''}
    <div class="line">${act('retryDecision', 'Try again', 'primary')}${d.sample && !user ? link('signup', 'Save my plan', 'outline') : link('home', 'Today’s plan', 'outline')}</div>
    ${d.sample && !user ? link('plans', 'See coaching plans', 'text') : act('lessonDrills:' + (topics[saved.cause] ? saved.cause : prof.focus), 'Next · Practice this skill', 'primary')}`;
    }
    if (r && d.show) {
      b.load(d.fen);
      for (const san of (d.show === 'better' ? r.alternative : r.line).slice(0, d.step)) b.move(san);
    }
    return `<h1>Read the position</h1><div class="workspace"><div class="boardCard">${board('decisionBoard', b, color, r || busy ? null : (m) => predict(m.lan), [], r && d.show ? undefined : d.move)}
    ${r && d.show ? `<div class="line">${act('lineStep:-1', 'Back', 'outline')}<b>${d.step} / ${(d.show === 'better' ? r.alternative : r.line).length}</b>${act('lineStep:1', 'Next', 'outline')}</div>` : ''}</div>
    <section class="card stack">${msg}</section></div>`;
  }
  async function predict(move) {
    if (busy) return;
    const { s } = state(),
      d = s.decision;
    const note = (s.notes[d.id + '-' + (d.ply - 1)] ??= {});
    note.plan = document.querySelector('#intention')?.value || '';
    note.confidence = document.querySelector('#certainty')?.value || '';
    busy = true;
    repaint();
    try {
      const r = await api('v1/debrief', { ...d, prediction: move });
      d.result = r;
      note.reviewedAt = Date.now();
      note.matched = r.matched;
      note.predicted = r.predicted;
      track('lesson');
    } catch (e) {
      toast(e.message);
    } finally {
      busy = false;
      repaint();
    }
  }
  const position = (x) => {
    const b = new Chess(x.start);
    for (const u of x.moves) b.move(u);
    return b;
  };
  const left = (x) => Math.max(0, x.remaining - (x.anchor ? (Date.now() - x.anchor) / 1000 : 0));
  const display = (x) =>
    Math.floor(Math.ceil(left(x)) / 60) + ':' + String(Math.ceil(left(x)) % 60).padStart(2, '0');
  async function play(m) {
    const { s } = state(),
      x = s.sim;
    if (!x || x.done || busy || !x.anchor) return;
    if (!left(x)) return finish(x, true);
    x.remaining = left(x) + x.increment;
    x.anchor = 0;
    x.moves.push(m.lan);
    repaint();
    return respond(x);
  }
  async function respond(x) {
    if (busy) return;
    const b = position(x);
    if (b.isGameOver() || x.moves.length >= x.limit * 2 - 1) return finish(x);
    busy = true;
    x.error = '';
    repaint();
    try {
      const reply =
        simulationAction(x) ||
        (
          await api('opponent-move', {
            fen: b.fen(),
            history: { start: x.start, moves: x.moves },
            elo: state().engine?.maia ? (x.elo < 1300 ? 1100 : x.elo < 1700 ? 1500 : 1900) : x.elo,
            kind: state().engine?.maia ? 'maia' : 'stockfish',
          })
        ).move;
      b.move(reply);
      x.moves.push(reply);
      x.anchor = Date.now();
    } catch (e) {
      x.error = e.message;
    } finally {
      busy = false;
      repaint();
    }
    if (!x.error && b.isGameOver()) return finish(x);
  }
  async function finish(x, timeout = false) {
    if (busy || x.done) return;
    x.timeout = timeout || x.timeout;
    x.anchor = 0;
    x.ended = true;
    x.error = '';
    busy = true;
    repaint();
    try {
      const b = new Chess(x.start);
      const marks = [];
      for (const [i, u] of x.moves.entries()) {
        const m = b.move(u);
        if (i % 2 === 0) {
          const r = await api('v1/debrief', { fen: m.before, move: u, rating: x.elo });
          marks.push({ ...r, fen: m.before, move: u, i });
        }
      }
      x.marks = marks;
      x.chosen = marks.reduce((idx, m, i) => (m.priority > marks[idx].priority ? i : idx), 0);
      const target = marks.find(
        (m) => x.offset + m.i + 1 === x.target && x.script.every((u, i) => x.moves[i] === u),
      );
      const passed = !x.timeout && marks.length > 0 && marks.every((m) => m.evaluation === 'sound');
      const { s } = state();
      (s.simulations ??= []).push({
        at: Date.now(),
        key: x.key,
        topic: x.topic,
        track: x.track,
        repeat: x.repeat || !target || target.evaluation === 'uncertain',
        passed,
        timeout: !!x.timeout,
      });
      s.simulations = s.simulations.slice(-250);
      x.done = true;
      track('complete');
    } catch (e) {
      x.error = e.message;
    } finally {
      busy = false;
      repaint();
    }
  }
  function simulator() {
    const { s } = state();
    const x = s.sim;
    if (!x)
      return `<section class="card stack"><h1>Game simulator</h1><p>Play four decisions against a new opponent. Some positions are already sound. Feedback comes at the end.</p>${act('simulate', 'Start simulation', 'primary')}</section>`;
    const b = position(x),
      mark = x.marks?.[x.chosen];
    const color = x.start.split(' ')[1];
    const played = Math.ceil(x.moves.length / 2);
    let pane;
    if (x.done) {
      pane = `<div class="overline">${x.timeout ? 'Time expired' : 'Simulation complete'} · ${esc(topics[x.topic]?.[0])}</div>
   <h2>${x.marks.filter((m) => m.evaluation === 'sound').length} of ${played} moves held up</h2>
   <div class="line">${x.marks.map((m, i) => act('mark:' + i, esc(m.played), i === x.chosen ? 'primary' : 'outline')).join('')}</div>
   ${
     mark
       ? `<p>${mark.evaluation === 'uncertain' ? 'Unclear result' : mark.evaluation === 'sound' ? 'Playable move' : 'Look again'} · ${esc(mark.line.join(' '))}</p><p>${esc(mark.consequence)}</p>
   ${mark.evaluation === 'review' ? `<div class="cue">Compare ${esc(mark.alternative.join(' '))}</div>` : ''}
   ${act('retryMark', 'Play this position', 'outline')}`
       : ''
   }
   <small>${x.repeat ? 'Repeat session. ' : ''}Practice counts separately from rated games.</small>
   ${act('simulate', 'Next simulation', 'primary')}${link('progress', 'View progress', 'outline')}`;
    } else {
      pane = `<span class="overline">${side(color)} · ${x.originalClock ? 'Original time left' : '90-second practice clock'}</span>
    <div class="row"><h2>${x.ended ? 'Reviewing decisions' : played + ' of ' + x.limit + ' moves'}</h2><strong id="simClock">${display(x)}</strong></div>
    <p>${x.error ? esc(x.error) : x.ended ? 'Stockfish is checking each move.' : x.anchor ? 'Your turn. Play the position as you would in a game.' : 'Waiting for your opponent…'}</p>
    ${!busy && !x.anchor ? act('resumeSim', 'Resume', 'primary') : ''}
    <small>Feedback comes at the end. The clock runs while you are away.</small>
    ${!busy ? act('endSim', 'Finish early', 'outline') : ''}`;
    }
    return `<h1>Game simulator</h1><div class="workspace simGrid"><div class="boardCard">${board('simBoard', mark ? new Chess(mark.fen) : b, color, x.anchor && !busy && !x.done ? play : null)}</div><section class="card stack">${pane}</section></div>`;
  }
  setInterval(() => {
    const { s, route } = state(),
      x = s?.sim;
    if (!x?.anchor || route !== 'simulator' || busy || x.done) return;
    const el = document.querySelector('#simClock');
    if (el) el.textContent = display(x);
    if (!left(x)) finish(x, true);
  }, 200);
  function startDecision(d) {
    state().s.decision = d;
    save();
    go('decision');
  }
  async function action(a, k, v) {
    const { s, prof, access } = state();
    const x = s.sim,
      d = s.decision;
    switch (a) {
      case 'resetSample':
        sample = null;
        error = '';
        sessionStorage.removeItem('assessmentName');
        go('welcome');
        break;
      case 'sampleLesson': {
        const { games, track: pace, stats, name } = sample;
        const fresh = games.filter((g) => !s.games.some((o) => o.id === g.id));
        if (s.username && s.username.toLowerCase() !== name.toLowerCase() && s.games.length) {
          dialog(
            'Different player',
            '<p>Use your connected username or a separate browser profile to keep your training history separate.</p>',
          );
          break;
        }
        s.track = pace;
        s.username = name;
        s.chessStats = stats;
        s.games.unshift(...fresh);
        s.fromAssessment = true;
        startDecision({ ...sample.sample, sample: true });
        break;
      }
      case 'predict': {
        const g = s.games[+k],
          m = g.analysis.moves.find((x) => x.ply === +v);
        startDecision({
          id: g.id,
          ply: m.ply,
          fen: m.fen,
          move: m.playedUci,
          rating: g.rating,
          san: m.playedSan,
        });
        break;
      }
      case 'skipPrediction':
        await predict();
        break;
      case 'lineShow':
        d.show = k;
        d.step = 1;
        repaint();
        break;
      case 'lineStep':
        d.step = Math.max(
          0,
          Math.min(d.step + Number(k), (d.show === 'better' ? d.result.alternative : d.result.line).length),
        );
        repaint();
        break;
      case 'retryDecision': {
        s.retryPosition = d.fen;
        save();
        go('retry');
        break;
      }
      case 'simulate': {
        if (!access) {
          go('plans');
          break;
        }
        if (busy) return true;
        if (x && !x.done) {
          go('simulator');
          break;
        }
        const next = selectScenario(s, prof);
        if (!next) {
          dialog(
            'Review a game first',
            `<p>Finish analyzing a standard, unassisted ${s.track} game with at least two decisions. We’ll use it to build your simulation.</p>${link('analyze', 'Review games', 'primary')}`,
          );
          break;
        }
        s.sim = next;
        startLesson(s, next.topic);
        next.anchor = Date.now();
        track('simulation');
        save();
        go('simulator');
        break;
      }
      case 'resumeSim':
        await (x.ended ? finish(x) : respond(x));
        break;
      case 'endSim':
        x.repeat = true;
        await finish(x);
        break;
      case 'mark':
        x.chosen = +k;
        repaint();
        break;
      case 'retryMark':
        s.retryPosition = x.marks[x.chosen].fen;
        save();
        go('retry');
        break;
      default:
        return false;
    }
    return true;
  }
  function retry() {
    const { s } = state();
    if (!s.retryPosition) return link('home', 'Today', 'primary');
    const b = new Chess(s.retryPosition);
    return `<h1>Try again</h1><div class="workspace"><div class="boardCard">${board(
      'tryBoard',
      b,
      b.turn(),
      busy
        ? null
        : async (m) => {
            busy = true;
            render();
            try {
              const r = await api('v1/debrief', {
                fen: m.before,
                move: m.lan,
                rating: state().prof.currentRating,
              });
              if (state().route === 'retry')
                dialog(
                  r.evaluation === 'sound'
                    ? 'That works'
                    : r.evaluation === 'review'
                      ? 'Compare the reply'
                      : 'Unclear result',
                  `<p>${esc(r.line.join(' '))}</p><p>${esc(r.consequence)}</p><div class="line">${act('close', 'Try another move', 'outline')}${link(state().user ? 'home' : 'signup', state().user ? 'Today’s plan' : 'Save my progress', 'primary')}</div>`,
                );
            } catch (e) {
              toast(e.message);
            } finally {
              busy = false;
              render();
            }
          },
    )}</div><section class="card stack"><h2>${busy ? 'Checking your move…' : side(b.turn()) + ' to move'}</h2><p>Compare two candidates. Check the strongest reply before you commit.</p></section></div>`;
  }
  return { assessment, simulator, action, decision, retry };
}
