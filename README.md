<div align="center">
  <img src="static/icon128.png" alt="Aftereval icon" width="72" height="72">
  <h1>Aftereval</h1>
  <p><strong>Free, unlimited post-game chess review in Chrome — a local alternative to Chess.com Diamond Game Review.</strong></p>
  <p>
    <strong><a href="https://chromewebstore.google.com/detail/aftereval/ijagekelcmhindiakfggiafmafmkldlo">Install from Chrome Web Store ↗</a></strong>
  </p>
  <p>
    <a href="#features">Features</a> ·
    <a href="#quick-start">Quick Start</a> ·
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

https://github.com/user-attachments/assets/ebc14a13-ec07-49c3-b9dc-1e6323262b59

<p align="center">
  <sub>Finish a Chess.com match and press <code>Alt+A</code> (or click <strong>Analyze</strong> in the popup) to open a full Stockfish 19 review — accuracy and estimated phase ratings, clickable move breakdown, Top 3 engine lines, and auto-playing <code>Show Line</code> tactical continuations running 100% locally in Chrome.</sub>
</p>

## Why Aftereval?

Chess.com limits free accounts to **1 Game Review per day** without a **Diamond membership**. **Aftereval** brings the full post-game review workflow to **every game—free, unlimited, and with no account login, API key, or external server.**

Finish a match on Chess.com, press **`Alt+A`** (or click **Analyze** when the popup detects your finished game), and Aftereval opens a full **Stockfish 19** review right in a new Chrome tab: accuracy scores, estimated game ratings, clickable move classifications, step-by-step tactical continuations, live Top 3 engine lines, and offline caching for your last 100 reviews.

---

## Features

- **One-Shortcut Launch & Auto-Detection:** Press **`Alt+A`** on any finished Chess.com game to open your review immediately—or let the popup detect finished matches via the public API, browse **Recent / Saved** reviews, or paste any link/PGN with **+ Import Game**.
- **Review Summary & Clickable Move Breakdown:** Weighted White/Black **Accuracy (0–100)**, **Estimated Game Rating** across **Opening, Middlegame, and Endgame**, an always-visible eval graph, and clickable counts for all 11 move types (**Brilliant, Great, Best, Excellent, Good, Book, Forced, Inaccuracy, Mistake, Miss, Blunder**) that jump straight to each move on the board.
- **Tactical Continuations (`Show Best`, `Show Why`, `Show Line`):** Auto-plays critical engine continuations step by step (`1.25s`/move) with **Pause / Resume**, **Replay**, and **Stop**, automatically skipping trivial trades, hanging-piece captures, and quiet shuffles.
- **Top 3 Moves, Interactive Branching & 5 Synced Themes:** Click any **Top 3 Move** or drag pieces directly on the board to explore "what-if" lines with live on-demand Stockfish arrows and eval-bar updates without touching mainline stats. Switch between **Studio Charcoal**, **Archival Linen**, **Slate Nordic**, **Espresso & Walnut**, and **Midnight Graphite**—synced live across popup and review tabs.

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/review-summary.png" alt="Review tab showing White and Black accuracy, estimated game rating across Opening, Middlegame, and Endgame, and clickable move breakdown totals" width="100%">
      <p align="center"><sub><strong>Review Summary</strong> — Accuracy, phase ratings, and move totals</sub></p>
    </td>
    <td width="50%">
      <img src="docs/assets/variation-light-theme.png" alt="Interactive variation 38... h5 in Archival Linen light theme with live +M1 Qh7# arrow" width="100%">
      <p align="center"><sub><strong>Live Variations & Light Themes</strong> — Archival Linen with on-demand engine arrows</sub></p>
    </td>
  </tr>
</table>

<details>
<summary><strong>More screenshots</strong></summary>

<br>

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/hero-review.png" alt="Aftereval reviewing Fischer vs Spassky Game 6 in Studio Charcoal theme with eval bar, eval graph, accuracy strip, move badge, best-move arrow, and move list" width="100%">
      <p align="center"><sub><strong>Moves View</strong> — Eval bar, graph, Top 3 Moves, and move list</sub></p>
    </td>
    <td width="50%">
      <img src="docs/assets/breakdown-expanded.png" alt="Expanded Best category showing White moves with 5. Bg5 selected and synced to the board and eval graph" width="100%">
      <p align="center"><sub><strong>Clickable Breakdown</strong> — Expand any classification and jump to a move</sub></p>
    </td>
  </tr>
  <tr>
    <td width="64%">
      <img src="docs/assets/show-continuation.png" alt="Show Line auto-playing the Opera Game 16. Qb8+ queen sacrifice into 16... Nxb8 17. Rd8# checkmate inside a variation branch" width="100%">
      <p align="center"><sub><strong>Show / Play</strong> — Auto-playing <code>16. Qb8+</code> to checkmate</sub></p>
    </td>
    <td width="36%">
      <img src="docs/assets/popup.png" alt="Aftereval popup showing Finished Game Detected banner, Analyze button, Recent and Saved tabs, and Paste PGN" width="100%">
      <p align="center"><sub><strong>One-Click Popup</strong> — Auto-detected games & offline cache</sub></p>
    </td>
  </tr>
</table>

</details>

---

## Quick Start

1. Install **[Aftereval from the Chrome Web Store](https://chromewebstore.google.com/detail/aftereval/ijagekelcmhindiakfggiafmafmkldlo)** *(requires Google Chrome 127+)*.
2. Pin **Aftereval** to your Chrome toolbar.
3. Finish a game on Chess.com and press **`Alt+A`** to auto-load your review in a new tab—or open the popup, save your **Chess.com username** (reload open Chess.com tabs once), and click **Analyze** whenever a finished match is detected.

### Build from Source

**Requirements:** Google Chrome 127+ and Node.js 24+ (to build `dist/`).

```bash
git clone https://github.com/Jaynik-S/Aftereval.git
cd Aftereval
npm ci
npm run build
```

Then open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select **`dist/`**.

### Keyboard Shortcut (`Alt+A`)

With a numbered Chess.com game open and its final result visible, press **`Alt+A`**. Aftereval opens **Share → PGN**, reads the exported text, closes the dialog, and launches a local review in a new tab—leaving your clipboard untouched and requiring no configured username or public archive lookup. *(If the extension popup has focus, dismiss it first.)*

To rebind the shortcut, open username settings in the Aftereval popup and click **Customize** (opens `chrome://extensions/shortcuts`). If Chrome shows **Unassigned**, pick any available key combination there.

> **Note on Chess.com guidelines:** The `Alt+A` shortcut automates Chess.com's Share dialog to read page content, and [Chess.com's extension guidelines](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it) restrict automation and scraping. You can leave the shortcut unassigned and use automatic public-API lookup or manual PGN import instead (manual import also serves as a fallback if a game has no numbered link, Share is unavailable, or the page layout changes).

### Importing Games & PGNs

Use **+ Import Game** in the popup to paste a Chess.com game link (e.g. `https://www.chess.com/game/190728462400`) or finished PGN—**Analyze from clipboard** accepts either format. For links, Aftereval resolves the moves locally and from the configured player's current UTC month (plus up to two older public archives) without opening the URL.

To test standalone right away, paste [`test/sample.pgn`](test/sample.pgn) or `1. f3 e5 2. g4 Qh4# 0-1`. Your last 10 imports appear in **Recent** even without a username, and matching Chess.com links merge seamlessly with public archive entries.

---

## Controls

| Input | Action |
| --- | --- |
| `Alt+A` | Auto-load review in a new tab from a finished Chess.com game |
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
  A["Chess.com Match (Alt+A / Popup / PGN)"] --> B["Extension & Public API"]
  B --> C["chess.js Parser"]
  C --> D["Stockfish 19 Lite WASM"]
  D --> E["Classifications, Stats & Tactics"]
  E --> F["Review Tab & Local Cache"]
```

- **Local & Private:** Automatic detection only watches for Chess.com's game-over dialog; the `Alt+A` command uses [`src/share.js`](src/share.js) to read a completed PGN on demand. All Stockfish analysis runs locally inside the review tab.
- **Fast Engine Pipeline:** [`src/engine.js`](src/engine.js) and [`src/uci.js`](src/uci.js) run Stockfish 19 Lite WASM (`MultiPV = 2`, 18,000 nodes / 38 ms per ply), capturing top lines and full PVs in one pass.
- **Modular Analysis:** [`src/classify.js`](src/classify.js) classifies moves, [`src/stats.js`](src/stats.js) computes accuracy and phase ratings, [`src/continuation.js`](src/continuation.js) filters and auto-plays tactical sequences, and [`src/variation-engine.js`](src/variation-engine.js) runs an on-demand worker (~140 ms) as you explore branches.
- **Offline Storage:** [`src/library.js`](src/library.js) caches your last 100 completed reviews in `chrome.storage.local` so you can reopen them offline anytime.

<details>
<summary><strong>Development, testing & limitations</strong></summary>

| Command | Purpose |
| --- | --- |
| `npm run build` | Bundle extension & Stockfish 19 Lite WASM into `dist/` |
| `npm run typecheck` | Type-check `src/` via `tsc -p jsconfig.json` |
| `npm test` | Run unit tests (`test/*.test.js`) |
| `npm run smoke` | Build and run Playwright extension smoke tests (`scripts/smoke.js`, `scripts/shortcut-smoke.js`) |

First smoke run requires: `npx playwright install chromium --no-shell`.

**Limitations:** Standard finished games from the starting position only (`1-0`, `0-1`, `1/2-1/2`; no Chess960/custom FENs). Local WASM analysis (18k nodes/ply) is fast and practical, though shallower than cloud servers.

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
