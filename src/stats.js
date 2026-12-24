import { isValidScore, scoreChance } from './classify.js'

export const CLASSIFICATION_ORDER = /** @type {const} */ ([
  'Brilliant',
  'Great',
  'Best',
  'Excellent',
  'Good',
  'Book',
  'Forced',
  'Inaccuracy',
  'Mistake',
  'Miss',
  'Blunder',
])

export const PHASES = /** @type {const} */ (['opening', 'middlegame', 'endgame'])

const KNOWN_LABELS = new Set(/** @type {readonly string[]} */ (CLASSIFICATION_ORDER))

const NON_PAWN_VALUE = {
  n: 3,
  b: 3,
  r: 5,
  q: 9,
}

const DEFAULT_PRIOR_RATING = 1200
const MIN_RATING = 100
const MAX_RATING = 3200
const ANCHOR_WEIGHT = 0.32

/**
 * @typedef {'opening' | 'middlegame' | 'endgame'} GamePhase
 * @typedef {{ moves: number, accuracy: number | null, rating: number | null }} SidePhaseStat
 * @typedef {{ reached: boolean, w: SidePhaseStat, b: SidePhaseStat }} PhaseStat
 * @typedef {{ ply: number, moveIndex: number, san: string, color: 'w' | 'b' }} BreakdownMove
 * @typedef {{
 *   completed: boolean,
 *   scoredMoves: number,
 *   totalMoves: number,
 *   phases: GamePhase[],
 *   counts: { w: Record<string, number>, b: Record<string, number> },
 *   movesByLabel: Record<string, { w: BreakdownMove[], b: BreakdownMove[] }>,
 *   accuracy: { w: number | null, b: number | null },
 *   rating: { w: number | null, b: number | null },
 *   phaseStats: { opening: PhaseStat, middlegame: PhaseStat, endgame: PhaseStat },
 * }} GameStats
 */

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function emptyCounts() {
  /** @type {Record<string, number>} */
  const out = {}
  for (const label of CLASSIFICATION_ORDER) {
    out[label] = 0
  }
  return out
}

function emptyMovesByLabel() {
  /** @type {Record<string, { w: BreakdownMove[], b: BreakdownMove[] }>} */
  const out = {}
  for (const label of CLASSIFICATION_ORDER) {
    out[label] = { w: [], b: [] }
  }
  return out
}

/**
 * Inspect material and back-rank development directly from a FEN string
 * without allocating a Chess instance.
 * @param {string} fen
 */
function inspectFenMaterial(fen) {
  const placement = typeof fen === 'string' ? fen.split(' ')[0] : ''
  const ranks = placement.split('/')
  let whiteNonPawnMat = 0
  let blackNonPawnMat = 0
  let queens = 0
  let majorsAndMinors = 0
  let backRankUndeveloped = 0

  for (let r = 0; r < ranks.length; r++) {
    const rankStr = ranks[r]
    for (let c = 0; c < rankStr.length; c++) {
      const ch = rankStr[c]
      if (ch >= '1' && ch <= '8') continue
      const lower = ch.toLowerCase()
      const val = NON_PAWN_VALUE[lower]
      if (!val) continue
      const isWhite = ch !== lower
      majorsAndMinors += 1
      if (lower === 'q') queens += 1
      if (isWhite) {
        whiteNonPawnMat += val
        if (r === 7) backRankUndeveloped += 1
      } else {
        blackNonPawnMat += val
        if (r === 0) backRankUndeveloped += 1
      }
    }
  }

  return {
    whiteNonPawnMat,
    blackNonPawnMat,
    nonPawnMat: whiteNonPawnMat + blackNonPawnMat,
    queens,
    majorsAndMinors,
    backRankUndeveloped,
  }
}

/**
 * Assign each mainline ply monotonically to opening, middlegame, or endgame.
 * @param {{ moves?: Array<any>, fens?: string[] }} game
 * @param {Array<string | null>} [labels]
 * @returns {GamePhase[]}
 */
export function detectPhases(game, labels = []) {
  const moves = Array.isArray(game?.moves) ? game.moves : []
  const fens = Array.isArray(game?.fens) ? game.fens : []
  /** @type {GamePhase[]} */
  const phases = new Array(moves.length)
  /** @type {GamePhase} */
  let current = 'opening'

  for (let i = 0; i < moves.length; i++) {
    const mat = inspectFenMaterial(fens[i] || '')
    const isBook = labels[i] === 'Book'

    const inEndgame =
      i >= 10 &&
      ((mat.queens === 0 && mat.nonPawnMat <= 28) ||
        (mat.queens === 1 && mat.nonPawnMat <= 22) ||
        (mat.queens >= 2 && mat.nonPawnMat <= 28 && mat.majorsAndMinors <= 4) ||
        (mat.whiteNonPawnMat <= 12 && mat.blackNonPawnMat <= 12))

    if (inEndgame) {
      current = 'endgame'
    } else if (current === 'opening') {
      const leaveOpening =
        i >= 28 ||
        (isBook && mat.majorsAndMinors <= 8) ||
        (!isBook &&
          (i >= 18 ||
            mat.majorsAndMinors <= 10 ||
            mat.backRankUndeveloped <= 8 ||
            (mat.queens === 0 && i >= 6)))
      if (leaveOpening) current = 'middlegame'
    }

    phases[i] = current
  }

  return phases
}

/**
 * Compute local win-chance standard deviation around ply `index` to gauge
 * tactical sharpness/volatility of the position.
 * @param {Array<number | null>} whiteWinPcts
 * @param {number} index
 */
function localVolatility(whiteWinPcts, index) {
  const start = Math.max(0, index - 2)
  const end = Math.min(whiteWinPcts.length - 1, index + 2)
  let count = 0
  let sum = 0
  for (let i = start; i <= end; i++) {
    const v = whiteWinPcts[i]
    if (v === null) continue
    sum += v
    count += 1
  }
  if (count < 2) return 1
  const mean = sum / count
  let sq = 0
  for (let i = start; i <= end; i++) {
    const v = whiteWinPcts[i]
    if (v === null) continue
    const d = v - mean
    sq += d * d
  }
  return clamp(Math.sqrt(sq / count), 0.5, 12)
}

/**
 * Compute per-move accuracy in [0, 100] and importance weight for one scored mainline move.
 * @param {{ color: 'w' | 'b', san?: string, lan?: string }} move
 * @param {any} before
 * @param {any} after
 * @param {string | null} label
 * @param {number} volatility
 */
function evaluateMoveAccuracy(move, before, after, label, volatility) {
  const sign = move.color === 'w' ? 1 : -1
  const winBefore = scoreChance(before, sign)
  const winAfter = scoreChance(after, sign)
  const winDrop = Math.max(0, winBefore - winAfter)

  const mateBefore =
    before.mate != null && Number.isFinite(before.mate)
      ? before.mate === 0
        ? 0
        : sign * before.mate
      : null
  const mateAfter =
    after.mate != null && Number.isFinite(after.mate)
      ? after.mate === 0
        ? 0
        : sign * after.mate
      : null

  const deliveredMate =
    Boolean(move.san && move.san.endsWith('#')) ||
    (after.mate === 0 && sign * after.cp > 0)
  const isBestMove = deliveredMate || Boolean(before.best && move.lan === before.best)

  let effectiveDrop = winDrop
  if (label === 'Forced') {
    effectiveDrop = 0
  } else if (
    (isBestMove || label === 'Best' || label === 'Brilliant' || label === 'Great') &&
    winDrop < 8
  ) {
    effectiveDrop = 0
  } else if (mateBefore !== null && mateBefore > 0 && mateAfter !== null && mateAfter > 0) {
    effectiveDrop = mateBefore === 1 || mateAfter - mateBefore >= 3 ? 2.5 : 0
  }

  const acc = clamp(103.1668 * Math.exp(-0.04354 * effectiveDrop) - 3.1669, 0, 100)

  let weight = 0.65 + volatility / 6
  if (label === 'Forced') {
    weight *= 0.35
  } else if (label === 'Book') {
    weight *= 0.75
  }

  // Discount garbage-time moves in already-decided games unless a real throw occurred.
  if ((winBefore >= 92 || winBefore <= 8) && effectiveDrop < 10) {
    weight *= 0.25
  }

  // Decisive mistakes weigh more heavily so they aren't hidden by quiet moves.
  if (effectiveDrop >= 15) {
    weight *= 1.35
  }

  return { acc, weight }
}

/**
 * Blend volatility-weighted arithmetic mean and weighted harmonic mean
 * for realistic, Chess.com-like accuracy scaling in [0, 100].
 * @param {Array<{ acc: number, weight: number }>} entries
 * @returns {number | null}
 */
function aggregateAccuracy(entries) {
  if (!entries.length) return null
  let weightSum = 0
  let weightedSum = 0
  let harmonicDenom = 0

  for (const entry of entries) {
    weightSum += entry.weight
    weightedSum += entry.weight * entry.acc
    harmonicDenom += entry.weight / Math.max(entry.acc, 6)
  }

  if (weightSum <= 0 || harmonicDenom <= 0) return null
  const weightedMean = weightedSum / weightSum
  const harmonicMean = weightSum / harmonicDenom
  const combined = clamp(0.55 * weightedMean + 0.45 * harmonicMean, 0, 100)
  return Math.round(combined * 10) / 10
}

/**
 * Nonlinear mapping from accuracy [0, 100] to raw performance Elo.
 * Calibrated roughly to: 50%->~620, 70%->~1110, 80%->~1530, 90%->~2150, 95%->~2560, 100%->~3050.
 * @param {number} accuracy
 */
export function accuracyToPerformanceElo(accuracy) {
  const a = clamp(accuracy, 0, 100) / 100
  return 150 + 1150 * Math.pow(a, 1.45) + 1750 * Math.pow(a, 5.2)
}

function validRating(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= MIN_RATING && value <= 3500
    ? value
    : null
}

/**
 * Extract an optional soft rating anchor from PGN player Elo headers.
 * Returns null when neither player has a valid rating.
 * @param {{ white?: { rating?: number | null }, black?: { rating?: number | null } }} game
 */
function getGameRatingAnchor(game) {
  const w = validRating(game?.white?.rating)
  const b = validRating(game?.black?.rating)
  if (w !== null && b !== null) return (w + b) / 2
  return w ?? b
}

/**
 * Compute a grounded predicted rating rounded to the nearest 50.
 * Uses asymmetric sample-size shrinkage so short games don't claim 3000+ Elo
 * while still reflecting clear early blunders, and blends gently with the game
 * anchor only when player ratings exist.
 * @param {{
 *   accuracy: number | null,
 *   moveCount: number,
 *   anchor: number | null,
 *   resultDelta?: number,
 *   kUp?: number,
 *   kDown?: number,
 * }} opts
 * @returns {number | null}
 */
function estimateRating({
  accuracy,
  moveCount,
  anchor,
  resultDelta = 0,
  kUp = 6,
  kDown = 1.5,
}) {
  if (accuracy === null || moveCount <= 0) return null
  const raw = accuracyToPerformanceElo(accuracy)
  const prior = anchor ?? DEFAULT_PRIOR_RATING
  const k = raw >= prior ? kUp : kDown
  const confidence = moveCount / (moveCount + k)
  const perf = confidence * raw + (1 - confidence) * prior + resultDelta
  const blended =
    anchor !== null ? (1 - ANCHOR_WEIGHT) * perf + ANCHOR_WEIGHT * anchor : perf
  const clamped = clamp(blended, MIN_RATING, MAX_RATING)
  return Math.round(clamped / 50) * 50
}

function resultDeltaForSide(result, color, moveCount) {
  if (result === '1-0') {
    return color === 'w'
      ? Math.round(80 * Math.min(1, (moveCount + 2) / 6))
      : -80
  }
  if (result === '0-1') {
    return color === 'b'
      ? Math.round(80 * Math.min(1, (moveCount + 2) / 6))
      : -80
  }
  return 0
}

/**
 * Derive all Game Review summary metrics strictly from the played mainline.
 * Fast, synchronous, local, and backward-compatible with cached reviews.
 * @param {{
 *   moves?: Array<any>,
 *   fens?: string[],
 *   result?: string,
 *   white?: { name?: string, rating?: number | null },
 *   black?: { name?: string, rating?: number | null },
 * }} game
 * @param {Array<any>} scores
 * @param {Array<string | null>} labels
 * @returns {GameStats}
 */
export function computeGameStats(game, scores = [], labels = []) {
  const moves = Array.isArray(game?.moves) ? game.moves : []
  const safeScores = Array.isArray(scores) ? scores : []
  const safeLabels = Array.isArray(labels) ? labels : []
  const phases = detectPhases(game, safeLabels)

  const counts = {
    w: emptyCounts(),
    b: emptyCounts(),
  }
  const movesByLabel = emptyMovesByLabel()

  /** @type {Array<number | null>} */
  const whiteWinPcts = new Array(safeScores.length)
  for (let i = 0; i < safeScores.length; i++) {
    whiteWinPcts[i] = isValidScore(safeScores[i]) ? scoreChance(safeScores[i], 1) : null
  }

  /** @type {{ w: Array<{ acc: number, weight: number }>, b: Array<{ acc: number, weight: number }> }} */
  const overallEntries = { w: [], b: [] }

  /** @type {Record<GamePhase, { reached: boolean, w: Array<{ acc: number, weight: number }>, b: Array<{ acc: number, weight: number }> }>} */
  const phaseBuckets = {
    opening: { reached: false, w: [], b: [] },
    middlegame: { reached: false, w: [], b: [] },
    endgame: { reached: false, w: [], b: [] },
  }

  let scoredMoves = 0
  let labeledMoves = 0

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i]
    if (!move) continue
    const color = move.color === 'b' ? 'b' : 'w'
    const phase = phases[i]
    phaseBuckets[phase].reached = true

    const label = safeLabels[i]
    if (typeof label === 'string' && KNOWN_LABELS.has(label)) {
      counts[color][label] += 1
      movesByLabel[label][color].push({
        ply: i + 1,
        moveIndex: i,
        san: typeof move.san === 'string' && move.san ? move.san : '—',
        color,
      })
      labeledMoves += 1
    }

    const before = safeScores[i]
    const after = safeScores[i + 1]
    if (isValidScore(before) && isValidScore(after)) {
      scoredMoves += 1
      const volatility = localVolatility(whiteWinPcts, i)
      const entry = evaluateMoveAccuracy(move, before, after, label ?? null, volatility)
      overallEntries[color].push(entry)
      phaseBuckets[phase][color].push(entry)
    }
  }

  const anchor = getGameRatingAnchor(game)
  const accW = aggregateAccuracy(overallEntries.w)
  const accB = aggregateAccuracy(overallEntries.b)

  const ratingW = estimateRating({
    accuracy: accW,
    moveCount: overallEntries.w.length,
    anchor,
    resultDelta: resultDeltaForSide(game?.result, 'w', overallEntries.w.length),
  })
  const ratingB = estimateRating({
    accuracy: accB,
    moveCount: overallEntries.b.length,
    anchor,
    resultDelta: resultDeltaForSide(game?.result, 'b', overallEntries.b.length),
  })

  /** @param {GamePhase} phase @returns {PhaseStat} */
  const buildPhaseStat = (phase) => {
    const bucket = phaseBuckets[phase]
    const wAcc = aggregateAccuracy(bucket.w)
    const bAcc = aggregateAccuracy(bucket.b)
    return {
      reached: bucket.reached,
      w: {
        moves: bucket.w.length,
        accuracy: wAcc,
        rating: estimateRating({
          accuracy: wAcc,
          moveCount: bucket.w.length,
          anchor,
          kUp: 4,
          kDown: 1.5,
        }),
      },
      b: {
        moves: bucket.b.length,
        accuracy: bAcc,
        rating: estimateRating({
          accuracy: bAcc,
          moveCount: bucket.b.length,
          anchor,
          kUp: 4,
          kDown: 1.5,
        }),
      },
    }
  }

  return {
    completed: moves.length > 0 && scoredMoves === moves.length && labeledMoves === moves.length,
    scoredMoves,
    totalMoves: moves.length,
    phases,
    counts,
    movesByLabel,
    accuracy: { w: accW, b: accB },
    rating: { w: ratingW, b: ratingB },
    phaseStats: {
      opening: buildPhaseStat('opening'),
      middlegame: buildPhaseStat('middlegame'),
      endgame: buildPhaseStat('endgame'),
    },
  }
}

/**
 * Format an accuracy value [0, 100] for crisp display.
 * @param {number | null | undefined} value
 */
export function formatAccuracy(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  if (value >= 99.95) return '100'
  return value.toFixed(1)
}

/**
 * Format a predicted rating value for crisp display.
 * @param {number | null | undefined} value
 */
export function formatRating(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  return String(Math.round(value))
}
