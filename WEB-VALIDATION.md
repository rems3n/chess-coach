# Chess Coach web validation

Run npm ci, set DATABASE_URL and STOCKFISH_PATH, then npm start. The existing Dockerfile also provides Maia. Startup initializes the additive Postgres schema. Keep the web service running for background work. No payment or email keys are required for a free preview. The app will charge nobody when BILLING_ENABLED is unset.

## Test the offer

Use your own completed games. On the public page, enter a Chess.com username. This checks a sample from up to five recent rated games, preferring rapid. Before revealing the line, record your plan, confidence and expected reply. Try another move. Choose whether to transfer guest games and lesson notes during registration. An account is required for durable reviews.

In Review, connect or sync the account and wait for the server confirmation before closing the app. Enable automatic import in Profile for the latest 15 rated games when returning after an hour. On an existing account, use Sync latest games for up to 80 games. Guests analyze with the tab open. Stay on one device until the server saves the latest changes. A conflicting write pauses sync and offers a local export. Manual reconciliation is required.

On Today, choose Rapid, set the goal to 1800 and start one lesson. In Play, select Adaptive or move the slider for a fixed frequency. Training and assessment are separate. Test four decisions in Train → Game simulator. The original clock is used when known. Expect a new game branch if you depart from the recorded line. Trial results are practice only. Repeated positions and early exits do not count toward independent simulation milestones.

In Progress check weekly activity, decision profile, skills and later games. The most frequent clock by opportunities before the first lesson is matched within the latest 50 eligible games. Comparison requires at least 10 comparable opportunities across three games before and after. These counts describe positions and do not establish a psychological cause, statistical significance or causal improvement. Only dated rated imports count toward transfer. Rapid and blitz have separate records. Some clocks and old imports have incomplete data. The simulator uses Maia's nearest available strength band or limited Stockfish when Maia is absent.

## Product checks

- Run npm test and npm run eval:coach. Run npm run test:ui with Playwright Chromium installed. For the database tests use a disposable PostgreSQL database on 127.0.0.1 only and set COACH_LOCAL_DB_TEST=1. The tests create and remove temporary test accounts. Use no real keys.
- Use npm run --silent audit:lessons to produce 100 reproducible decisions from the bundled open puzzles with legal continuation checks and reviewer fields. Supply a private JSON array of consented positions with fen, move (UCI), rating and focus to replace the sample. Keep private examples and exports out of git. Expert review requires a real reviewer. Reject any factual errors. Target at least 90 useful, appropriate lessons in 100. Do not publish claims of expert equivalence based on the engine checks.
- Run npm run report:pilot against the desired database for aggregated feature events, eligible account cohorts and subscription statuses. Anonymous events count actions, not unique visitors. Monitor review duration, failure counts and API errors in service logs. Compare infrastructure spend with active paying users. Review worker concurrency is one chunk per process. Six player decisions fit in a chunk. Failed chunks back off and stop after three tries. Expired leases are reclaimable. No LLM inference costs are incurred by this flow.
- Validate portrait and landscape layouts on physical iPhone Safari and Android Chrome, including slow connectivity, tab switching, assistive technology, keyboard input, resumption and multiple accounts. Start with 20 adult rapid players. Measure week-one activation and week-four participation separately. A paid four-week pilot with human feedback requires an instructor and explicit commercial approval. Never infer willingness to renew from free usage.

## API contract for future clients

Same-origin JSON over HTTPS. Treat all identifiers as opaque. Current clients use the session cookie from POST /api/auth/register or /api/auth/login in an isolated secure cookie jar. GET /api/auth/me restores a session. POST /api/auth/logout clears it. Back up unsynced data before changing accounts. Store credentials only in the OS credential store. None of the server secrets belong in an app bundle.

| Request | Response or use |
| --- | --- |
| POST /api/v1/diagnostic | username → games, track, stats and a Stockfish-checked sample |
| POST /api/v1/debrief | fen, move, optional prediction and rating → legal played line, comparison and evidence |
| GET /api/v1/program | Current track, stages, opportunity counts, reports, signals, milestones or empty |
| POST /api/v1/simulation | A private scenario for the current account with start FEN, hidden script, original seconds or fallback, target and move limit |
| GET /api/v1/jobs | Per-game progress, retries, failure or completed engine report for the current user |
| GET /api/v1/membership | Server-calculated access, billing state and renewal or end date |
| POST /api/v1/checkout or /portal | Web-only hosted session. Do not build external purchase links into native clients without store review |
| GET /api/v1/export | Account data, current state, queued reports and activity |
| POST /api/v1/delete | Password confirmation removes the account and ends any subscription immediately |
| POST /api/v1/forgot or /reset | Email or one-use token and new password |
| POST /api/v1/activity | Allowlisted event name only. No custom player text |
| GET or PUT /api/account/state | Preserve unknown fields. Send userId, state and latest revision on PUT. On 409 fetch the newer snapshot before reconciling changes |
| POST /api/coach-gate | History, move, effective mode, rating and compact student context → prompt, verified move and intervention decision |
| POST /api/opponent-move | History, position, opponent type and rating → legal UCI move |

The web client uses the same domain logic locally for guests and for immediate interaction. New native clients should consume server program results, keep a local pending journal, preserve the same events, use monotonic local clocks corrected for suspension, and map future store entitlements to the same server access check. StoreKit, Play Billing, push delivery, native builds and store review are separate projects.

## Before taking payment

1. Confirm commercial rights, including Chess.com data use and attribution, Chessground combined-client GPL distribution, piece assets, Maia weights, engines and third-party notices. Obtain review of terms, privacy, support contact, data retention and deletion including backups and payment records. The preview copy is a starting point.
2. Set APP_ORIGIN to the exact HTTPS web origin without a trailing slash. For password recovery configure RESEND_API_KEY and MAIL_FROM with a verified sending domain. Test the email link, single use, 30-minute expiry and session invalidation. Monitor provider errors.
3. In a separate Stripe test environment configure two USD recurring prices matching the page ($14.99 monthly and $119 annually). Set STRIPE_SECRET_KEY, STRIPE_MONTHLY_PRICE, STRIPE_ANNUAL_PRICE and STRIPE_WEBHOOK_SECRET. Configure the customer portal, cancellation, taxes and receipts. Send customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, checkout.session.completed, invoice.paid and invoice.payment_failed to /api/v1/webhook. A redirect does not grant access. The handler verifies the signed raw body, then reads current subscriptions.
4. Only enable BILLING_ENABLED=true in an isolated test deployment first. Exercise successful and failed payments, retries, duplicate notifications, cancellation at period end, subscription expiry, checkout abandonment and account deletion. Paid access gates server-side automatic reviews and program/simulation APIs. Free browser analysis and practice tools remain available. Local browser logic can be inspected and should never be treated as a trusted entitlement boundary. Recheck hosted credentials and never silently enroll preview accounts.
5. Have the owner approve live pricing and provider activation separately. No human coaching tier, instructor hire, recruitment or external messages are activated automatically.
