import { Chess } from 'chess.js'

export const CLASSIFICATION_VERSION = 2

const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }
const SAC_DEFICIT = 2

export function bookLength(moves, book) {
  const played = moves.map(move => move.san)
  let longest = 0
  for (const line of book.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const theory = trimmed.split(/\s+/)
    let i = 0
    const limit = Math.min(played.length, theory.length)
    while (i < limit && theory[i] === played[i]) i++
    if (i > longest) longest = i
  }
  return longest
}

export function isValidScore(score) {
  if (!score || typeof score !== 'object' || !Number.isFinite(score.cp)) return false
  if (score.mate != null && !Number.isFinite(score.mate)) return false
  return true
}

export function normalizeScore(score) {
  const normalized = {
    ...score,
    cp: score.cp,
    mate: Number.isFinite(score.mate) ? score.mate : null,
    best: typeof score.best === 'string' && score.best ? score.best : null,
    second: Number.isFinite(score.second) ? score.second : null,
    secondBest: typeof score.secondBest === 'string' && score.secondBest ? score.secondBest : null,
    secondMate: Number.isFinite(score.secondMate) ? score.secondMate : null,
  }
  if (Array.isArray(score.pv)) {
    const pv = score.pv.filter(
      (m) => typeof m === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)
    )
    if (pv.length > 1) normalized.pv = pv
    else delete normalized.pv
  }
  return normalized
}

export function hasUsableScores(scores, game) {
  return (
    Array.isArray(scores) &&
    scores.length === game.fens.length &&
    scores.every(isValidScore)
  )
}

export function normalizeScores(scores) {
  return scores.map(normalizeScore)
}

// Expected score in [0, 100] from the mover's perspective.
// Saturation naturally discounts centipawn noise in already decided games.
const chance = cp => 100 / (1 + Math.exp(-0.00368208 * cp))

function getMoverMate(score, sign) {
  if (score?.mate == null || !Number.isFinite(score.mate)) return null
  if (score.mate === 0) return 0
  return sign * score.mate
}

export function scoreChance(score, sign) {
  const mate = getMoverMate(score, sign)
  if (mate !== null) {
    if (mate > 0) return 100
    if (mate < 0) return 0
    return sign * score.cp >= 0 ? 100 : 0
  }
  return chance(sign * score.cp)
}

function isSquareLegallyCapturable(board, square) {
  return board.moves({ verbose: true }).some(move => move.to === square)
}

function pieceVal(moveOrPiece) {
  return PIECE_VALUE[moveOrPiece.promotion || moveOrPiece.piece] || 0
}

// Estimate the mover's best immediate legal material recovery after opponent's capture `reply`.
function bestImmediateRecovery(reply) {
  const afterReply = new Chess(reply.after)
  const replyVal = pieceVal(reply)
  let best = 0

  for (const recap of afterReply.moves({ verbose: true })) {
    if (!recap.captured) continue
    const afterRecap = new Chess(recap.after)
    if (recap.to === reply.to) {
      const counterExists = isSquareLegallyCapturable(afterRecap, reply.to)
      const net = replyVal - (counterExists ? pieceVal(recap) : 0)
      if (net > best) best = net
      continue
    }
    const capturedVal = PIECE_VALUE[recap.captured] || 0
    if (capturedVal < SAC_DEFICIT) continue
    const counterExists = isSquareLegallyCapturable(afterRecap, recap.to)
    const net = capturedVal - (counterExists ? pieceVal(recap) : 0)
    if (net >= SAC_DEFICIT && net > best) best = net
  }

  return best
}

function flipTurnBoard(board) {
  const parts = board.fen().split(' ')
  parts[1] = parts[1] === 'w' ? 'b' : 'w'
  parts[3] = '-'
  try {
    return new Chess(parts.join(' '))
  } catch {
    return null
  }
}

function wasHangingBefore(beforeOppBoard, square) {
  if (!beforeOppBoard) return true
  for (const oppReply of beforeOppBoard.moves({ verbose: true })) {
    if (oppReply.to !== square || !oppReply.captured) continue
    const net = (PIECE_VALUE[oppReply.captured] || 0) - bestImmediateRecovery(oppReply)
    if (net >= SAC_DEFICIT) return true
  }
  return false
}

// Detect a real, newly offered piece sacrifice (direct on move.to or passive en prise).
// Rejects fake sacrifices where pinned defenders cannot capture, equal trades, or
// discovered attacks that immediately recoup equal/greater material.
function offersMaterial(move, beforeBoard, afterBoard) {
  if (move.san.endsWith('#')) return false
  const capturedVal = PIECE_VALUE[move.captured] || 0
  const replies = afterBoard.moves({ verbose: true }).filter(reply => reply.captured)
  if (!replies.length) return false

  // Direct offer: the moved piece itself (N, B, R, or Q) can be captured for a net deficit.
  if (move.piece !== 'k' && move.piece !== 'p') {
    const cost = PIECE_VALUE[move.piece] - capturedVal
    if (cost >= SAC_DEFICIT) {
      for (const reply of replies) {
        if (reply.to !== move.to) continue
        if (cost - bestImmediateRecovery(reply) >= SAC_DEFICIT) return true
      }
    }
  }

  // Passive / deflection offer: move exposes another valuable piece that wasn't already hanging.
  if (!beforeBoard) return false
  let beforeOppBoard = null
  let checkedBeforeOpp = false
  const checkedSquares = new Set()
  for (const reply of replies) {
    if (reply.to === move.to) continue
    const victimVal = PIECE_VALUE[reply.captured] || 0
    if (victimVal < 3) continue
    const cost = victimVal - capturedVal
    if (cost < SAC_DEFICIT) continue
    if (cost - bestImmediateRecovery(reply) < SAC_DEFICIT) continue
    if (checkedSquares.has(reply.to)) continue
    checkedSquares.add(reply.to)
    if (!checkedBeforeOpp) {
      beforeOppBoard = flipTurnBoard(beforeBoard)
      checkedBeforeOpp = true
    }
    if (!wasHangingBefore(beforeOppBoard, reply.to)) return true
  }

  return false
}

function isBookCandidate(game, scores, k) {
  const before = scores[k]
  const after = scores[k + 1]
  if (!before || !after) return true
  const move = game.moves[k]
  const sign = move.color === 'w' ? 1 : -1
  if (before.best && move.lan === before.best) return true
  const mateBefore = getMoverMate(before, sign)
  const mateAfter = getMoverMate(after, sign)
  if ((mateBefore === null || mateBefore >= 0) && mateAfter !== null && mateAfter < 0) {
    return false
  }
  return scoreChance(before, sign) - scoreChance(after, sign) < 10
}

function inBookPrefix(game, scores, index, theoryLength) {
  if (index >= theoryLength) return false
  for (let k = 0; k <= index; k++) {
    if (!isBookCandidate(game, scores, k)) return false
  }
  return true
}

export function classify(game, scores, index, theoryLength) {
  const move = game.moves[index]
  const sign = move.color === 'w' ? 1 : -1
  const before = scores[index]
  const after = scores[index + 1]
  const beforeFen = game.fens?.[index]
  const afterFen = game.fens?.[index + 1]
  // A second distinct legal PV rules out a forced reply. For old/single-line
  // scores verify legality explicitly, even if Stockfish supplied no best move.
  const twoLines = before.secondBest && before.best && before.secondBest !== before.best
  if (!twoLines && beforeFen && new Chess(beforeFen).moves().length === 1) return 'Forced'

  const start = scoreChance(before, sign)
  const end = scoreChance(after, sign)
  const loss = start - end
  const moverMateBefore = getMoverMate(before, sign)
  const moverMateAfter = getMoverMate(after, sign)
  const mateForBefore = moverMateBefore !== null && moverMateBefore > 0
  const mateForAfter = moverMateAfter !== null && moverMateAfter > 0
  const mateAgainstBefore = moverMateBefore !== null && moverMateBefore < 0
  const mateAgainstAfter = moverMateAfter !== null && moverMateAfter < 0
  const deliveredMate = move.san.endsWith('#') || (after.mate === 0 && sign * after.cp > 0)

  const isBest = Boolean(before.best && move.lan === before.best)
  const secondChance =
    before.second != null
      ? scoreChance({ cp: before.second, mate: before.secondMate ?? null }, sign)
      : null
  const gap = secondChance == null ? 0 : start - secondChance
  const nearTie =
    !isBest &&
    Boolean(before.secondBest && move.lan === before.secondBest) &&
    secondChance != null &&
    Math.abs(gap) <= 1 &&
    loss <= 1 &&
    !(mateForBefore && mateForAfter && moverMateAfter >= moverMateBefore) &&
    !(moverMateBefore === 1 && !deliveredMate) &&
    !(mateForBefore && !mateForAfter && !deliveredMate) &&
    !(mateAgainstAfter && !mateAgainstBefore)

  if (inBookPrefix(game, scores, index, theoryLength)) return 'Book'

  if (isBest || deliveredMate) {
    if (
      !deliveredMate &&
      loss < 8 &&
      end >= 48 &&
      gap >= 10 &&
      secondChance != null &&
      secondChance < 80 &&
      afterFen &&
      offersMaterial(move, new Chess(beforeFen), new Chess(afterFen))
    ) {
      return 'Brilliant'
    }
    // Exclude routine recaptures. A capture that uniquely averts mate can
    // still be a critical defensive resource.
    const savesMate = before.secondMate * sign < 0 && !mateAgainstAfter
    const recapture = move.captured && game.moves[index - 1]?.to === move.to
    if (
      loss < 8 &&
      end >= 40 &&
      gap >= 17 &&
      secondChance != null &&
      secondChance < 75 &&
      (!move.captured || (savesMate && !recapture))
    ) {
      return 'Great'
    }
    return 'Best'
  }

  if (nearTie) return 'Best'

  // Already in a forced mate sequence for the same side: avoid noisy Blunder/Miss swings.
  if (mateForBefore && mateForAfter) {
    if (moverMateBefore === 1 || moverMateAfter - moverMateBefore >= 3) return 'Good'
    return 'Excellent'
  }
  if (mateAgainstBefore && mateAgainstAfter) {
    return Math.abs(moverMateAfter) >= Math.abs(moverMateBefore) - 1 ? 'Excellent' : 'Good'
  }

  // Missing an immediate mate-in-1 when the opponent escapes checkmate.
  if (mateForBefore && moverMateBefore === 1 && !mateForAfter && !deliveredMate) {
    return mateAgainstAfter ? 'Blunder' : 'Miss'
  }

  // Miss: failing to punish a clear opponent blunder or throwing away a forced mate.
  const prior = index && scores[index - 1] ? scoreChance(scores[index - 1], sign) : start
  const opponentBlundered = start - prior >= 12
  if (loss >= 14 && start >= 65 && !mateAgainstAfter) {
    if (mateForBefore && !mateForAfter) return 'Miss'
    if (opponentBlundered && (end < 68 || loss >= 15)) return 'Miss'
  }

  // Walking into forced mate from a still-contested position is always a blunder.
  if (!mateAgainstBefore && mateAgainstAfter && start >= 20) return 'Blunder'

  // Soften harsh labels in positions that stay overwhelmingly decided.
  if (start >= 90 && end >= 85 && !mateForBefore && !mateAgainstAfter && loss >= 13) {
    return 'Inaccuracy'
  }

  if (loss >= 25) return 'Blunder'
  if (loss >= 13) return 'Mistake'
  if (loss >= 6) return 'Inaccuracy'
  if (loss >= 2) return 'Good'
  return 'Excellent'
}

export function classifyAll(game, scores, theoryLength) {
  return game.moves.map((_, index) => classify(game, scores, index, theoryLength))
}
