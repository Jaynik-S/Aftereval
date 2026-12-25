import {
  ArchiveError,
  createArchiveClient,
  gameUrlsMatch,
  normalizeUsername,
  parseChessComGameUrl,
} from './archive.js';
import { mergeRecent, openSaved, prepareImport, preparePgn, savedReviews } from './library.js';
import { initTheme } from './theme.js';

const archiveClient = createArchiveClient();

const el = {
  pasteToggle: document.getElementById('paste-toggle'),
  refreshBtn: /** @type {HTMLButtonElement} */ (document.getElementById('refresh-btn')),
  settingsToggle: document.getElementById('settings-toggle'),
  settingsLabel: document.getElementById('settings-label'),
  themeSelect: /** @type {HTMLSelectElement | null} */ (document.getElementById('theme-select')),
  statusBanner: document.getElementById('status-banner'),
  settingsPanel: document.getElementById('settings-panel'),
  usernameForm: document.getElementById('username-form'),
  usernameInput: /** @type {HTMLInputElement} */ (document.getElementById('username-input')),
  usernameSave: /** @type {HTMLButtonElement} */ (document.getElementById('username-save')),
  usernameError: document.getElementById('username-error'),
  pendingSection: document.getElementById('pending-section'),
  pendingLabel: document.getElementById('pending-label'),
  pendingId: document.getElementById('pending-id'),
  pendingBody: document.getElementById('pending-body'),
  pendingActions: document.getElementById('pending-actions'),
  pendingError: document.getElementById('pending-error'),
  pgnPanel: document.getElementById('pgn-panel'),
  pgnForm: /** @type {HTMLFormElement} */ (document.getElementById('pgn-form')),
  pgnPendingNote: document.getElementById('pgn-pending-note'),
  pgnInput: /** @type {HTMLTextAreaElement} */ (document.getElementById('pgn-input')),
  pgnError: document.getElementById('pgn-error'),
  pgnCancel: document.getElementById('pgn-cancel'),
  clipboard: document.getElementById('pgn-clipboard'),
  pgnSubmit: /** @type {HTMLButtonElement} */ (document.getElementById('pgn-submit')),
  tabRecent: document.getElementById('tab-recent'),
  tabSaved: document.getElementById('tab-saved'),
  recentCount: document.getElementById('recent-count'),
  savedCount: document.getElementById('saved-count'),
  panelRecent: document.getElementById('panel-recent'),
  panelSaved: document.getElementById('panel-saved'),
  recentContent: document.getElementById('recent-content'),
  savedContent: document.getElementById('saved-content'),
};

const state = {
  username: '',
  pending: null,
  saved: [],
  imports: [],
  monthGames: new Map(),
  archiveUrls: null,
  savedByUrlKey: new Map(),
  savedError: '',
  recent: [],
  recentLoading: false,
  recentError: '',
  pendingGame: null,
  activeTab: 'recent',
  isOpening: false,
  loadSeq: 0,
};

const themeController = initTheme(el.themeSelect);
window.addEventListener('pagehide', () => themeController.destroy());

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined && text !== null) {
    node.textContent = text;
  }
  return node;
}

function setStatus(message, tone = 'info') {
  if (!message) {
    el.statusBanner.hidden = true;
    el.statusBanner.textContent = '';
    el.statusBanner.removeAttribute('data-tone');
    return;
  }
  el.statusBanner.textContent = message;
  el.statusBanner.dataset.tone = tone;
  el.statusBanner.hidden = false;
}

function setFieldError(node, message) {
  if (!message) {
    node.hidden = true;
    node.textContent = '';
    return;
  }
  node.textContent = message;
  node.hidden = false;
}

function getPendingInfo(pending) {
  if (!pending || typeof pending !== 'object') {
    return null;
  }
  if (typeof pending.key !== 'string' || !pending.key) {
    return null;
  }
  const url = typeof pending.url === 'string' ? pending.url : '';
  const at = Number.isFinite(pending.at) ? pending.at : null;
  const parsed = parseChessComGameUrl(url);
  return { key: pending.key, url, at, parsed };
}

function urlKeyFrom(rawUrl) {
  const parsed = parseChessComGameUrl(rawUrl);
  return parsed ? `${parsed.type}:${parsed.id}` : '';
}

function formatTimeClass(tc) {
  if (!tc || typeof tc !== 'string') {
    return '';
  }
  return tc.charAt(0).toUpperCase() + tc.slice(1);
}

function formatTimeControl(tc) {
  if (!tc || typeof tc !== 'string') {
    return '';
  }
  const dailyMatch = /^1\/(\d+)$/.exec(tc);
  if (dailyMatch) {
    const seconds = Number(dailyMatch[1]);
    if (Number.isFinite(seconds) && seconds >= 86400 && seconds % 86400 === 0) {
      return `${seconds / 86400}d`;
    }
    return tc;
  }
  const liveMatch = /^(\d+)(?:\+(\d+))?$/.exec(tc);
  if (liveMatch) {
    const base = Number(liveMatch[1]);
    const inc = Number(liveMatch[2] || '0');
    if (base >= 60 && base % 60 === 0) {
      return `${base / 60}+${inc}`;
    }
    return inc > 0 ? `${base}s+${inc}` : `${base}s`;
  }
  return tc;
}

function formatRelativeTime(timestampMs) {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return '';
  }
  const now = Date.now();
  const diffMs = now - timestampMs;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMs >= 0 && diffMin < 1) {
    return 'Just now';
  }
  if (diffMs >= 0 && diffMin < 60) {
    return `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffMs >= 0 && diffHr < 24) {
    return `${diffHr}h ago`;
  }
  const diffDay = Math.floor(diffHr / 24);
  if (diffMs >= 0 && diffDay === 1) {
    return 'Yesterday';
  }
  if (diffMs >= 0 && diffDay < 7) {
    return `${diffDay}d ago`;
  }
  const date = new Date(timestampMs);
  const currentYear = new Date(now).getFullYear();
  if (date.getFullYear() === currentYear) {
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatResultLabel(result) {
  if (result === '1/2-1/2') {
    return '½-½';
  }
  if (result === '1-0' || result === '0-1') {
    return result;
  }
  return '—';
}

function getPerspective(game, username) {
  if (!username) {
    return { selfColor: null, opponent: null };
  }
  const userLower = username.toLowerCase();
  const whiteName = (game.white?.name || '').toLowerCase();
  const blackName = (game.black?.name || '').toLowerCase();

  if (whiteName === userLower) {
    return { selfColor: 'w', opponent: game.black || { name: 'Black', rating: null } };
  }
  if (blackName === userLower) {
    return { selfColor: 'b', opponent: game.white || { name: 'White', rating: null } };
  }
  return { selfColor: null, opponent: null };
}

function computeOutcome(game, username) {
  const result = game.result;
  const { selfColor } = getPerspective(game, username);

  if (selfColor === 'w') {
    if (result === '1-0') return { label: 'Win', outcome: 'win' };
    if (result === '0-1') return { label: 'Loss', outcome: 'loss' };
    if (result === '1/2-1/2') return { label: 'Draw', outcome: 'draw' };
  }
  if (selfColor === 'b') {
    if (result === '0-1') return { label: 'Win', outcome: 'win' };
    if (result === '1-0') return { label: 'Loss', outcome: 'loss' };
    if (result === '1/2-1/2') return { label: 'Draw', outcome: 'draw' };
  }
  return { label: formatResultLabel(result), outcome: 'neutral' };
}

function formatPlayerTitle(game) {
  const wRating = Number.isFinite(game.white?.rating) ? ` (${game.white.rating})` : '';
  const bRating = Number.isFinite(game.black?.rating) ? ` (${game.black.rating})` : '';
  return `${game.white?.name || 'White'}${wRating} vs ${game.black?.name || 'Black'}${bRating}`;
}

function friendlyErrorMessage(err, fallback) {
  if (err && typeof err.message === 'string' && err.message.trim()) {
    return err.message.trim();
  }
  return fallback;
}

async function readStorage() {
  const { username = '', pending, imports = [] } = await chrome.storage.local.get(['username', 'pending', 'imports']);
  return {
    username: typeof username === 'string' ? username : '',
    pending: getPendingInfo(pending),
    imports: Array.isArray(imports) ? imports : [],
  };
}

async function handleOpenSaved(id, { pendingToMark = null, errorTarget = null } = {}) {
  if (state.isOpening) {
    return;
  }
  state.isOpening = true;
  setStatus('');
  if (errorTarget) {
    setFieldError(errorTarget, '');
  }
  try {
    await openSaved(id, pendingToMark?.key);
    window.close();
  } catch (err) {
    const msg = friendlyErrorMessage(err, 'Could not open this saved review.');
    if (errorTarget) {
      setFieldError(errorTarget, msg);
    } else {
      setStatus(msg, 'error');
    }
  } finally {
    state.isOpening = false;
  }
}

async function prepareLink(text, pending) {
  const lookup = localOnly => archiveClient.resolveGameLink(text.trim(), {
    username: state.username,
    saved: state.saved,
    imports: state.imports,
    recent: state.recent,
    monthGames: state.monthGames,
    archiveUrls: state.archiveUrls,
    pendingUrl: pending?.url,
    localOnly,
  });
  let game = await lookup(true);
  if (!game) {
    // Reuse in-flight archive requests without delaying an offline saved review.
    await refreshInFlight;
    game = await lookup(false);
  }
  if (!game) {
    throw Error('Game not found in your recent archives. Check the username, refresh later, or paste the finished PGN now.');
  }
  return game.pgn ? preparePgn(game.pgn, game.url) : game.id;
}

async function handleOpenPgn(pgn, url, { pendingToMark = null, errorTarget = null, manual = false } = {}) {
  if (state.isOpening) {
    return;
  }
  state.isOpening = true;
  setStatus('');
  if (errorTarget) {
    setFieldError(errorTarget, '');
  }
  el.pgnSubmit.disabled = true;
  try {
    let id;
    if (manual && /^https?:/i.test(pgn.trim())) {
      el.pgnSubmit.textContent = 'Finding…';
      id = await prepareLink(pgn, pendingToMark);
    } else {
      id = manual ? await prepareImport(pgn, pendingToMark) : await preparePgn(pgn, url);
    }
    await openSaved(id, pendingToMark?.key);
    window.close();
  } catch (err) {
    const msg = friendlyErrorMessage(err, 'Could not open this game for review.');
    if (errorTarget) {
      setFieldError(errorTarget, msg);
    } else {
      setStatus(msg, 'error');
    }
  } finally {
    state.isOpening = false;
    el.pgnSubmit.disabled = false;
    el.pgnSubmit.textContent = 'Analyze';
  }
}

async function importClipboard(pending = null) {
  try {
    const pgn = await navigator.clipboard.readText();
    await handleOpenPgn(pgn, '', {
      manual: true, pendingToMark: pending, errorTarget: pending ? el.pendingError : el.pgnError,
    });
  } catch {
    setPgnPanelOpen(true, { focus: true });
    setFieldError(el.pgnError, 'Clipboard access unavailable. Paste the link or PGN here with Ctrl+V or ⌘V.');
  }
}

function setSettingsOpen(open, { focus = false } = {}) {
  if (open && !el.pgnPanel.hidden) {
    setPgnPanelOpen(false);
  }
  el.settingsPanel.hidden = !open;
  el.settingsToggle.setAttribute('aria-expanded', String(open));
  if (open && focus) {
    el.usernameInput.focus();
    el.usernameInput.select();
  }
}

function setPgnPanelOpen(open, { focus = false } = {}) {
  if (open && !el.settingsPanel.hidden) {
    el.settingsPanel.hidden = true;
    el.settingsToggle.setAttribute('aria-expanded', 'false');
  }
  el.pgnPanel.hidden = !open;
  el.pasteToggle.setAttribute('aria-expanded', String(open));
  setFieldError(el.pgnError, '');
  updatePgnPendingNote();
  if (open && focus) {
    el.pgnInput.focus();
  }
}

function updatePgnPendingNote() {
  if (!state.pending) {
    el.pgnPendingNote.hidden = true;
    el.pgnPendingNote.textContent = '';
    return;
  }
  el.pgnPendingNote.textContent = 'Separate import';
  el.pgnPendingNote.hidden = false;
}

function renderHeader() {
  if (state.username) {
    el.settingsLabel.textContent = state.username;
    el.settingsToggle.title = `Chess.com username: ${state.username}`;
  } else {
    el.settingsLabel.textContent = 'Set username';
    el.settingsToggle.title = 'Set Chess.com username';
  }
}

function setActiveTab(tab) {
  state.activeTab = tab === 'saved' ? 'saved' : 'recent';
  const isRecent = state.activeTab === 'recent';

  el.tabRecent.setAttribute('aria-selected', String(isRecent));
  el.tabRecent.tabIndex = isRecent ? 0 : -1;
  el.tabSaved.setAttribute('aria-selected', String(!isRecent));
  el.tabSaved.tabIndex = isRecent ? -1 : 0;

  el.panelRecent.hidden = !isRecent;
  el.panelSaved.hidden = isRecent;
}

function setLoadingChrome(loading) {
  el.refreshBtn.disabled = loading;
  el.refreshBtn.classList.toggle('is-loading', loading);
  el.refreshBtn.setAttribute('aria-busy', String(loading));
}

function buildGameRow(game, { isSaved = false, isPending = false, onClick }) {
  const button = makeEl('button', 'game-row');
  button.type = 'button';
  if (isPending) {
    button.classList.add('is-pending');
  }
  button.title = formatPlayerTitle(game);
  button.addEventListener('click', onClick);

  const left = makeEl('div', 'game-left');
  const { selfColor, opponent } = getPerspective(game, state.username);

  const colorSq = makeEl(
    'span',
    `color-sq ${selfColor === 'w' ? 'color-sq--w' : selfColor === 'b' ? 'color-sq--b' : 'color-sq--neutral'}`
  );
  colorSq.setAttribute('aria-hidden', 'true');
  left.appendChild(colorSq);

  const info = makeEl('div', 'game-info');
  const matchup = makeEl('div', 'game-matchup');

  if (selfColor && opponent) {
    matchup.appendChild(makeEl('span', 'player-name', `vs ${opponent.name || 'Opponent'}`));
    if (Number.isFinite(opponent.rating)) {
      matchup.appendChild(makeEl('span', 'player-rating', String(opponent.rating)));
    }
  } else {
    matchup.appendChild(makeEl('span', 'player-name', game.white?.name || 'White'));
    if (Number.isFinite(game.white?.rating)) {
      matchup.appendChild(makeEl('span', 'player-rating', `(${game.white.rating})`));
    }
    matchup.appendChild(makeEl('span', 'versus', 'vs'));
    matchup.appendChild(makeEl('span', 'player-name', game.black?.name || 'Black'));
    if (Number.isFinite(game.black?.rating)) {
      matchup.appendChild(makeEl('span', 'player-rating', `(${game.black.rating})`));
    }
  }
  info.appendChild(matchup);

  const meta = makeEl('div', 'game-meta');
  const timestamp = Number.isFinite(game.endTime) ? game.endTime : game.savedAt;
  const rel = formatRelativeTime(timestamp);
  const metaParts = [
    formatTimeClass(game.timeClass) || formatTimeControl(game.timeControl),
    rel,
  ].filter(Boolean);
  if (metaParts.length > 0) {
    const metaText = makeEl('span', '', metaParts.join(' · '));
    if (rel && Number.isFinite(timestamp)) {
      metaText.title = new Date(timestamp).toLocaleString();
    }
    meta.appendChild(metaText);
  }
  if (isPending) {
    meta.appendChild(makeEl('span', 'tag tag-pending', 'Detected'));
  }
  if (isSaved) {
    meta.appendChild(makeEl('span', 'tag tag-saved', 'Saved'));
  }
  if (game.reviewId && !game.type) {
    meta.appendChild(makeEl('span', 'tag tag-pending', 'Imported'));
  }
  info.appendChild(meta);

  left.appendChild(info);

  const right = makeEl('div', 'game-right');
  const { label, outcome } = computeOutcome(game, state.username);
  const chip = makeEl('span', 'result-chip', label);
  chip.dataset.outcome = outcome;
  right.appendChild(chip);

  button.appendChild(left);
  button.appendChild(right);
  return button;
}

function renderEmptyState({ title, copy, actions = [] }) {
  const wrap = makeEl('div', 'empty-state');
  wrap.appendChild(makeEl('p', 'empty-title', title));
  if (copy) {
    wrap.appendChild(makeEl('p', 'empty-copy', copy));
  }
  if (actions.length > 0) {
    const row = makeEl('div', 'empty-actions');
    for (const action of actions) {
      const btn = makeEl('button', `btn ${action.variant || 'btn-secondary'} btn-compact`, action.label);
      btn.type = 'button';
      btn.addEventListener('click', action.onClick);
      row.appendChild(btn);
    }
    wrap.appendChild(row);
  }
  return wrap;
}

function renderLoadingRow(text) {
  const row = makeEl('div', 'loading-row');
  row.appendChild(makeEl('span', 'spinner'));
  row.appendChild(makeEl('span', '', text));
  return row;
}

function renderPending() {
  const pending = state.pending;
  if (!pending) {
    el.pendingSection.hidden = true;
    return;
  }

  el.pendingSection.hidden = false;
  el.pendingBody.replaceChildren();
  el.pendingActions.replaceChildren();

  const parsed = pending.parsed;
  el.pendingId.textContent = parsed ? `${parsed.type.toUpperCase()} #${parsed.id}` : '';

  function action(label, handler, classes = 'btn btn-compact btn-secondary') {
    const button = makeEl('button', classes, label);
    button.type = 'button';
    button.addEventListener('click', handler);
    el.pendingActions.appendChild(button);
  }

  const saved = findSavedMatchForPending(pending);
  const game = saved || state.pendingGame;
  el.pendingSection.dataset.state = game ? 'ready' : 'waiting';
  el.pendingLabel.textContent = 'Finished game detected';

  if (game) {
    const matchup = makeEl('div', 'pending-matchup');
    const players = makeEl('span', 'pending-players');
    const { selfColor, opponent } = getPerspective(game, state.username);
    if (selfColor && opponent) {
      players.appendChild(document.createTextNode(`vs ${opponent.name || 'Opponent'}`));
      if (Number.isFinite(opponent.rating)) {
        players.appendChild(makeEl('span', 'pending-rating', ` (${opponent.rating})`));
      }
    } else {
      players.textContent = formatPlayerTitle(game);
    }
    players.title = formatPlayerTitle(game);

    const { label, outcome } = computeOutcome(game, state.username);
    const chip = makeEl('span', 'result-chip', label);
    chip.dataset.outcome = outcome;
    matchup.append(players, chip);

    const colorLabel = selfColor === 'w' ? 'White' : selfColor === 'b' ? 'Black' : '';
    const details = saved
      ? [colorLabel, 'Saved review', formatRelativeTime(saved.savedAt)]
      : [
          colorLabel,
          formatTimeClass(game.timeClass) || formatTimeControl(game.timeControl),
          formatRelativeTime(game.endTime),
        ];
    el.pendingBody.append(matchup, makeEl('div', 'pending-meta', details.filter(Boolean).join(' · ')));

    const opts = { pendingToMark: pending, errorTarget: el.pendingError };
    action(
      'Analyze',
      () => (saved ? handleOpenSaved(saved.id, opts) : handleOpenPgn(game.pgn, game.url, opts)),
      'btn btn-primary btn-hero'
    );
  } else {
    const canLookUp = parsed && state.username;
    if (canLookUp && state.recentLoading) {
      el.pendingBody.append(renderLoadingRow('Checking your public archive…'));
    } else {
      let note = 'This game has no public game ID. Paste its PGN to review it.';
      if (parsed && !state.username) note = 'Save your username to find this game or paste its PGN.';
      if (canLookUp) {
        note =
          state.recentError ||
          'This game is not in your public archive yet. Open Share on Chess.com and copy the PGN.';
      }
      el.pendingBody.append(makeEl('p', 'pending-note', note));
    }
    action('Analyze from clipboard', () => importClipboard(pending), 'btn btn-primary btn-compact');
  }

  action(
    'Dismiss',
    async () => {
      await chrome.runtime.sendMessage({ type: 'dismiss', key: pending.key });
      state.pending = null;
      renderAll();
    },
    'btn btn-quiet'
  );
}

function renderRecent() {
  el.recentContent.replaceChildren();

  if (state.recent.length > 0) {
    el.recentCount.textContent = String(state.recent.length);
    el.recentCount.hidden = false;
  } else {
    el.recentCount.hidden = true;
  }

  if (!state.username && !state.recent.length) {
    el.recentContent.appendChild(
      renderEmptyState({
        title: 'Connect your Chess.com username',
        copy: 'Aftereval lists your latest completed standard games from Chess.com’s public archive.',
        actions: [
          {
            label: 'Set username',
            variant: 'btn-primary',
            onClick: () => setSettingsOpen(true, { focus: true }),
          },
          {
            label: 'Import Game',
            variant: 'btn-secondary',
            onClick: () => setPgnPanelOpen(true, { focus: true }),
          },
        ],
      })
    );
    return;
  }

  if (state.recentLoading && !state.recent.length) {
    el.recentContent.appendChild(renderLoadingRow('Loading recent games…'));
    return;
  }

  if (state.recentError && state.recent.length === 0) {
    el.recentContent.appendChild(
      renderEmptyState({
        title: 'Couldn’t load recent games',
        copy: state.recentError,
        actions: [
          {
            label: 'Retry',
            variant: 'btn-primary',
            onClick: () => refreshAll(),
          },
          {
            label: 'Import Game',
            variant: 'btn-secondary',
            onClick: () => setPgnPanelOpen(true, { focus: true }),
          },
        ],
      })
    );
    return;
  }

  if (state.recent.length === 0) {
    el.recentContent.appendChild(
      renderEmptyState({
        title: 'No completed standard games found',
        copy: `No finished standard chess games for “${state.username}” in the most recent monthly archives.`,
        actions: [
          {
            label: 'Import Game',
            variant: 'btn-primary',
            onClick: () => setPgnPanelOpen(true, { focus: true }),
          },
        ],
      })
    );
    return;
  }

  for (const game of state.recent) {
    const key = urlKeyFrom(game.url);
    const savedMatch = state.savedByUrlKey.get(key) ||
      (game.reviewId && state.saved.find(item => item.id === game.reviewId));
    const isPending = Boolean(state.pending?.url && gameUrlsMatch(game.url, state.pending.url));

    el.recentContent.appendChild(
      buildGameRow(game, {
        isSaved: Boolean(savedMatch),
        isPending,
        onClick: () => {
          const pendingToMark = isPending ? state.pending : null;
          if (savedMatch) {
            handleOpenSaved(savedMatch.id, { pendingToMark });
          } else {
            handleOpenPgn(game.pgn, game.url, { pendingToMark });
          }
        },
      })
    );
  }
}

function renderSaved() {
  el.savedContent.replaceChildren();

  if (state.saved.length > 0) {
    el.savedCount.textContent = String(state.saved.length);
    el.savedCount.hidden = false;
  } else {
    el.savedCount.hidden = true;
  }

  if (state.savedError && state.saved.length === 0) {
    el.savedContent.appendChild(
      renderEmptyState({
        title: 'Couldn’t load saved reviews',
        copy: state.savedError,
        actions: [
          {
            label: 'Retry',
            variant: 'btn-secondary',
            onClick: () => refreshAll(),
          },
        ],
      })
    );
    return;
  }

  if (state.saved.length === 0) {
    el.savedContent.appendChild(
      renderEmptyState({
        title: 'No saved reviews yet',
        copy: 'Open a recent game or import a game to build your local review library.',
        actions: [
          {
            label: 'Import Game',
            variant: 'btn-primary',
            onClick: () => setPgnPanelOpen(true, { focus: true }),
          },
        ],
      })
    );
    return;
  }

  for (const review of state.saved) {
    const isPending = Boolean(
      state.pending?.url && review.url && gameUrlsMatch(review.url, state.pending.url)
    );
    el.savedContent.appendChild(
      buildGameRow(review, {
        isSaved: false,
        isPending,
        onClick: () => {
          handleOpenSaved(review.id, { pendingToMark: isPending ? state.pending : null });
        },
      })
    );
  }
}

function renderAll() {
  renderHeader();
  renderPending();
  renderRecent();
  renderSaved();
  updatePgnPendingNote();
}

function indexSavedReviews(reviews) {
  const byKey = new Map();
  for (const review of reviews) {
    if (!review || typeof review !== 'object') {
      continue;
    }
    const key = urlKeyFrom(review.url);
    if (key && !byKey.has(key)) {
      byKey.set(key, review);
    }
  }
  return byKey;
}

function findSavedMatchForPending(pending) {
  if (!pending?.url) {
    return null;
  }
  const key = urlKeyFrom(pending.url);
  if (key && state.savedByUrlKey.has(key)) {
    return state.savedByUrlKey.get(key);
  }
  return null;
}

let refreshInFlight;
function refreshAll() {
  refreshInFlight = loadGames();
  return refreshInFlight;
}

async function loadGames() {
  const seq = ++state.loadSeq;
  setStatus('');
  setLoadingChrome(true);

  let storageData;
  try {
    storageData = await readStorage();
  } catch (err) {
    if (seq !== state.loadSeq) return;
    setLoadingChrome(false);
    setStatus(friendlyErrorMessage(err, 'Could not read extension storage.'), 'error');
    return;
  }

  if (seq !== state.loadSeq) return;

  const sameUser = state.username === storageData.username;
  state.username = storageData.username;
  state.pending = storageData.pending;
  state.imports = storageData.imports;
  state.monthGames = new Map();
  state.archiveUrls = null;
  setFieldError(el.pendingError, '');
  state.recent = mergeRecent(storageData.imports, sameUser ? state.recent.filter(game => game.type) : []);
  if (document.activeElement !== el.usernameInput) {
    el.usernameInput.value = state.username;
  }

  if (!state.username && el.pgnPanel.hidden) {
    setSettingsOpen(true);
  }

  // Load cached saved reviews first so pending URL match resolves immediately from cache.
  try {
    const reviews = await savedReviews();
    if (seq !== state.loadSeq) return;
    state.saved = Array.isArray(reviews) ? reviews : [];
    state.savedByUrlKey = indexSavedReviews(state.saved);
    state.savedError = '';
  } catch (err) {
    if (seq !== state.loadSeq) return;
    state.saved = [];
    state.savedByUrlKey = new Map();
    state.savedError = friendlyErrorMessage(err, 'Could not read saved reviews.');
  }

  const savedPendingMatch = findSavedMatchForPending(state.pending);
  state.pendingGame = state.recent.find(game => gameUrlsMatch(game.url, state.pending?.url));

  if (!state.username) {
    state.recentLoading = false;
    state.recentError = '';
    renderAll();
    setLoadingChrome(false);
    return;
  }

  state.recentLoading = true;
  state.recentError = '';
  renderAll();

  try {
    const result = await archiveClient.fetchRecentGames(state.username, {
      onCurrentMonth(games) {
        if (seq !== state.loadSeq) return;
        state.recent = mergeRecent(storageData.imports, games);
        state.pendingGame ||= games.find(game => gameUrlsMatch(game.url, state.pending?.url));
        renderAll();
      },
    });
    if (seq !== state.loadSeq) return;

    state.monthGames = result.monthGames;
    if (result.archiveUrls.length > 1) state.archiveUrls = result.archiveUrls;
    state.recent = mergeRecent(storageData.imports, result.games);
    state.recentError = '';

    // Check archive for pending game if it wasn't already matched from saved cache.
    if (state.pending?.parsed && !savedPendingMatch && !state.pendingGame) {
      const lookup = await archiveClient.findGameByUrl(state.username, state.pending.url, {
        maxMonths: 1,
        hintAtMs: state.pending.at,
        knownGames: result.games,
        archiveUrls: result.archiveUrls,
        monthGames: result.monthGames,
      });
      if (seq !== state.loadSeq) return;

      state.pendingGame = lookup.game;
    }
  } catch (err) {
    if (seq !== state.loadSeq) return;
    const message = err instanceof ArchiveError
      ? err.message
      : friendlyErrorMessage(err, 'Could not fetch games from Chess.com.');

    state.recentError = message;

    if (state.recent.length > 0) {
      setStatus(message, 'error');
    }
  } finally {
    if (seq === state.loadSeq) {
      state.recentLoading = false;
      setLoadingChrome(false);
      renderAll();
    }
  }
}

async function handleUsernameSubmit(event) {
  event.preventDefault();
  setFieldError(el.usernameError, '');
  let normalized;
  try {
    normalized = normalizeUsername(el.usernameInput.value);
  } catch (err) {
    setFieldError(el.usernameError, err.message);
    el.usernameInput.focus();
    return;
  }

  el.usernameSave.disabled = true;
  try {
    await chrome.storage.local.set({ username: normalized });
    state.username = normalized;
    state.recent = [];
    el.usernameInput.value = normalized;
    setSettingsOpen(false);
    await refreshAll();
  } catch (err) {
    setFieldError(el.usernameError, friendlyErrorMessage(err, 'Could not save username.'));
  } finally {
    el.usernameSave.disabled = false;
  }
}

async function handlePgnSubmit(event) {
  event.preventDefault();
  const pgn = el.pgnInput.value.trim();
  if (!pgn) {
    setFieldError(el.pgnError, 'Paste a Chess.com game link or finished PGN.');
    el.pgnInput.focus();
    return;
  }
  await handleOpenPgn(pgn, '', {
    manual: true,
    errorTarget: el.pgnError,
  });
}

function handleTabKeydown(event) {
  const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
  if (!keys.includes(event.key)) {
    return;
  }
  event.preventDefault();
  if (event.key === 'Home') {
    setActiveTab('recent');
    el.tabRecent.focus();
    return;
  }
  if (event.key === 'End') {
    setActiveTab('saved');
    el.tabSaved.focus();
    return;
  }
  const next = state.activeTab === 'recent' ? 'saved' : 'recent';
  setActiveTab(next);
  (next === 'recent' ? el.tabRecent : el.tabSaved).focus();
}

function bindEvents() {
  chrome.commands.getAll().then(commands => {
    const command = commands.find(item => item.name === 'analyze-finished-game');
    document.getElementById('shortcut-key').textContent = command?.shortcut || 'Unassigned';
  });
  document.getElementById('shortcut-settings').addEventListener('click', () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });

  el.pasteToggle.addEventListener('click', () => {
    const isOpen = el.pgnPanel.hidden;
    setPgnPanelOpen(isOpen, { focus: isOpen });
  });

  el.pgnCancel.addEventListener('click', () => {
    setPgnPanelOpen(false);
    el.pasteToggle.focus();
  });

  el.pgnForm.addEventListener('submit', handlePgnSubmit);
  el.clipboard.addEventListener('click', () => importClipboard());

  el.pgnInput.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      el.pgnForm.requestSubmit();
    }
  });

  el.settingsToggle.addEventListener('click', () => {
    const isOpen = el.settingsPanel.hidden;
    setFieldError(el.usernameError, '');
    setSettingsOpen(isOpen, { focus: isOpen });
  });

  el.usernameForm.addEventListener('submit', handleUsernameSubmit);

  el.refreshBtn.addEventListener('click', () => {
    refreshAll();
  });

  el.tabRecent.addEventListener('click', () => setActiveTab('recent'));
  el.tabSaved.addEventListener('click', () => setActiveTab('saved'));
  el.tabRecent.addEventListener('keydown', handleTabKeydown);
  el.tabSaved.addEventListener('keydown', handleTabKeydown);

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') {
      return;
    }
    if (!el.pgnPanel.hidden) {
      setPgnPanelOpen(false);
      el.pasteToggle.focus();
    } else if (!el.settingsPanel.hidden && state.username) {
      setSettingsOpen(false);
      el.settingsToggle.focus();
    }
  });
}

bindEvents();
setActiveTab('recent');
refreshAll();

// A shortcut can fail while the game-over popup is already open.
function showShortcutError(message) {
  if (typeof message !== 'string' || !message) return;
  setPgnPanelOpen(true, { focus: true });
  setFieldError(el.pgnError, message);
  chrome.storage.session.remove('shortcutError');
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session') showShortcutError(changes.shortcutError?.newValue);
});
chrome.storage.session.get('shortcutError').then(data => showShortcutError(data.shortcutError));
