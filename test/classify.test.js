import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { parseGame } from '../src/game.js'
import {
  CLASSIFICATION_VERSION,
  bookLength,
  classify,
  classifyAll,
  hasUsableScores,
  normalizeScores,
} from '../src/classify.js'

function gameFromMoves(sanMoves, result = '1-0') {
  const tokens = []
  for (let i = 0; i < sanMoves.length; i++) {
    if (i % 2 === 0) tokens.push(`${Math.floor(i / 2) + 1}.`)
    tokens.push(sanMoves[i])
  }
  return parseGame(`${tokens.join(' ')} ${result}`)
}

function gameFromFenMove(fen, san) {
  const before = new Chess(fen)
  const move = before.move(san)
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

test('Forced triggers for the only legal move even with noisy or missing bestmove data', () => {
  const testFen = 'r3R2k/6pp/8/8/8/8/8/6K1 b - - 0 1'
  assert.equal(new Chess(testFen).moves().length, 1)
  const game = gameFromFenMove(testFen, 'Rxe8+')
  const scores = [
    { cp: -200, mate: null, best: null, second: null, secondBest: null, secondMate: null },
    { cp: 800, mate: null, best: null, second: null, secondBest: null, secondMate: null },
  ]
  assert.equal(classify(game, scores, 0, 5), 'Forced')
})

test('Real direct sacrifice (Greek Gift Bxh7+) is Brilliant when sound and unique', () => {
  const game = gameFromMoves([
    'e4', 'e6', 'd4', 'd5', 'Nc3', 'Nf6', 'e5', 'Nfd7', 'Bd3', 'Be7',
    'Nf3', 'O-O', 'Bxh7+',
  ])
  const idx = game.moves.length - 1
  const scores = game.fens.map(() => ({ cp: 0, mate: null }))
  scores[idx] = { cp: 320, mate: null, best: 'd3h7', second: 20, secondBest: 'h2h4', secondMate: null }
  scores[idx + 1] = { cp: 320, mate: null }
  assert.equal(classify(game, scores, idx, 0), 'Brilliant')
})

test('Real passive sacrifice (Legal trap Nxe5 offering d1 queen) is Brilliant', () => {
  const game = gameFromMoves([
    'e4', 'e5', 'Nf3', 'd6', 'Bc4', 'Bg4', 'Nc3', 'g6', 'Nxe5',
  ])
  const idx = game.moves.length - 1
  const scores = game.fens.map(() => ({ cp: 0, mate: null }))
  scores[idx] = { cp: 450, mate: null, best: 'f3e5', second: 50, secondBest: 'h2h3', secondMate: null }
  scores[idx + 1] = { cp: 450, mate: null }
  assert.equal(classify(game, scores, idx, 0), 'Brilliant')
})

test('Fake sacrifice with pinned defender is Great/Best, not Brilliant', () => {
  // Black c6 pawn is pinned to Kc8 by White Rc1, so cxb5 is illegal after Nb5.
  const fen = '2k5/8/2p5/8/3N4/8/8/2R3K1 w - - 0 1'
  const game = gameFromFenMove(fen, 'Nb5')
  assert.equal(new Chess(game.fens[1]).moves({ verbose: true }).some(m => m.to === 'b5'), false)
  const scores = [
    { cp: 300, mate: null, best: 'd4b5', second: 0, secondBest: 'g1f2', secondMate: null },
    { cp: 300, mate: null },
  ]
  assert.equal(classify(game, scores, 0, 0), 'Great')
})

test('Fake sacrifice that is an equal trade or discovered attack recouping a queen is not Brilliant', () => {
  // 1) Queen takes Rook defended by Queen, White Rook recaptures (net material change = 0).
  const tradeFen = '3q3k/8/8/3r3R/8/8/8/3Q2K1 w - - 0 1'
  const tradeGame = gameFromFenMove(tradeFen, 'Qxd5')
  const tradeScores = [
    { cp: 400, mate: null, best: 'd1d5', second: 0, secondBest: 'g1f2', secondMate: null },
    { cp: 400, mate: null },
  ]
  assert.equal(classify(tradeGame, tradeScores, 0, 0), 'Best')

  // 2) Rook takes pawn on e5 defended by f6, uncovering White Bh1 winning undefended Black Qa8.
  const discFen = 'q6k/8/5p2/3Rp3/8/8/8/6KB w - - 0 1'
  const discGame = gameFromFenMove(discFen, 'Rxe5')
  const afterRxe5 = new Chess(discGame.fens[1])
  const fxe5 = afterRxe5.moves({ verbose: true }).find(m => m.san === 'fxe5')
  assert.ok(fxe5, 'Expected fxe5 to be legal')
  assert.ok(new Chess(fxe5.after).moves({ verbose: true }).some(m => m.san === 'Bxa8'))
  const discScores = [
    { cp: 450, mate: null, best: 'd5e5', second: 50, secondBest: 'g1f2', secondMate: null },
    { cp: 450, mate: null },
  ]
  assert.equal(classify(discGame, discScores, 0, 0), 'Best')
})

test('Already-hanging piece is not falsely labeled a Brilliant passive sacrifice', () => {
  // White rook on a1 is already attacked by Black bishop on c3 and undefended; Ke2 ignores it.
  const fen = '6k1/8/8/8/8/2b5/8/R3K3 w - - 0 1'
  const game = gameFromFenMove(fen, 'Ke2')
  const scores = [
    { cp: 150, mate: null, best: 'e1e2', second: -150, secondBest: 'e1f2', secondMate: null },
    { cp: 150, mate: null },
  ]
  assert.equal(classify(game, scores, 0, 0), 'Great')
})

test('Sacrifice in an already decided game (second best also crushing) is Best, not Brilliant or Great', () => {
  const game = gameFromMoves([
    'e4', 'e6', 'd4', 'd5', 'Nc3', 'Nf6', 'e5', 'Nfd7', 'Bd3', 'Be7',
    'Nf3', 'O-O', 'Bxh7+',
  ])
  const idx = game.moves.length - 1
  const scores = game.fens.map(() => ({ cp: 0, mate: null }))
  scores[idx] = { cp: 1000, mate: null, best: 'd3h7', second: 500, secondBest: 'h2h4', secondMate: null }
  scores[idx + 1] = { cp: 1000, mate: null }
  assert.equal(classify(game, scores, idx, 0), 'Best')

  const quietGame = gameFromMoves(['e4'])
  const quietScores = [
    { cp: 1200, mate: null, best: 'e2e4', second: 400, secondBest: 'd2d4', secondMate: null },
    { cp: 1200, mate: null },
  ]
  assert.equal(classify(quietGame, quietScores, 0, 0), 'Best')
})

test('Refuted best-move candidate (shallow horizon drop) is Best, not Brilliant or Great', () => {
  const game = gameFromMoves([
    'e4', 'e6', 'd4', 'd5', 'Nc3', 'Nf6', 'e5', 'Nfd7', 'Bd3', 'Be7',
    'Nf3', 'O-O', 'Bxh7+',
  ])
  const idx = game.moves.length - 1
  const scores = game.fens.map(() => ({ cp: 0, mate: null }))
  scores[idx] = { cp: 350, mate: null, best: 'd3h7', second: 0, secondBest: 'h2h4', secondMate: null }
  scores[idx + 1] = { cp: -100, mate: null }
  assert.equal(classify(game, scores, idx, 0), 'Best')
})

test('Near-tied top moves promote secondBest to Best only when eval confirms no drop', () => {
  const game = gameFromMoves(['e4', 'e5'])
  assert.equal(
    classify(game, [
      { cp: 20, mate: null, best: 'd2d4', second: 16, secondBest: 'e2e4', secondMate: null },
      { cp: 16, mate: null },
    ], 0, 0),
    'Best'
  )
  assert.equal(
    classify(game, [
      { cp: 20, mate: null, best: 'd2d4', second: 18, secondBest: 'e2e4', secondMate: null },
      { cp: -100, mate: null },
    ], 0, 0),
    'Inaccuracy'
  )
  assert.equal(
    classify(game, [
      { cp: 10000, mate: 1, best: 'd2d4', second: 10000, secondBest: 'e2e4', secondMate: 5 },
      { cp: 10000, mate: 5 },
    ], 0, 0),
    'Good'
  )
})

test('Forced mate transitions handle missed mates, delays, and walking into mate', () => {
  const game = gameFromMoves(['e4', 'e5', 'Qh5', 'Nc6'])
  assert.equal(
    classify(game, [
      { cp: 0 },
      { cp: 0 },
      { cp: 10000, mate: 1, best: 'h5f7', second: 800, secondBest: 'h5e2', secondMate: null },
      { cp: 800, mate: null },
    ], 2, 0),
    'Miss'
  )
  assert.equal(
    classify(game, [
      { cp: 0 },
      { cp: 0 },
      { cp: 10000, mate: 3, best: 'h5f7', second: 0, secondBest: 'h5e2', secondMate: null },
      { cp: 0, mate: null },
    ], 2, 0),
    'Miss'
  )
  assert.equal(
    classify(game, [
      { cp: 0 },
      { cp: 0 },
      { cp: 10000, mate: 1, best: 'h5f7', second: -10000, secondBest: 'h5e2', secondMate: -2 },
      { cp: -10000, mate: -2 },
    ], 2, 0),
    'Blunder'
  )
  assert.equal(
    classify(game, [
      { cp: -350, mate: null },
      { cp: -350, mate: null },
      { cp: -350, mate: null, best: 'h5e2', second: -10000, secondBest: 'h5g5', secondMate: -2 },
      { cp: -10000, mate: -2 },
    ], 2, 0),
    'Blunder'
  )
  assert.equal(
    classify(game, [
      { cp: -10000, mate: -6 },
      { cp: -10000, mate: -6 },
      { cp: -10000, mate: -6, best: 'h5e2' },
      { cp: -10000, mate: -5 },
    ], 2, 0),
    'Excellent'
  )
  assert.equal(
    classify(game, [
      { cp: -10000, mate: -6 },
      { cp: -10000, mate: -6 },
      { cp: -10000, mate: -6, best: 'h5e2' },
      { cp: -10000, mate: -2 },
    ], 2, 0),
    'Good'
  )
})

test('Book transitions drop out on blunders and do not jump back into Book', () => {
  const game = gameFromMoves(['e4', 'e5', 'Nf3', 'f6', 'Nxe5'])
  const scores = [
    { cp: 20, mate: null },
    { cp: 20, mate: null },
    { cp: 25, mate: null },
    { cp: 25, mate: null },
    { cp: 400, mate: null },
    { cp: 400, mate: null },
  ]
  const labels = classifyAll(game, scores, 5)
  assert.deepEqual(labels.slice(0, 3), ['Book', 'Book', 'Book'])
  assert.equal(labels[3], 'Blunder')
  assert.notEqual(labels[4], 'Book')

  const fools = gameFromMoves(['f3', 'e5', 'g4', 'Qh4#'], '0-1')
  const fScores = [
    { cp: -40, mate: null },
    { cp: -40, mate: null },
    { cp: -40, mate: null },
    { cp: -10000, mate: -1 },
    { cp: -10000, mate: 0 },
  ]
  const fLabels = classifyAll(fools, fScores, 4)
  assert.equal(fLabels[0], 'Book')
  assert.equal(fLabels[1], 'Book')
  assert.equal(fLabels[2], 'Blunder')
  assert.equal(fLabels[3], 'Best')

  const longMoves = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'd6', 'c3', 'O-O']
  const longGame = gameFromMoves(longMoves)
  assert.equal(bookLength(longGame.moves, `\r\n${longMoves.join(' ')}\r\n\r\n`), 16)
})

test('Already decided positions soften non-mate cp swings', () => {
  const game = gameFromMoves(['e4'])
  assert.equal(classify(game, [{ cp: 1000 }, { cp: 700 }], 0, 0), 'Good')
  // +1200 -> +480 stays >= 85% expected score, capped at Inaccuracy.
  assert.equal(classify(game, [{ cp: 1200 }, { cp: 480 }], 0, 0), 'Inaccuracy')
  assert.equal(classify(game, [{ cp: -800 }, { cp: -1300 }], 0, 0), 'Good')
})

test('Tactical Miss distinguishes missed opponent blunder from self-inflicted blunder', () => {
  const game = gameFromMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])
  // Opponent blundered (+170 -> +380 -> +170): Miss even while still +1.7 up.
  assert.equal(
    classify(game, [
      { cp: 0 },
      { cp: 0 },
      { cp: 0 },
      { cp: 170 },
      { cp: 380, best: 'd2d4' },
      { cp: 170 },
    ], 4, 0),
    'Miss'
  )
  // Self-inflicted blunder (no prior opponent mistake: +170 -> +170 -> -200): Blunder.
  assert.equal(
    classify(game, [
      { cp: 0 },
      { cp: 0 },
      { cp: 0 },
      { cp: 170 },
      { cp: 170, best: 'd2d4' },
      { cp: -200 },
    ], 4, 0),
    'Blunder'
  )
})

test('Cache compatibility validates old scores, normalizes missing fields, and rejects corrupt caches', () => {
  const game = gameFromMoves(['e4', 'e5'])
  assert.equal(CLASSIFICATION_VERSION, 2)

  const oldScores = [
    { best: 'e2e4', mate: null, cp: 25, second: 10, extra: 'keep-me' },
    { best: 'e7e5', mate: null, cp: 20, second: 5 },
    { best: 'g1f3', mate: null, cp: 30, second: null },
  ]
  assert.equal(hasUsableScores(oldScores, game), true)
  const normalized = normalizeScores(oldScores)
  assert.equal(normalized[0].extra, 'keep-me')
  assert.equal(normalized[0].secondBest, null)
  assert.equal(normalized[0].secondMate, null)
  assert.deepEqual(classifyAll(game, normalized, 2), ['Book', 'Book'])

  assert.equal(hasUsableScores(null, game), false)
  assert.equal(hasUsableScores(oldScores.slice(0, 2), game), false)
  assert.equal(hasUsableScores([{ cp: NaN }, { cp: 0 }, { cp: 0 }], game), false)
  assert.equal(hasUsableScores([{ cp: 0, mate: 'bad' }, { cp: 0 }, { cp: 0 }], game), false)
})

test('saveReview preserves original savedAt, url, and extra metadata when upgrading cache', async () => {
  const storageLocal = new Map()
  const storageSession = new Map()
  const makeArea = map => ({
    get: async keys => {
      if (keys == null) return Object.fromEntries(map)
      const list = Array.isArray(keys) ? keys : [keys]
      const out = {}
      for (const k of list) if (map.has(k)) out[k] = map.get(k)
      return out
    },
    getKeys: async () => [...map.keys()],
    set: async obj => { for (const [k, v] of Object.entries(obj)) map.set(k, v) },
    remove: async keys => { for (const k of (Array.isArray(keys) ? keys : [keys])) map.delete(k) },
  })
  globalThis.chrome = { storage: { local: makeArea(storageLocal), session: makeArea(storageSession) } }

  const { saveReview } = await import('../src/library.js')
  const id = 'a'.repeat(64)
  const game = gameFromMoves(['e4', 'e5'])
  const originalSavedAt = 1700000000000
  storageLocal.set('info:' + id, {
    id,
    white: game.white,
    black: game.black,
    result: game.result,
    savedAt: originalSavedAt,
    url: 'https://example.com/game/1',
    customTag: 'kept',
  })

  await saveReview(
    id,
    { pgn: '1. e4 e5 1-0', scores: [], labels: [], classificationVersion: 2 },
    game,
    { preserveMetadata: true }
  )

  const info = storageLocal.get('info:' + id)
  assert.equal(info.savedAt, originalSavedAt)
  assert.equal(info.url, 'https://example.com/game/1')
  assert.equal(info.customTag, 'kept')
  assert.equal(storageLocal.get('review:' + id).pgn, '1. e4 e5 1-0')
  assert.equal(storageLocal.get('review:' + id).classificationVersion, 2)
})

test('a unique defensive capture averting mate can earn Great', () => {
  const defense = gameFromFenMove('6k1/7p/8/8/8/3q4/4P3/6K1 w - - 0 1', 'exd3')
  assert.equal(classify(defense, [
    { cp: 0, best: 'e2d3', second: -10000, secondBest: 'g1h2', secondMate: -2 },
    { cp: 0 },
  ], 0, 0), 'Great')
})

test('two mate scores are not a tie when one line adds several moves', () => {
  const game = gameFromMoves(['e4'])
  assert.equal(classify(game, [
    { cp: 10000, mate: 2, best: 'd2d4', second: 10000, secondBest: 'e2e4', secondMate: 7 },
    { cp: 10000, mate: 6 },
  ], 0, 0), 'Good')
})
