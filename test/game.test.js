import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseGame } from '../src/game.js'
import { parseScore } from '../src/engine.js'
import { bookLength, classify } from '../src/classify.js'

test('rejects unfinished, inconsistent, illegal, and nonstandard games', () => {
  for (const pgn of ['1. e4 *', '1. d4 d5', '1. e5 1-0', '[Result "*"]\n\n1. e4 1-0',
    '[Variant "Chess960"]\n\n1. e4 1-0', '[Result "1-0"]\n\n1. e4 *']) {
    assert.throws(() => parseGame(pgn), pgn)
  }
})

test('orients toward the saved username using real player tags only', () => {
  const pgn = '[White "Alice"]\n[Black " J4YN1K "]\n\n1. e4 e5 0-1'
  assert.equal(parseGame(pgn, ' j4yn1k ').orientation, 'b')
  assert.equal(parseGame(pgn, 'ALICE').orientation, 'w')
  assert.equal(parseGame(pgn, 'someone_else').orientation, 'w')
  assert.equal(parseGame('1. e4 1-0', 'black').orientation, 'w')
})

test('extracts main line, orientation and mate from a game with clocks', () => {
  const game = parseGame('[Black "Bob"]\n[WhiteElo "1410"]\n\n1. f3 {[%clk 0:04:56]} e5 2. g4 Qh4# 0-1','bob')
  assert.equal(game.orientation, 'b')
  assert.equal(game.moves[3].lan, 'd8h4')
  assert.equal(game.checkmate, true)
  assert.equal(game.fens.length, 5)
})

test('normalizes mate, cp and multi-PV data to white perspective', () => {
  assert.deepEqual(parseScore('info depth 10 multipv 1 score mate 2 nodes 9 pv d8h4', 'b'),
    { best: 'd8h4', mate: -2, cp: -10000 })
  assert.equal(parseScore('info depth 8 score cp -54 pv h7h6','b').cp, 54)
  assert.equal(parseScore('info depth 5 score cp 9 upperbound pv d2d3','w'), null)
})

test('book ends when the line diverges, large losses and misses respect mover color', () => {
  const game = parseGame('1. e4 e5 2. Nf3 f6 3. Nxe5 1-0')
  assert.ok(bookLength(game.moves, readFileSync('src/book.txt','utf8')) >= 3)
  const scores = [0,0,0,0,500,0].map(cp => ({cp}))
  assert.equal(classify(game,scores,0,3), 'Book')
  assert.equal(classify(game,scores,3,3), 'Blunder')
  assert.equal(classify(game,scores,4,3), 'Miss')
  scores[4].best = 'f3e5'
  scores[4].second = 0
  scores[5].cp = 500
  assert.equal(classify(game,scores,4,3), 'Brilliant')
})

test('score-loss bands and an only move yield distinct classifications', () => {
  const game = parseGame('1. e4 1-0')
  const label = (cp, best, second) => classify(game, [{cp: 0, best, second}, {cp}], 0, 0)
  assert.equal(label(0, 'e2e4', -300), 'Great')
  assert.equal(label(0, 'e2e4', -25), 'Best')
  assert.equal(label(-5), 'Excellent')
  assert.equal(label(-40), 'Good')
  assert.equal(label(-90), 'Inaccuracy')
  assert.equal(label(-180), 'Mistake')
  assert.equal(label(-400), 'Blunder')
})

test('promotion changes material without inventing a pawn capture', async () => {
  const { computeMaterial } = await import('../src/board.js')
  const game = parseGame('1. a4 h5 2. a5 h4 3. a6 h3 4. axb7 hxg2 5. bxa8=Q 1-0')
  const material = computeMaterial(game.moves, game.moves.length)
  assert.equal(material.whiteAdvantage, 13)
  assert.deepEqual(material.capturedByBlack, [{code:'wP',count:1}])
  assert.deepEqual(material.capturedByWhite, [{code:'bP',count:1},{code:'bR',count:1}])
})
