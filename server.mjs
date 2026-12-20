import { setupJobs, startWorker, saveSnapshot } from './lib/jobs.mjs';
import { setupAccounts, membership } from './lib/membership.mjs';
import { personalTip } from './lib/personal.mjs';
import { endpoints, limited } from './lib/api-v1.mjs';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { landing } from './public/landing/live.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeFen } from './lib/stockfish.mjs';
import { Chess } from 'chess.js';
import { opponent, maiaReady } from './lib/opponent.mjs';
import { inspect, teach, cue, explain, moveTip } from './lib/instructor.mjs';
import { intervention } from './public/coaching.js';
import { analyzeGame } from './lib/game-analysis.mjs';
import { initDb } from './lib/db.mjs';
import {
  register,
  login,
  logout,
  currentUser,
  hasSessionCookie,
  requireUser,
  getState,
  updateProfile,
  clearSessionCookie,
} from './lib/auth.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');
const port = Number(process.env.PORT || 3000);

// Generate the public, fully styled opening position once per process.
// Hash routes are client-side, so the browser selects the initial view before paint.
const readAsset = (name) => fs.readFile(path.join(publicDir, name), 'utf8');
const [shell, pieceStyles, landingStyles] = await Promise.all([
  readAsset('index.html'),
  readAsset('vendor/assets/chessground.cburnett.css'),
  readAsset('landing/live.css'),
]);
const template = `<style>${pieceStyles}
${landingStyles}</style>
  <div id="stage"><main class="coach">${landing()}</main></div>`;
// Keep the guest headline and board in place even when fonts arrive late.
async function inlineFont(name, weight, file) {
  const bytes = await fs.readFile(path.join(publicDir, file));
  const type = path.extname(file).slice(1);
  return `@font-face{font-family:${name};font-weight:${weight};src:url(data:font/${type};base64,${bytes.toString('base64')})}`;
}
const firstPaintFonts = await Promise.all([
  inlineFont('Display', '700', 'landing/oswald.woff'),
  inlineFont('DM', '100 1000', 'vendor/dm-sans.woff2'),
  inlineFont('Score', '400', 'landing/dm-mono.woff'),
]);
function pageVariant(guest) {
  const body = Buffer.from(
    shell
      .replace('<!--LANDING-->', () => template)
      .replace('<!--FIRST_PAINT_FONTS-->', guest ? '<style>' + firstPaintFonts.join('') + '</style>' : '')
      .replace('data-guest="false"', 'data-guest="' + guest + '"'),
  );
  return { body, gzip: gzipSync(body) };
}
const guestPage = pageVariant(true);
const sessionPage = pageVariant(false);
function serveIndex(req, res) {
  const page = hasSessionCookie(req) ? sessionPage : guestPage;
  const gzip = (req.headers['accept-encoding'] || '').split(',').some((x) => x.trim() === 'gzip');
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'private, no-store',
    vary: 'Cookie, Accept-Encoding',
    ...(gzip ? { 'content-encoding': 'gzip' } : {}),
  });
  res.end(gzip ? page.gzip : page.body);
}

const json = (res, status, body) => {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(body));
};

async function readJson(req, maxBytes = 3_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Request too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

async function chessComImport(username) {
  const clean = username.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,50}$/i.test(clean)) throw new Error('Invalid Chess.com username');
  const headers = { 'User-Agent': 'ChessCoachMVP/0.1 (personal training app)' };
  const [profileRes, statsRes, archivesRes] = await Promise.all([
    fetch(`https://api.chess.com/pub/player/${encodeURIComponent(clean)}`, { headers }),
    fetch(`https://api.chess.com/pub/player/${encodeURIComponent(clean)}/stats`, { headers }),
    fetch(`https://api.chess.com/pub/player/${encodeURIComponent(clean)}/games/archives`, { headers }),
  ]);
  if (profileRes.status === 404) throw new Error('Chess.com user not found');
  if (!profileRes.ok || !statsRes.ok || !archivesRes.ok) throw new Error('Chess.com API request failed');
  const [profile, stats, archivesJson] = await Promise.all([
    profileRes.json(),
    statsRes.json(),
    archivesRes.json(),
  ]);
  const archives = archivesJson.archives || [];
  const selected = archives.slice(-3).reverse();
  const games = [];
  for (const archive of selected) {
    const r = await fetch(archive, { headers, signal: AbortSignal.timeout(12000) });
    if (!r.ok) continue;
    const data = await r.json();
    for (const g of (data.games || []).slice().reverse()) {
      if (games.length >= 150) break;
      if (g.rules && g.rules !== 'chess') continue;
      const isWhite = (g.white?.username || '').toLowerCase() === clean;
      const me = isWhite ? g.white : g.black;
      const opp = isWhite ? g.black : g.white;
      games.push({
        id: g.uuid || `${g.end_time}-${games.length}`,
        url: g.url,
        pgn: g.pgn,
        timeClass: g.time_class,
        timeControl: g.time_control,
        endTime: g.end_time,
        color: isWhite ? 'white' : 'black',
        rating: me?.rating ?? null,
        opponent: opp?.username || 'Unknown',
        opponentRating: opp?.rating ?? null,
        result: me?.result || '',
        rated: !!g.rated,
      });
    }
    if (games.length >= 150) break;
  }
  return { profile, stats, games };
}

const mime = {
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

let ready = false;
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      if (req.headers['sec-fetch-site'] === 'cross-site' && req.method !== 'GET')
        return json(res, 403, { error: 'Open the app to continue.' });
      if (limited(req, url.pathname))
        return json(res, 429, { error: 'Too many requests. Retry in one minute.' });
      if (url.pathname.startsWith('/api/v1/')) {
        const path = url.pathname.slice(8);
        try {
          return json(res, 200, await endpoints(req, res, path, readJson, chessComImport));
        } catch (err) {
          if (path === 'debrief')
            return json(res, 422, { error: 'Cannot verify this line. Check your move or retry.' });
          if (path === 'diagnostic')
            return json(res, 422, { error: 'Check your Chess.com username or try again later.' });
          if (!err.statusCode) console.error('API error', path, err.name);
          return json(res, err.statusCode || 500, {
            error: err.statusCode ? err.message : 'Service unavailable. Please retry.',
          });
        }
      }
    }
    if (url.pathname === '/health')
      return json(res, 200, {
        ok: true,
        service: 'chess-coach',
        version: 4,
        api: 1,
        maia: maiaReady(),
        engine: ready,
      });
    if (url.pathname === '/api/auth/me' && req.method === 'GET') {
      try {
        const user = await currentUser(req);
        return json(res, 200, { user });
      } catch (err) {
        return json(res, 500, { error: err.message || 'Account lookup failed' });
      }
    }
    if (url.pathname === '/api/auth/register' && req.method === 'POST') {
      try {
        const body = await readJson(req, 100_000);
        const result = await register(req, {
          email: body.email,
          password: body.password,
          displayName: body.displayName,
        });
        res.setHeader('Set-Cookie', result.cookie);
        return json(res, 201, { user: result.user });
      } catch (err) {
        return json(res, 400, { error: err.message || 'Registration failed' });
      }
    }
    if (url.pathname === '/api/auth/login' && req.method === 'POST') {
      try {
        const body = await readJson(req, 100_000);
        const result = await login(req, { email: body.email, password: body.password });
        res.setHeader('Set-Cookie', result.cookie);
        return json(res, 200, { user: result.user });
      } catch (err) {
        return json(res, 401, { error: err.message || 'Login failed' });
      }
    }
    if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
      try {
        await logout(req);
      } catch {}
      res.setHeader('Set-Cookie', clearSessionCookie(req));
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/account/state' && req.method === 'GET') {
      try {
        const user = await requireUser(req);
        const row = await getState(user.id);
        return json(res, 200, {
          revision: row.revision,
          state: row.state || {},
          updated_at: row.updated_at || null,
        });
      } catch (err) {
        return json(res, err.statusCode || 500, { error: err.message || 'State lookup failed' });
      }
    }
    if (url.pathname === '/api/account/state' && req.method === 'PUT') {
      try {
        const user = await requireUser(req);
        const body = await readJson(req, 24_000_000);
        if (body.userId && body.userId !== user.id)
          return json(res, 409, { error: 'Account changed. Reload before syncing.' });
        const { access } = await membership(user.id);
        const row = await saveSnapshot(user.id, body.state || {}, body.revision, access);
        return json(res, 200, { ok: true, revision: row.revision, updated_at: row.updated_at });
      } catch (err) {
        return json(res, err.statusCode || 500, { error: err.message || 'State save failed' });
      }
    }
    if (url.pathname === '/api/account/profile' && req.method === 'PATCH') {
      try {
        const user = await requireUser(req);
        const body = await readJson(req, 100_000);
        const updated = await updateProfile(user.id, {
          displayName: body.displayName,
          goals: body.goals,
          chesscomUsername: body.chesscomUsername,
        });
        return json(res, 200, { user: updated });
      } catch (err) {
        return json(res, err.statusCode || 400, { error: err.message || 'Profile update failed' });
      }
    }
    if (url.pathname === '/api/account/chesscom' && req.method === 'POST') {
      try {
        const user = await requireUser(req);
        const body = await readJson(req, 100_000);
        const username = String(body.username || user.chesscom_username || '').trim();
        if (!username) throw new Error('Enter a Chess.com username');
        const imported = await chessComImport(username);
        const updated = await updateProfile(user.id, { chesscomUsername: username });
        return json(res, 200, { user: updated, ...imported });
      } catch (err) {
        return json(res, err.statusCode || 400, { error: err.message || 'Chess.com connection failed' });
      }
    }
    if (url.pathname === '/api/chesscom') {
      const username = url.searchParams.get('username') || '';
      try {
        return json(res, 200, await chessComImport(username));
      } catch (err) {
        return json(res, 400, { error: err.message || 'Import failed' });
      }
    }

    if (url.pathname.startsWith('/api/') && req.method === 'POST') {
      try {
        const o = await readJson(req);
        const send = (x) => json(res, 200, x);
        switch (url.pathname) {
          case '/api/analyze-game':
            return send(
              await analyzeGame({
                pgn: o.pgn,
                username: o.username,
                color: o.color,
                rating: o.rating,
                offset: o.offset,
                chunk: !!o.chunk,
              }),
            );
          case '/api/opponent-move':
            return send(await opponent(o));
          case '/api/coach':
            return send(await teach(o));
          case '/api/analyze-position':
            return send(await analyzeFen(o.fen, { depth: 12, multiPv: 3 }));
          case '/api/compare':
          case '/api/coach-gate': {
            if (['assessment', 'ask_only'].includes(o.mode) && url.pathname === '/api/coach-gate')
              return send({ shouldIntervene: false });
            const d = await inspect({
              fen: o.fenBefore || o.fen,
              uci: o.lastMoveUci || o.uci,
              rating: o.rating,
              history: o.history,
              depth: url.pathname === '/api/compare' ? 14 : 11,
            });
            const { shouldIntervene, error } = intervention(o.mode, o.history?.moves?.length || 0, d);
            const hint = cue(d, o.rating >= 1800);
            return send({
              decision: d,
              shouldIntervene,
              errorMove: error,
              classification: d.classification,
              cpLoss: d.cpLoss,
              hint,
              explanation: explain(d),
              prompt:
                o.student || d.uncertain
                  ? personalTip(d, o.student, error)
                  : error || !d.playedMove || (!d.uncertain && d.classification === 'mistake')
                    ? hint
                    : moveTip(d),
            });
          }
        }
      } catch (e) {
        return json(res, 422, { error: e.message });
      }
    }
    if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Unavailable' });
    if (url.pathname === '/' || url.pathname === '/index.html') return serveIndex(req, res);
    const filePath = path.join(publicDir, url.pathname);
    if (!filePath.startsWith(publicDir)) return json(res, 403, { error: 'Forbidden' });
    try {
      const body = await fs.readFile(filePath);
      res.writeHead(200, {
        'content-type': mime[path.extname(filePath)] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(body);
    } catch {
      return serveIndex(req, res);
    }
  } catch (err) {
    json(res, 500, { error: err.message || 'Server error' });
  }
});

async function startServer() {
  if (process.env.DATABASE_URL) {
    await initDb();
    await setupJobs();
    await setupAccounts();
    startWorker();
    console.log('Account database ready');
  } else {
    console.warn('DATABASE_URL not configured; account features disabled');
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`Chess Coach listening on ${port}`);
    analyzeFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', { depth: 6, multiPv: 1 })
      .then((r) => {
        ready = !!r.bestmove;
        console.log('Stockfish ready', ready);
      })
      .catch((err) => console.error('Stockfish self-test failed:', err.message));
  });
}

startServer().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
