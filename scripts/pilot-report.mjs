// Aggregate only. Do not extract games, identities, questions or private coaching notes.
import { pool } from '../lib/db.mjs';
try {
  if (!process.env.DATABASE_URL) throw Error('Set DATABASE_URL');
  const [events, cohorts, plans] = await Promise.all([
    pool.query(`select name,count(*) as events,count(distinct user_id) as accounts
   from coach_events where occurred>=now()-interval '28 days' group by name order by name`),
    pool.query(`with weekly as (
   select u.id, u.created_at,
    bool_or(e.occurred<u.created_at+interval '7 days') as first_week,
    bool_or(e.occurred>=u.created_at+interval '21 days' and e.occurred<u.created_at+interval '28 days') as fourth_week
    from users u left join coach_events e on u.id=e.user_id and e.name in ('practice','complete','lesson')
    where u.created_at>=now()-interval '90 days' group by u.id)
   select date_trunc('week',created_at) cohort,count(*) enrolled,
   count(*) filter(where created_at<=now()-interval '7 days') eligible_7d,
   count(*) filter(where created_at<=now()-interval '7 days' and first_week) trained_7d,
   count(*) filter(where created_at<=now()-interval '28 days') eligible_28d,
   count(*) filter(where created_at<=now()-interval '28 days' and fourth_week) trained_week_four
   from weekly group by cohort order by cohort`),
    pool.query(`select plan,status,cancel_pending,count(*) from memberships group by 1,2,3`),
  ]);
  console.table(events.rows);
  console.table(cohorts.rows);
  console.table(plans.rows);
} finally {
  await pool.end();
}
