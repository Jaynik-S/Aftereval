import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGame } from '../src/game.js';
import { createVariationStore } from '../src/variation.js';
import { createVariationScheduler } from '../src/variation-engine.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('mainline move advances without creating a variation or mutating game', () => {
  const game = parseGame('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0');
  const snapshotMoves = JSON.stringify(game.moves);
  const snapshotFens = JSON.stringify(game.fens);

  const store = createVariationStore(game);
  const res = store.playMove(0, { from: 'e2', to: 'e4' });
  assert.equal(res.ok, true);
  assert.equal(res.kind, 'mainline');
  assert.equal(res.ply, 1);
  assert.equal(store.isExploring(), false);
  assert.equal(store.hasVariations(), false);

  assert.equal(JSON.stringify(game.moves), snapshotMoves);
  assert.equal(JSON.stringify(game.fens), snapshotFens);
});

test('supports illegal move rejection, siblings, nested lines, and reuse', () => {
  const game = parseGame('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0');
  const store = createVariationStore(game);

  // Illegal move from ply 0
  assert.equal(store.playMove(0, { from: 'e2', to: 'e5' }).ok, false);
  assert.equal(store.hasVariations(), false);

  // Create first branch at ply 1 (1...c5)
  const c5 = store.playMove(1, { from: 'c7', to: 'c5' });
  assert.equal(c5.ok, true);
  assert.equal(c5.kind, 'created');
  assert.equal(store.isExploring(), true);
  assert.equal(c5.node.anchorPly, 1);
  assert.equal(c5.node.ply, 2);

  // Extend nested line: 2. Nf3 -> 2...d6
  const nf3 = store.playMove(1, { from: 'g1', to: 'f3' });
  assert.equal(nf3.node.parentId, c5.node.id);
  const d6 = store.playMove(1, { from: 'd7', to: 'd6' });
  assert.equal(d6.node.parentId, nf3.node.id);

  // Step back to 2. Nf3 and add a nested sibling 2...Nc6
  const back1 = store.stepBack(1);
  assert.equal(back1.isExploring, true);
  assert.equal(back1.node.id, nf3.node.id);

  const nc6 = store.playMove(1, { from: 'b8', to: 'c6' });
  assert.equal(nc6.node.parentId, nf3.node.id);

  const nestedSiblings = store.getSiblings(nc6.node.id);
  assert.equal(nestedSiblings.length, 2);
  assert.deepEqual(
    nestedSiblings.map(s => s.move.san),
    ['d6', 'Nc6']
  );

  // Switch siblings via stepSibling
  const prevSib = store.stepSibling(-1);
  assert.equal(prevSib.moved, true);
  assert.equal(prevSib.node.move.san, 'd6');
  assert.equal(store.stepSibling(-1).moved, false);
  assert.equal(store.stepSibling(1).node.move.san, 'Nc6');

  // Step back all the way to mainline anchor ply 1
  assert.equal(store.stepBack(1).node.id, nf3.node.id);
  assert.equal(store.stepBack(1).node.id, c5.node.id);
  const exit = store.stepBack(1);
  assert.equal(exit.isExploring, false);
  assert.equal(exit.ply, 1);

  // Add a root sibling at ply 1 (1...e6)
  const e6 = store.playMove(1, { from: 'e7', to: 'e6' });
  assert.equal(e6.ok, true);
  assert.equal(e6.node.parentId, null);
  assert.equal(store.getRootsAtPly(1).length, 2);

  // Replaying 1...c5 from mainline reuses existing subtree
  store.returnToMainline(1);
  const replay = store.playMove(1, { from: 'c7', to: 'c5' });
  assert.equal(replay.kind, 'existing');
  assert.equal(replay.node.id, c5.node.id);

  // Full UCI position includes mainline prefix + variation moves
  const pos = store.getCurrentPosition(1);
  assert.equal(pos.uciPosition, 'position startpos moves e2e4 c7c5');
  assert.equal(pos.turn, 'w');

  // Forward remembers last visited child (2. Nf3 -> 2...Nc6)
  assert.equal(store.stepForward(1).node.id, nf3.node.id);
  assert.equal(store.stepForward(1).node.id, nc6.node.id);
  assert.equal(store.stepForward(1).atEnd, true);

  // Branch start exits to anchor ply; game remains untouched
  assert.equal(store.goToBranchStart().ply, 1);
  assert.equal(store.isExploring(), false);
  assert.equal(game.moves.length, 6);
  assert.equal(store.getAnchors().length, 1);
});

test('handles castling, promotion, and checkmate/stalemate terminals', () => {
  // Castling branch
  const castleGame = parseGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3 Nf6 1-0');
  const castleStore = createVariationStore(castleGame);
  const castled = castleStore.playMove(8, { from: 'e1', to: 'g1' });
  assert.equal(castled.ok, true);
  assert.equal(castled.node.move.san, 'O-O');
  assert.equal(castled.node.move.lan, 'e1g1');

  // Checkmate branch (Fool's mate)
  const mateGame = parseGame('1. f3 e5 2. g4 d5 1-0');
  const mateStore = createVariationStore(mateGame);
  const qh4 = mateStore.playMove(3, { from: 'd8', to: 'h4' });
  assert.equal(qh4.ok, true);
  assert.equal(qh4.node.terminal.kind, 'checkmate');
  assert.equal(qh4.node.terminal.winner, 'b');
  assert.equal(qh4.node.terminal.score.cp, -10000);
  assert.equal(qh4.node.terminal.score.mate, 0);
  assert.equal(mateStore.getCurrentPosition(3).legalMoves.length, 0);

  // Promotion branch (a7->a8=N underpromotion)
  const promoGame = parseGame('1. a4 b5 2. axb5 a6 3. bxa6 Nc6 4. a7 Nb8 1-0');
  const promoStore = createVariationStore(promoGame);
  const under = promoStore.playMove(8, { from: 'a7', to: 'b8', promotion: 'n' });
  assert.equal(under.ok, true);
  assert.equal(under.node.move.promotion, 'n');
  assert.equal(under.node.move.lan, 'a7b8n');
  assert.match(under.node.move.san, /=N/);
});

test('handles stalemate terminal cleanly', () => {
  // Reach stalemate: 1. e3 a5 2. Qh5 Ra6 3. Qxa5 h5 4. h4 Rah6 5. Qxc7 f6 6. Qxd7+ Kf7 7. Qxb7 Qd3 8. Qxb8 Qh7 9. Qxc8 Kg6 10. Qe6 (stalemate)
  const game = parseGame(
    '1. e3 a5 2. Qh5 Ra6 3. Qxa5 h5 4. h4 Rah6 5. Qxc7 f6 6. Qxd7+ Kf7 7. Qxb7 Qd3 8. Qxb8 Qh7 9. Qxc8 Kg6 10. Qe8+ 1-0'
  );
  const store = createVariationStore(game);
  const stale = store.playMove(18, { from: 'c8', to: 'e6' });
  assert.equal(stale.ok, true);
  assert.equal(stale.node.terminal.kind, 'stalemate');
  assert.equal(stale.node.terminal.winner, null);
  assert.equal(stale.node.terminal.score.cp, 0);
  assert.equal(stale.node.terminal.score.mate, null);
  assert.equal(store.getCurrentPosition(18).legalMoves.length, 0);
});

test('scheduler lazily creates one warm worker and coalesces rapid requests', async () => {
  let created = 0;
  let terminated = 0;
  const calls = [];
  const pendingSearches = [];

  const scheduler = createVariationScheduler({
    movetime: 120,
    createEngine: () => {
      created += 1;
      return {
        ready: Promise.resolve(),
        search: (position, options) => {
          const d = deferred();
          calls.push({ position, options });
          pendingSearches.push(d);
          return d.promise;
        },
        terminate: () => {
          terminated += 1;
          for (const d of pendingSearches) d.reject(new Error('terminated'));
        },
      };
    },
  });

  // Never spawns engine before first request
  assert.equal(created, 0);
  assert.equal(scheduler.hasEngine(), false);

  const received = [];
  // Burst during engine startup skips straight to pos3
  scheduler.request({
    key: 'boot1',
    position: 'position startpos moves a2a3',
    turn: 'b',
    onResult: (s) => received.push(['boot1', s.best]),
  });
  scheduler.request({
    key: 'pos1',
    position: 'position startpos moves e2e4',
    turn: 'b',
    onResult: (s) => received.push(['pos1', s.best]),
  });

  await new Promise(r => setImmediate(r));
  assert.equal(created, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].position, 'position startpos moves e2e4');
  assert.deepEqual(calls[0].options, { turn: 'b', movetime: 120 });

  // Rapidly switch through pos2 to pos3 while pos1 is in flight
  scheduler.request({
    key: 'pos2',
    position: 'position startpos moves e2e4 e7e5',
    turn: 'w',
    onResult: (s) => received.push(['pos2', s.best]),
  });
  scheduler.request({
    key: 'pos3',
    position: 'position startpos moves e2e4 c7c5',
    turn: 'w',
    onResult: (s) => received.push(['pos3', s.best]),
  });

  // Finish pos1: stale callback must NOT fire, and pos2 must be skipped in favor of pos3
  pendingSearches[0].resolve({ best: 'e7e5', cp: 30, mate: null, second: null, secondBest: null });
  await new Promise(r => setImmediate(r));

  assert.equal(received.length, 0);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].position, 'position startpos moves e2e4 c7c5');

  // Finish pos3: result MUST fire and be cached
  pendingSearches[1].resolve({ best: 'g1f3', cp: 45, mate: null, second: null, secondBest: null });
  await new Promise(r => setImmediate(r));

  assert.deepEqual(received, [['pos3', 'g1f3']]);

  // Cached hit must return immediately without a new search
  const hit = scheduler.request({
    key: 'pos3',
    position: 'position startpos moves e2e4 c7c5',
    turn: 'w',
    onResult: (s, meta) => received.push(['pos3-cached', s.best, meta.cached]),
  });
  assert.equal(hit.cached, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(received[1], ['pos3-cached', 'g1f3', true]);

  // pos1 was also safely cached even though its callback was suppressed
  assert.equal(scheduler.getCached('pos1')?.best, 'e7e5');

  scheduler.dispose();
  assert.equal(terminated, 1);
  assert.equal(scheduler.hasEngine(), false);
});

test('scheduler recovers by replacing worker after search failure', async () => {
  let created = 0;
  let terminated = 0;

  const scheduler = createVariationScheduler({
    createEngine: () => {
      const id = ++created;
      return {
        ready: Promise.resolve(),
        search: () =>
          id === 1
            ? Promise.reject(new Error('boom'))
            : Promise.resolve({ best: 'e2e4', cp: 25, mate: null, second: null, secondBest: null }),
        terminate: () => {
          terminated += 1;
        },
      };
    },
  });

  const events = [];
  scheduler.request({
    key: 'fail1',
    position: 'position startpos',
    turn: 'w',
    onError: (e) => events.push(['err', e.message]),
  });
  await new Promise(r => setImmediate(r));
  assert.deepEqual(events, [['err', 'boom']]);
  assert.equal(terminated, 1);
  assert.equal(scheduler.hasEngine(), false);

  scheduler.request({
    key: 'ok2',
    position: 'position startpos',
    turn: 'w',
    onResult: (s) => events.push(['ok', s.best]),
  });
  await new Promise(r => setImmediate(r));
  assert.equal(created, 2);
  assert.deepEqual(events[1], ['ok', 'e2e4']);

  scheduler.dispose();
  assert.equal(terminated, 2);
});

test('scheduler cancel suppresses stale results and dispose swallows rejections', async () => {
  const d1 = deferred();
  const d2 = deferred();
  const queue = [d1, d2];
  let terminated = 0;

  const scheduler = createVariationScheduler({
    createEngine: () => ({
      ready: Promise.resolve(),
      search: () => queue.shift().promise,
      terminate: () => {
        terminated += 1;
        d2.reject(new Error('worker terminated'));
      },
    }),
  });

  const events = [];
  scheduler.request({
    key: 'a',
    position: 'position startpos moves d2d4',
    turn: 'b',
    onResult: (s) => events.push(['result', s.best]),
    onError: (e) => events.push(['error', e.message]),
  });
  await new Promise(r => setImmediate(r));

  scheduler.cancel();
  d1.resolve({ best: 'd7d5', cp: 20, mate: null, second: null, secondBest: null });
  await new Promise(r => setImmediate(r));

  assert.deepEqual(events, []);

  // Start another search and dispose mid-flight
  scheduler.request({
    key: 'b',
    position: 'position startpos moves c2c4',
    turn: 'b',
    onResult: (s) => events.push(['result', s.best]),
    onError: (e) => events.push(['error', e.message]),
  });
  await new Promise(r => setImmediate(r));

  scheduler.dispose();
  await new Promise(r => setImmediate(r));

  assert.equal(terminated, 1);
  assert.deepEqual(events, []);
});

test('a branch can complete a threefold repetition using positions from the played game', () => {
  const game = parseGame('1. Nf3 Nf6 2. Ng1 Ng8 3. e4 1-0');
  const store = createVariationStore(game);
  for (const lan of ['g1f3', 'g8f6', 'f3g1', 'f6g8']) {
    assert.equal(store.playMove(4, { from: lan.slice(0, 2), to: lan.slice(2) }).ok, true);
  }
  const pos = store.getCurrentPosition(4);
  assert.match(pos.terminal.label, /Repetition/);
  assert.equal(pos.terminal.score.cp, 0);
  assert.equal(store.playMove(4, { from: 'e2', to: 'e4' }).ok, false);
});

test('mainline getCurrentPosition exposes actual UCI history matching branch keys', () => {
  const game = parseGame('1. e4 e5 2. Nf3 Nc6 1-0');
  const store = createVariationStore(game);

  assert.equal(store.getCurrentPosition(0).uciPosition, 'position startpos');
  assert.equal(store.getCurrentPosition(1).uciPosition, 'position startpos moves e2e4');
  const mainPos2 = store.getCurrentPosition(2);
  assert.equal(mainPos2.isExploring, false);
  assert.equal(mainPos2.uciPosition, 'position startpos moves e2e4 e7e5');

  // Force a branch playing the exact same move as mainline at ply 1 (1...e5)
  const branch = store.playMove(1, { from: 'e7', to: 'e5' }, { forceBranch: true });
  assert.equal(branch.ok, true);
  const branchPos2 = store.getCurrentPosition(1);
  assert.equal(branchPos2.isExploring, true);
  assert.equal(branchPos2.uciPosition, mainPos2.uciPosition);
});

test('an incomplete search is retried and a cache hit supersedes a stale request', async () => {
  const queue = [];
  const results = [];
  const scheduler = createVariationScheduler({
    createEngine: () => ({
      ready: Promise.resolve(),
      search(position, options) {
        const task = deferred();
        queue.push({ ...task, options });
        return task.promise;
      },
      terminate() {},
    }),
  });
  const request = position => scheduler.request({
    position, turn: 'b', legalCount: 2, onResult: score => results.push(score),
  });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const partial = { lines: [{ best: 'c7c5' }], incomplete: true };
  const complete = { lines: [{ best: 'c7c5' }, { best: 'e7e5' }] };

  request('a');
  await tick();
  assert.equal(queue[0].options.legalCount, 2);
  queue[0].resolve(partial);
  await tick();
  assert.equal(scheduler.getCached('a'), null);
  request('a');
  await tick();
  queue[1].resolve(complete);
  await tick();

  request('b');
  await tick();
  assert.equal(request('a').cached, true);
  queue[2].resolve({ best: 'd7d5' });
  await tick();
  assert.deepEqual(results, [partial, complete, complete]);
  scheduler.dispose();
});
