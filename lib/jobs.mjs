import { randomUUID } from 'node:crypto';
import { pool } from './db.mjs';
import { analyzeGame, summarize } from './game-analysis.mjs';

export async function setupJobs() {
  await pool.query(`
 ALTER TABLE user_state ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 0;
 CREATE TABLE IF NOT EXISTS review_jobs (
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, game_id text NOT NULL,
 game jsonb NOT NULL, report jsonb, failed boolean DEFAULT false, tries int DEFAULT 0,
 lease uuid, available timestamptz DEFAULT now(), created timestamptz DEFAULT now(),
 PRIMARY KEY(user_id,game_id));
 CREATE INDEX IF NOT EXISTS review_ready ON review_jobs(available) WHERE failed=false AND available IS NOT NULL;
 `);
}

// Snapshot and queue membership commit together. Engine workers never write a user's snapshot.
export async function saveSnapshot(id, state, revision, background) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await db.query(
      `UPDATE user_state SET state=$2::jsonb, updated_at=clock_timestamp(), revision=revision+1
  WHERE user_id=$1 AND ($3::bigint IS NULL OR revision=$3) RETURNING revision,updated_at`,
      [id, JSON.stringify(state), revision ?? null],
    );
    if (!result.rowCount)
      throw Object.assign(Error('Another device saved changes. Reload to sync.'), { statusCode: 409 });
    const pending = new Set(state.pending || []);
    const games = background
      ? (state.games || [])
          .filter((g) => pending.has(g.id) && g.pgn && ['white', 'black'].includes(g.color))
          .map(({ id, pgn, color, rating }) => ({ id, pgn, color, rating }))
      : [];
    if (
      games.length > 400 ||
      games.some(
        (g) =>
          typeof g.id !== 'string' || g.id.length > 150 || typeof g.pgn !== 'string' || g.pgn.length > 150000,
      )
    )
      throw Object.assign(Error('Queue up to 400 standard games at once.'), { statusCode: 422 });
    await db.query('DELETE FROM review_jobs WHERE user_id=$1 AND NOT(game_id=ANY($2::text[]))', [
      id,
      games.map((g) => g.id),
    ]);
    if (games.length)
      await db.query(
        `INSERT INTO review_jobs(user_id,game_id,game,available)
   SELECT $1,g->>'id',g,clock_timestamp() FROM jsonb_array_elements($2::jsonb) g
   ON CONFLICT (user_id,game_id) DO UPDATE SET game=excluded.game,report=NULL,tries=0,failed=false,lease=NULL,available=now()
   WHERE review_jobs.game IS DISTINCT FROM excluded.game`,
        [id, JSON.stringify(games)],
      );
    await db.query('COMMIT');
    if (games.length) startWorker();
    return result.rows[0];
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    db.release();
  }
}

export async function readJobs(id) {
  const r = await pool.query(
    `SELECT game_id AS id,game->>'color' AS color,failed,tries,
 CASE WHEN available IS NULL THEN report ELSE NULL END AS analysis,
 (report->>'analyzedMoves')::int AS done,(report->>'total')::int AS total
 FROM review_jobs WHERE user_id=$1 ORDER BY created,game_id`,
    [id],
  );
  return r.rows;
}

export async function advance(engine = analyzeGame) {
  const lease = randomUUID();
  const {
    rows: [j],
  } = await pool.query(
    `UPDATE review_jobs SET lease=$1, available=now()+interval '2 minutes'
 WHERE (user_id,game_id)=(SELECT user_id,game_id FROM review_jobs
 WHERE NOT failed AND available<=now() ORDER BY (report IS NULL), available FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`,
    [lease],
  );
  if (!j) return false;
  const start = Date.now();
  try {
    const prior = j.report?.moves || [];
    const chunk = await engine({ ...j.game, chunk: true, offset: prior.length });
    const moves = prior.concat(chunk.moves);
    const report = { ...chunk, moves, ...(chunk.complete ? summarize(moves) : {}) };
    report.criticalPositions = chunk.complete ? report.criticalPositions.slice(0, 12) : [];
    await pool.query(
      `UPDATE review_jobs SET report=$2,lease=NULL,tries=0,
    available=CASE WHEN $3 THEN NULL ELSE now() END WHERE lease=$1`,
      [lease, report, chunk.complete],
    );
    console.log(
      JSON.stringify({
        event: 'review',
        ms: Date.now() - start,
        positions: chunk.moves.length,
        complete: chunk.complete,
      }),
    );
  } catch {
    await pool.query(
      `UPDATE review_jobs SET tries=tries+1,failed=tries>=2,lease=NULL,
    available=now()+interval '10 seconds'*(tries+1) WHERE lease=$1`,
      [lease],
    );
    console.warn('review_chunk_failed');
  }
  return true;
}

// One drain per process. A commit during the empty check schedules another pass.
// An empty queue must not keep an otherwise idle Railway service awake.
let running = false,
  wake = false,
  timer;
export function startWorker() {
  clearTimeout(timer);
  if (running) {
    wake = true;
    return;
  }
  running = true;
  drain();
}
async function drain() {
  wake = false;
  let wait = null;
  try {
    if (await advance()) wait = 80;
    else {
      const next = await pool.query(`SELECT extract(epoch FROM (min(available)-now()))*1000 AS delay
        FROM review_jobs WHERE NOT failed AND available IS NOT NULL`);
      const delay = next.rows[0].delay;
      if (delay != null) wait = Math.max(250, Math.min(120000, Number(delay)));
    }
  } catch {
    console.error('review_worker_unavailable');
    wait = 10000;
  } finally {
    running = false;
    if (wake || wait != null) timer = setTimeout(startWorker, wake ? 80 : wait).unref();
  }
}
