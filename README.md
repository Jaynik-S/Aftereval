<div align="center">
  <img src="static/icon128.png" alt="Aftereval Advantage Pawn icon" width="76" height="76">
  <h1>Aftereval</h1>
  <p><strong>Full post-game chess review, right in Chrome — powered locally by Stockfish 19.</strong></p>
  <p>
    <a href="#quick-start">Quick Start</a> ·
    <a href="#key-features">Key Features</a> ·
    <a href="#controls--shortcuts">Controls</a> ·
    <a href="#how-it-works">How It Works</a> ·
    <a href="#development">Development</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Chrome-127%2B-4285F4?logo=googlechrome&logoColor=white" alt="Chrome 127+">
    <img src="https://img.shields.io/badge/Manifest-V3-3E7D4A" alt="Manifest V3">
    <img src="https://img.shields.io/badge/Engine-Stockfish%2019%20Lite%20WASM-18271B" alt="Stockfish 19 Lite WASM">
  </p>
</div>

<p align="center">
  <img src="docs/assets/hero-review.png" alt="Aftereval game review showing Fischer vs Spassky Game 6 in Studio Charcoal theme with evaluation bar, interactive evaluation graph, accuracy strip, move classification badge, best-move arrow, and move list" width="100%">
</p>

## Overview

Aftereval is a local Chrome Manifest V3 extension for reviewing finished standard Chess.com games—and pasted PGNs—without a backend server, API key, or account login. Every evaluation, move classification, accuracy score, phase rating, tactical continuation, and variation search runs locally inside your browser via bundled Stockfish 19 Lite WASM.

When a Chess.com game finishes, Aftereval detects the visible game-over modal without touching the page DOM or reading live moves, matches the exact game from Chess.com's public archive API, and launches a dedicated review tab. Completed reviews cache locally (up to 100 games) for instant offline reopening.

---

## Key Features

### Game Review Summary & Interactive Move Breakdown
- **Accuracy (0–100):** Volatility- and decided-position-weighted win-probability accuracy blending arithmetic and harmonic means so garbage-time moves in dead-lost positions don't mask early blunders.
- **Estimated Game Rating (Opening, Middlegame, Endgame):** Nonlinear performance Elo grounded by sample-size shrinkage and optional PGN Elo anchors—gracefully showing `—` for unreached phases in short games and working cleanly on unrated PGNs.
- **Expandable 11-Class Move Breakdown:** Totals for **Brilliant**, **Great**, **Best**, **Excellent**, **Good**, **Book**, **Forced**, **Inaccuracy**, **Mistake**, **Miss**, and **Blunder**. Click any non-zero category to expand its exact mainline White and Black moves and click any move chip to jump straight to that position on the board while staying in the Review tab.
- **Smooth Opening Flow:** Opens on the **Review** summary tab with the **evaluation line graph permanently pinned at the top**, then smoothly transitions to the **Moves** view 2.5 seconds after analysis completes (cancelled automatically if you interact early).

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/review-summary.png" alt="Review tab showing White and Black accuracy scores, estimated game rating with Opening, Middlegame, and Endgame breakdown, and move classification totals" width="100%">
      <p align="center"><sub><strong>Review Summary</strong> — Accuracy, phase ratings, and move totals</sub></p>
    </td>
    <td width="50%">
      <img src="docs/assets/breakdown-expanded.png" alt="Expanded Best moves drawer in the Move Breakdown highlighting 5. Bg5 and syncing the chessboard, eval bar, and graph playhead" width="100%">
      <p align="center"><sub><strong>Interactive Breakdown</strong> — Expand any category and jump straight to a move</sub></p>
    </td>
  </tr>
</table>

### Tactical Show / Play Continuations
- **Smart Non-Trivial Filtering:** Offers compact **Show Best**, **Show Why**, and **Show Line** controls inside the selected-move callout for **Blunder, Mistake, Miss, Inaccuracy, Brilliant, and Great** moves—skipping obvious 1-move hanging-piece captures, simple hanging trades, mate-in-1, and quiet positional shuffles.
- **Independent Best & Punishment Lines:** On Blunders and Mistakes, evaluates *what should have been played* (branching before the move) and *how the opponent punishes it* (branching after the move) independently.
- **Natural Stopping Point & Playback Controls:** Auto-plays move by move inside the existing variation system with **Pause / Resume**, **Replay**, and **Stop**, stopping automatically at checkmate or once the tactical exchange settles—never cutting off mid-check or mid-recapture.

<p align="center">
  <img src="docs/assets/show-continuation.png" alt="Show Line playback in the Opera Game auto-playing 16. Qb8+ into 16... Nxb8 17. Rd8# checkmate inside an interactive Exploring variation branch" width="90%">
  <br><sub><strong>Tactical Continuation Playback</strong> — Auto-playing the Opera Game's <code>16. Qb8+</code> queen sacrifice to checkmate inside an interactive branch</sub>
</p>

### Interactive Variation Explorer & Five Live-Synced Themes
- **Free Branching Anywhere:** Click or drag pieces on the board to test alternate ideas, create nested sibling lines, and promote pieces on-board. An on-demand Stockfish worker evaluates your branch with live eval-bar updates and next-move arrows—while leaving the mainline PGN, eval graph, accuracy, ratings, and move counts completely untouched.
- **Five Built-in Themes:** Switch instantly between **Studio Charcoal**, **Archival Linen**, **Slate Nordic**, **Espresso & Walnut**, and **Midnight Graphite** (with monospace move notation) from either the popup or review dock; preferences persist locally and stay synced across open views.
- **Automatic Detection & Offline Library:** Detects finished Chess.com games via toolbar badge/popup, supports **+ Paste PGN** for private or bot games, and reopens up to 100 saved reviews completely offline.

<table>
  <tr>
    <td width="66%">
      <img src="docs/assets/variation-light-theme.png" alt="Interactive variation branch 38... h5 in Archival Linen light theme with live +M1 Qh7# best-move arrow and variation breadcrumb chips" width="100%">
      <p align="center"><sub><strong>Variation Explorer & Light Theme</strong> — Testing <code>38... h5</code> in Archival Linen with live <code>+M1</code> arrow</sub></p>
    </td>
    <td width="34%">
      <img src="docs/assets/popup.png" alt="Aftereval toolbar popup showing Finished Game Detected banner with Analyze button, Recent and Saved tabs, theme selector, and Paste PGN toggle" width="100%">
      <p align="center"><sub><strong>Toolbar Popup</strong> — Auto-detected game, Saved cache, and PGN import</sub></p>
    </td>
  </tr>
</table>

---

## Quick Start

### Prerequisites
- **Google Chrome 127+**
- **Node.js 24+** and **npm** (to build the unpacked extension into `dist/`)

### Build & Load the Extension

```bash
git clone <repo-url>
cd Aftereval
npm ci
npm run build
```

1. Open `chrome://extensions` in Chrome, enable **Developer mode**, and click **Load unpacked**.
2. Select the generated **`dist/`** directory (containing `manifest.json`).
3. Pin **Aftereval** to your Chrome toolbar, open the popup, and save your Chess.com username (reload any already-open Chess.com tabs).

### Try Your First Review
- **From Chess.com:** Finish a standard game (or pick one under **Recent**), then click **Analyze**. If Chess.com's archive lags briefly, click **Check again** or paste the PGN.
- **From a PGN right away:** Click **+ Paste PGN** in the popup and paste [`test/sample.pgn`](test/sample.pgn) (Fischer vs. Spassky Game 6) or a quick test miniature:
  ```pgn
  1. f3 e5 2. g4 Qh4# 0-1
  ```
- **Expected result:** A dedicated review tab opens, streams local Stockfish 19 evaluations into the evaluation graph, shows the Review summary (accuracy, phase ratings, move breakdown), and transitions into the Moves view ready for navigation and exploration.

---

## Controls & Shortcuts

| Control / Shortcut | Action |
| --- | --- |
| `←` / `→` | Step backward / forward along the mainline or active variation |
| `Home` / `↑` · `End` / `↓` | Jump to start / end of mainline (or return to branch origin / end) |
| `F` | Flip board orientation |
| `[` / `]` | Cycle between sibling variation lines at a branch point |
| `Esc` | Cancel promotion picker or exit variation back to the mainline anchor |
| **Click / drag pieces** | Follow the mainline move or create an in-memory variation branch |
| **Click / drag eval graph** | Scrub directly to any mainline ply |
| **Review → Move Breakdown** | Expand any non-zero category and click a move chip to jump straight there |

---

## How It Works

```mermaid
flowchart LR
  A["Chess.com Game Tab / PGN"] --> B["Detector & Popup"]
  B -->|"Public Archive API (no credentials)"| C["Game Parser (chess.js)"]
  C --> D["Stockfish 19 Lite WASM Worker"]
  D -->|"MultiPV=2 scores & PVs"| E["Classifier, Stats & Continuations"]
  E --> F["Review UI, Graph & Variations"]
  E -->|"Up to 100 reviews"| G["chrome.storage.local"]
```

- **Zero Page Interference:** [`src/detect.js`](src/detect.js) watches only for Chess.com's visible game-over dialog on game routes without modifying page UI or scraping moves; [`src/background.js`](src/background.js) manages the toolbar badge, popup prompt, and review tabs.
- **Public Archive & Strict Validation:** [`src/archive.js`](src/archive.js) fetches up to three recent monthly archives from Chess.com's [Published-Data API](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it) with credentials omitted, matching exact game type and numeric ID. [`src/game.js`](src/game.js) parses finished standard games from the initial position using `chess.js`.
- **Fast Local Engine & PV Reuse:** [`src/engine.js`](src/engine.js) and [`src/uci.js`](src/uci.js) run Stockfish 19 Lite (single-threaded WASM) with `MultiPV = 2`, 16 MiB hash, and an 18,000-node / 38 ms budget per position—capturing paired MultiPV depths and full principal variations (`pv`) in one pass.
- **Classifications, Metrics & Tactics:** [`src/classify.js`](src/classify.js) labels moves from mover win-probability changes, legal sacrifice checks, mate transitions, and an opening book prefix (`src/book.txt`). [`src/stats.js`](src/stats.js) derives accuracy, opening/middlegame/endgame phase ratings, and per-label move lists locally with full backward compatibility for cached reviews. [`src/continuation.js`](src/continuation.js) filters trivial 1-move blunders, trims lines to natural stopping points, and drives auto-play through [`src/variation.js`](src/variation.js).
- **On-Demand Branch Engine & Storage:** [`src/variation-engine.js`](src/variation-engine.js) lazily spawns a single warm worker (~140 ms/search, coalescing rapid navigation and caching recent positions) only when you explore branches or extend a legacy cached Show line. [`src/library.js`](src/library.js) stores in-flight imports in `chrome.storage.session` and retains the 100 most recent completed reviews in `chrome.storage.local`.

---

## Development

<details>
<summary><strong>Build, typecheck, unit tests, and Playwright extension smoke suite</strong></summary>

| Command | Description |
| --- | --- |
| `npm ci` | Install exact dependencies (`chess.js`, `stockfish`, `esbuild`, `typescript`, `playwright`) |
| `npm run build` | Bundle extension scripts and copy static assets + Stockfish 19 Lite WASM into `dist/` |
| `npm run typecheck` | Run TypeScript `checkJs` verification (`tsc -p jsconfig.json`) across `src/` |
| `npm test` | Run Node unit test suite (`test/*.test.js`) covering parsing, UCI, classifications, stats, continuations, variations, themes, and archive client |
| `npm run smoke` | Build `dist/` and launch an isolated Chromium profile via Playwright (`scripts/smoke.js`) verifying detection, popup, live Stockfish analysis, Review auto-switch, interactive breakdown, Show/Play playback, variation branching, offline cache & legacy migration, and all 5 themes |

For the first smoke run, install Playwright's Chromium binary once:

```bash
npx playwright install chromium --no-shell
npm run smoke
```

Smoke screenshots are saved to `test-output/` (gitignored). The smoke suite mocks Chess.com responses locally and never signs into or plays on Chess.com.

### Scope & Limitations
- Supports finished standard chess games starting from the standard initial position (`1-0`, `0-1`, `1/2-1/2`); variants (e.g. Chess960) and custom-FEN games are rejected.
- Move classifications, accuracy, and predicted ratings are local estimates based on fast single-threaded WASM analysis (18,000 nodes / 38 ms per position) and may differ from deep cloud engines.
- Imported PGNs are user-supplied; their declared results cannot be independently verified.

</details>

---

## License & Credits

No root `LICENSE` file is currently included in this repository (`package.json` marks the package as `"private": true`). Third-party bundled components and licenses are documented in [`static/NOTICE.txt`](static/NOTICE.txt):

- **[Stockfish.js 19.0.2](https://github.com/nmrugg/stockfish.js)** (lite single-thread WASM) — Stockfish contributors & Nathan Rugg, licensed under **GPLv3** (copied to `dist/GPL-3.0.txt` on build).
- **Chess pieces (`cburnett`)** — Colin M.L. Burnett, SVGs via [Lichess](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett), licensed under **GPLv2+**.
- **[chess.js 1.4.0](https://github.com/jhlywa/chess.js)** — licensed under **BSD-2-Clause** (copied to `dist/chess-js-license.txt` on build).
- **Opening sequences** — adapted from [`lichess-org/chess-openings`](https://github.com/lichess-org/chess-openings) under **CC0 1.0**.

Aftereval is an independent project and is not affiliated with Chess.com.
