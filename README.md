# Replay

A local Chrome Manifest V3 extension for reviewing finished standard Chess.com games. The unpacked extension is in **dist**. No server, API key or account connection is required.

## Load and try it

1. Open `chrome://extensions` in Chrome 127 or newer. Enable **Developer mode** and click **Load unpacked**. Select the **dist** folder containing manifest.json.
2. Pin Replay, open its popup and save your Chess.com username. Reload any Chess.com tabs that were open during installation.
3. Select a recent game, or use **Paste PGN** with [the included example](test/sample.pgn). A quick check is `1. f3 e5 2. g4 Qh4# 0-1`. Use only finished games with a final result.
4. After a game, Replay looks for the visible game-over dialog. With the game tab active in the focused window, it asks Chrome to open the popup. The checkmark stays on the toolbar until you open the detected game, import a PGN or dismiss the reminder.
5. Click **Analyze** when the exact game is in the public archive. If the archive lags, use **Check again** or **Analyze from PGN**. For private or bot games paste the PGN. If the game-over UI changes or the dialog never appears, open Replay manually.

The full-tab review supports **← / →** for individual moves, **Home / End** for start and finish, and **F** to flip. Click any move or click and drag on the graph. The arrow shows the best alternative from the position before the selected move, including when the played move was best. The bar and chart show the evaluation after the move, from White's perspective. Click **Saved** in the popup to reopen completed reviews offline.

## Implementation

- [Detector](src/detect.js) watches for game-over UI on game routes, without editing the page or reading moves. [Background worker](src/background.js) handles the reminder, badge and tab opening. No engine, PGN or board analysis runs in a Chess.com page.
- [Archive client](src/archive.js) requests only Chess.com's [public API](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it) with credentials omitted. It checks up to three recent monthly archives for ten games. The [popup](src/popup.js) matches by game type and numeric ID. It does not guess from the latest game.
- [Game parser](src/game.js) uses chess.js for legal moves and positions. V1 supports standard starting positions and rejects missing or unfinished results. An imported PGN is user-supplied and its result cannot be independently verified. [Storage](src/library.js) keeps in-progress imports in session storage. The most recent 100 completed reviews, including PGNs, remain in local extension storage along with the username and reminder state. Removing the extension clears its data.
- [Review session](src/session.js) streams scores to the [board](src/board.js), [graph](src/graph.js) and [review controller](src/review.js). It skips the worker on a cache hit. [Engine](src/engine.js) uses bundled Stockfish.js 19 Lite in a dedicated worker, two principal variations, a 16 MiB hash and a budget of 18,000 nodes or 38 ms per position. Speed and search quality vary with hardware, game length and browser load.
- [Classifications](src/classify.js) are local estimates. They consider opening sequences through 14 plies, changes in expected score, the gap to a second choice, material offered and missed opportunities. Quick searches can miss tactics. These labels are independent of Chess.com's proprietary review. See [credits](static/NOTICE.txt) for engine, rules, pieces and opening data.

## Development

Use Node.js 24 and npm. Run `npm ci`, then `npm run build`. Reload Replay in Chrome after rebuilding. Only the single-threaded Lite engine and its WASM binary are copied from the larger development package.

Run `npm test` for parser, scoring, material and public archive tests. For the extension smoke test run `npx playwright install chromium --no-shell` once, then `npm run smoke`. This launches an isolated Chromium profile, simulates the Chess.com page and archive, checks the actual popup context and badge, and exercises the real extension views and bundled engine. Screenshots go to `test-output/`. It never plays a game or signs into Chess.com.
