import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ArchiveError,
  createArchiveClient,
  gameUrlsMatch,
  normalizeArchiveGame,
  normalizeUsername,
  parseChessComGameUrl,
  parseGameLink,
  validateArchiveUrl,
} from '../src/archive.js';

function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        const target = name.toLowerCase();
        for (const [k, v] of Object.entries(headers)) {
          if (k.toLowerCase() === target) {
            return String(v);
          }
        }
        return null;
      },
    },
    async json() {
      return body;
    },
  };
}

function makeGame(id, overrides = {}) {
  return {
    url: `https://www.chess.com/game/live/${id}`,
    pgn: `[Event "Live Chess"]\n[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0`,
    time_control: '600',
    end_time: 1700000000 + Number(id),
    rated: true,
    time_class: 'rapid',
    rules: 'chess',
    white: { username: 'Alice', rating: 1500, result: 'win' },
    black: { username: 'Bob', rating: 1480, result: 'resigned' },
    ...overrides,
  };
}

describe('normalizeUsername', () => {
  it('trims and lowercases valid usernames', () => {
    assert.equal(normalizeUsername('  Magnus_Carlsen-1 '), 'magnus_carlsen-1');
  });

  it('rejects empty and unsafe usernames', () => {
    assert.throws(() => normalizeUsername(''), ArchiveError);
    assert.throws(() => normalizeUsername('a'), ArchiveError);
    assert.throws(() => normalizeUsername('alice/bob'), ArchiveError);
    assert.throws(() => normalizeUsername('alice?foo=bar'), ArchiveError);
    assert.throws(() => normalizeUsername('alice..bob'), ArchiveError);
    assert.throws(() => normalizeUsername(null), ArchiveError);
  });
});

describe('parseChessComGameUrl and gameUrlsMatch', () => {
  it('matches both /game/live/123 and /live/game/123 ignoring query and hash', () => {
    const a = parseChessComGameUrl('https://www.chess.com/game/live/123456789?tab=review#move-5');
    const b = parseChessComGameUrl('https://chess.com/live/game/123456789/?ref=home');
    assert.deepEqual(a, {
      type: 'live',
      id: '123456789',
      canonicalUrl: 'https://www.chess.com/game/live/123456789',
    });
    assert.deepEqual(b, a);
    assert.equal(gameUrlsMatch(a.canonicalUrl, 'https://www.chess.com/live/game/123456789?x=1'), true);
  });

  it('supports daily game URLs and distinguishes live vs daily with same id', () => {
    assert.equal(
      gameUrlsMatch('https://www.chess.com/game/live/42', 'https://www.chess.com/game/daily/42'),
      false
    );
    assert.equal(
      gameUrlsMatch('https://www.chess.com/game/daily/42', 'https://www.chess.com/daily/game/42?a=b'),
      true
    );
  });

  it('never confuses partial/different numeric IDs or non-chess.com hosts', () => {
    assert.equal(
      gameUrlsMatch('https://www.chess.com/game/live/123', 'https://www.chess.com/game/live/1234'),
      false
    );
    assert.equal(parseChessComGameUrl('https://evil-chess.com/game/live/123'), null);
    assert.equal(parseChessComGameUrl('https://chess.com.evil.test/game/live/123'), null);
    assert.equal(parseChessComGameUrl('https://www.chess.com/game/computer/123'), null);
    assert.equal(parseChessComGameUrl('https://www.chess.com/play/online'), null);
  });
});

describe('parseGameLink', () => {
  it('accepts canonical live/daily URLs and short untyped URLs on strict https hosts', () => {
    assert.deepEqual(parseGameLink('https://www.chess.com/game/live/190728462400?tab=review#m1'), {
      type: 'live',
      id: '190728462400',
      canonicalUrl: 'https://www.chess.com/game/live/190728462400',
    });
    assert.deepEqual(parseGameLink('https://chess.com/daily/game/42/'), {
      type: 'daily',
      id: '42',
      canonicalUrl: 'https://www.chess.com/game/daily/42',
    });
    assert.deepEqual(parseGameLink('  https://www.chess.com/game/190728462400?foo  '), {
      type: null,
      id: '190728462400',
      canonicalUrl: null,
    });
    assert.deepEqual(parseGameLink('https://chess.com/game/190728462400/#bar'), {
      type: null,
      id: '190728462400',
      canonicalUrl: null,
    });
  });

  it('rejects non-https, subdomains, credentials, ports, and invalid paths while leaving parseChessComGameUrl unchanged', () => {
    for (const invalid of [
      '',
      '   ',
      null,
      'http://www.chess.com/game/live/123',
      'http://www.chess.com/game/123',
      'https://m.chess.com/game/live/123',
      'https://api.chess.com/game/123',
      'https://evil-chess.com/game/live/123',
      'https://chess.com.evil.test/game/123',
      'https://user:pass@www.chess.com/game/live/123',
      'https://user@www.chess.com/game/123',
      'https://@www.chess.com/game/123',
      'https://www.chess.com:443/game/live/123',
      'https://www.chess.com:8443/game/123',
      'https://chess.com:/game/123',
      'https://www.chess.com/game/computer/123',
      'https://www.chess.com/game/live/123/extra',
      'https://www.chess.com/game/123/extra',
      'https://www.chess.com/game/abc',
      'https://www.chess.com/game/live/123\n456',
      'https://www.chess.com/play/online',
    ]) {
      assert.equal(parseGameLink(invalid), null, `Expected null for ${String(invalid)}`);
    }

    // Existing helper behavior stays untouched
    assert.equal(
      parseChessComGameUrl('http://m.chess.com/game/live/123')?.canonicalUrl,
      'https://www.chess.com/game/live/123'
    );
    assert.equal(parseChessComGameUrl('https://www.chess.com/game/190728462400?foo'), null);
  });
});

describe('validateArchiveUrl', () => {
  it('accepts only official api.chess.com monthly endpoints for expected user', () => {
    assert.equal(
      validateArchiveUrl('https://api.chess.com/pub/player/Alice/games/2026/12', 'alice'),
      'https://api.chess.com/pub/player/alice/games/2026/12'
    );
    assert.equal(
      validateArchiveUrl('https://api.chess.com/pub/player/other/games/2026/12', 'alice'),
      null
    );
    assert.equal(
      validateArchiveUrl('http://api.chess.com/pub/player/alice/games/2026/12', 'alice'),
      null
    );
    assert.equal(
      validateArchiveUrl('https://api.chess.com/pub/player/alice/games/2026/13', 'alice'),
      null
    );
    assert.equal(
      validateArchiveUrl('https://api.chess.com/pub/player/alice/games/2026/12?extra=1', 'alice'),
      null
    );
    assert.equal(
      validateArchiveUrl('https://evil.test/pub/player/alice/games/2026/12', 'alice'),
      null
    );
  });
});

describe('normalizeArchiveGame', () => {
  it('normalizes valid standard completed games and derives draw/win/loss results', () => {
    const win = normalizeArchiveGame(makeGame(10));
    assert.equal(win.id, '10');
    assert.equal(win.type, 'live');
    assert.equal(win.result, '1-0');
    assert.equal(win.endTime, (1700000000 + 10) * 1000);

    const blackWin = normalizeArchiveGame(
      makeGame(11, {
        white: { username: 'Alice', rating: 1500, result: 'timeout' },
        black: { username: 'Bob', rating: 1510, result: 'win' },
      })
    );
    assert.equal(blackWin.result, '0-1');

    const draw = normalizeArchiveGame(
      makeGame(12, {
        white: { username: 'Alice', rating: 1500, result: 'repetition' },
        black: { username: 'Bob', rating: 1500, result: 'repetition' },
      })
    );
    assert.equal(draw.result, '1/2-1/2');
  });

  it('filters out variants, custom starting positions, and incomplete/missing PGN games', () => {
    assert.equal(normalizeArchiveGame(makeGame(1, { rules: 'chess960' })), null);
    assert.equal(normalizeArchiveGame(makeGame(2, { pgn: '   ' })), null);
    assert.equal(normalizeArchiveGame(makeGame(3, { end_time: 0 })), null);
    assert.equal(
      normalizeArchiveGame(
        makeGame(4, { initial_setup: 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' })
      ),
      null
    );
    assert.equal(
      normalizeArchiveGame(
        makeGame(5, { initial_setup: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' })
      )?.id,
      '5'
    );
  });
});

describe('createArchiveClient', () => {
  it('fetches across month boundary, filters non-standard games, deduplicates, and returns latest 10 newest first', async () => {
    const requested = [];
    const novGames = Array.from({ length: 8 }, (_, i) =>
      makeGame(100 + i, { end_time: 1700000000 + i })
    );
    const decGames = [
      makeGame(201, { end_time: 1700100001 }),
      makeGame(202, { end_time: 1700100002, rules: 'bughouse' }),
      makeGame(203, { end_time: 1700100003 }),
      makeGame(204, { end_time: 1700100004 }),
      makeGame(107, { end_time: 1700000007 }), // duplicate across boundary
    ];

    const client = createArchiveClient({
      now: () => Date.UTC(2026, 11, 24),
      fetchImpl: async (url) => {
        requested.push(url);
        if (url.endsWith('/games/archives')) {
          // Deliberately out of chronological order and includes an invalid URL
          return jsonResponse({
            archives: [
              'https://api.chess.com/pub/player/alice/games/2026/10',
              'https://api.chess.com/pub/player/alice/games/2026/12',
              'https://evil.test/pub/player/alice/games/2026/12',
              'https://api.chess.com/pub/player/alice/games/2026/11',
            ],
          });
        }
        if (url.endsWith('/2026/12')) {
          return jsonResponse({ games: decGames });
        }
        if (url.endsWith('/2026/11')) {
          return jsonResponse({ games: novGames });
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    const result = await client.fetchRecentGames('Alice', { limit: 10, maxMonths: 3 });

    assert.deepEqual(requested, [
      'https://api.chess.com/pub/player/alice/games/2026/12',
      'https://api.chess.com/pub/player/alice/games/archives',
      'https://api.chess.com/pub/player/alice/games/2026/11',
    ]);
    assert.equal(result.games.length, 10);
    assert.deepEqual(
      result.games.map((g) => g.id),
      ['204', '203', '201', '107', '106', '105', '104', '103', '102', '101']
    );
    assert.deepEqual(result.checkedMonths, [
      'https://api.chess.com/pub/player/alice/games/2026/12',
      'https://api.chess.com/pub/player/alice/games/2026/11',
    ]);
    assert.deepEqual(result.archiveUrls, [
      'https://api.chess.com/pub/player/alice/games/2026/12',
      'https://api.chess.com/pub/player/alice/games/2026/11',
      'https://api.chess.com/pub/player/alice/games/2026/10',
    ]);
    assert.equal(result.monthGames.has('https://api.chess.com/pub/player/alice/games/2026/12'), true);
    assert.equal(result.monthGames.has('https://api.chess.com/pub/player/alice/games/2026/11'), true);
  });

  const base = 'https://api.chess.com/pub/player/alice/games/';
  const jan = base + '2027/01';
  const dec = base + '2026/12';
  const nov = base + '2026/11';
  const index = base + 'archives';

  function fixture(responses) {
    const requests = [];
    const client = createArchiveClient({
      now: () => Date.UTC(2027, 0, 1, 0, 0, 1),
      fetchImpl: async (url, init) => {
        requests.push(url);
        assert.equal(init.cache, 'no-store');
        assert.ok(responses[url], 'Unexpected URL: ' + url);
        return responses[url];
      },
    });
    return { client, requests };
  }

  it('skips the index for a full current month, retaining games beyond the display limit', async () => {
    const games = Array.from({ length: 12 }, (_, i) => makeGame(i + 1));
    const { client, requests } = fixture({ [jan]: jsonResponse({ games }) });
    const result = await client.fetchRecentGames('Alice');
    assert.deepEqual(requests, [jan]);
    assert.equal(result.games.length, 10);
    assert.deepEqual(result.archiveUrls, [jan]);
    assert.deepEqual(result.checkedMonths, [jan]);
    assert.equal(result.monthGames.get(jan).length, 12);
  });

  it('shows current games before fetching a stale index and respects the month budget', async () => {
    const { client, requests } = fixture({
      [jan]: jsonResponse({ games: [makeGame(3)] }),
      [index]: jsonResponse({ archives: [nov, dec] }),
      [dec]: jsonResponse({ games: [makeGame(2)] }),
    });
    let shown;
    const result = await client.fetchRecentGames('alice', {
      maxMonths: 2,
      onCurrentMonth(games) {
        assert.deepEqual(requests, [jan]);
        shown = games.map(g => g.id);
      },
    });
    assert.deepEqual(shown, ['3']);
    assert.deepEqual(requests, [jan, index, dec]);
    assert.deepEqual(result.archiveUrls, [jan, dec, nov]);
    assert.deepEqual(result.games.map(g => g.id), ['3', '2']);
    requests.length = 0;
    await client.fetchRecentGames('alice', { maxMonths: 1 });
    assert.deepEqual(requests, [jan]);
  });

  it('falls back across UTC year rollover without refetching empty or missing months', async () => {
    for (const status of [200, 404]) {
      const { client, requests } = fixture({
        [jan]: jsonResponse({ games: [] }, { status }),
        [index]: jsonResponse({ archives: [jan, dec, nov] }),
        [dec]: jsonResponse({ games: [makeGame(42)] }),
        [nov]: jsonResponse({ games: [makeGame(41)] }),
      });
      const result = await client.fetchRecentGames('alice', { maxMonths: 2 });
      assert.deepEqual(requests, status === 404 ? [jan, index, dec, nov] : [jan, index, dec]);
      assert.deepEqual(result.games.map(g => g.id), status === 404 ? ['42', '41'] : ['42']);
    }
  });

  it('keeps current results if older history fails, and surfaces rate limits without results', async () => {
    const limited = jsonResponse({}, { status: 429, headers: { 'Retry-After': '3' } });
    for (const fallback of [
      { [index]: jsonResponse({}, { status: 500 }) },
      { [index]: jsonResponse({ archives: [dec] }), [dec]: limited },
    ]) {
      const { client } = fixture({ [jan]: jsonResponse({ games: [makeGame(77)] }), ...fallback });
      assert.deepEqual((await client.fetchRecentGames('alice')).games.map(g => g.id), ['77']);
    }
    for (const first of [limited, jsonResponse({ games: [] })]) {
      const { client } = fixture({ [jan]: first, [index]: limited });
      await assert.rejects(() => client.fetchRecentGames('alice'),
        err => err instanceof ArchiveError && err.code === 'RATE_LIMITED' && err.retryAfterMs === 3000);
    }
  });

  it('serializes concurrent requests so only one fetch is in flight at a time', async () => {
    let inFlight = 0;
    let maxInFlight = 0;

    const client = createArchiveClient({
      fetchImpl: async (url) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 15));
        inFlight -= 1;
        if (url.endsWith('/games/archives')) {
          return jsonResponse({ archives: ['https://api.chess.com/pub/player/alice/games/2026/12'] });
        }
        return jsonResponse({ games: [makeGame(1)] });
      },
    });

    const [a, b] = await Promise.all([
      client.fetchArchives('alice'),
      client.fetchMonthGames('https://api.chess.com/pub/player/alice/games/2026/12', 'alice'),
    ]);

    assert.equal(maxInFlight, 1);
    assert.equal(a.length, 1);
    assert.equal(b.length, 1);
  });

  it('matches exact pending URL from archive or hint month and never returns unrelated game', async () => {
    const requested = [];
    const client = createArchiveClient({
      fetchImpl: async (url) => {
        requested.push(url);
        if (url.endsWith('/games/archives')) {
          return jsonResponse({
            archives: [
              'https://api.chess.com/pub/player/alice/games/2026/11',
              'https://api.chess.com/pub/player/alice/games/2026/12',
            ],
          });
        }
        if (url.endsWith('/2026/12')) {
          return jsonResponse({ games: [makeGame(999)] });
        }
        if (url.endsWith('/2026/11')) {
          return jsonResponse({ games: [makeGame(555)] });
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    const hit = await client.findGameByUrl(
      'alice',
      'https://www.chess.com/live/game/555?tab=analysis',
      { maxMonths: 2, hintAtMs: Date.UTC(2026, 10, 29, 23, 59) }
    );
    assert.equal(hit.game?.id, '555');
    // Hint month checked first, so 2026/12 did not even need to be fetched
    assert.deepEqual(requested, [
      'https://api.chess.com/pub/player/alice/games/archives',
      'https://api.chess.com/pub/player/alice/games/2026/11',
    ]);

    const miss = await client.findGameByUrl('alice', 'https://www.chess.com/game/live/777');
    assert.equal(miss.game, null);

    const wrongType = await client.findGameByUrl('alice', 'https://www.chess.com/game/daily/999');
    assert.equal(wrongType.game, null);
  });

  it('reuses monthGames cache inside findGameByUrl without duplicate month requests', async () => {
    let calls = 0;
    const client = createArchiveClient({
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse({ games: [] });
      },
    });

    const monthGames = new Map([
      ['https://api.chess.com/pub/player/alice/games/2026/12', [makeGame(123)].map(normalizeArchiveGame)],
    ]);

    const found = await client.findGameByUrl('alice', 'https://www.chess.com/live/game/123', {
      monthGames,
    });
    assert.equal(found.game?.id, '123');
    assert.equal(calls, 0);
  });

  it('offers offline fallbacks when access to the archive is denied', async () => {
    const client = createArchiveClient({ fetchImpl: async () => jsonResponse({}, { status: 403 }) });
    await assert.rejects(() => client.fetchArchives('alice'),
      err => err.code === 'FORBIDDEN' && /Saved.*PGN/.test(err.message));
  });

  it('handles 404, 429 Retry-After cooldown, timeout, and malformed JSON cleanly', async () => {
    const notFoundClient = createArchiveClient({
      fetchImpl: async () => jsonResponse({}, { status: 404 }),
    });
    await assert.rejects(
      () => notFoundClient.fetchArchives('ghostuser'),
      (err) => err instanceof ArchiveError && err.code === 'NOT_FOUND' && /ghostuser/.test(err.message)
    );

    let clock = 10000;
    let calls = 0;
    const rateLimitedClient = createArchiveClient({
      now: () => clock,
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse({}, { status: 429, headers: { 'Retry-After': '4' } });
      },
    });
    await assert.rejects(
      () => rateLimitedClient.fetchArchives('alice'),
      (err) =>
        err instanceof ArchiveError &&
        err.code === 'RATE_LIMITED' &&
        err.retryAfterMs === 4000 &&
        /4s/.test(err.message)
    );
    // Second call during cooldown fails immediately without another network call
    clock += 1000;
    await assert.rejects(
      () => rateLimitedClient.fetchArchives('alice'),
      (err) => err instanceof ArchiveError && err.code === 'RATE_LIMITED' && /3s/.test(err.message)
    );
    assert.equal(calls, 1);

    const timeoutClient = createArchiveClient({
      timeoutMs: 25,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    });
    await assert.rejects(
      () => timeoutClient.fetchArchives('alice'),
      (err) => err instanceof ArchiveError && err.code === 'TIMEOUT'
    );

    const badJsonClient = createArchiveClient({
      fetchImpl: async () => jsonResponse({ notArchives: true }),
    });
    await assert.rejects(
      () => badJsonClient.fetchArchives('alice'),
      (err) => err instanceof ArchiveError && err.code === 'INVALID_RESPONSE'
    );
  });
});

describe('client.resolveGameLink', () => {
  const base = 'https://api.chess.com/pub/player/alice/games/';
  const dec = `${base}2026/12`;
  const nov = `${base}2026/11`;
  const oct = `${base}2026/10`;
  const sep = `${base}2026/09`;
  const index = `${base}archives`;

  function makeClient(responses = {}) {
    const requested = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const client = createArchiveClient({
      now: () => Date.UTC(2026, 11, 24),
      fetchImpl: async (url) => {
        requested.push(url);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight -= 1;
        assert.ok(url in responses, `Unexpected URL: ${url}`);
        return responses[url];
      },
    });
    return { client, requested, getMaxInFlight: () => maxInFlight };
  }

  it('rejects invalid URLs and pending URL mismatches before any network call', async () => {
    const { client, requested } = makeClient();
    await assert.rejects(
      () => client.resolveGameLink('http://www.chess.com/game/live/123', { username: 'alice' }),
      (err) => err instanceof ArchiveError && err.code === 'INVALID_URL'
    );
    await assert.rejects(
      () =>
        client.resolveGameLink('https://www.chess.com/game/live/456', {
          pendingUrl: 'https://www.chess.com/game/live/123',
        }),
      (err) => err instanceof ArchiveError && err.code === 'PENDING_MISMATCH'
    );
    await assert.rejects(
      () =>
        client.resolveGameLink('https://www.chess.com/game/daily/123', {
          pendingUrl: 'https://www.chess.com/game/live/123',
        }),
      (err) => err instanceof ArchiveError && err.code === 'PENDING_MISMATCH'
    );
    assert.deepEqual(requested, []);
  });

  it('resolves saved offline without username and respects saved > imports > recent > monthGames priority', async () => {
    const { client, requested } = makeClient();
    const saved = { id: 'a'.repeat(64), url: 'https://www.chess.com/game/live/123' };
    const imported = { url: 'https://www.chess.com/game/live/123', pgn: '[Result "1-0"]\n\n1. e4 e5 1-0' };
    const recent = normalizeArchiveGame(makeGame(123));
    const cached = normalizeArchiveGame(makeGame(123, { time_class: 'blitz' }));
    const monthGames = new Map([[dec, [cached]]]);

    const fromSaved = await client.resolveGameLink('https://www.chess.com/game/123?foo', {
      saved: [saved],
      imports: [imported],
      recent: [recent],
      monthGames,
      pendingUrl: 'https://www.chess.com/game/live/123',
    });
    assert.equal(fromSaved, saved);
    assert.equal('pgn' in fromSaved, false);

    const fromImports = await client.resolveGameLink('https://www.chess.com/game/live/123', {
      imports: [imported],
      recent: [recent],
      monthGames,
    });
    assert.equal(fromImports, imported);

    const fromRecent = await client.resolveGameLink('https://www.chess.com/game/live/123', {
      recent: [recent],
      monthGames,
    });
    assert.equal(fromRecent, recent);

    const fromMonth = await client.resolveGameLink('https://www.chess.com/game/live/123', {
      monthGames,
    });
    assert.equal(fromMonth, cached);
    assert.deepEqual(requested, []);
  });

  it('enforces exact ID, explicit live/daily type, and rejects untyped conflicts across data', async () => {
    const { client } = makeClient({
      [dec]: jsonResponse({
        games: [
          makeGame(50, { url: 'https://www.chess.com/game/live/50' }),
          makeGame(50, { url: 'https://www.chess.com/game/daily/50' }),
        ],
      }),
    });

    const daily = normalizeArchiveGame(makeGame(12, { url: 'https://www.chess.com/game/daily/12' }));
    const live = normalizeArchiveGame(makeGame(12, { url: 'https://www.chess.com/game/live/12' }));
    const savedLive = { id: 'b'.repeat(64), url: 'https://www.chess.com/game/live/12' };

    assert.equal(
      await client.resolveGameLink('https://www.chess.com/game/daily/12', {
        saved: [savedLive],
        recent: [daily, normalizeArchiveGame(makeGame(123))],
      }),
      daily
    );

    await assert.rejects(
      () =>
        client.resolveGameLink('https://www.chess.com/game/12', {
          saved: [savedLive],
          recent: [daily],
        }),
      (err) => err instanceof ArchiveError && err.code === 'AMBIGUOUS_GAME_LINK'
    );

    await assert.rejects(
      () =>
        client.resolveGameLink('https://www.chess.com/game/12', {
          pendingUrl: 'https://www.chess.com/game/live/12',
          monthGames: new Map([[dec, [daily]]]),
        }),
      (err) => err instanceof ArchiveError && err.code === 'AMBIGUOUS_GAME_LINK'
    );

    // Same-month live/daily conflict in fetched archive
    await assert.rejects(
      () => client.resolveGameLink('https://www.chess.com/game/50', { username: 'alice' }),
      (err) => err instanceof ArchiveError && err.code === 'AMBIGUOUS_GAME_LINK'
    );

    assert.equal(
      await client.resolveGameLink('https://www.chess.com/game/live/12', {
        saved: [],
        recent: [live],
      }),
      live
    );
  });

  it('requires username when missing locally and checks current month directly then at most 2 older months serially', async () => {
    const { client: missingUserClient } = makeClient();
    await assert.rejects(
      () => missingUserClient.resolveGameLink('https://www.chess.com/game/live/999'),
      (err) => err instanceof ArchiveError && err.code === 'INVALID_USERNAME'
    );

    // Found in current UTC month: no index request
    const directHit = makeClient({
      [dec]: jsonResponse({ games: [makeGame(300)] }),
    });
    const foundCurrent = await directHit.client.resolveGameLink('https://www.chess.com/game/300', {
      username: 'Alice',
    });
    assert.equal(foundCurrent?.id, '300');
    assert.deepEqual(directHit.requested, [dec]);

    // Missing in current + 2 most recent months: bounded, serial, does not touch 2026/09
    const bounded = makeClient({
      [dec]: jsonResponse({ games: [makeGame(1)] }),
      [index]: jsonResponse({ archives: [sep, oct, nov, dec] }),
      [nov]: jsonResponse({ games: [makeGame(2)] }),
      [oct]: jsonResponse({ games: [makeGame(3)] }),
    });
    const miss = await bounded.client.resolveGameLink('https://www.chess.com/game/live/999', {
      username: 'alice',
    });
    assert.equal(miss, null);
    assert.deepEqual(bounded.requested, [dec, index, nov, oct]);
    assert.equal(bounded.getMaxInFlight(), 1);

    // Skips already supplied monthGames (current and older) without downloading again
    const cached = makeClient({
      [index]: jsonResponse({ archives: [dec, nov, oct, sep] }),
      [oct]: jsonResponse({ games: [makeGame(400)] }),
    });
    const foundOlder = await cached.client.resolveGameLink('https://www.chess.com/game/live/400', {
      username: 'alice',
      monthGames: new Map([
        [dec, [normalizeArchiveGame(makeGame(1))]],
        [nov, [normalizeArchiveGame(makeGame(2))]],
      ]),
    });
    assert.equal(foundOlder?.id, '400');
    assert.deepEqual(cached.requested, [index, oct]);

    // 404 on current month falls back to index
    const fallback404 = makeClient({
      [dec]: jsonResponse({}, { status: 404 }),
      [index]: jsonResponse({ archives: [nov, oct, sep] }),
      [nov]: jsonResponse({ games: [makeGame(500)] }),
    });
    const foundFallback = await fallback404.client.resolveGameLink('https://www.chess.com/game/live/500', {
      username: 'alice',
    });
    assert.equal(foundFallback?.id, '500');
    assert.deepEqual(fallback404.requested, [dec, index, nov]);
  });
});
