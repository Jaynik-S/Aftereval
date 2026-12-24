import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseGame } from '../src/game.js'
import { bookLength, classifyAll, normalizeScores } from '../src/classify.js'
import {
  CLASSIFICATION_ORDER,
  PHASES,
  accuracyToPerformanceElo,
  computeGameStats,
  detectPhases,
  formatAccuracy,
  formatRating,
} from '../src/stats.js'

const book = readFileSync('src/book.txt', 'utf8')

function gameFromMoves(sanMoves, { result = '1-0', whiteElo = null, blackElo = null } = {}) {
  const headers = []
  if (whiteElo != null) headers.push(`[WhiteElo "${whiteElo}"]`)
  if (blackElo != null) headers.push(`[BlackElo "${blackElo}"]`)
  headers.push(`[Result "${result}"]`)
  const tokens = []
  for (let i = 0; i < sanMoves.length; i++) {
    if (i % 2 === 0) tokens.push(`${Math.floor(i / 2) + 1}.`)
    tokens.push(sanMoves[i])
  }
  return parseGame(`${headers.join('\n')}\n\n${tokens.join(' ')} ${result}`)
}

test('counts all move classifications per side and matches total labeled moves', () => {
  const moves = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7']
  const game = gameFromMoves(moves, { result: '1/2-1/2' })
  const scores = game.fens.map((_, i) => ({
    cp: 20,
    mate: null,
    best: game.moves[i]?.lan ?? null,
    second: 0,
    secondBest: null,
    secondMate: null,
  }))
  const labels = [
    'Book', 'Book',
    'Brilliant', 'Blunder',
    'Great', 'Mistake',
    'Best', 'Miss',
    'Excellent', 'Inaccuracy',
  ]

  const stats = computeGameStats(game, scores, labels)
  assert.equal(stats.completed, true)
  assert.equal(stats.counts.w.Book, 1)
  assert.equal(stats.counts.w.Brilliant, 1)
  assert.equal(stats.counts.w.Great, 1)
  assert.equal(stats.counts.w.Best, 1)
  assert.equal(stats.counts.w.Excellent, 1)
  assert.equal(stats.counts.w.Blunder, 0)

  assert.equal(stats.counts.b.Book, 1)
  assert.equal(stats.counts.b.Blunder, 1)
  assert.equal(stats.counts.b.Mistake, 1)
  assert.equal(stats.counts.b.Miss, 1)
  assert.equal(stats.counts.b.Inaccuracy, 1)
  assert.equal(stats.counts.b.Best, 0)

  const sumSide = (side) =>
    CLASSIFICATION_ORDER.reduce((acc, label) => acc + stats.counts[side][label], 0)
  assert.equal(sumSide('w'), 5)
  assert.equal(sumSide('b'), 5)

  // movesByLabel mirrors counts per side with exact 1-indexed plies and SANs
  assert.deepEqual(stats.movesByLabel.Brilliant.w, [{ ply: 3, moveIndex: 2, san: 'Nf3', color: 'w' }])
  assert.deepEqual(stats.movesByLabel.Brilliant.b, [])
  assert.deepEqual(stats.movesByLabel.Blunder.b, [{ ply: 4, moveIndex: 3, san: 'Nc6', color: 'b' }])
  assert.deepEqual(stats.movesByLabel.Book.w, [{ ply: 1, moveIndex: 0, san: 'e4', color: 'w' }])
  assert.deepEqual(stats.movesByLabel.Book.b, [{ ply: 2, moveIndex: 1, san: 'e5', color: 'b' }])
  for (const label of CLASSIFICATION_ORDER) {
    assert.equal(stats.movesByLabel[label].w.length, stats.counts.w[label])
    assert.equal(stats.movesByLabel[label].b.length, stats.counts.b[label])
  }
})

test('short game (Fools Mate) reaches only opening and keeps ratings grounded without Elo headers', () => {
  const game = parseGame('1. f3 e5 2. g4 Qh4# 0-1')
  const scores = [
    { cp: 20, mate: null, best: 'e2e4' },
    { cp: -60, mate: null, best: 'e7e5' },
    { cp: -60, mate: null, best: 'e2e4' },
    { cp: -10000, mate: -1, best: 'd8h4' },
    { cp: -10000, mate: 0, best: null },
  ]
  const labels = classifyAll(game, scores, bookLength(game.moves, book))
  const stats = computeGameStats(game, scores, labels)

  assert.equal(stats.completed, true)
  assert.deepEqual(stats.phases, ['opening', 'opening', 'opening', 'opening'])
  assert.equal(stats.phaseStats.opening.reached, true)
  assert.equal(stats.phaseStats.middlegame.reached, false)
  assert.equal(stats.phaseStats.endgame.reached, false)
  assert.equal(stats.phaseStats.middlegame.w.rating, null)
  assert.equal(stats.phaseStats.middlegame.b.rating, null)
  assert.equal(stats.phaseStats.endgame.w.rating, null)
  assert.equal(stats.phaseStats.endgame.b.rating, null)

  // Black played accurately and delivered mate, White blundered mate-in-1.
  assert.ok(stats.accuracy.b > 95)
  assert.ok(stats.accuracy.w < 55)
  // Short-game shrinkage prevents a 2-move mate from awarding a 3000+ GM rating.
  assert.ok(stats.rating.b >= 1300 && stats.rating.b <= 2100, `Unexpected Black rating: ${stats.rating.b}`)
  assert.ok(stats.rating.w >= 200 && stats.rating.w <= 950, `Unexpected White rating: ${stats.rating.w}`)
  assert.ok(stats.rating.b > stats.rating.w)
})

test('Opera Game transitions opening -> middlegame and does not fabricate an endgame', () => {
  const opera = parseGame(
    '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 ' +
    '8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 ' +
    '14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0'
  )
  const labels = opera.moves.map((_, i) => (i < 6 ? 'Book' : 'Best'))
  const phases = detectPhases(opera, labels)

  assert.equal(phases[0], 'opening')
  assert.ok(phases.includes('middlegame'))
  assert.equal(phases.includes('endgame'), false)

  // Phases are strictly monotonic (never regress from middlegame back to opening).
  const order = { opening: 0, middlegame: 1, endgame: 2 }
  for (let i = 1; i < phases.length; i++) {
    assert.ok(order[phases[i]] >= order[phases[i - 1]], `Phase regressed at ply ${i}`)
  }
})

test('full game reaching an endgame populates opening, middlegame, and endgame phases separately', () => {
  // Exchange queens and minor pieces into a rook+pawn endgame.
  const moves = [
    'e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4', 'Nf6',
    'Nxc6', 'bxc6', 'e5', 'Qe7', 'Qe2', 'Nd5', 'c4', 'Ba6',
    'b3', 'g6', 'f4', 'Bg7', 'Ba3', 'Qe6', 'Qd2', 'Nxf4',
    'Qxf4', 'Qxe5+', 'Qxe5+', 'Bxe5', 'Nc3', 'Bxc3+', 'Ke2', 'Bxa1',
    'g3', 'O-O-O', 'Bh3', 'Rhe8+', 'Kf2', 'Bd4+', 'Kg2', 'Re2+',
    'Kf3', 'Rxa2', 'Be7', 'Re8',
  ]
  const game = gameFromMoves(moves, { result: '0-1' })

  // Construct synthetic scores: Black plays cleanly everywhere; White plays well in opening,
  // slips in middlegame, and blunders in endgame.
  const scores = game.fens.map(() => ({ cp: 0, mate: null }))
  const phases = detectPhases(game, game.moves.map((_, i) => (i < 8 ? 'Book' : 'Best')))
  assert.ok(phases.includes('opening'))
  assert.ok(phases.includes('middlegame'))
  assert.ok(phases.includes('endgame'))

  let cp = 15
  scores[0] = { cp, mate: null, best: game.moves[0].lan }
  for (let i = 0; i < game.moves.length; i++) {
    const move = game.moves[i]
    const phase = phases[i]
    if (move.color === 'w' && phase === 'middlegame' && i % 4 === 0) {
      cp -= 95
    } else if (move.color === 'w' && phase === 'endgame') {
      cp -= 160
    }
    scores[i + 1] = { cp, mate: null, best: game.moves[i + 1]?.lan ?? null }
    if (move.color === 'b') {
      scores[i].best = move.lan
    }
  }

  const labels = classifyAll(game, scores, 8)
  const stats = computeGameStats(game, scores, labels)

  for (const phase of PHASES) {
    assert.equal(stats.phaseStats[phase].reached, true, `Expected ${phase} to be reached`)
    assert.ok(stats.phaseStats[phase].w.moves > 0)
    assert.ok(stats.phaseStats[phase].b.moves > 0)
    assert.ok(stats.phaseStats[phase].w.rating !== null)
    assert.ok(stats.phaseStats[phase].b.rating !== null)
  }

  // White played best in opening and degraded in endgame.
  assert.ok(stats.phaseStats.opening.w.accuracy > stats.phaseStats.endgame.w.accuracy)
  assert.ok(stats.phaseStats.opening.w.rating > stats.phaseStats.endgame.w.rating)
  // Black played accurately throughout and won.
  assert.ok(stats.accuracy.b > stats.accuracy.w)
  assert.ok(stats.rating.b > stats.rating.w)
})

test('heavily losing game does not let garbage-time moves inflate a decisive blunderer to high accuracy', () => {
  // Real 41-move legal game (Fischer-Spassky); synthetic evals simulate a move-4 fatal blunder
  // by Black followed by 35+ dead-lost moves.
  const game = parseGame(readFileSync('test/sample.pgn', 'utf8'))

  const scores = game.fens.map(() => ({ cp: 20, mate: null }))
  for (let i = 0; i < game.moves.length; i++) {
    const move = game.moves[i]
    if (i < 7) {
      scores[i] = { cp: 20, mate: null, best: move.lan }
      scores[i + 1] = { cp: 20, mate: null }
    } else if (i === 7) {
      // Black blunders from equal (+20) to dead lost (+1100)
      scores[i] = { cp: 20, mate: null, best: 'a7a6' }
      scores[i + 1] = { cp: 1100, mate: null }
    } else {
      // Remaining moves stay dead lost (+1100 -> +1100), so winDrop ~ 0
      scores[i] = { cp: 1100, mate: null, best: move.lan }
      scores[i + 1] = { cp: 1100, mate: null }
    }
  }
  const labels = classifyAll(game, scores, 4)
  const stats = computeGameStats(game, scores, labels)

  // Naive average would give Black ~96%; decided-position discounting + harmonic blend keeps it realistic.
  assert.ok(stats.accuracy.w > 95)
  assert.ok(stats.accuracy.b < 75, `Expected Black accuracy < 75 after fatal blunder, got ${stats.accuracy.b}`)
  assert.ok(stats.rating.b < stats.rating.w - 400)
})

test('rating anchor grounds rated games while unrated PGNs still produce sensible ratings', () => {
  const moves = [
    'e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6',
    'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'd6', 'c3', 'O-O',
    'h3', 'Na5', 'Bc2', 'c5', 'd4', 'Qc7', 'Nbd2', 'cxd4',
    'cxd4', 'Nc6', 'Nb3', 'a5', 'Be3', 'a4', 'Nbd2', 'Bd7',
  ]
  const gmGame = gameFromMoves(moves, { result: '1-0', whiteElo: 2750, blackElo: 2700 })
  const clubGame = gameFromMoves(moves, { result: '1-0', whiteElo: 1100, blackElo: 1100 })
  const unratedGame = gameFromMoves(moves, { result: '1-0' })

  // Identical accurate play by White (~95%), slightly weaker by Black (~85%)
  const buildScores = (game) => {
    const scores = [{ cp: 20, mate: null, best: game.moves[0].lan }]
    let cp = 20
    for (let i = 0; i < game.moves.length; i++) {
      const m = game.moves[i]
      if (m.color === 'b' && i >= 12 && i % 4 === 1) cp += 65
      scores.push({ cp, mate: null, best: game.moves[i + 1]?.lan ?? null })
      if (m.color === 'w') scores[i].best = m.lan
    }
    return scores
  }

  const gmScores = buildScores(gmGame)
  const gmStats = computeGameStats(gmGame, gmScores, classifyAll(gmGame, gmScores, 10))
  const clubScores = buildScores(clubGame)
  const clubStats = computeGameStats(clubGame, clubScores, classifyAll(clubGame, clubScores, 10))
  const unratedScores = buildScores(unratedGame)
  const unratedStats = computeGameStats(unratedGame, unratedScores, classifyAll(unratedGame, unratedScores, 10))

  // Accuracy depends strictly on moves & evals, never on Elo headers.
  assert.equal(gmStats.accuracy.w, clubStats.accuracy.w)
  assert.equal(gmStats.accuracy.w, unratedStats.accuracy.w)

  // Predicted rating adapts smoothly to the rating pool when present, and stays grounded when absent.
  assert.ok(gmStats.rating.w > unratedStats.rating.w)
  assert.ok(unratedStats.rating.w > clubStats.rating.w)
  assert.ok(unratedStats.rating.w >= 1800 && unratedStats.rating.w <= 2900)
  assert.ok(clubStats.rating.w >= 1500 && clubStats.rating.w <= 2400)
  assert.ok(gmStats.rating.w >= 2500 && gmStats.rating.w <= 3100)
})

test('handles 1-ply games, partial live analysis, and legacy cached score shapes cleanly', () => {
  // 1-ply game: Black made 0 moves
  const onePly = parseGame('1. e4 1-0')
  const oneStats = computeGameStats(
    onePly,
    [{ cp: 20, mate: null, best: 'e2e4' }, { cp: 20, mate: null }],
    ['Book']
  )
  assert.equal(oneStats.completed, true)
  assert.equal(oneStats.accuracy.w, 100)
  assert.equal(oneStats.accuracy.b, null)
  assert.equal(oneStats.rating.b, null)
  assert.equal(oneStats.counts.w.Book, 1)
  assert.equal(oneStats.counts.b.Book, 0)

  // Partial live analysis (only first 2 positions scored)
  const game = gameFromMoves(['e4', 'e5', 'Nf3', 'Nc6'], { result: '1/2-1/2' })
  const partial = computeGameStats(
    game,
    [{ cp: 20, mate: null }, { cp: 20, mate: null }, null, null, null],
    ['Book', null, null, null]
  )
  assert.equal(partial.completed, false)
  assert.equal(partial.scoredMoves, 1)
  assert.equal(partial.accuracy.w, 100)
  assert.equal(partial.accuracy.b, null)

  // Legacy v1 cached score format (lacks secondBest / secondMate)
  const legacyScores = normalizeScores([
    { cp: 20, mate: null, best: 'e2e4', second: 10 },
    { cp: 20, mate: null, best: 'e7e5', second: 5 },
    { cp: 25, mate: null, best: 'g1f3', second: 0 },
    { cp: 20, mate: null, best: 'b8c6', second: 0 },
    { cp: 25, mate: null, best: 'f1b5', second: 0 },
  ])
  const legacyLabels = classifyAll(game, legacyScores, 4)
  const legacyStats = computeGameStats(game, legacyScores, legacyLabels)
  assert.equal(legacyStats.completed, true)
  assert.ok(legacyStats.accuracy.w >= 95)
  assert.ok(legacyStats.accuracy.b >= 95)
  assert.ok(legacyStats.rating.w >= 1200)
})

test('accuracyToPerformanceElo is monotonic and formatters handle edge values', () => {
  let prev = -Infinity
  for (let a = 0; a <= 100; a += 5) {
    const elo = accuracyToPerformanceElo(a)
    assert.ok(elo >= prev, `Expected monotonic Elo at accuracy ${a}`)
    prev = elo
  }
  assert.equal(formatAccuracy(null), '—')
  assert.equal(formatAccuracy(undefined), '—')
  assert.equal(formatAccuracy(94.24), '94.2')
  assert.equal(formatAccuracy(99.96), '100')
  assert.equal(formatAccuracy(0), '0.0')
  assert.equal(formatRating(null), '—')
  assert.equal(formatRating(1850), '1850')
})
