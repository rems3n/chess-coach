import { topics } from './training.js';
import { program } from './program.js';
const stages = [
  'Learn',
  'Guided practice',
  'Independent practice',
  'Simulation',
  'Rated games',
  'Lower miss rate',
];
const descriptions = [
  'Try three new positions. After each move, check the strongest response.',
  'Aim for 75% correct on first attempts without hints.',
  'Keep at least 75% on six or more new positions.',
  'Complete two new simulations without an error.',
  'Import rated games to compare your decisions after training.',
  'Keep testing the skill in new games.',
];
export function memberUI({ state, act, link, esc, api, track, dialog, toast, forget, go, sync }) {
  function panel(report = false) {
    const { s, prof, access } = state(),
      p = program(s, prof),
      sk = p.skill;
    const topic = topics[p.focus];
    const observed = p.evidence.find((r) => r.topic === p.focus);
    const w = p.week;
    const examples = prof.focusRow?.misses.length ? prof.focusRow.misses : prof.rows.flatMap((r) => r.misses);
    const example =
      examples.find(({ g, m }) => !s.notes[g.id + '-' + (m.ply - 1)]?.reviewedAt) || examples[0];
    const skillName = (k) => esc(topics[k]?.[0]);
    const task = (a, b, c, i) =>
      act(a, `<span>0${i}</span><span><strong>${b}</strong><small>${c}</small></span>›`, 'assignment');
    if (!access)
      return `<section class="card stack"><h2>Personal Coach</h2><p>Practice decisions from your games and track the results in future games.</p>${link('plans', 'View plans', 'primary')}</section>`;
    if (!report)
      return `<section class="card stack studyCard"><div class="row"><div><div class="overline">${esc(s.track)} · ${stages[sk.stage]}</div><h2>${esc(topic[0])}</h2></div>${link('progress', 'Weekly report', 'text')}</div>
  <div class="phaseTrack" aria-label="Stage ${sk.stage + 1} of 6">${stages.map((_, i) => `<i class="${i <= sk.stage ? 'filled' : ''}"></i>`).join('')}</div>
  <p>${descriptions[sk.stage]}</p>
  <div>${example ? task('predict:' + s.games.indexOf(example.g) + ':' + example.m.ply, 'Predict the reply', esc(example.g.opponent) + ' · Move ' + example.m.moveNumber, 1) : task('go:analyze', 'Find a decision', 'Review a completed game', 1)}
  ${task('lessonDrills:' + p.focus, 'Test new positions', sk.clean + ' of ' + sk.tested + ' correct on first attempts', 2)}
  ${task('simulate', s.sim && !s.sim.done ? 'Resume simulation' : 'Play under the clock', 'Four decisions · Feedback at the end', 3)}</div></section>`;
    const metric = (label, [hits, n]) =>
      `<div class="row metric"><span>${label}</span><b>${n ? hits + ' / ' + n : '—'}</b></div>`;
    return `<section class="card stack"><div class="row"><div><div class="overline">Last seven days · ${esc(s.track)}</div><h2>Weekly coaching report</h2></div>${link('analyze', 'Sync games', 'outline')}</div>
   <p>${w.games} rated games · ${w.clean} of ${w.fresh} new exercises solved without help · ${w.simulations} simulations</p>
   <div class="cue"><b>${esc(topic[0])}</b><p>${p.reason === 'reflection' ? 'Your notes flagged this in multiple games. ' : observed?.confirmed ? observed.bad + ' misses in ' + observed.n + ' opportunities. ' : ''}${esc(topic[1])}</p></div>
   <h3>Has practice carried over?</h3>
   ${
     p.reports.length
       ? p.reports
           .map(
             ({
               topic,
               start,
               result: r,
             }) => `<div class="transfer"><b>${skillName(topic)}</b><small>Since ${new Date(start).toLocaleDateString()} ${r ? ' · ' + esc(r.control) + ' seconds' : ''}</small>
    ${r ? `${metric('Misses before practice', [r.before.bad, r.before.n])}${metric('Misses after practice', [r.after.bad, r.after.n])}${r.ready ? (r.improved ? 'Lower miss rate in later games.' : 'No drop yet. Try a simulation before your next game.') : 'Need 10 opportunities across 3 games on each side of the lesson.'}` : 'No comparable baseline yet. Continue importing rated games.'}</div>`,
           )
           .join('')
       : '<p>Complete a training activity to start a comparison.</p>'
   }
   <small>We compare the most frequent prior clock in up to 50 reviewed games. Only rated imports at that same clock count. A change may have several causes.</small>
   <details><summary>Decision profile · last 50 reviewed games</summary>
   ${metric('Wins after a +2 or better evaluation', p.signals.conversions)}
   ${metric('Misses starting with less than 30 seconds', p.signals.clock)}
   ${metric('Replies matching the engine line', p.signals.predictions)}
   ${metric('Different replies at high confidence', p.signals.confident)}
   <small>Other moves may also work. A different prediction does not establish a mistake.</small>
   ${p.causes.map(([k, n]) => `<p>${skillName(k)} · ${n} self-reports</p>`).join('')}</details>
   <details><summary>Development plan to ${esc(s.goal)}</summary>
   ${p.steps.map((x) => `<div class="transfer"><div class="row"><b>${skillName(x.topic)}</b>${act('study:' + x.topic, 'Practice', 'text')}</div><small>${stages[x.stage]} · ${x.clean} / ${x.tested} new positions · ${x.passed} / ${x.played} independent simulations</small><p>${descriptions[x.stage]}</p></div>`).join('')}</details>
   </section>`;
  }
  function profile() {
    const { user, member: m, s } = state();
    return `<section class="card stack"><div class="row"><h2>${m.paid ? 'Personal Coach' : m.billing ? 'Free assessment' : 'Coach preview'}</h2>${link('plans', 'Plans', 'outline')}</div>
   ${m.paid ? `<p>${m.cancelPending ? 'Access until' : 'Current period ends'} ${new Date(m.until).toLocaleDateString()}</p>` : ''}
   ${m.portal ? act('portal', 'Manage or cancel subscription', 'outline') : ''}
   ${
     user
       ? `<label class="check"><input id="autoSync" type="checkbox" ${s.autoSync ? 'checked' : ''}> Import new rated games when I return</label>
   <div class="line">${act('dataExport', 'Download my data', 'outline')}${act('deleteAsk', 'Delete account', 'text')}</div>`
       : ''
   }
   <div class="line">${link('terms', 'Terms & privacy', 'text')}${!user ? link('forgot', 'Forgot password?', 'text') : ''}</div></section>`;
  }
  function plans() {
    const { member: m, user } = state();
    if (m.unavailable) return '<p>Plan information unavailable. Reload to try again.</p>';
    const buy = (period, label) =>
      user ? act('checkout:' + period, label, 'primary') : link('signup', 'Create an account', 'primary');
    return `<h1>Choose your training</h1>
   <div class="columns"><section class="card stack"><div class="overline">Free</div><h2>Assessment</h2><p>Review a game, predict a reply and practice the decision. Play and study on this device.</p>${link('analyze', 'Review games', 'outline')}</section>
   <section class="card stack"><div class="overline">Personal Coach</div><h2>${m.billing ? '$14.99 monthly' : 'Free during validation'}</h2><p>Background reviews, adaptive practice, timed simulations and weekly reports that compare your later games.</p>
   ${m.paid || (m.portal && ['past_due', 'paused', 'incomplete', 'unpaid'].includes(m.status)) ? act('portal', 'Manage subscription', 'outline') : m.billing ? `<small>Renews automatically. Cancel in Profile. Confirm price and taxes at checkout.</small>${buy('monthly', 'Choose monthly')}${user ? buy('annual', 'Choose annual · $119') : ''}` : `<p>No card or automatic enrollment. Planned price of $14.99 per month or $119 per year.</p>${link(user ? 'home' : 'signup', user ? 'Continue training' : 'Save my progress', 'primary')}`}</section></div>${link('terms', 'Terms & privacy', 'text')}`;
  }
  function terms() {
    return `<article class="card stack focusPanel"><h1>Terms & privacy</h1><h2>Training use</h2><p>Chess Coach is an independent practice tool. It is not affiliated with or endorsed by Chess.com. Use only completed games or practice positions you have permission to analyze. Never use this tool for help during a competitive game. Engine results can change. We cannot guarantee a rating gain.</p>
  <h2>Your data</h2><p>Guest training history stays in browser storage. We send positions and games to our service for analysis. A username lookup requests public game data from Chess.com. Signed-in accounts store your email, profile, games, coaching notes, sessions and training progress on our Railway infrastructure for synchronization. We record feature use and errors for up to 90 days. Signed-in events are tied to your account.</p>
  <p>When enabled, Resend delivers password reset links and Stripe manages payment details. Subscriptions renew at the interval selected at checkout until canceled in Profile. The preview does not enroll you. Deleting your account ends any subscription and removes active account records. Providers may retain backups or required billing records.</p>
  <p>Use Profile to download or delete account data. Clear browser storage separately on shared devices. Sign out on other devices before deletion.</p>
  <h2>Credits</h2><p>Stockfish, Chessground, chess.js, LCZero, Maia, Lichess open puzzles and Lucide.</p>${link('profile', 'Account settings', 'outline')}</article>`;
  }
  function recovery() {
    const { route, member: m } = state();
    const reset = route === 'reset';
    return `<section class="card stack focusPanel"><h1>${reset ? 'Set a new password' : 'Recover your account'}</h1>
  ${reset ? '<label>New password<input id="recoverValue" type="password" autocomplete="new-password" minlength="8" maxlength="200"></label>' : m.recovery ? '<label>Email<input id="recoverValue" type="email" autocomplete="email"></label>' : '<p>Email recovery is unavailable during this preview.</p>'}
  ${reset || m.recovery ? act('recover', reset ? 'Save password' : 'Send a reset link', 'primary') : ''}${link('login', 'Back to sign in', 'outline')}</section>`;
  }
  async function action(a, k) {
    switch (a) {
      case 'portal':
      case 'checkout': {
        if (a === 'checkout') track('checkout');
        const { url } = await api('v1/' + a, { plan: k });
        location.assign(url);
        break;
      }
      case 'deleteAsk':
        dialog(
          'Delete your account?',
          `<p>This permanently removes your account, games, training history and any active subscription. Access ends immediately.</p><label>Password<input id="deletePassword" type="password" autocomplete="current-password"></label>${act('deleteConfirm', 'Permanently delete my account', 'outline')}`,
        );
        break;
      case 'deleteConfirm': {
        await api('v1/delete', { password: document.querySelector('#deletePassword').value });
        await forget();
        location.replace('/');
        break;
      }
      case 'dataExport': {
        if (!(await sync())) throw Error('Sync your account before exporting.');
        const data = await api('v1/export');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        a.download = 'Chess-Coach.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        break;
      }
      case 'recover': {
        const val = document.querySelector('#recoverValue').value;
        if (location.hash.startsWith('#/reset/')) {
          await api('v1/reset', { token: location.hash.split('/')[2], password: val });
          history.replaceState(null, '', '#/login');
          location.reload();
        } else {
          await api('v1/forgot', { email: val });
          toast('If that account exists, check your inbox.');
          go('login');
        }
        break;
      }
      default:
        return false;
    }
    return true;
  }
  return { panel, profile, plans, terms, recovery, action };
}
