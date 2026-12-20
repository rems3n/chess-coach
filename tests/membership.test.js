import test from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { pool, initDb } from '../lib/db.mjs';
import { register, login, currentUser } from '../lib/auth.mjs';
const local =
  process.env.COACH_LOCAL_DB_TEST === '1' &&
  /^postgres(ql)?:\/\/[^/]*@127\.0\.0\.1[:/]/.test(process.env.DATABASE_URL || '');
test(
  'Test provider checkout, duplicate webhooks, entitlement expiry, recovery and session invalidation',
  { skip: !local },
  async (t) => {
    Object.assign(process.env, {
      STRIPE_SECRET_KEY: 'sk_test_stub',
      STRIPE_WEBHOOK_SECRET: 'test_secret',
      BILLING_ENABLED: 'true',
      APP_ORIGIN: 'https://example.test',
      STRIPE_MONTHLY_PRICE: 'monthly_test',
      STRIPE_ANNUAL_PRICE: 'annual_test',
      RESEND_API_KEY: 'test',
      MAIL_FROM: 'test@example.test',
    });
    const api = await import('../lib/membership.mjs');
    const instance = new Stripe('sk_test_stub');
    const fake = (s, n, fn) => t.mock.method(Object.getPrototypeOf(s), n, fn);
    const customer = 'cus_' + Date.now();
    let status = 'active';
    fake(instance.customers, 'create', async () => ({ id: customer }));
    fake(instance.checkout.sessions, 'list', async () => ({ data: [] }));
    fake(instance.checkout.sessions, 'create', async ({ line_items }) => ({ url: line_items[0].price }));
    fake(instance.billingPortal.sessions, 'create', async () => ({ url: 'portal' }));
    fake(instance.subscriptions, 'list', async () => ({
      data: [
        {
          status,
          id: 'sub_test',
          items: {
            data: [{ price: { id: 'annual_test' }, current_period_end: Math.floor(Date.now() / 1000) + 500 }],
          },
        },
      ],
    }));
    await initDb();
    await api.setupAccounts();
    const req = { headers: {} };
    const { user, token } = await register(req, {
      email: customer + '@example.test',
      password: 'test-old-password',
    });
    t.after(async () => {
      await pool.query('DELETE FROM users WHERE id=$1', [user.id]);
      await pool.end();
    });
    req.headers.cookie = 'cc_session=' + token;
    assert.equal((await api.membership(user.id)).access, false);
    assert.equal((await api.accountAction('checkout', user, { plan: 'annual' })).url, 'annual_test');
    assert.equal((await api.accountAction('portal', user, {})).url, 'portal');
    const payload = JSON.stringify({ type: 'customer.subscription.updated', data: { object: { customer } } });
    const sig = instance.webhooks.generateTestHeaderString({
      payload,
      secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    await assert.rejects(api.webhook(payload, 'invalid'), /Invalid signature/);
    await api.webhook(payload, sig);
    await api.webhook(payload, sig);
    assert.equal((await api.membership(user.id)).paid, true);
    status = 'canceled';
    await api.webhook(payload, sig);
    assert.equal((await api.membership(user.id)).access, false);
    let link;
    t.mock.method(globalThis, 'fetch', async (url, opts) => {
      link = JSON.parse(opts.body).text.split('/reset/')[1];
      return { ok: true };
    });
    await api.requestReset(user.email);
    assert.ok(link);
    await api.resetPassword(link, 'new-password');
    await assert.rejects(api.resetPassword(link, 'other-password'), /expired/);
    assert.equal(await currentUser(req), null);
    assert.equal((await login(req, { email: user.email, password: 'new-password' })).user.id, user.id);
  },
);
