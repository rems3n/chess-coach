import { currentUser, requireUser, getState, clearSessionCookie } from './auth.mjs';
import {
  accountAction,
  membership,
  activity,
  requestReset,
  resetPassword,
  webhook,
  fail,
} from './membership.mjs';
import { readJobs } from './jobs.mjs';
import { debrief, preview } from './personal.mjs';
import { program, selectScenario } from '../public/program.js';

const counters = new Map();
export function limited(req, path) {
  const ip = (req.headers['x-real-ip'] || req.socket.remoteAddress || '').slice(0, 100);
  const type = /reset|forgot|register|login/.test(path)
    ? 'identity'
    : /chesscom|diagnostic/.test(path)
      ? 'import'
      : /checkout|delete|portal/.test(path)
        ? 'billing'
        : /analyze-game|debrief|coach|opponent|activity|compare/.test(path)
          ? 'stockfish'
          : '';
  if (!type) return false;
  const k = type + '-' + ip;
  if (counters.size > 10000) counters.clear();
  let entry = counters.get(k);
  if (!entry || entry.end < Date.now()) {
    entry = { end: Date.now() + 60000, n: 0 };
    counters.set(k, entry);
  }
  return ++entry.n > { identity: 18, import: 12, billing: 10, stockfish: 210 }[type];
}
export async function endpoints(req, res, path, readJson, importGames) {
  if (req.method === 'POST' && path === 'webhook') {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      if ((size += c.length) > 1000000) fail('Payload too large', 413);
      chunks.push(c);
    }
    return webhook(Buffer.concat(chunks), req.headers['stripe-signature']);
  }
  const get = ['membership', 'export', 'jobs', 'program'].includes(path);
  if (req.method !== (get ? 'GET' : 'POST')) fail('Method not allowed', 405);
  const body = get ? {} : await readJson(req, 100000);
  if (path === 'forgot')
    return requestReset(
      String(body.email || '')
        .trim()
        .toLowerCase()
        .slice(0, 254),
    );
  if (path === 'reset') {
    const result = await resetPassword(body.token, body.password);
    res.setHeader('Set-Cookie', clearSessionCookie(req));
    return result;
  }
  if (path === 'membership') return membership((await currentUser(req))?.id);
  if (path === 'activity') return activity(await currentUser(req), body.name);
  if (path === 'diagnostic') {
    const { games, stats } = await importGames(String(body.username || ''));
    const recent = games.filter(
      (g) => ['rapid', 'blitz'].includes(g.timeClass) && g.pgn && g.rated && g.endTime,
    );
    const track = recent.some((g) => g.timeClass === 'rapid') ? 'rapid' : 'blitz';
    const shortlist = recent.filter((g) => g.timeClass === track).slice(0, 5);
    return { track, stats, games: shortlist, sample: await preview(shortlist) };
  }
  if (path === 'debrief') return debrief(body);
  const u = await requireUser(req);
  if (path === 'jobs') return { jobs: await readJobs(u.id) };
  if (path === 'program' || path === 'simulation') {
    if (!(await membership(u.id)).access) fail('Personal Coach required.', 402);
    const { state } = await getState(u.id);
    if (!state?.games?.length) return { empty: true };
    const jobs = await readJobs(u.id);
    for (const row of jobs) {
      const game = state.games.find((g) => g.id === row.id && g.color === row.color);
      if (game && row.analysis) game.analysis = row.analysis;
    }
    if (path === 'program') return program(state);
    return { scenario: selectScenario(state) };
  }
  return accountAction(path, u, body, req, res);
}
