# Privacy Policy for Aftereval

**Effective date:** December 24, 2026

Aftereval is a local-first Chrome extension for reviewing completed standard chess games. It is designed to keep your data on your device.

## Summary

- **No accounts or logins:** Aftereval does not ask for a password, API key, or Chess.com session.
- **No analytics, ads, or telemetry:** Aftereval does not track usage, collect crash reports, serve ads, or include third-party tracking scripts.
- **No remote analysis servers:** Game parsing and engine analysis run 100% locally in Chrome using the bundled Stockfish 19 Lite WebAssembly (WASM) engine.
- **Strict Content Security Policy:** Extension pages only allow local scripts/WASM and direct connections to `https://api.chess.com`.

## Information Handled

### Chess.com Username
If you choose to enter a Chess.com username in the popup settings, Aftereval uses it solely to send unauthenticated `GET` requests from your browser to Chess.com's public data API (`https://api.chess.com/pub/...`) to list your recent completed standard games and locate newly finished games. Requests are sent with `credentials: 'omit'` and `cache: 'no-store'`, so no cookies, authorization headers, or session tokens are sent.

### Chess.com Game-Over Detection
A lightweight content script (`detect.js`) runs on `https://www.chess.com/*` and `https://chess.com/*` (specifically watching routes matching `/game`, `/live`, `/play`, `/daily`, or `/computer`). Its sole purpose is to detect when a visible end-of-game dialog appears so the extension can offer to review the finished game.

When a dialog is detected, `detect.js` sends only the page pathname (for example, `/game/live/123456789`) to the local background service worker. It **never** reads board positions from the DOM, move lists, player details, credentials, cookies, or page scripts, and it does not modify the page.

### Imported PGNs
Aftereval reads clipboard text only when you click **Analyze from clipboard**. You can also paste text directly or choose or drop a PGN file in the waiting review tab. Validation and analysis run entirely in your browser. Aftereval never uploads PGNs or clipboard contents.

## Local Storage

Aftereval stores data locally inside Chrome:

- **`chrome.storage.local`** (access restricted to `TRUSTED_CONTEXTS`):
  - `username`: the optional Chess.com username you saved.
  - `theme`: your selected color theme ID.
  - `pending` and `lastFinish`: temporary markers used to show the finished-game badge and avoid duplicate notifications for the same game.
  - `imports` holds up to 10 recently imported finished PGNs and their game metadata for the Recent list. These stay on this browser profile across username changes. Newer imports replace older ones.
  - `info:*` and `review:*`: metadata and analysis results for up to your 100 most recently completed game reviews so you can reopen them offline. Older entries beyond 100 are automatically removed.
- **`chrome.storage.session`**:
  - `waiting:*` holds the detected game's URL, timestamp, reminder key and optional username for a waiting review tab until review starts or the browser session ends.
  - Temporary handoff of an unanalyzed PGN/URL between the popup and the review tab (keeping PGNs out of tab URLs). It is removed once analysis is saved to `chrome.storage.local`, and session storage clears when the browser closes.
- **Extension `localStorage`**:
  - `aftereval-theme`: a local mirror of your selected theme ID used during initial page load to prevent a flash of unstyled content.

## Data Sharing, Retention, and Your Control

- **No selling or sharing:** Aftereval does not sell, rent, or transmit your data to the developer or any third party. The only network traffic initiated by Aftereval is your browser's direct, unauthenticated `GET` requests to `https://api.chess.com/pub/...` when you look up or refresh a Chess.com username.
- **Retention & deletion:** Stored reviews remain in local extension storage until evicted by the 100-game limit or deleted by you. You can delete all stored data at any time by clearing Aftereval's extension storage in Chrome settings or by uninstalling the extension.

## Third-Party Services & Non-Affiliation

Fetching recent games relies on Chess.com's Public Data API (`api.chess.com`), which is governed by Chess.com's own privacy policy and terms of service.

Aftereval is an independent open-source project licensed under GPL-3.0 and is **not** affiliated with, sponsored by, or endorsed by Chess.com.

## Changes to This Policy

If Aftereval's data handling changes in a future version, this policy will be updated in the repository with a new effective date.

## Contact / Support

For privacy questions, bug reports, or support, please open an issue on GitHub:
https://github.com/Jaynik-S/Aftereval/issues
