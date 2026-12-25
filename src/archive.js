export const API_BASE = 'https://api.chess.com/pub';
export const DEFAULT_TIMEOUT_MS = 10000;
export const DEFAULT_RECENT_LIMIT = 10;
export const DEFAULT_MAX_MONTHS = 3;
export const MIN_RETRY_AFTER_MS = 1000;
export const MAX_RETRY_AFTER_MS = 60000;
export const DEFAULT_RETRY_AFTER_MS = 5000;

const STANDARD_START_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const USERNAME_PATTERN = /^[a-z0-9_-]{2,32}$/;
const ARCHIVE_URL_PATTERN = /^https:\/\/api\.chess\.com\/pub\/player\/([a-z0-9_-]+)\/games\/(\d{4})\/(0[1-9]|1[0-2])$/i;
const GAME_PATH_PATTERNS = [
  /^\/game\/(live|daily)\/(\d+)\/?$/i,
  /^\/(live|daily)\/game\/(\d+)\/?$/i,
];
const STRICT_GAME_HOST_PATTERN = /^https:\/\/(?:www\.)?chess\.com(?=[/?#]|$)/i;
const SHORT_GAME_PATH_PATTERN = /^\/game\/(\d+)\/?$/i;
const DRAW_RESULTS = new Set([
  'agreed',
  'repetition',
  'stalemate',
  'insufficient',
  '50move',
  'timevsinsufficient',
]);

export class ArchiveError extends Error {
  constructor(code, message, options = {}) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.name = 'ArchiveError';
    this.code = code;
    this.status = options.status ?? null;
    this.retryAfterMs = options.retryAfterMs ?? null;
  }
}

export function normalizeUsername(raw) {
  if (typeof raw !== 'string') {
    throw new ArchiveError('INVALID_USERNAME', 'Enter your Chess.com username.');
  }
  const username = raw.trim().toLowerCase();
  if (!username) {
    throw new ArchiveError('INVALID_USERNAME', 'Enter your Chess.com username.');
  }
  if (!USERNAME_PATTERN.test(username)) {
    throw new ArchiveError(
      'INVALID_USERNAME',
      'Enter a valid Chess.com username (2–32 letters, numbers, - or _).'
    );
  }
  return username;
}

export function parseChessComGameUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'chess.com' && !host.endsWith('.chess.com')) {
    return null;
  }
  for (const pattern of GAME_PATH_PATTERNS) {
    const match = pattern.exec(parsed.pathname);
    if (match) {
      const type = match[1].toLowerCase();
      const id = match[2];
      return {
        type,
        id,
        canonicalUrl: `https://www.chess.com/game/${type}/${id}`,
      };
    }
  }
  return null;
}

export function parseGameLink(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const trimmed = text.trim();
  if (!trimmed || /[\r\n\t]/.test(trimmed) || !STRICT_GAME_HOST_PATTERN.test(trimmed)) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'chess.com' && host !== 'www.chess.com') {
    return null;
  }
  const typed = parseChessComGameUrl(trimmed);
  if (typed) return typed;
  const shortMatch = SHORT_GAME_PATH_PATTERN.exec(parsed.pathname);
  if (shortMatch) {
    return {
      type: null,
      id: shortMatch[1],
      canonicalUrl: null,
    };
  }
  return null;
}

export function gameUrlsMatch(urlA, urlB) {
  const a = parseChessComGameUrl(urlA) || parseGameLink(urlA);
  const b = parseChessComGameUrl(urlB) || parseGameLink(urlB);
  return a !== null && b !== null && a.type === b.type && a.id === b.id;
}

export function validateArchiveUrl(rawUrl, expectedUsername) {
  if (typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  const match = ARCHIVE_URL_PATTERN.exec(trimmed);
  if (!match) {
    return null;
  }
  const urlUser = match[1].toLowerCase();
  if (expectedUsername && urlUser !== expectedUsername.toLowerCase()) {
    return null;
  }
  const year = match[2];
  const month = match[3];
  return `${API_BASE}/player/${urlUser}/games/${year}/${month}`;
}

function getArchiveSortKey(archiveUrl) {
  const match = ARCHIVE_URL_PATTERN.exec(archiveUrl);
  if (!match) {
    return 0;
  }
  return Number(match[2]) * 100 + Number(match[3]);
}

function getUtcYearMonthKey(timestampMs) {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return null;
  }
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.getUTCFullYear() * 100 + (date.getUTCMonth() + 1);
}

function buildMonthArchiveUrl(username, timestampMs) {
  const monthKey = getUtcYearMonthKey(timestampMs);
  if (!monthKey) return null;
  const year = Math.floor(monthKey / 100);
  const month = String(monthKey % 100).padStart(2, '0');
  return `${API_BASE}/player/${username}/games/${year}/${month}`;
}

function parseRetryAfterMs(headerValue, nowMs) {
  if (!headerValue || typeof headerValue !== 'string') {
    return DEFAULT_RETRY_AFTER_MS;
  }
  const trimmed = headerValue.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds)) {
      return Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, Math.round(seconds * 1000)));
    }
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - nowMs;
    if (delta > 0) {
      return Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, Math.round(delta)));
    }
  }
  return DEFAULT_RETRY_AFTER_MS;
}

function deriveResult(rawGame) {
  const whiteResult = typeof rawGame.white?.result === 'string' ? rawGame.white.result.toLowerCase() : '';
  const blackResult = typeof rawGame.black?.result === 'string' ? rawGame.black.result.toLowerCase() : '';

  if (whiteResult === 'win') {
    return '1-0';
  }
  if (blackResult === 'win') {
    return '0-1';
  }
  if (DRAW_RESULTS.has(whiteResult) || DRAW_RESULTS.has(blackResult)) {
    return '1/2-1/2';
  }
  const pgnResult = /\[Result\s+"(1-0|0-1|1\/2-1\/2)"\]/.exec(rawGame.pgn);
  if (pgnResult) {
    return pgnResult[1];
  }
  return '*';
}

function isStandardInitialSetup(initialSetup) {
  if (typeof initialSetup !== 'string' || !initialSetup.trim()) {
    return true;
  }
  const placement = initialSetup.trim().split(/\s+/)[0];
  return placement === STANDARD_START_PLACEMENT;
}

export function normalizeArchiveGame(rawGame) {
  if (!rawGame || typeof rawGame !== 'object') {
    return null;
  }
  if (rawGame.rules !== 'chess') {
    return null;
  }
  if (!isStandardInitialSetup(rawGame.initial_setup)) {
    return null;
  }
  if (typeof rawGame.pgn !== 'string' || !rawGame.pgn.trim()) {
    return null;
  }
  const parsedUrl = parseChessComGameUrl(rawGame.url);
  if (!parsedUrl) {
    return null;
  }
  if (!Number.isFinite(rawGame.end_time) || rawGame.end_time <= 0) {
    return null;
  }
  const white = rawGame.white;
  const black = rawGame.black;
  if (!white || typeof white !== 'object' || !black || typeof black !== 'object') {
    return null;
  }
  if (typeof white.username !== 'string' || !white.username.trim()) {
    return null;
  }
  if (typeof black.username !== 'string' || !black.username.trim()) {
    return null;
  }
  if (typeof white.result !== 'string' || !white.result.trim()) {
    return null;
  }
  if (typeof black.result !== 'string' || !black.result.trim()) {
    return null;
  }

  return {
    id: parsedUrl.id,
    type: parsedUrl.type,
    url: parsedUrl.canonicalUrl,
    rawUrl: rawGame.url,
    pgn: rawGame.pgn,
    endTime: Math.round(rawGame.end_time * 1000),
    rated: Boolean(rawGame.rated),
    timeClass: typeof rawGame.time_class === 'string' ? rawGame.time_class.toLowerCase() : '',
    timeControl: typeof rawGame.time_control === 'string' ? rawGame.time_control : '',
    result: deriveResult(rawGame),
    white: {
      name: white.username.trim(),
      rating: Number.isFinite(white.rating) ? white.rating : null,
      result: white.result.trim().toLowerCase(),
    },
    black: {
      name: black.username.trim(),
      rating: Number.isFinite(black.rating) ? black.rating : null,
      result: black.result.trim().toLowerCase(),
    },
  };
}

function compareNewestFirst(a, b) {
  if (b.endTime !== a.endTime) {
    return b.endTime - a.endTime;
  }
  if (b.id.length !== a.id.length) {
    return b.id.length - a.id.length;
  }
  return b.id.localeCompare(a.id);
}

function gameKey(game) {
  return `${game.type}:${game.id}`;
}

export function createArchiveClient(options = {}) {
  const fetchImpl = options.fetchImpl ?? ((url, init) => globalThis.fetch(url, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const now = options.now ?? (() => Date.now());

  let queue = Promise.resolve();
  let retryNotBefore = 0;

  /** @template T @param {() => Promise<T>} task */
  function serialize(task) {
    const next = queue.then(task, task);
    queue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async function requestJson(url, { username }) {
    return serialize(async () => {
      const remainingCooldown = retryNotBefore - now();
      if (remainingCooldown > 0) {
        const seconds = Math.max(1, Math.ceil(remainingCooldown / 1000));
        throw new ArchiveError(
          'RATE_LIMITED',
          `Chess.com rate limit reached. Try again in ${seconds}s.`,
          { status: 429, retryAfterMs: remainingCooldown }
        );
      }

      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      let response;
      let data;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
          cache: 'no-store',
          credentials: 'omit',
        });
        if (response.ok) data = await response.json();
      } catch (err) {
        if (timedOut || err?.name === 'AbortError') {
          throw new ArchiveError(
            'TIMEOUT',
            'Chess.com took too long to respond. Try refreshing or paste the PGN.',
            { cause: err }
          );
        }
        if (response) {
          throw new ArchiveError('INVALID_RESPONSE', 'Chess.com returned invalid archive data.', { cause: err });
        }
        throw new ArchiveError(
          'NETWORK',
          "Couldn't reach Chess.com. Check your connection or paste the PGN.",
          { cause: err }
        );
      } finally {
        clearTimeout(timer);
      }

      if (!response.ok) {
        const status = response.status;
        if (status === 403) {
          throw new ArchiveError(
            'FORBIDDEN',
            'Chess.com denied the archive request (403). Try again later, open Saved or paste a finished PGN.',
            { status }
          );
        }
        if (status === 404) {
          const subject = username ? `player "${username}"` : 'archive';
          throw new ArchiveError(
            'NOT_FOUND',
            `Chess.com ${subject} was not found.`,
            { status }
          );
        }
        if (status === 429) {
          const retryAfterMs = parseRetryAfterMs(response.headers?.get?.('retry-after'), now());
          retryNotBefore = now() + retryAfterMs;
          const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
          throw new ArchiveError(
            'RATE_LIMITED',
            `Chess.com rate limit reached. Try again in ${seconds}s.`,
            { status, retryAfterMs }
          );
        }
        if (status >= 500) {
          throw new ArchiveError(
            'HTTP_ERROR',
            `Chess.com is temporarily unavailable (HTTP ${status}). Try again shortly.`,
            { status }
          );
        }
        throw new ArchiveError(
          'HTTP_ERROR',
          `Chess.com request failed (HTTP ${status}).`,
          { status }
        );
      }

      if (!data || typeof data !== 'object') {
        throw new ArchiveError(
          'INVALID_RESPONSE',
          'Chess.com returned unexpected archive data.'
        );
      }

      return data;
    });
  }

  async function fetchArchives(rawUsername) {
    const username = normalizeUsername(rawUsername);
    const url = `${API_BASE}/player/${encodeURIComponent(username)}/games/archives`;
    const data = await requestJson(url, { username });

    if (!Array.isArray(data.archives)) {
      throw new ArchiveError(
        'INVALID_RESPONSE',
        'Chess.com returned an unexpected archives list.'
      );
    }

    const seen = new Set();
    const valid = [];
    for (const entry of data.archives) {
      const normalized = validateArchiveUrl(entry, username);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        valid.push(normalized);
      }
    }

    valid.sort((a, b) => getArchiveSortKey(b) - getArchiveSortKey(a));
    return valid;
  }

  async function fetchMonthGames(rawArchiveUrl, expectedUsername) {
    const username = expectedUsername ? normalizeUsername(expectedUsername) : undefined;
    const archiveUrl = validateArchiveUrl(rawArchiveUrl, username);
    if (!archiveUrl) {
      throw new ArchiveError('INVALID_URL', 'Invalid Chess.com archive URL.');
    }

    const data = await requestJson(archiveUrl, { username });
    if (!Array.isArray(data.games)) {
      throw new ArchiveError(
        'INVALID_RESPONSE',
        'Chess.com returned an unexpected games list.'
      );
    }

    const seen = new Set();
    const games = [];
    for (const rawGame of data.games) {
      const normalized = normalizeArchiveGame(rawGame);
      if (!normalized) {
        continue;
      }
      const key = gameKey(normalized);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      games.push(normalized);
    }

    games.sort(compareNewestFirst);
    return games;
  }

  async function fetchRecentGames(rawUsername, opts = {}) {
    const username = normalizeUsername(rawUsername);
    const limit = Number.isInteger(opts.limit) && opts.limit > 0 ? opts.limit : DEFAULT_RECENT_LIMIT;
    const maxMonths = Number.isInteger(opts.maxMonths) && opts.maxMonths > 0
      ? opts.maxMonths
      : DEFAULT_MAX_MONTHS;

    const seen = new Set();
    const games = [];
    const monthGames = new Map();
    const checkedMonths = [];
    const archiveUrls = [];

    function addEntries(archiveUrl, entries) {
      checkedMonths.push(archiveUrl);
      monthGames.set(archiveUrl, entries);
      for (const game of entries) {
        const key = gameKey(game);
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        games.push(game);
      }
    }

    const currentMonthUrl = buildMonthArchiveUrl(username, now());
    if (currentMonthUrl) {
      try {
        addEntries(currentMonthUrl, await fetchMonthGames(currentMonthUrl, username));
        archiveUrls.push(currentMonthUrl);
      } catch (err) {
        if (err.code !== 'NOT_FOUND') throw err;
      }
    }

    if (games.length < limit && checkedMonths.length < maxMonths) {
      // Show current games before waiting on optional older history.
      if (games.length) opts.onCurrentMonth?.(games.slice());
      try {
        const older = (await fetchArchives(username)).filter(url => url !== currentMonthUrl);
        archiveUrls.push(...older);
        for (const url of older) {
          if (games.length >= limit || checkedMonths.length >= maxMonths) break;
          addEntries(url, await fetchMonthGames(url, username));
        }
      } catch (err) {
        if (!games.length) throw err;
      }
    }

    games.sort(compareNewestFirst);
    return {
      username,
      games: games.slice(0, limit),
      checkedMonths,
      archiveUrls,
      monthGames,
    };
  }

  async function findGameByUrl(rawUsername, targetUrl, opts = {}) {
    const parsedTarget = parseChessComGameUrl(targetUrl);
    if (!parsedTarget) {
      return { game: null, target: null, checkedMonths: [] };
    }

    const targetKey = `${parsedTarget.type}:${parsedTarget.id}`;
    const knownMonthGames = opts.monthGames instanceof Map ? opts.monthGames : new Map();

    if (Array.isArray(opts.knownGames)) {
      const direct = opts.knownGames.find((g) => g && gameKey(g) === targetKey);
      if (direct) {
        return { game: direct, target: parsedTarget, checkedMonths: [] };
      }
    }

    for (const entries of knownMonthGames.values()) {
      if (Array.isArray(entries)) {
        const cached = entries.find((g) => g && gameKey(g) === targetKey);
        if (cached) {
          return { game: cached, target: parsedTarget, checkedMonths: [] };
        }
      }
    }

    const username = normalizeUsername(rawUsername);
    const maxMonths = Number.isInteger(opts.maxMonths) && opts.maxMonths > 0
      ? opts.maxMonths
      : DEFAULT_MAX_MONTHS;

    const archiveUrls = Array.isArray(opts.archiveUrls)
      ? opts.archiveUrls.filter((u) => validateArchiveUrl(u, username))
      : await fetchArchives(username);

    const candidateUrls = [];
    const candidateSet = new Set();

    const hintMonthKey = getUtcYearMonthKey(opts.hintAtMs);
    if (hintMonthKey !== null) {
      const hintUrl = archiveUrls.find((u) => getArchiveSortKey(u) === hintMonthKey);
      if (hintUrl && !candidateSet.has(hintUrl)) {
        candidateSet.add(hintUrl);
        candidateUrls.push(hintUrl);
      }
    }

    for (const url of archiveUrls.slice(0, maxMonths)) {
      if (!candidateSet.has(url)) {
        candidateSet.add(url);
        candidateUrls.push(url);
      }
    }

    const checkedMonths = [];
    for (const archiveUrl of candidateUrls) {
      let entries;
      if (knownMonthGames.has(archiveUrl)) {
        entries = knownMonthGames.get(archiveUrl);
      } else {
        entries = await fetchMonthGames(archiveUrl, username);
        checkedMonths.push(archiveUrl);
      }
      const match = entries.find((g) => g && gameKey(g) === targetKey);
      if (match) {
        return { game: match, target: parsedTarget, checkedMonths };
      }
    }

    return { game: null, target: parsedTarget, checkedMonths };
  }

  async function resolveGameLink(text, opts = {}) {
    const target = parseGameLink(text);
    if (!target) {
      throw new ArchiveError(
        'INVALID_URL',
        'Enter a valid Chess.com game link (https://www.chess.com/game/live/..., /daily/..., or /game/<id>).'
      );
    }

    const pending = parseGameLink(opts.pendingUrl);
    if (pending && (pending.id !== target.id || (target.type && pending.type && target.type !== pending.type))) {
      throw new ArchiveError('PENDING_MISMATCH', 'This link belongs to a different game. Use + Import Game to review it separately.');
    }

    // A short share link omits the game type. Never choose between conflicting matches.
    let type = pending?.type || target.type;
    function match(groups) {
      let first = null;
      for (const entries of groups) {
        for (const entry of entries) {
          const parsed = parseChessComGameUrl(entry.url) || parseGameLink(entry.url);
          if (!parsed || parsed.id !== target.id || (target.type && parsed.type !== target.type)) continue;
          if (type && parsed.type && type !== parsed.type) {
            throw new ArchiveError('AMBIGUOUS_GAME_LINK', 'Ambiguous game ID. Paste the full live or daily link, or the PGN.');
          }
          type ??= parsed.type;
          first ??= entry;
        }
      }
      return first;
    }

    const { saved = [], imports = [], recent = [], monthGames = new Map() } = opts;
    const local = match([saved, imports, recent, ...monthGames.values()]);
    if (local || opts.localOnly) return local;

    const username = normalizeUsername(opts.username);
    const current = buildMonthArchiveUrl(username, now());
    if (current && !monthGames.has(current)) {
      try {
        const found = match([await fetchMonthGames(current, username)]);
        if (found) return found;
      } catch (err) {
        if (err.code !== 'NOT_FOUND') throw err;
      }
    }
    const urls = opts.archiveUrls ?? await fetchArchives(username);
    for (const url of urls.filter(url => url !== current).slice(0, DEFAULT_MAX_MONTHS - 1)) {
      if (monthGames.has(url)) continue;
      const found = match([await fetchMonthGames(url, username)]);
      if (found) return found;
    }
    return null;
  }

  return {
    fetchArchives,
    fetchMonthGames,
    fetchRecentGames,
    findGameByUrl,
    resolveGameLink,
  };
}
