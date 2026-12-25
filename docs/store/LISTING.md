# Chrome Web Store Listing — Aftereval

Copy-paste-ready reference for every tab in the Chrome Web Store Developer Dashboard.
Facts are grounded in version `1.1.0` (`static/manifest.json`).

---

## 1. Store Listing Tab

### Extension Name
```text
Aftereval
```

### Short Summary (46 / 132 characters — matches `static/manifest.json`)
```text
Full post-game chess review, right in Chrome.
```

### Detailed Description (Plain Text — Copy/Paste into CWS)
> Note: The Chrome Web Store strips Markdown formatting. Paste the plain-text block below as written.

```text
Aftereval brings full post-game chess review directly into Chrome, powered by Stockfish 19 running 100% locally in your browser. Review completed Chess.com games or any pasted PGN with accuracy scores, phase ratings, move classifications, tactical continuations, and interactive variation lines—with no account login, API key, or external analysis server.

PRIVATE & LOCAL BY DESIGN
• Stockfish 19 Lite (WebAssembly) runs entirely on your device.
• No accounts, no ads, no analytics, no telemetry, and no remote analysis servers.
• Public game lookups use unauthenticated GET requests to api.chess.com with no cookies or credentials sent.
• Automatic detection checks for a game-over dialog. The optional keyboard command opens Share and reads the finished game's PGN for local review.

KEY FEATURES
• Accuracy & Estimated Game Rating: Weighted win-probability accuracy (0–100) for White and Black, plus overall and phase-by-phase (Opening, Middlegame, Endgame) rating estimates.
• 11 Move Classifications: Brilliant, Great, Best, Excellent, Good, Book, Forced, Inaccuracy, Mistake, Miss, and Blunder. Click any category in the Review breakdown to jump straight to those moves.
• Always-Visible Evaluation Graph: Scrub or click along the graph to jump to any mainline position while switching between the Review and Moves tabs.
• Show Best / Show Why / Show Line: Auto-play tactical continuations on critical moves with Pause/Resume, Replay, and Stop controls inside a variation branch without modifying your mainline game.
• Interactive Variations: Drag or click pieces at any position to test "what-if" lines with live on-demand Stockfish arrows and evaluation updates.
• One-Click Chess.com Workflow & PGN Import: Enter a public Chess.com username to browse recent completed games (up to the 10 most recent from the last 3 monthly archives), get a badge prompt when a game finishes, or import any standard PGN directly with Import Game.
• Offline Review Library: Automatically caches your last 100 completed reviews locally so you can reopen them offline anytime.
• 5 Synced Themes: Studio Charcoal, Archival Linen, Slate Nordic, Espresso & Walnut, and Midnight Graphite, synced live between the popup and review tab.

KEYBOARD SHORTCUTS
• Alt+A on a finished Chess.com game: Import from Share and start review (configurable in Chrome).
• Left / Right Arrow: Step backward or forward (mainline or variation)
• Home / Up Arrow and End / Down Arrow: Jump to start or end (or branch origin / end)
• F: Flip the board
• [ / ]: Switch between sibling variation lines
• Esc: Return to mainline (or close the promotion picker)
• Ctrl+Enter / Cmd+Enter (in Import Game): Start analysis immediately

LIMITATIONS
• Supports standard completed chess games from the starting position only (1-0, 0-1, 1/2-1/2). Chess960 and custom starting FENs are not currently supported.
• Local single-thread Stockfish 19 Lite analysis (18,000 nodes / 38 ms per ply) is fast and practical, though shallower than cloud engine servers.
• Requires Chrome 127 or newer.

OPEN SOURCE & CREDITS
Aftereval is free and open-source software licensed under GPL-3.0.
Source code: https://github.com/Jaynik-S/Aftereval
Issues & support: https://github.com/Jaynik-S/Aftereval/issues

Includes Stockfish.js 19.0.2 (GPLv3), Burnett chess pieces via Lichess cburnett (GPLv2+), chess.js 1.4.0 (BSD-2-Clause), and opening sequences from lichess-org/chess-openings (CC0 1.0).

Aftereval is an independent open-source project and is not affiliated with, sponsored by, or endorsed by Chess.com.
```

### Store Metadata
- **Primary Category:** `Games` *(CWS groups extensions under categories such as Tools, Productivity, Lifestyle, Fun / Games — if `Games` is not shown in the Extensions category dropdown, select `Fun` or `Tools` as the closest match).*
- **Language:** `English`
- **Official / Homepage URL:** `https://github.com/Jaynik-S/Aftereval`
- **Support URL:** `https://github.com/Jaynik-S/Aftereval/issues`

### Visual Assets Manifest (`docs/store/` & `static/`)
| Asset File | Required Dimensions | Status / Notes |
| --- | --- | --- |
| `static/icon128.png` | `128 × 128` PNG | Store icon (already in repo) |
| `docs/store/01-review-moves.png` | `1280 × 800` PNG (or JPEG, no alpha) | Screenshot 1: Main review tab with board, eval bar/graph, best-move arrow, and move list |
| `docs/store/02-review-summary.png` | `1280 × 800` PNG | Screenshot 2: Review summary tab with accuracy, phase ratings, and move totals |
| `docs/store/03-breakdown-expanded.png` | `1280 × 800` PNG | Screenshot 3: Expanded classification breakdown synced to board & eval graph |
| `docs/store/04-show-continuation.png` | `1280 × 800` PNG | Screenshot 4: Show Best / Show Line tactical continuation playback |
| `docs/store/05-themes-variations.png` | `1280 × 800` PNG | Screenshot 5: Interactive variation line + alternate theme showcase (e.g., Archival Linen) |
| `docs/store/promo-small-440x280.png` | `440 × 280` PNG (required for featuring) | Small promo tile |
| `docs/store/promo-marquee-1400x560.png` | `1400 × 560` PNG (optional) | Marquee promo tile |

---

## 2. Privacy Practices Tab

### Single Purpose Description
```text
Aftereval provides local, in-browser post-game analysis and review for completed standard chess games imported from a user-supplied PGN, the finished game's Share dialog on keyboard command, or Chess.com's public archives.
```

### Permission Justifications

**`storage`**
```text
Used exclusively for local extension state: chrome.storage.local stores the user's optional Chess.com username, selected theme ID, temporary game-over notification markers, the last 10 imports, and up to 100 completed game reviews for offline viewing (restricted to TRUSTED_CONTEXTS). chrome.storage.session holds temporary shortcut errors and passes an unanalyzed PGN/URL to the review tab until analysis completes so PGNs never appear in tab URLs.
```

**`host_permissions`: `https://api.chess.com/*`**
```text
Used only to send unauthenticated GET requests (credentials: 'omit', cache: 'no-store') to Chess.com's Public Data API (https://api.chess.com/pub/player/<username>/games/...) to retrieve recent completed standard games and locate a finished game after the user enters a Chess.com username. No cookies, credentials, or auth tokens are sent.
```

**Content scripts: `https://www.chess.com/*`, `https://chess.com/*`**
```text
Automatic detection sends a game-over page pathname to the local background worker. On keyboard command, the content script checks for a final result or matching game-over dialog, uses the Share controls and passes the exported PGN and URL to the worker for local validation and review. It does not access credentials or cookies.
```

### Remote Code Question
- **Answer:** `No, I am not using Remote code`
- **Explanation (if prompted):** All JavaScript, CSS, SVG assets, chess.js, opening data, and the Stockfish 19 Lite WebAssembly engine (`stockfish-19-lite-single.js` / `.wasm`) are bundled locally inside the extension package. The manifest CSP enforces `script-src 'self' 'wasm-unsafe-eval'`.

### Data Usage Disclosures & Limited Use Certifications
Check only what accurately reflects the local-only behavior:

- **Does the extension collect or transmit user data to remote servers?**
  - **No** data is sent to the developer or any analytics/tracking service.
  - The extension handles the following **locally** (disclose transparently under **Website content** / **User-provided text** if you prefer conservative disclosure, or leave unchecked if strictly referencing *off-device transmission*—see CWS inline tooltip for your current form version):
    - **Chess.com username** (voluntarily entered by the user; sent only in the path of unauthenticated public `GET` requests to `https://api.chess.com/pub/player/<username>/games/...` with `credentials: 'omit'`).
    - **Page pathname on Chess.com game-over** (kept strictly local between `detect.js`, background worker, and popup; never leaves the browser except as a lookup inside the user's own public archive).
    - **Manually imported and shortcut-exported PGNs** (processed and cached strictly locally).
- **Do NOT check:** Personally identifiable info (passwords, emails, addresses), Health, Financial, Authentication, Personal communications, Location, Web history (across sites), User activity monitoring/clicks/keystrokes.
- **Certifications (check all 3 Limited Use boxes):**
  - [x] I do not sell or transfer user data to third parties, outside of the approved use cases.
  - [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
  - [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.

### Privacy Policy URL
```text
https://github.com/Jaynik-S/Aftereval/blob/main/PRIVACY.md
```

---

## 3. Test Instructions Tab (For CWS Reviewers — Zero Login Required)

Copy/paste into the reviewer notes field:

```text
No account, login, or API key is required to test Aftereval.

TEST 1 — Quick PGN Analysis (no network needed)
1. Click the Aftereval toolbar icon to open the popup.
2. Click "+ Import Game".
3. Paste this short game and click "Analyze PGN" (or press Ctrl+Enter):
   1. f3 e5 2. g4 Qh4# 0-1
4. A new review tab opens and runs Stockfish 19 Lite locally in WebAssembly. Verify the evaluation bar/graph, move list, Review summary (accuracy & phase ratings), and move classification breakdown.
5. Repeat with the Opera Game PGN to see tactical continuations ("Show Best" / "Show Line"):
   [Event "Paris"]
   [White "Morphy, Paul"]
   [Black "Duke Karl / Count Isouard"]
   [Result "1-0"]

   1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0
6. On move 16. Qb8+ or earlier critical moves, click "Show Line" / "Show Best" to watch the variation auto-play. Press Esc to return to the mainline.

TEST 2 — Public Chess.com Username Lookup (no login needed)
1. Open the Aftereval popup and click "Set username".
2. Enter the public username: hikaru
3. Save. Aftereval fetches the player's recent completed standard games via unauthenticated GET requests to https://api.chess.com/pub/player/hikaru/games/archives.
4. Click any completed game row to launch a full local Stockfish review.

TEST 3 — Offline Saved Library & Theme Switcher
1. Reopen the Aftereval popup and switch to the "Saved" tab.
2. Verify previously analyzed games appear and reopen instantaneously offline without re-running analysis.
3. Change the theme selector (e.g., from Studio Charcoal to Archival Linen) and confirm both the popup and open review tab update live.
```

---

## 4. Distribution & Pre-Submit Checklist

- [ ] **Build & Package:** Run `npm run package` to produce `release/aftereval-1.1.0.zip`.
- [ ] **Upload Package:** Upload `release/aftereval-1.1.0.zip` in the Developer Dashboard.
- [ ] **Manifest Check:** Confirm `manifest.json` version is `1.1.0`, `minimum_chrome_version` is `127`, and `description` matches the Store Listing short summary.
- [ ] **Privacy Policy Live:** Verify `https://github.com/Jaynik-S/Aftereval/blob/main/PRIVACY.md` is pushed and publicly accessible (HTTP 200) on `main`.
- [ ] **Visual Assets Uploaded:** Upload `static/icon128.png`, the five `1280 × 800` screenshots, and `promo-small-440x280.png` (plus optional `promo-marquee-1400x560.png`).
- [ ] **Account — Contact Email Verification:** Verify the developer contact email in the Chrome Web Store **Account** tab (must be verified before publishing).
- [ ] **Account — Trader / Non-Trader Declaration:** Complete the required EU Digital Services Act (DSA) Trader / Non-Trader status declaration in the **Account** tab.
- [ ] **Distribution Visibility:** Choose **Public** (or **Unlisted** for initial smoke testing), confirm regions, and submit for review.
