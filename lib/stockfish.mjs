import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { Chess } from 'chess.js';

const candidates = [
  process.env.STOCKFISH_PATH,
  '/usr/games/stockfish',
  '/usr/bin/stockfish',
  'stockfish',
].filter(Boolean);
function enginePath() {
  for (const p of candidates) {
    if (!p.includes('/') || fs.existsSync(p)) return p;
  }
  return 'stockfish';
}

function scoreFromTokens(tokens) {
  const i = tokens.indexOf('score');
  if (i < 0) return null;
  const type = tokens[i + 1];
  const raw = Number(tokens[i + 2]);
  if (!Number.isFinite(raw) || !['cp', 'mate'].includes(type)) return null;
  return { type, value: raw };
}

export function scoreNumber(score) {
  return score?.type === 'cp' && Number.isFinite(score.value) ? score.value : null;
}

export class StockfishSession {
  constructor() {
    this.proc = spawn(enginePath(), [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc.stdin.on('error', (err) => this.#rejectAll(err));
    this.buffer = '';
    this.waiters = [];
    this.proc.stdout.setEncoding('utf8');
    this.proc.stderr.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => this.#consume(chunk));
    this.proc.on('error', (err) => this.#rejectAll(err));
    this.proc.on('exit', (code) => this.#rejectAll(new Error(`Stockfish exited (${code})`)));
  }

  #consume(chunk) {
    this.buffer += chunk;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() || '';
    for (const line of lines) for (const waiter of [...this.waiters]) waiter(line);
  }
  #rejectAll(err) {
    for (const w of this.waiters.splice(0)) w.__reject?.(err);
  }
  send(cmd) {
    if (/[\r\n]/.test(cmd)) throw Error('Invalid command');
    this.proc.stdin.write(cmd + '\n');
  }
  waitFor(predicate, timeoutMs = 12000) {
    return new Promise((resolve, reject) => {
      const fn = (line) => {
        if (predicate(line)) {
          clearTimeout(timer);
          this.waiters = this.waiters.filter((x) => x !== fn);
          resolve(line);
        }
      };
      fn.__reject = (err) => {
        clearTimeout(timer);
        reject(err);
      };
      this.waiters.push(fn);
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((x) => x !== fn);
        reject(new Error('Stockfish timed out'));
      }, timeoutMs);
    });
  }
  async init() {
    this.waiters.push((line) => {
      if (line.startsWith('id name ')) this.name = line.slice(8);
      const range = line.match(/^option name UCI_Elo type spin .*min (\d+) max (\d+)/);
      if (range) this.eloRange = [Number(range[1]), Number(range[2])];
    });
    this.send('uci');
    await this.waitFor((line) => line === 'uciok');
    this.send('setoption name Threads value 1');
    this.send('setoption name Hash value 24');
    this.send('isready');
    await this.waitFor((line) => line === 'readyok');
    return this;
  }
  async analyze(
    fen,
    { depth = 10, multiPv = 3, searchMoves = [], elo = null, movetime = null, history = null } = {},
  ) {
    const check = new Chess(fen);
    if (check.isGameOver()) return { bestmove: null, lines: [] };
    const legal = new Set(check.moves({ verbose: true }).map((m) => m.lan));
    if (!Array.isArray(searchMoves) || searchMoves.some((m) => !legal.has(m)))
      throw Error('Invalid candidate');
    let position = 'position fen ' + check.fen();
    if (history?.moves?.length) {
      const replay = new Chess(history.start);
      const start = replay.fen(),
        path = [];
      for (const u of history.moves) path.push(replay.move(u).lan);
      if (replay.fen() !== check.fen()) throw Error('Position and history disagree');
      position = 'position fen ' + start + ' moves ' + path.join(' ');
    }
    const lines = new Map();
    const collect = (line) => {
      if (!line.startsWith('info ') || !line.includes(' pv ')) return;
      const t = line.trim().split(/\s+/);
      const d = Number(t[t.indexOf('depth') + 1] || 0);
      const m = Number(t[t.indexOf('multipv') + 1] || 1);
      const score = scoreFromTokens(t);
      const pvIndex = t.indexOf('pv');
      if (d && score && pvIndex >= 0) lines.set(m, { multipv: m, depth: d, score, pv: t.slice(pvIndex + 1) });
    };
    this.waiters.push(collect);
    let effectiveElo = null;
    if (elo) {
      if (!this.eloRange || !Number.isFinite(elo)) throw Error('Stockfish rating limit unavailable');
      effectiveElo = Math.max(this.eloRange[0], Math.min(Math.round(elo), this.eloRange[1]));
      this.send('setoption name UCI_LimitStrength value true');
      this.send(`setoption name UCI_Elo value ${effectiveElo}`);
    } else {
      this.send('setoption name UCI_LimitStrength value false');
    }
    this.send(`setoption name MultiPV value ${Math.max(1, Math.min(multiPv, 8))}`);
    this.send('isready');
    await this.waitFor((line) => line === 'readyok');
    this.send(position);
    const moveClause = searchMoves.length ? ` searchmoves ${searchMoves.join(' ')}` : '';
    if (![depth, multiPv, ...[movetime, elo].filter(Boolean)].every(Number.isFinite))
      throw Error('Invalid search budget');
    const go = movetime
      ? `go movetime ${Math.max(50, Math.min(Number(movetime), 5000))}${moveClause}`
      : `go depth ${Math.max(6, Math.min(depth, 18))}${moveClause}`;
    this.send(go);
    const bestLine = await this.waitFor((line) => line.startsWith('bestmove '), 20000);
    this.waiters = this.waiters.filter((x) => x !== collect);
    const bestmove = bestLine.split(/\s+/)[1] || null;
    return { bestmove, effectiveElo, lines: [...lines.values()].sort((a, b) => a.multipv - b.multipv) };
  }
  close() {
    try {
      this.send('quit');
    } catch {}
    setTimeout(() => {
      try {
        this.proc.kill('SIGKILL');
      } catch {}
    }, 150).unref?.();
  }
}

// Serialized lanes keep a long import from starving a live opponent.
const lanes = new Map();
export function withEngine(lane, task) {
  let slot = lanes.get(lane);
  if (!slot) {
    slot = { tail: Promise.resolve(), pending: 0 };
    lanes.set(lane, slot);
  }
  if (slot.pending >= 24) return Promise.reject(Error('Engine busy. Please retry.'));
  slot.pending++;
  const result = slot.tail.then(async () => {
    clearTimeout(slot.idle);
    try {
      if (!slot.engine || slot.engine.proc.exitCode != null || slot.engine.proc.killed) {
        slot.engine = new StockfishSession();
        await slot.engine.init();
      }
      slot.engine.send('ucinewgame');
      return await task(slot.engine);
    } catch (e) {
      slot.engine?.close();
      slot.engine = null;
      throw e;
    } finally {
      slot.pending--;
      slot.idle = setTimeout(() => {
        slot.engine?.close();
        slot.engine = null;
      }, 30000);
      slot.idle.unref();
    }
  });
  slot.tail = result.catch(() => {});
  return result;
}
export function closePool() {
  for (const slot of lanes.values()) {
    clearTimeout(slot.idle);
    slot.engine?.close();
  }
  lanes.clear();
}
export function analyzeFen(fen, options = {}) {
  return withEngine(options.elo ? 'opponent' : 'coach', (e) => e.analyze(fen, options));
}
