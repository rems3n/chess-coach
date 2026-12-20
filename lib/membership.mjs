import Stripe from 'stripe';
import crypto from 'node:crypto';
import { pool } from './db.mjs';
import { hashPassword, verifyPassword, clearSessionCookie, getState } from './auth.mjs';
import { readJobs } from './jobs.mjs';

const env = process.env;
const origin = env.APP_ORIGIN || (env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + env.RAILWAY_PUBLIC_DOMAIN : '');
const prices = { monthly: env.STRIPE_MONTHLY_PRICE, annual: env.STRIPE_ANNUAL_PRICE };
const stripe = env.STRIPE_SECRET_KEY
  ? new Stripe(env.STRIPE_SECRET_KEY, { timeout: 10000, maxNetworkRetries: 1 })
  : null;
export const billing = env.BILLING_ENABLED === 'true';
const emailReady = !!(env.RESEND_API_KEY && env.MAIL_FROM && origin.startsWith('https://'));
export const fail = (msg, statusCode = 400) => {
  throw Object.assign(Error(msg), { statusCode });
};
export async function setupAccounts() {
  if (
    billing &&
    !(stripe && prices.monthly && prices.annual && env.STRIPE_WEBHOOK_SECRET && origin.startsWith('https://'))
  )
    throw Error('Missing subscription settings');
  await pool.query(`
 CREATE TABLE IF NOT EXISTS memberships(user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 customer text UNIQUE, subscription text, status text, plan text, until_at timestamptz, cancel_pending boolean DEFAULT false);
 CREATE TABLE IF NOT EXISTS reset_requests(user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 digest text UNIQUE NOT NULL, expires timestamptz NOT NULL);
 DELETE FROM reset_requests WHERE expires<now();
 CREATE TABLE IF NOT EXISTS coach_events(id bigserial PRIMARY KEY, user_id uuid REFERENCES users ON DELETE CASCADE,
 name text NOT NULL, occurred timestamptz DEFAULT now());
 DELETE FROM coach_events WHERE occurred<now()-interval '90 days';
 `);
}
const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
export async function requestReset(email) {
  if (!emailReady) fail('Email recovery is not configured yet.', 503);
  const token = crypto.randomBytes(32).toString('hex');
  const {
    rows: [u],
  } = await pool.query(
    `INSERT INTO reset_requests(user_id,digest,expires)
 SELECT id,$2,now()+interval '30 minutes' FROM users WHERE email=$1
 ON CONFLICT(user_id) DO UPDATE SET digest=excluded.digest,expires=excluded.expires
 WHERE reset_requests.expires<now()+interval '28 minutes' RETURNING user_id`,
    [email, digest(token)],
  );
  if (u)
    void fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: [email],
        subject: 'Reset your Chess Coach password',
        text:
          'Open this link within 30 minutes to set a new password. If you did not request this, ignore this email.\n' +
          origin +
          '/#/reset/' +
          token,
      }),
      signal: AbortSignal.timeout(10000),
    })
      .then((r) => {
        if (!r.ok) throw Error();
      })
      .catch(() => console.error('recovery_email_failed'));
  return { ok: true };
}
export async function resetPassword(token, password) {
  if (
    typeof password !== 'string' ||
    password.length < 8 ||
    password.length > 200 ||
    typeof token !== 'string'
  )
    fail('Use 8 to 200 characters.');
  const { salt, hash } = await hashPassword(password);
  const changed = await pool.query(
    `WITH used AS (DELETE FROM reset_requests WHERE digest=$1 AND expires>now() RETURNING user_id),
 revoke AS (DELETE FROM sessions WHERE user_id IN (SELECT user_id FROM used))
 UPDATE users SET password_hash=$2,password_salt=$3,updated_at=now() WHERE id IN (SELECT user_id FROM used)`,
    [digest(token), hash, salt],
  );
  if (!changed.rowCount) fail('This link is invalid or expired. Request another.');
  return { ok: true };
}

export async function membership(id) {
  const row = id ? (await pool.query('SELECT * FROM memberships WHERE user_id=$1', [id])).rows[0] : null;
  const paid = !!(row?.plan && ['active', 'trialing'].includes(row.status) && row.until_at > new Date());
  return {
    billing,
    paid,
    access: !billing || paid,
    plan: row?.plan,
    until: row?.until_at,
    cancelPending: row?.cancel_pending,
    status: row?.status,
    portal: !!(stripe && row?.customer),
    recovery: emailReady,
  };
}
export async function webhook(raw, sig) {
  if (!stripe || !env.STRIPE_WEBHOOK_SECRET) fail('Unavailable', 404);
  let event;
  try {
    event = stripe.webhooks.constructEvent(raw, sig, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    fail('Invalid signature');
  }
  if (
    ![
      'customer.subscription.created',
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'checkout.session.completed',
      'invoice.paid',
      'invoice.payment_failed',
    ].includes(event.type)
  )
    return { ok: true };
  const customer = event.data.object.customer;
  if (!customer || typeof customer !== 'string') return { ok: true };
  // Read the current subscription under a per-customer lock. Duplicate or reordered webhooks cannot grant stale access.
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const row = (await db.query('SELECT user_id FROM memberships WHERE customer=$1 FOR UPDATE', [customer]))
      .rows[0];
    if (row) {
      const { data } = await stripe.subscriptions.list({ customer, status: 'all', limit: 20 });
      const valid = data.filter((s) => s.items.data.some((i) => Object.values(prices).includes(i.price.id)));
      const sub = valid.find((s) => ['active', 'trialing'].includes(s.status)) || valid[0];
      const item = sub?.items.data.find((i) => Object.values(prices).includes(i.price.id));
      const plan = Object.keys(prices).find((k) => prices[k] && prices[k] === item?.price.id);
      await db.query(
        'UPDATE memberships SET subscription=$2,status=$3,plan=$4,until_at=to_timestamp($5),cancel_pending=$6 WHERE customer=$1',
        [
          customer,
          sub?.id,
          sub?.status,
          plan,
          item?.current_period_end,
          !!(sub?.cancel_at_period_end || sub?.cancel_at),
        ],
      );
    }
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    db.release();
  }
  return { ok: true };
}
export async function accountAction(path, u, body, req, res) {
  const id = u.id;
  const m = await membership(id);
  if (path === 'membership') return m;
  if (path === 'export') {
    const { state } = await getState(id);
    return {
      account: u,
      state,
      analysis: await readJobs(id),
      membership: m,
      activity: (await pool.query('SELECT name,occurred FROM coach_events WHERE user_id=$1', [id])).rows,
    };
  }
  if (path === 'delete') {
    const r = (await pool.query('SELECT * FROM users WHERE id=$1', [id])).rows[0];
    if (
      !r ||
      typeof body.password !== 'string' ||
      !(await verifyPassword(body.password, r.password_salt, r.password_hash))
    )
      fail('Check your password.');
    const customer = (await pool.query('SELECT customer FROM memberships WHERE user_id=$1', [id])).rows[0]
      ?.customer;
    if (customer) {
      if (!stripe) fail('Billing is unavailable. Try again later.', 503);
      await stripe.customers.del(customer);
    }
    await pool.query('DELETE FROM users WHERE id=$1', [id]);
    res.setHeader('Set-Cookie', clearSessionCookie(req));
    return { ok: true };
  }
  if (path === 'checkout' || path === 'portal') {
    if (!stripe || (!billing && path === 'checkout')) fail('Checkout is closed during validation.', 403);
    let customer = (await pool.query('SELECT customer FROM memberships WHERE user_id=$1', [id])).rows[0]
      ?.customer;
    if (path === 'portal') {
      if (!customer) fail('No billing account.');
      return {
        url: (await stripe.billingPortal.sessions.create({ customer, return_url: origin + '/#/profile' }))
          .url,
      };
    }
    if (m.paid || ['past_due', 'unpaid', 'incomplete', 'paused'].includes(m.status))
      fail('Manage your existing plan.');
    if (!Object.hasOwn(prices, body.plan)) fail('Choose monthly or annual.');
    if (!customer) {
      customer = (await stripe.customers.create({ email: u.email }, { idempotencyKey: 'cc-' + id })).id;
      await pool.query('INSERT INTO memberships(user_id,customer) VALUES($1,$2) ON CONFLICT DO NOTHING', [
        id,
        customer,
      ]);
    }
    const pending = await stripe.checkout.sessions.list({ customer, status: 'open', limit: 3 });
    for (const x of pending.data) if (x.mode === 'subscription') await stripe.checkout.sessions.expire(x.id);
    const c = await stripe.checkout.sessions.create(
      {
        customer,
        mode: 'subscription',
        line_items: [{ price: prices[body.plan], quantity: 1 }],
        success_url: origin + '/#/profile',
        cancel_url: origin + '/#/plans',
      },
      { idempotencyKey: 'cc-checkout-' + id + '-' + Math.floor(Date.now() / 10000) },
    );
    return { url: c.url };
  }
  fail('Unknown action', 404);
}
export async function activity(u, name) {
  if (
    ![
      'visit',
      'assessment',
      'result',
      'lesson',
      'practice',
      'simulation',
      'complete',
      'plans',
      'checkout',
      'error',
      'return',
      'signup',
    ].includes(name)
  )
    fail('Invalid event');
  if (env.DATABASE_URL)
    await pool.query('INSERT INTO coach_events(user_id,name) VALUES($1,$2)', [u?.id, name]);
  return { ok: true };
}
