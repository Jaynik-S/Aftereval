<div align="center">
  <img src="static/icon128.png" alt="Aftereval icon" width="72" height="72">
  <h1>Aftereval</h1>
  <p><strong>Free, unlimited post-game chess review in Chrome — a seamless local alternative to Chess.com Diamond Game Review.</strong></p>
  <p>
    <a href="#quick-start">Quick Start</a> ·
    <a href="#what-you-get">Features</a> ·
    <a href="#controls">Controls</a> ·
    <a href="#how-it-works">How It Works</a> ·
    <a href="#license--credits">License</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Chrome-127%2B-4285F4?logo=googlechrome&logoColor=white" alt="Chrome 127+">
    <img src="https://img.shields.io/badge/Stockfish-19%20Lite%20WASM-18271B" alt="Stockfish 19 Lite WASM">
    <img src="https://img.shields.io/badge/License-GPL--3.0-3E7D4A" alt="License: GPL-3.0">
  </p>
</div>

<p align="center">
  <img src="docs/assets/hero-review.png" alt="Aftereval reviewing Fischer vs Spassky Game 6 in Studio Charcoal theme with eval bar, eval graph, accuracy strip, move badge, best-move arrow, and move list" width="100%">
</p>

## Why Aftereval?

Chess.com limits free accounts to **1 Game Review per day** unless you pay for a **Diamond membership**. **Aftereval** gives you that full post-game review workflow on **every single game—completely free, with no account login, API key, or external server.**

Finish a game on Chess.com, click **Analyze** when the popup appears, and get instant **Stockfish 19** analysis running 100% locally in your browser: accuracy scores, estimated game ratings, move classifications, tactical continuations, and interactive variation lines—plus offline caching for your last 100 reviews.

---

## What You Get

### Game Review Summary & Clickable Move Breakdown
- **Accuracy (0–100):** Weighted win-probability accuracy for White and Black.
- **Estimated Game Rating:** Overall rating plus **Opening, Middlegame, and Endgame** phase breakdowns (works on unrated PGNs and short games too).
- **Interactive Move Totals:** Counts for all 11 move types (**Brilliant, Great, Best, Excellent, Good, Book, Forced, Inaccuracy, Mistake, Miss, Blunder**). Click any category to see its moves and jump straight to that position on the board.
- **Always-Visible Eval Graph:** Stays pinned at the top across both tabs; opens on **Review** briefly (2.5s) before smoothly transitioning to **Moves**.

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/review-summary.png" alt="Review tab with White and Black accuracy, estimated game rating across Opening, Middlegame, and Endgame, and move breakdown totals" width="100%">
      <p align="center"><sub><strong>Review Summary</strong> — Accuracy, phase ratings, and totals</sub></p>
    </td>
    <td width="50%">
      <img src="docs/assets/breakdown-expanded.png" alt="Expanded Best category showing White moves with 5. Bg5 selected and synced to the board and eval graph" width="100%">
      <p align="center"><sub><strong>Clickable Breakdown</strong> — Expand a category and jump to any move</sub></p>
    </td>
  </tr>
</table>

### Show Best & Show Why Continuations
- **Auto-Play Key Tactics:** Click **Show Best**, **Show Why**, or **Show Line** on critical moves (**Blunder, Mistake, Miss, Inaccuracy, Brilliant, Great**) to watch the engine's continuation play out step by step.
- **No Noise on Obvious Moves:** Automatically skips trivial 1-move hanging pieces, simple trades, mate-in-1, and quiet shuffles—and stops cleanly at checkmate or once the tactic resolves.
- **Full Playback Control:** **Pause / Resume**, **Replay**, and **Stop** directly inside a variation branch without touching your mainline game.

<p align="center">
  <img src="docs/assets/show-continuation.png" alt="Show Line auto-playing the Opera Game 16. Qb8+ queen sacrifice into 16... Nxb8 17. Rd8# checkmate inside a variation branch" width="88%">
  <br><sub><strong>Show / Play</strong> — Auto-playing the Opera Game's <code>16. Qb8+</code> sacrifice to checkmate</sub>
</p>

### Seamless Workflow, Free Branching & 5 Themes
- **Automatic Game Detection:** Watches for Chess.com's game-over dialog, pulls the finished game from the public API, and opens your review in one click—or import any game with **+ Import Game**.
- **Interactive Variations:** Drag or click pieces anywhere to test "what-if" lines with live on-demand Stockfish arrows and eval-bar updates; mainline stats stay untouched.
- **5 Synced Themes:** **Studio Charcoal**, **Archival Linen**, **Slate Nordic**, **Espresso & Walnut**, and **Midnight Graphite**—synced live between popup and review tab.

<table>
  <tr>
    <td width="66%">
      <img src="docs/assets/variation-light-theme.png" alt="Interactive variation 38... h5 in Archival Linen light theme with live +M1 Qh7# arrow" width="100%">
      <p align="center"><sub><strong>Interactive Branches & Light Themes</strong> — Live eval and arrows in Archival Linen</sub></p>
    </td>
    <td width="34%">
      <img src="docs/assets/popup.png" alt="Aftereval popup showing Finished Game Detected banner, Analyze button, Recent and Saved tabs, and Paste PGN" width="100%">
      <p align="center"><sub><strong>One-Click Popup</strong> — Auto-detected games, Saved cache & PGN import</sub></p>
    </td>
  </tr>
</table>

---

## Quick Start

**Requirements:** Google Chrome 127+ and Node.js 24+ (to build `dist/`).

```bash
git clone <repo-url>
cd Aftereval
npm ci
npm run build
```

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select **`dist/`**.
2. Pin **Aftereval**, open its popup, and enter your **Chess.com username** (reload open Chess.com tabs once).
3. Finish a game and click **Analyze**. Aftereval checks the current UTC month first and fetches older history only as needed.

Use **+ Import Game** to paste a Chess.com game link or finished PGN. **Analyze from clipboard** accepts either format. A link like `https://www.chess.com/game/190728462400` identifies the game. Aftereval looks for the moves locally and in the configured player's current UTC month and up to two older public archives. It never opens the pasted URL.

### Analyze a finished game with Alt+A

With a numbered Chess.com game open and its final result visible, press **Alt+A**. Aftereval opens **Share → PGN**, reads the exported text, closes the dialog it opened and starts a local review in a new tab. It leaves your clipboard unchanged and works without a configured username or public archive lookup. If the popup has focus, dismiss it first.

Open the username settings in Aftereval and select **Customize** to change the shortcut in `chrome://extensions/shortcuts`. If Chrome shows **Unassigned**, choose an available key combination there.

This shortcut automates Chess.com's interface and reads page content. [Chess.com's extension guidelines](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it) restrict automation and scraping. You can leave the shortcut unassigned and manually import the PGN. Manual import also works if the game has no numbered link, Share is unavailable or the site layout changes.

For a standalone import, use **+ Import Game** with [`test/sample.pgn`](test/sample.pgn) or `1. f3 e5 2. g4 Qh4# 0-1`. The last 10 imports are available locally in **Recent** even without a username. A matching Chess.com game link lets Aftereval combine an import with its public archive entry.

---

## Controls

| Input | Action |
| --- | --- |
| `Alt+A` | Import from Share on a finished Chess.com game |
| `←` / `→` | Step backward / forward (mainline or variation) |
| `Home` / `↑` · `End` / `↓` | Jump to start / end (or branch origin / end) |
| `F` | Flip board |
| `[` / `]` | Switch between sibling variation lines |
| `Esc` | Return to mainline (or close promotion picker) |
| **Drag / click pieces** | Advance mainline or start a temporary variation |
| **Click / drag eval graph** | Jump to any mainline position |

---

## How It Works

```mermaid
flowchart LR
  A["Chess.com Game / PGN"] --> B["Popup & Public API"]
  B --> C["chess.js Parser"]
  C --> D["Stockfish 19 Lite WASM"]
  D --> E["Classifications, Stats & Tactics"]
  E --> F["Review UI & Local Cache"]
```

- **Local & Private:** Automatic detection only checks for a game-over dialog. The keyboard command uses [`src/share.js`](src/share.js) to read a completed PGN on demand. Stockfish runs in the review tab.
- **Fast Engine Pipeline:** [`src/engine.js`](src/engine.js) and [`src/uci.js`](src/uci.js) run Stockfish 19 Lite WASM (`MultiPV = 2`, 18,000 nodes / 38 ms per ply), capturing both top lines and full PVs in a single pass.
- **Modular Analysis:** [`src/classify.js`](src/classify.js) classifies moves, [`src/stats.js`](src/stats.js) computes accuracy and phase ratings, [`src/continuation.js`](src/continuation.js) filters and auto-plays tactical sequences, and [`src/variation-engine.js`](src/variation-engine.js) runs an on-demand worker (~140 ms) when you explore branches.
- **Offline Storage:** [`src/library.js`](src/library.js) keeps your last 100 completed reviews in `chrome.storage.local` so you can reopen them offline anytime.

<details>
<summary><strong>Development, testing & limitations</strong></summary>

| Command | Purpose |
| --- | --- |
| `npm run build` | Bundle extension & Stockfish 19 Lite WASM into `dist/` |
| `npm run typecheck` | Type-check `src/` via `tsc -p jsconfig.json` |
| `npm test` | Run unit tests (`test/*.test.js`) |
| `npm run smoke` | Build and run end-to-end Playwright Chromium extension tests (`scripts/smoke.js`) |

First smoke run requires: `npx playwright install chromium --no-shell`.

**Limitations:** Standard finished games from the starting position only (`1-0`, `0-1`, `1/2-1/2`; no Chess960/custom FENs). Local WASM estimates (18k nodes/ply) are fast and practical, though shallower than cloud servers.

</details>

---

## License & Credits

Licensed under the **[GNU General Public License v3.0](LICENSE)** (`GPL-3.0-only`).

Third-party components (see [`static/NOTICE.txt`](static/NOTICE.txt)):
- **[Stockfish.js 19.0.2](https://github.com/nmrugg/stockfish.js)** (lite single-thread WASM) — GPLv3
- **Burnett chess pieces** via [Lichess `cburnett`](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett) — GPLv2+
- **[chess.js 1.4.0](https://github.com/jhlywa/chess.js)** — BSD-2-Clause
- **Opening sequences** via [`lichess-org/chess-openings`](https://github.com/lichess-org/chess-openings) — CC0 1.0

Aftereval is an independent open-source project and is not affiliated with Chess.com.
