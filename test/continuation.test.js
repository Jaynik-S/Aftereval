import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { parseGame } from '../src/game.js'
import { createVariationStore } from '../src/variation.js'
import {
  createLinePlayer,
  getContinuationActions,
  truncateToNaturalStop,
} from '../src/continuation.js'

function gameFromMoves(sanMoves, result = '1-0') {
  const tokens = []
  for (let i = 0; i < sanMoves.length; i++) {
    if (i % 2 === 0) tokens.push(`${Math.floor(i / 2) + 1}.`)
    tokens.push(sanMoves[i])
  }
  return parseGame(`${tokens.join(' ')} ${result}`)
}

function gameFromFenMove(fen, san) {
  const chess = new Chess(fen)
  const move = chess.move(san)
  assert.ok(move, `Expected ${san} to be legal in ${fen}`)
  return {
    white: { name: 'White', rating: null },
    black: { name: 'Black', rating: null },
    result: '1-0',
    orientation: 'w',
    moves: [{
      from: move.from,
      to: move.to,
      color: move.color,
      san: move.san,
      lan: move.lan,
      piece: move.piece,
      captured: move.captured,
      promotion: move.promotion,
    }],
    fens: [fen, move.after],
    checkmate: new Chess(move.after).isCheckmate(),
    drawn: false,
  }
}

function createFakeTimers() {
  let nextId = 1
  const tasks = new Map()
  return {
    setTimer(fn, ms) {
      const id = nextId++
      tasks.set(id, { fn, ms })
      return id
    },
    clearTimer(id) {
      tasks.delete(id)
    },
    pendingCount() {
      return tasks.size
    },
    nextDelay() {
      return tasks.values().next().value?.ms
    },
    runNext() {
      const first = tasks.entries().next()
      if (first.done) return false
      const [id, task] = first.value
      tasks.delete(id)
      task.fn()
      return true
    },
  }
}

test('filters out trivial 1-move hanging-piece blunders, 2-ply hanging trades, and mate-in-1', () => {
  // 1) White puts Queen on c4 where Black Rook on c8 takes it outright, followed by quiet moves.
  const hangFen = '2r3k1/5ppp/8/8/8/8/5PPP/2Q3K1 w - - 0 1'
  const hangGame = gameFromFenMove(hangFen, 'Qc4')
  const hangScores = [
    { cp: 400, mate: null, best: 'c1e3', pv: ['c1e3', 'g7g6', 'g2g3', 'h7h5'] },
    { cp: -500, mate: null, best: 'c8c4', pv: ['c8c4', 'g2g3', 'g7g6', 'g1g2'] },
  ]
  assert.deepEqual(getContinuationActions(hangGame, hangScores, ['Blunder'], 0), [])

  // 2) White puts Queen on e4 (defended by d3 pawn) where Black Knight takes it + obvious recapture dxe4.
  const tradeHangFen = '6k1/5ppp/5n2/8/8/3P4/5PPP/4Q1K1 w - - 0 1'
  const tradeHangGame = gameFromFenMove(tradeHangFen, 'Qe4')
  const tradeHangScores = [
    { cp: 500, mate: null, best: 'e1e3', pv: ['e1e3', 'g7g6', 'g2g3', 'g8g7'] },
    { cp: -300, mate: null, best: 'f6e4', pv: ['f6e4', 'd3e4', 'g7g6', 'g1f1'] },
  ]
  assert.deepEqual(getContinuationActions(tradeHangGame, tradeHangScores, ['Blunder'], 0), [])

  // 3) Mate in 1 (Fool's Mate: 2. g4?? allowing 2... Qh4#) is a 1-move event.
  const fools = gameFromMoves(['f3', 'e5', 'g4', 'Qh4#'], '0-1')
  const foolsScores = [
    { cp: -30, mate: null, best: 'e2e4', pv: ['e2e4', 'e7e5'] },
    { cp: -40, mate: null, best: 'e7e5', pv: ['e7e5', 'e2e4'] },
    { cp: -40, mate: null, best: 'e2e4', pv: ['e2e4', 'g8f6', 'b1c3', 'f8b4'] },
    { cp: -10000, mate: -1, best: 'd8h4', pv: ['d8h4'] },
    { cp: -10000, mate: 0, best: null },
  ]
  assert.deepEqual(getContinuationActions(fools, foolsScores, ['Book', 'Book', 'Blunder', 'Best'], 2), [])
})

test('evaluates Show Best and Show Why independently on Blunders and Mistakes', () => {
  // Position where White hangs Queen on c4 to undefended Rxc4 (trivial punishment -> omitted),
  // BUT White's missed best move was a multi-move back-rank mate (Rxc8+ -> Show Best kept!).
  const fen = '2r3k1/5ppp/8/8/8/8/5PPP/2Q2RK1 w - - 0 1'
  const game = gameFromFenMove(fen, 'Qc4')
  const scores = [
    { cp: 10000, mate: 2, best: 'c1c8', pv: ['c1c8', 'g8h7', 'f1c1'] },
    { cp: -500, mate: null, best: 'c8c4', pv: ['c8c4', 'g2g3', 'g7g6'] },
  ]
  // Make sure c1c8 is actually checkmate in 1 here? No, g7/h7/f7 -> Qc8+ Rxc8? Let's verify exact line:
  // In fen `2r3k1/5ppp/8/8/8/8/5PPP/2Q2RK1 w - - 0 1`, Qxc8# is mate in 1.
  // Give Black a second rook on d8 so Qxc8 Rxc8 Rxc8# is mate in 2 (3 plies)!
  const mate2Fen = '2rr2k1/5ppp/8/8/8/8/5PPP/2Q2RK1 w - - 0 1'
  const mate2Game = gameFromFenMove(mate2Fen, 'Qc4')
  const mate2Scores = [
    { cp: 10000, mate: 2, best: 'c1c8', pv: ['c1c8', 'd8c8', 'f1c1', 'c8c1'] },
    { cp: -500, mate: null, best: 'c8c4', pv: ['c8c4', 'g2g3', 'g7g6'] },
  ]
  const onlyBest = getContinuationActions(mate2Game, mate2Scores, ['Blunder'], 0)
  assert.equal(onlyBest.length, 1)
  assert.equal(onlyBest[0].kind, 'best')
  assert.equal(onlyBest[0].anchorPly, 0) // Before played move
  assert.deepEqual(onlyBest[0].moves, ['c1c8', 'd8c8', 'f1c1', 'c8c1'])

  // Now test BOTH Show Best and Show Why when both are multi-move tactics:
  // White plays h3?? missing Qxc8 Rxc8 Rc1, AND Black punishes with Rxc1 Rxc1 Rd1+ Rxd1.
  const bothGame = gameFromFenMove(mate2Fen, 'h3')
  const bothScores = [
    { cp: 400, mate: null, best: 'c1c8', pv: ['c1c8', 'd8c8', 'f1c1', 'c8c1'] },
    { cp: -600, mate: null, best: 'c8c1', pv: ['c8c1', 'f1c1', 'd8d1', 'c1d1', 'g7g6'] },
  ]
  const bothActions = getContinuationActions(bothGame, bothScores, ['Blunder'], 0)
  assert.deepEqual(bothActions.map((a) => a.kind), ['best', 'punish'])
  assert.equal(bothActions[0].anchorPly, 0) // Before played move
  assert.equal(bothActions[1].anchorPly, 1) // After played move
  // Trailing quiet g7g6 trimmed at natural stop!
  assert.deepEqual(bothActions[1].moves, ['c8c1', 'f1c1', 'd8d1', 'c1d1'])
})

test('supports Miss, tactical Inaccuracy, Brilliant, and Great while skipping quiet inaccuracies and non-eligible labels', () => {
  // Miss: missed fork Nc7+ Kf8 Nxa8
  const forkFen = 'r3k2r/ppp2ppp/8/1N6/8/8/PPP2PPP/R3K2R w KQkq - 0 1'
  const forkGame = gameFromFenMove(forkFen, 'a3')
  const forkScores = [
    { cp: 450, mate: null, best: 'b5c7', pv: ['b5c7', 'e8f8', 'c7a8', 'h7h5', 'e1c1'] },
    { cp: 10, mate: null, best: 'e8c8', pv: ['e8c8', 'e1c1'] },
  ]
  const missActions = getContinuationActions(forkGame, forkScores, ['Miss'], 0)
  assert.equal(missActions.length, 1)
  assert.equal(missActions[0].kind, 'best')
  assert.equal(missActions[0].anchorPly, 0)
  assert.deepEqual(missActions[0].moves, ['b5c7', 'e8f8', 'c7a8'])

  // Quiet Inaccuracy: purely quiet moves -> omitted
  const quietScores = [
    { cp: 40, mate: null, best: 'e1g1', pv: ['e1g1', 'e8g8', 'f1e1', 'h7h6'] },
    { cp: 0, mate: null, best: 'e8g8', pv: ['e8g8', 'e1g1'] },
  ]
  assert.deepEqual(getContinuationActions(forkGame, quietScores, ['Inaccuracy'], 0), [])

  // Ineligible label ('Best' / 'Good') -> never shows button
  assert.deepEqual(getContinuationActions(forkGame, forkScores, ['Good'], 0), [])

  // Brilliant (Opera Game 16. Qb8+ -> 16... Nxb8 17. Rd8#)
  const opera = gameFromMoves([
    'e4', 'e5', 'Nf3', 'd6', 'd4', 'Bg4', 'dxe5', 'Bxf3', 'Qxf3', 'dxe5',
    'Bc4', 'Nf6', 'Qb3', 'Qe7', 'Nc3', 'c6', 'Bg5', 'b5', 'Nxb5', 'cxb5',
    'Bxb5+', 'Nbd7', 'O-O-O', 'Rd8', 'Rxd7', 'Rxd7', 'Rd1', 'Qe6', 'Bxd7+', 'Nxd7',
    'Qb8+', 'Nxb8', 'Rd8#',
  ])
  const qb8Idx = 30
  const operaScores = opera.fens.map(() => ({ cp: 0, mate: null }))
  operaScores[qb8Idx] = { cp: 10000, mate: 2, best: 'b3b8', pv: ['b3b8', 'd7b8', 'd1d8'] }
  operaScores[qb8Idx + 1] = { cp: 10000, mate: 1, best: 'd7b8', pv: ['d7b8', 'd1d8'] }
  const operaLabels = opera.moves.map(() => 'Best')
  operaLabels[qb8Idx] = 'Brilliant'

  const brilliantActions = getContinuationActions(opera, operaScores, operaLabels, qb8Idx)
  assert.equal(brilliantActions.length, 1)
  assert.equal(brilliantActions[0].kind, 'follow')
  assert.equal(brilliantActions[0].anchorPly, qb8Idx + 1) // Branches after Qb8+
  assert.deepEqual(brilliantActions[0].moves, ['d7b8', 'd1d8'])
  assert.equal(brilliantActions[0].needsExtension, false)
})

test('truncateToNaturalStop stops at checkmate, bridges quiet tactical forks, and flags mid-tactic PVs for extension', () => {
  // 1) Quiet fork setup after trade: 1. Nxe5 Nxe5 2. d4 Bd6 3. dxe5 then quiet 3... O-O 4. Be2
  const forkSetupFen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1'
  const bridged = truncateToNaturalStop(forkSetupFen, [
    'f3e5', 'c6e5', 'd2d4', 'c5d6', 'd4e5', 'd6e5', 'f1d3', 'e8g8',
  ])
  assert.deepEqual(bridged.moves, ['f3e5', 'c6e5', 'd2d4', 'c5d6', 'd4e5', 'd6e5'])
  assert.equal(bridged.needsExtension, false)

  // 2) Truncated PV ending in check flags needsExtension = true
  const forkFen = 'r3k2r/ppp2ppp/8/1N6/8/8/PPP2PPP/R3K2R w KQkq - 0 1'
  const midCheck = truncateToNaturalStop(forkFen, ['b5c7'])
  assert.deepEqual(midCheck.moves, ['b5c7'])
  assert.equal(midCheck.needsExtension, true)
})

test('legacy cached scores without PV filter obvious hanging pieces and lazily extend non-trivial lines', () => {
  // Legacy hanging queen (no pv array): filtered out synchronously
  const hangFen = '2r3k1/5ppp/8/8/8/8/5PPP/2Q3K1 w - - 0 1'
  const hangGame = gameFromFenMove(hangFen, 'Qc4')
  const legacyHangScores = [
    { cp: 400, mate: null, best: 'c1e3' },
    { cp: -500, mate: null, best: 'c8c4' },
  ]
  const legacyHangActions = getContinuationActions(hangGame, legacyHangScores, ['Blunder'], 0)
  assert.equal(legacyHangActions.some((a) => a.kind === 'punish'), false)

  // Legacy fork check (no pv array): accepted with needsExtension = true
  const forkFen = 'r3k2r/ppp2ppp/8/1N6/8/8/PPP2PPP/R3K2R w KQkq - 0 1'
  const forkGame = gameFromFenMove(forkFen, 'a3')
  const legacyForkScores = [
    { cp: 450, mate: null, best: 'b5c7' },
    { cp: 10, mate: null, best: 'e8c8' },
  ]
  const legacyForkActions = getContinuationActions(forkGame, legacyForkScores, ['Miss'], 0)
  assert.equal(legacyForkActions.length, 1)
  assert.equal(legacyForkActions[0].moves.length, 1)
  assert.equal(legacyForkActions[0].needsExtension, true)
})

test('createLinePlayer handles auto-play, pause/resume, replay, lazy extension, and clean cancellation inside variationStore', () => {
  const timers = createFakeTimers()
  const opera = gameFromMoves([
    'e4', 'e5', 'Nf3', 'd6', 'd4', 'Bg4', 'dxe5', 'Bxf3', 'Qxf3', 'dxe5',
    'Bc4', 'Nf6', 'Qb3', 'Qe7', 'Nc3', 'c6', 'Bg5', 'b5', 'Nxb5', 'cxb5',
    'Bxb5+', 'Nbd7', 'O-O-O', 'Rd8', 'Rxd7', 'Rxd7', 'Rd1', 'Qe6', 'Bxd7+', 'Nxd7',
    'Qb8+', 'Nxb8', 'Rd8#',
  ])
  const originalMainline = JSON.stringify(opera.moves)
  const store = createVariationStore(opera)

  const played = []
  const player = createLinePlayer({
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    playStep: ({ anchorPly, uci, isFirst }) => {
      if (isFirst) store.returnToMainline(anchorPly)
      const parsed = { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }
      const res = store.playMove(anchorPly, parsed, { forceBranch: true })
      if (!res.ok) return { ok: false }
      played.push(res.node.move.san)
      return { ok: true, terminal: Boolean(res.node.terminal) }
    },
  })

  // Even though Nxb8 and Rd8# match the actual mainline after Qb8+, forceBranch keeps us in a branch!
  const action = {
    kind: /** @type {const} */ ('follow'),
    buttonLabel: 'Show Line',
    titleLabel: 'Brilliant line',
    originPly: 31,
    anchorPly: 31,
    anchorFen: opera.fens[31],
    moves: ['d7b8'],
    needsExtension: true,
    mate: 1,
  }

  assert.equal(player.start(action), true)
  assert.deepEqual(played, ['Nxb8'])
  assert.equal(store.isExploring(), true)
  assert.equal(player.getState().waitingForExtension, true)

  // Lazily supply engine extension for the remaining move Rd8#
  assert.equal(player.supplyExtension(['d1d8'], { mate: 1 }), true)
  assert.equal(player.getState().waitingForExtension, false)
  assert.equal(player.getState().totalSteps, 2)

  assert.equal(timers.nextDelay(), 1250)

  // Pause before timer fires -> no stale timer remains
  player.pause()
  assert.equal(player.getState().status, 'paused')
  assert.equal(timers.pendingCount(), 0)

  // Resume -> schedules next step, executes Rd8# and ends cleanly at checkmate
  player.resume()
  assert.equal(player.getState().status, 'playing')
  assert.equal(timers.nextDelay(), 260)
  assert.equal(timers.runNext(), true)
  assert.deepEqual(played, ['Nxb8', 'Rd8#'])
  assert.equal(player.getState().status, 'ended')
  assert.equal(timers.pendingCount(), 0)
  assert.equal(store.isExploring(), true) // Leaves user in the branch!

  // Replay reuses the branch cleanly, and cancel() leaves zero timers
  assert.equal(player.replay(), true)
  assert.equal(player.getState().status, 'playing')
  assert.equal(timers.pendingCount(), 1)
  assert.equal(timers.nextDelay(), 1250)
  player.cancel()
  assert.equal(player.getState().status, 'idle')
  assert.equal(timers.pendingCount(), 0)

  // Mainline was never mutated
  assert.equal(JSON.stringify(opera.moves), originalMainline)
})
