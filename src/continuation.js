import { Chess } from 'chess.js'
import { isValidScore } from './classify.js'

const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/

const MAX_NORMAL_PLIES = 8
const MAX_MATE_PLIES = 10
const DEFAULT_STEP_DELAY_MS = 1250
const RESUME_DELAY_MS = 260
const EXTENSION_WAIT_TIMEOUT_MS = 2200

const ELIGIBLE_ERROR_BOTH = new Set(['Blunder', 'Mistake'])
const ELIGIBLE_ERROR_BEST = new Set(['Miss', 'Inaccuracy'])
const ELIGIBLE_STRONG = new Set(['Brilliant', 'Great'])

/**
 * @typedef {'best' | 'punish' | 'follow'} ContinuationKind
 * @typedef {{
 *   kind: ContinuationKind,
 *   buttonLabel: string,
 *   titleLabel: string,
 *   originPly: number,
 *   anchorPly: number,
 *   anchorFen: string,
 *   moves: string[],
 *   needsExtension: boolean,
 *   mate: number | null,
 * }} ContinuationAction
 */

function parseUciMove(uci) {
  if (typeof uci !== 'string' || !UCI_RE.test(uci)) return null
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length === 5 ? uci[4] : undefined,
  }
}

function materialFromColor(chess, color) {
  let diff = 0
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq) continue
      const val = PIECE_VALUE[sq.type] || 0
      diff += sq.color === color ? val : -val
    }
  }
  return diff
}

/**
 * Simulate UCI moves from `startFen` and collect tactical metadata for each legal ply.
 * Stops cleanly on the first illegal move or terminal position.
 * @param {string} startFen
 * @param {string[]} uciMoves
 * @param {number} [maxPlies]
 */
export function simulateLine(startFen, uciMoves, maxPlies = MAX_MATE_PLIES) {
  if (!startFen || !Array.isArray(uciMoves) || uciMoves.length === 0) return []
  let chess
  try {
    chess = new Chess(startFen)
  } catch {
    return []
  }

  const startColor = chess.turn()
  const startMat = materialFromColor(chess, startColor)
  const steps = []
  const limit = Math.min(uciMoves.length, maxPlies)

  for (let i = 0; i < limit; i++) {
    const parsed = parseUciMove(uciMoves[i])
    if (!parsed) break
    let move
    try {
      move = chess.move(parsed)
    } catch {
      break
    }
    if (!move) break

    const isCheckmate = chess.isCheckmate()
    const isDraw = !isCheckmate && chess.isDraw()
    const isTerminal = isCheckmate || isDraw
    const isCheck = chess.isCheck()
    const isCapture = Boolean(move.captured)
    const isPromotion = Boolean(move.promotion)
    const capturedVal = move.captured ? PIECE_VALUE[move.captured] || 0 : 0
    const movedVal = PIECE_VALUE[move.promotion || move.piece] || 0
    const isRecapture = i > 0 && isCapture && move.to === steps[i - 1].to
    const isTactical = isCapture || isPromotion || isCheck || isCheckmate
    const canRecaptureTarget =
      !isTerminal &&
      chess.moves({ verbose: true }).some((reply) => reply.to === move.to && Boolean(reply.captured))
    const matDiff = materialFromColor(chess, startColor) - startMat

    steps.push({
      lan: `${move.from}${move.to}${move.promotion || ''}`,
      san: move.san,
      color: move.color,
      from: move.from,
      to: move.to,
      piece: move.piece,
      captured: move.captured || null,
      promotion: move.promotion || null,
      capturedVal,
      movedVal,
      isCapture,
      isPromotion,
      isCheck,
      isCheckmate,
      isDraw,
      isTerminal,
      isRecapture,
      isTactical,
      canRecaptureTarget,
      matDiff,
      fenAfter: chess.fen(),
    })

    if (isTerminal) break
  }

  return steps
}

/**
 * Trim an engine PV to its natural chess stopping point:
 * - Stops immediately on checkmate or draw.
 * - Never stops while in check or mid-recapture when follow-up moves exist.
 * - Bridges short quiet setups (like a fork or mating threat) when concrete tactical
 *   activity follows within 1–2 plies, then stops once the sequence settles quietly.
 * @param {string} startFen
 * @param {string[]} uciMoves
 * @param {{ mate?: number | null }} [options]
 */
export function truncateToNaturalStop(startFen, uciMoves, { mate = null } = {}) {
  const steps = simulateLine(startFen, uciMoves, MAX_MATE_PLIES)
  if (steps.length === 0) {
    return { moves: [], steps: [], reason: 'empty', needsExtension: false }
  }

  // 1. Always stop cleanly at checkmate or draw if reached in the PV.
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].isTerminal) {
      const sliced = steps.slice(0, i + 1)
      return {
        moves: sliced.map((s) => s.lan),
        steps: sliced,
        reason: steps[i].isCheckmate ? 'checkmate' : 'draw',
        needsExtension: false,
      }
    }
  }

  // 2. Scan up to MAX_NORMAL_PLIES to find where the concrete tactical sequence settles.
  const limit = Math.min(steps.length, MAX_NORMAL_PLIES)
  let lastTactical = -1
  let stopCount = 0
  let reason = 'settled'

  const hasConcreteFollowUp = (fromIdx, baseMatDiff) => {
    const maxLook = Math.min(limit - 1, fromIdx + 2)
    for (let j = fromIdx + 1; j <= maxLook; j++) {
      const s = steps[j]
      if (s.isCheck || s.isCheckmate || s.isPromotion) return true
      if (s.isCapture && (s.capturedVal >= 3 || Math.abs(s.matDiff - baseMatDiff) >= 2)) {
        return true
      }
    }
    return false
  }

  for (let k = 0; k < limit; k++) {
    const step = steps[k]
    if (step.isTactical) {
      lastTactical = k
      continue
    }

    if (lastTactical >= 0) {
      const last = steps[lastTactical]
      // If the previous ply was a check, always keep the quiet escape/block move.
      if (last.isCheck && k === lastTactical + 1) {
        if (k + 1 < limit && steps[k + 1].isTactical) {
          continue
        }
        if (hasConcreteFollowUp(k, last.matDiff)) {
          continue
        }
        stopCount = k + 1
        break
      }

      // After a capture/promotion, only bridge across a quiet move if a concrete
      // tactical payoff follows within 1–2 plies (e.g., quiet fork/mating-net move).
      if (hasConcreteFollowUp(k, last.matDiff)) {
        continue
      }

      stopCount = lastTactical + 1
      break
    }

    // No tactical move yet: allow up to 2 quiet setup plies if a tactic follows shortly.
    if (k >= 2 && !hasConcreteFollowUp(k, 0)) {
      stopCount = 0
      reason = 'quiet'
      break
    }
  }

  if (stopCount === 0 && lastTactical >= 0) {
    stopCount = lastTactical + 1
  }

  // 3. Never stop while the king is in check or right before an immediate recapture.
  if (stopCount > 0 && stopCount < limit && steps[stopCount - 1].isCheck) {
    stopCount += 1
  }
  while (stopCount > 0 && stopCount < limit && steps[stopCount].isRecapture) {
    stopCount += 1
  }
  if (stopCount > 0 && stopCount < limit && steps[stopCount - 1].isCheck) {
    stopCount += 1
  }

  const sliced = steps.slice(0, stopCount)
  if (sliced.length === 0) {
    return { moves: [], steps: [], reason: 'quiet', needsExtension: false }
  }

  // 4. Flag whether the truncated PV itself ended mid-tactic and benefits from lazy extension.
  const lastStep = sliced[sliced.length - 1]
  const atEndOfPv = sliced.length === steps.length
  const expectedMatePlies =
    mate != null && Number.isFinite(mate) && mate !== 0
      ? Math.min(MAX_MATE_PLIES, Math.abs(mate) * 2 - 1)
      : 0
  const incompleteMate = expectedMatePlies > sliced.length && !lastStep.isTerminal
  const endsMidTactic =
    atEndOfPv &&
    sliced.length < MAX_NORMAL_PLIES &&
    !lastStep.isTerminal &&
    (lastStep.isCheck || lastStep.canRecaptureTarget || sliced.length === 1)

  return {
    moves: sliced.map((s) => s.lan),
    steps: sliced,
    reason,
    needsExtension: incompleteMate || endsMidTactic,
  }
}

/**
 * Determine whether a single candidate line (Best, Punishment, or Brilliant/Great follow-up)
 * represents a non-trivial multi-move sequence worth offering a Show button for.
 * @param {{
 *   kind: ContinuationKind,
 *   buttonLabel: string,
 *   titleLabel: string,
 *   originPly: number,
 *   anchorPly: number,
 *   anchorFen: string,
 *   score: any,
 *   label: string,
 *   playedLan?: string | null,
 * }} params
 * @returns {ContinuationAction | null}
 */
export function evaluateCandidateLine({
  kind,
  buttonLabel,
  titleLabel,
  originPly,
  anchorPly,
  anchorFen,
  score,
  label,
  playedLan = null,
}) {
  if (!anchorFen || !isValidScore(score) || !score.best) return null
  if (kind === 'best' && playedLan && score.best === playedLan) return null

  const hasMultiPv = Array.isArray(score.pv) && score.pv.length > 1
  const rawPv = hasMultiPv ? score.pv : [score.best]
  if (kind === 'best' && playedLan && rawPv[0] === playedLan) return null

  const mate = Number.isFinite(score.mate) ? score.mate : null

  if (hasMultiPv) {
    const trimmed = truncateToNaturalStop(anchorFen, rawPv, { mate })
    const steps = trimmed.steps

    // Never offer Show for a 1-move event (hanging piece capture, mate-in-1, etc.)
    // or a purely quiet positional shuffle with no tactical moves.
    if (steps.length < 2) return null
    if (!steps.some((s) => s.isTactical)) return null

    // Filter out obvious 2-ply "blundered higher-value piece -> recapture on same square"
    // (e.g., Nxe4 winning a hanging Queen, followed by dxe4 and quiet play).
    if (steps.length === 2 && kind !== 'follow') {
      const [first, second] = steps
      const simpleTwoPlyTrade =
        !first.isCheck &&
        !first.isPromotion &&
        !second.isCheck &&
        !second.isCheckmate &&
        !second.isPromotion &&
        first.isCapture &&
        second.isRecapture
      if (simpleTwoPlyTrade && (first.capturedVal > first.movedVal || second.matDiff === 0)) {
        return null
      }
    }

    return {
      kind,
      buttonLabel,
      titleLabel,
      originPly,
      anchorPly,
      anchorFen,
      moves: trimmed.moves,
      needsExtension: trimmed.needsExtension,
      mate,
    }
  }

  // Legacy cached score (no PV array, only single `best` move):
  // Filter out self-evident 1-move events synchronously without spawning an engine;
  // if non-trivial, lazily resolve the rest of the PV on demand when the user clicks Show.
  const firstStep = simulateLine(anchorFen, [score.best], 1)[0]
  if (!firstStep) return null
  if (firstStep.isTerminal) return null

  const forcedMultiMate = mate !== null && Math.abs(mate) >= 2

  if (firstStep.isCapture && !firstStep.isCheck && !firstStep.isPromotion && !forcedMultiMate) {
    // Undefended hanging piece capture -> self-evident 1-move event.
    if (!firstStep.canRecaptureTarget) return null
    // Taking a higher-value hanging piece (e.g. knight takes hanging queen) on error lines.
    if (kind !== 'follow' && firstStep.capturedVal > firstStep.movedVal) return null
  }

  const strongFollow = kind === 'follow' && ELIGIBLE_STRONG.has(label)
  const forcingStart =
    firstStep.isCheck ||
    firstStep.isPromotion ||
    (firstStep.isCapture && firstStep.canRecaptureTarget)
  const majorQuietIdea =
    !firstStep.isCapture && (label === 'Blunder' || label === 'Miss' || label === 'Mistake')

  if (!forcedMultiMate && !strongFollow && !forcingStart && !majorQuietIdea) {
    return null
  }

  return {
    kind,
    buttonLabel,
    titleLabel,
    originPly,
    anchorPly,
    anchorFen,
    moves: [firstStep.lan],
    needsExtension: true,
    mate,
  }
}

/**
 * Return the eligible, non-trivial Show actions for mainline move `moveIndex` (`ply - 1`).
 * Each line (Best vs Punishment) is evaluated independently.
 * @param {{ moves?: Array<any>, fens?: string[] }} game
 * @param {Array<any>} scores
 * @param {Array<string | null>} labels
 * @param {number} moveIndex
 * @returns {ContinuationAction[]}
 */
export function getContinuationActions(game, scores, labels, moveIndex) {
  if (!game || !Array.isArray(game.moves) || !Array.isArray(game.fens)) return []
  if (!Number.isInteger(moveIndex) || moveIndex < 0 || moveIndex >= game.moves.length) return []

  const move = game.moves[moveIndex]
  const label = labels?.[moveIndex]
  if (!move || typeof label !== 'string') return []

  const beforeFen = game.fens[moveIndex]
  const afterFen = game.fens[moveIndex + 1]
  const beforeScore = scores?.[moveIndex]
  const afterScore = scores?.[moveIndex + 1]
  const originPly = moveIndex + 1

  /** @type {ContinuationAction[]} */
  const actions = []

  if (ELIGIBLE_ERROR_BOTH.has(label)) {
    const best = evaluateCandidateLine({
      kind: 'best',
      buttonLabel: 'Show Best',
      titleLabel: 'Best line',
      originPly,
      anchorPly: moveIndex,
      anchorFen: beforeFen,
      score: beforeScore,
      label,
      playedLan: move.lan,
    })
    if (best) actions.push(best)

    const punish = evaluateCandidateLine({
      kind: 'punish',
      buttonLabel: 'Show Why',
      titleLabel: 'Punishment',
      originPly,
      anchorPly: moveIndex + 1,
      anchorFen: afterFen,
      score: afterScore,
      label,
    })
    if (punish) actions.push(punish)
    return actions
  }

  if (ELIGIBLE_ERROR_BEST.has(label)) {
    const best = evaluateCandidateLine({
      kind: 'best',
      buttonLabel: 'Show Best',
      titleLabel: 'Best line',
      originPly,
      anchorPly: moveIndex,
      anchorFen: beforeFen,
      score: beforeScore,
      label,
      playedLan: move.lan,
    })
    if (best) actions.push(best)
    return actions
  }

  if (ELIGIBLE_STRONG.has(label)) {
    const follow = evaluateCandidateLine({
      kind: 'follow',
      buttonLabel: 'Show Line',
      titleLabel: label === 'Brilliant' ? 'Brilliant line' : 'Critical line',
      originPly,
      anchorPly: moveIndex + 1,
      anchorFen: afterFen,
      score: afterScore,
      label,
    })
    if (follow) actions.push(follow)
    return actions
  }

  return actions
}

/**
 * Stateful, timer-safe auto-play controller for tactical continuations.
 * Integrates cleanly with the existing variation store and lazy engine extensions.
 * @param {{
 *   stepDelayMs?: number,
 *   resumeDelayMs?: number,
 *   extensionTimeoutMs?: number,
 *   setTimer?: (fn: () => void, ms: number) => any,
 *   clearTimer?: (id: any) => void,
 *   playStep: (step: { anchorPly: number, uci: string, isFirst: boolean, stepIndex: number }) => { ok: boolean, terminal?: boolean },
 *   onStateChange?: (snapshot: any) => void,
 * }} options
 */
export function createLinePlayer({
  stepDelayMs = DEFAULT_STEP_DELAY_MS,
  resumeDelayMs = RESUME_DELAY_MS,
  extensionTimeoutMs = EXTENSION_WAIT_TIMEOUT_MS,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  playStep,
  onStateChange = () => {},
}) {
  let sessionId = 0
  /** @type {{
   *   id: number,
   *   action: ContinuationAction,
   *   moves: string[],
   *   index: number,
   *   needsExtension: boolean,
   *   waitingForExtension: boolean,
   *   extendedCount: number,
   *   status: 'playing' | 'paused' | 'ended',
   * } | null} */
  let session = null
  let stepTimer = null
  let waitTimer = null

  function clearTimers() {
    if (stepTimer !== null) {
      clearTimer(stepTimer)
      stepTimer = null
    }
    if (waitTimer !== null) {
      clearTimer(waitTimer)
      waitTimer = null
    }
  }

  function getState() {
    if (!session) {
      return {
        status: 'idle',
        kind: null,
        titleLabel: '',
        currentStep: 0,
        totalSteps: 0,
        waitingForExtension: false,
        needsExtension: false,
        anchorPly: null,
        originPly: null,
      }
    }
    return {
      status: session.status,
      kind: session.action.kind,
      titleLabel: session.action.titleLabel,
      currentStep: session.index + 1,
      totalSteps: session.moves.length,
      waitingForExtension: session.waitingForExtension,
      needsExtension: session.needsExtension,
      anchorPly: session.action.anchorPly,
      originPly: session.action.originPly,
    }
  }

  function emit() {
    onStateChange(getState())
  }

  function finishSession(id) {
    if (!session || session.id !== id) return
    clearTimers()
    session.waitingForExtension = false
    session.needsExtension = false
    session.status = 'ended'
    emit()
  }

  function scheduleExtensionTimeout(id) {
    if (waitTimer !== null) {
      clearTimer(waitTimer)
      waitTimer = null
    }
    waitTimer = setTimer(() => {
      waitTimer = null
      if (!session || session.id !== id) return
      if (session.waitingForExtension) {
        finishSession(id)
      }
    }, extensionTimeoutMs)
  }

  function scheduleNext(id, delayMs) {
    clearTimers()
    stepTimer = setTimer(() => {
      stepTimer = null
      advance(id)
    }, delayMs)
  }

  function advance(id) {
    if (!session || session.id !== id || session.status !== 'playing') return
    const nextIdx = session.index + 1
    if (nextIdx >= session.moves.length) {
      if (session.needsExtension && session.extendedCount < 2) {
        session.waitingForExtension = true
        scheduleExtensionTimeout(id)
        emit()
      } else {
        finishSession(id)
      }
      return
    }

    const prevIndex = session.index
    session.index = nextIdx
    const res = playStep({
      anchorPly: session.action.anchorPly,
      uci: session.moves[nextIdx],
      isFirst: false,
      stepIndex: nextIdx,
    })

    // playStep may synchronously trigger cancel() or extension callbacks; re-check id/status.
    if (!session || session.id !== id || session.status !== 'playing') return
    if (!res?.ok) {
      session.index = prevIndex
      finishSession(id)
      return
    }

    session.waitingForExtension = false

    if (res.terminal) {
      finishSession(id)
      return
    }

    if (session.index + 1 < session.moves.length) {
      scheduleNext(id, stepDelayMs)
      emit()
    } else if (session.needsExtension && session.extendedCount < 2) {
      session.waitingForExtension = true
      scheduleExtensionTimeout(id)
      emit()
    } else {
      finishSession(id)
    }
  }

  /** @param {ContinuationAction} action */
  function start(action) {
    clearTimers()
    if (!action || !Array.isArray(action.moves) || action.moves.length === 0) {
      session = null
      emit()
      return false
    }

    const id = ++sessionId
    session = {
      id,
      action,
      moves: [...action.moves],
      index: 0,
      needsExtension: Boolean(action.needsExtension),
      waitingForExtension: false,
      extendedCount: 0,
      status: 'playing',
    }

    const res = playStep({
      anchorPly: action.anchorPly,
      uci: session.moves[0],
      isFirst: true,
      stepIndex: 0,
    })

    if (!session || session.id !== id) return false
    if (!res?.ok) {
      session = null
      emit()
      return false
    }

    if (res.terminal) {
      finishSession(id)
      return true
    }

    if (session.moves.length > 1) {
      scheduleNext(id, stepDelayMs)
      emit()
    } else if (session.needsExtension) {
      session.waitingForExtension = true
      scheduleExtensionTimeout(id)
      emit()
    } else {
      finishSession(id)
    }
    return true
  }

  /**
   * Supply an on-demand engine PV for the current position so a truncated or
   * legacy cached line can extend seamlessly to its natural stopping point.
   * @param {string[]} pvMoves
   * @param {{ mate?: number | null }} [meta]
   */
  function supplyExtension(pvMoves, { mate = null } = {}) {
    if (!session || !session.needsExtension) return false
    if (session.status !== 'playing' && session.status !== 'paused') return false
    if (session.index !== session.moves.length - 1) return false

    const id = session.id
    session.extendedCount += 1

    const extra = Array.isArray(pvMoves) ? pvMoves : []
    if (extra.length === 0) {
      session.needsExtension = false
      if (session.waitingForExtension) finishSession(id)
      return false
    }

    const prefix = session.moves.slice(0, session.index + 1)
    const combined = prefix.concat(extra)
    const trimmed = truncateToNaturalStop(session.action.anchorFen, combined, {
      mate: mate ?? session.action.mate,
    })

    // Never shrink below what has already been played on the board.
    if (trimmed.moves.length <= prefix.length) {
      session.needsExtension = false
      if (session.waitingForExtension) finishSession(id)
      return false
    }

    session.moves = trimmed.moves
    session.needsExtension = trimmed.needsExtension && session.extendedCount < 2

    if (session.waitingForExtension && session.status === 'playing') {
      session.waitingForExtension = false
      if (waitTimer !== null) {
        clearTimer(waitTimer)
        waitTimer = null
      }
      scheduleNext(id, stepDelayMs)
    }
    emit()
    return true
  }

  function pause() {
    if (!session || session.status !== 'playing') return
    clearTimers()
    session.waitingForExtension = false
    session.status = 'paused'
    emit()
  }

  function resume() {
    if (!session || session.status !== 'paused') return
    const id = session.id
    if (session.index + 1 >= session.moves.length && !session.needsExtension) {
      finishSession(id)
      return
    }
    session.status = 'playing'
    if (session.index + 1 < session.moves.length) {
      scheduleNext(id, resumeDelayMs)
    } else if (session.needsExtension) {
      session.waitingForExtension = true
      scheduleExtensionTimeout(id)
    }
    emit()
  }

  function replay() {
    if (!session) return false
    const action = {
      ...session.action,
      moves: [...session.moves],
      needsExtension: session.needsExtension,
    }
    return start(action)
  }

  function stop() {
    clearTimers()
    sessionId += 1
    if (!session) return
    session = null
    emit()
  }

  return {
    start,
    supplyExtension,
    pause,
    resume,
    replay,
    stop,
    cancel: stop,
    getState,
    isActive: () => Boolean(session && (session.status === 'playing' || session.status === 'paused')),
    hasSession: () => Boolean(session),
  }
}
