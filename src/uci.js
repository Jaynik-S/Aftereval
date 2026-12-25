const UCI_MOVE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/
const MAX_PV_MOVES = 12

// One transport per worker, owned only by the review page. All scores are white POV.
export function parseScore(line, turn) {
  const score = line.match(/\bscore (cp|mate) (-?\d+)\b/)
  const pvMatch = line.match(/\bpv (.+)$/)
  if (!pvMatch || !score || /\b(upperbound|lowerbound)\b/.test(line)) return null
  const pvMoves = []
  for (const token of pvMatch[1].trim().split(/\s+/)) {
    if (!UCI_MOVE_RE.test(token)) break
    pvMoves.push(token)
    if (pvMoves.length >= MAX_PV_MOVES) break
  }
  const best = pvMoves[0]
  if (!best) return null
  const value = Number(score[2]) * (turn === 'w' ? 1 : -1)
  const mate = score[1] === 'mate' ? value : null
  const out = { best, mate, cp: mate === null ? value : Math.sign(mate) * 10000 }
  if (pvMoves.length > 1) out.pv = pvMoves
  return out
}

// Stockfish may finish partway through a MultiPV iteration. Only compare lines
// from the same iteration and never attach another move's score to bestmove.
function selectScore(iterations, best) {
  let latest
  for (const lines of iterations.reverse()) {
    const primary = lines[0]
    if (!primary || primary.best !== best) continue
    latest ??= primary
    const other = lines.find(line => line && line.best !== best)
    if (other) return { ...primary, second: other.cp, secondBest: other.best, secondMate: other.mate }
  }
  if (!latest) return null
  return { ...latest, second: null, secondBest: null, secondMate: null }
}

// Keep the interactive lines together even when a time limit interrupts a depth.
// A partial result is usable for display after retry, but must not enter the cache.
function selectCandidates(iterations, best, count, fallback) {
  for (const entries of [...iterations.values()].reverse()) {
    if (entries[0]?.best !== best) continue
    const seen = new Set()
    const lines = entries.slice(0, count).filter(line => {
      if (!line || seen.has(line.best)) return false
      seen.add(line.best)
      return true
    })
    if (lines.length <= (fallback?.lines.length ?? 0)) continue
    const second = lines[1]
    const score = {
      ...lines[0], lines,
      second: second?.cp ?? null,
      secondBest: second?.best ?? null,
      secondMate: second?.mate ?? null,
    }
    if (lines.length === count) return score
    fallback = { ...score, incomplete: true }
  }
  return fallback
}

export function createEngine({ multiPV = 1, hash = 8 } = {}) {
  const worker = new Worker('engine/stockfish.js')
  const send = command => worker.postMessage(command)
  let pending = null
  let closed = false

  /** @param {Error} [reason] */
  function terminate(reason = new DOMException('Analysis cancelled', 'AbortError')) {
    if (closed) return
    closed = true
    worker.terminate()
    if (pending) {
      clearTimeout(pending.timer)
      pending.reject(reason)
      pending = null
    }
  }

  worker.onerror = () => terminate(Error('Could not run local Stockfish. Reload the extension and retry.'))
  worker.onmessage = ({ data }) => {
    if (!pending || typeof data !== 'string') return
    if (data.startsWith(pending.done)) {
      clearTimeout(pending.timer)
      pending.resolve(data)
      pending = null
    } else if (data.startsWith('info depth ')) pending.onInfo?.(data)
  }

  function request(command, done, onInfo) {
    if (closed) throw new DOMException('Analysis cancelled', 'AbortError')
    if (pending) throw Error('Engine already busy')
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => terminate(Error('Stockfish timed out. Reload to retry.')), 15000)
      pending = { done, onInfo, resolve, reject, timer }
      send(command)
    })
  }

  async function initialize() {
    await request('uci', 'uciok')
    send('setoption name Hash value ' + hash)
    send('setoption name MultiPV value ' + multiPV)
    send('ucinewgame')
    await request('isready', 'readyok')
  }
  const ready = initialize()

  /** @param {string} position
   * @param {{turn: string, movetime: number, nodes?: number, legalCount?: number}} options */
  async function search(position, { turn, movetime, nodes, legalCount = multiPV }) {
    await ready
    if (closed) throw new DOMException('Analysis cancelled', 'AbortError')
    if (pending) throw Error('Engine already busy')
    const targetLines = Math.min(multiPV, legalCount)
    const limits = (nodes ? ' nodes ' + nodes : '') + ' movetime ' + movetime
    // A time cutoff can occasionally leave only a bound or partial iteration for
    // the best move. A single shallow fixed-depth retry yields a complete iteration.
    let fallback = null
    for (const command of ['go' + limits, 'go depth 6']) {
      const iterations = new Map()
      send(position)
      const result = await request(command, 'bestmove ', line => {
        const score = parseScore(line, turn)
        if (!score) return
        const depth = line.match(/\bdepth (\d+)/)[1]
        const index = Number(line.match(/\bmultipv (\d+)/)?.[1] || 1)
        if (!iterations.has(depth)) iterations.set(depth, [])
        iterations.get(depth)[index - 1] = score
      })
      const best = result.split(' ')[1]
      if (multiPV >= 3) {
        fallback = selectCandidates(iterations, best, targetLines, fallback)
        if (fallback && !fallback.incomplete) return fallback
      } else {
        const score = selectScore([...iterations.values()], best)
        if (score) return score
      }
    }
    if (fallback) return fallback
    throw Error('Stockfish returned no usable evaluation. Retry the position.')
  }

  return { ready, search, terminate }
}
