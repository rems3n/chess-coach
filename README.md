# Chess Coach

The app teaches decision-making on a playable chessboard. Start at [Today](https://chess-coach-production-9d56.up.railway.app/#/home) or [set up the 1800 plan](https://chess-coach-production-9d56.up.railway.app/#/plan). The latter asks before setting estimates of 1200 blitz and 1500 rapid. Connected ratings take priority.

## Run locally

Use Node 22, npm and Stockfish. Set STOCKFISH_PATH to the executable when it is outside the standard search paths. Run `npm ci` then `npm start`. The server listens on port 3000 by default. The prestart step assembles browser assets from the locked dependencies. The Dockerfile builds the production engines including Maia. For local Maia play, point MAIA_DIR to a folder with lc0 and the three maia-N.pb.gz networks. Without those files the selector offers Stockfish opponents.

Set DATABASE_URL to a PostgreSQL connection for accounts. The app initializes its account tables on startup. Guests can play and train locally without a database. Signed-in progress uses the existing user_state table. A device stores small profiles in local storage and larger ones in IndexedDB. Finish sync before changing devices. Concurrent edits are not merged.

## Teaching and playing

- chess.js validates legal moves, board history, promotion, PGN and game results. The match clock continues in the background. Practice can pause. Coaching and takebacks are suppressed during a match.
- Stockfish runs in separate serialized lanes for play, live coaching and review. The server verifies lines against the actual position. Review processes up to six student decisions per request and persists the cursor. Keep the app open for the queue to advance. Reopening resumes queued work. Old reports need **Analyze all** before they count toward the new baseline.
- Game analysis evaluates the played move even when it falls outside the leading variations. Scores are comparable from the same side. Forced mate is stored separately. Search depth and disagreement are recorded. Finite depth can still miss a resource. Puzzle and game ratings are separate scales.
- The board coach handles structured chess questions, including candidates, pins, defenders, legal checks, previous decisions, mate and training focus. Explanations and audio use legal lines and board features. Legacy provider modules and prompts remain for reference. Neither the serving path nor the scheduled smoke suite requires an API key.
- Progress separates rapid and blitz. Only completed, fully analyzed, unassisted games starting from the normal board contribute to the baseline. Observations are contextual, for example a miss while a piece was pinned does not prove the pin caused the error. A recurring label requires at least ten opportunities and misses across three games. The two most recent halves show descriptive rates, without a causal claim.
- Today mixes personal examples with unfamiliar problems. Record your expected reply before revealing the continuation. Mark the cause if known. Two different games with the same self-reported cause can change the assignment. Retried and assisted attempts are separate from clean first attempts. Play out a position from either side to test conversion and defense.

## Checks

Run `npm test`, `npx playwright install chromium`, `npm run test:ui` and `npm run eval:coach`. Engine tests require installed engines. To enable the two-account regression, use an isolated disposable PostgreSQL database with COACH_LOCAL_DB_TEST=1. Never use production for that test. Read [the evaluation protocol](evals/README.md) for coverage and limitations.

## Components and attribution

- [Stockfish](https://github.com/official-stockfish/Stockfish) via the Debian package, [LCZero](https://github.com/LeelaChessZero/lc0/tree/v0.30.0) and the [Maia project](https://github.com/CSSLab/maia-chess). Model names indicate the source cohort. No playing-strength equivalence is asserted.
- The 1,312 included exercises come from the [Lichess CC0 puzzle database](https://database.lichess.org/#puzzles). Each stores the original puzzle ID, FEN, moves, rating and a selected theme. The first ply sets up the student's position. Solved problems link to the original.
- [Chessground](https://github.com/lichess-org/chessground), [chess.js](https://github.com/jhlywa/chess.js), [Lucide](https://lucide.dev/), DM Sans and Fraunces via Fontsource. See the upstream projects and installed package notices for their licenses.

## iPhone

See [SwiftUI setup, testing and delivery](docs/iphone.md). The iPhone app shares the production game and coaching session with this website.
