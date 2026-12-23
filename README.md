# Aftereval

Full post-game chess review, right in Chrome. A local Chrome Manifest V3 extension for reviewing finished standard Chess.com games. The unpacked extension is in **dist**. No server, API key or account connection is required.

## Load and try it

1. Open `chrome://extensions` in Chrome 127 or newer. Enable **Developer mode** and click **Load unpacked**. Select the **dist** folder containing manifest.json.
2. Pin Aftereval, open its popup and save your Chess.com username. Reload any Chess.com tabs that were open during installation.
3. Select a recent game, or use **+ Paste PGN** with [the included example](test/sample.pgn). A quick check is `1. f3 e5 2. g4 Qh4# 0-1`. Use only finished games with a final result.
4. After a game, Aftereval looks for the visible game-over dialog. With the game tab active in the focused window, it asks Chrome to open the popup. The checkmark stays on the toolbar until you open the detected game, import a PGN or dismiss the reminder.
5. Click **Analyze** when the exact game is in the public archive. If the archive lags, use **Check again** or **Analyze from PGN**. For private or bot games paste the PGN. If the game-over UI changes or the dialog never appears, open Aftereval manually.
6. Switch between five built-in themes (**Studio Charcoal**, **Archival Linen**, **Slate Nordic**, **Espresso & Walnut**, and **Midnight Graphite**) from either the popup or the review dock; your preference persists locally and stays synced live across open views.

## Explore a game

- Use **← / →** or the navigation buttons to step through moves. **Home / End** jump to the start or end. **F** flips the board. Clicking or dragging on the graph always selects an original game position.
- Click a piece and a destination, or drag it. Following the recorded move advances the mainline. Any other legal move creates a temporary variation. For promotion, choose a piece on the board.
- In a variation the green arrow suggests the **next** move for the side to play. The bar and score evaluate this position. The graph stays on the original game at the branch point. On the mainline the arrow compares the played move with the engine’s choice from the previous position.
- Step back and play a different continuation to branch again. Use **[ / ]**, the adjacent arrows or the move buttons in the variation panel to switch alternatives. **Mainline** or **Esc** returns to the original branch point. Use the temporary line buttons to revisit your ideas until you close or reload the tab.
- **Saved** reopens original games offline. Existing reviews update their labels from stored evaluations on first open. Older scores lack the second move's identity, so the new near-tie rule applies only where that information is available.

## Implementation

- [Detector](src/detect.js) watches for game-over UI on game routes, without editing the page or reading moves. [Background worker](src/background.js) handles the reminder, badge and tab opening. No engine, PGN or board analysis runs in a Chess.com page.
- [Archive client](src/archive.js) requests only Chess.com's [public API](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it) with credentials omitted. It checks up to three recent monthly archives for ten games. The [popup](src/popup.js) matches by game type and numeric ID. It does not guess from the latest game.
- [Game parser](src/game.js) uses chess.js for legal moves and positions. V1 supports standard starting positions and rejects missing or unfinished results. An imported PGN is user-supplied and its result cannot be independently verified. [Storage](src/library.js) keeps in-progress imports in session storage. The most recent 100 completed reviews, including PGNs, remain in local extension storage along with the username and reminder state. Removing the extension clears its data.
- [Review session](src/session.js) streams scores into the [review controller](src/review.js). The [mainline engine](src/engine.js) and [variation scheduler](src/variation-engine.js) use the same [Stockfish.js 19 Lite protocol helper](src/uci.js). A full review requests two lines with a 16 MiB hash and a budget of 18,000 nodes or 38 ms per position. Matching scores from the same search depth avoids comparing incomplete iterations.
- [Variations](src/variation.js) store legal continuations in memory by mainline ply. Exploration starts one additional worker on demand, searches one position at a time for about 140 ms, skips superseded requests and reuses recent results. A terminal position needs no search. Branches never enter the saved PGN or analysis.
- [Classifications](src/classify.js) measure changes in expected score from the mover's perspective. Only a continuous opening prefix can earn Book. A single legal reply earns Forced. Close engine alternatives can share Best. The special labels account for critical alternatives, legal captures and immediate material recovery, opponent mistakes and forced mates. These are independent estimates. Shallow analysis and the limited exchange calculation can miss tactics. See [credits](static/NOTICE.txt) for engine, rules, pieces and opening data.

## Development

Use Node.js 24 and npm. Run `npm ci`, then `npm run build`. Reload Aftereval in Chrome after rebuilding. Only the single-threaded Lite engine and its WASM binary are copied from the larger development package.

Run `npm run typecheck` to check the JavaScript sources and `npm test` for parser, engine, classification, variation, cache and archive tests. For the extension smoke test run `npx playwright install chromium --no-shell` once, then `npm run smoke`. This launches an isolated Chromium profile, simulates the Chess.com page and archive, checks the actual popup context and badge, and exercises the real extension views and bundled engine. Screenshots go to `test-output/`. It never plays a game or signs into Chess.com.
