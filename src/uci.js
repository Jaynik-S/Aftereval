// One transport per worker, owned only by the review page. All scores are white POV.
export function parseScore(line, turn) {
  const score = line.match(/\bscore (cp|mate) (-?\d+)\b/)
  const best = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)\b/)?.[1]
  if (!best || !score || /\b(upperbound|lowerbound)\b/.test(line)) return null
  const value = Number(score[2]) * (turn === 'w' ? 1 : -1)
  const mate = score[1] === 'mate' ? value : null
  return { best, mate, cp: mate === null ? value : Math.sign(mate) * 10000 }
}

// Stockfish may finish partway through a MultiPV iteration. Only compare lines
// from the same iteration and never attach another move's score to bestmove.
function selectScore(iterations, best) {
  let latest
  for (const lines of iterations.reverse()) {
    const primary = lines.find(line => line?.best === best)
    if (!primary) continue
    latest ??= primary
    const other = lines.find(line => line && line.best !== best)
    if (other) return { ...primary, second: other.cp, secondBest: other.best, secondMate: other.mate }
  }
  if (!latest) throw Error('Stockfish returned no usable evaluation. Retry the position.')
  return { ...latest, second: null, secondBest: null, secondMate: null }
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
   * @param {{turn: string, movetime: number, nodes?: number}} options */
  async function search(position, { turn, movetime, nodes }) {
    await ready
    if (closed) throw new DOMException('Analysis cancelled', 'AbortError')
    if (pending) throw Error('Engine already busy')
    const iterations = new Map()
    send(position)
    const limits = (nodes ? ' nodes ' + nodes : '') + ' movetime ' + movetime
    const result = await request('go' + limits, 'bestmove ', line => {
      const score = parseScore(line, turn)
      if (!score) return
      const depth = line.match(/\bdepth (\d+)/)[1]
      const index = Number(line.match(/\bmultipv (\d+)/)?.[1] || 1)
      if (!iterations.has(depth)) iterations.set(depth, [])
      iterations.get(depth)[index - 1] = score
    })
    return selectScore([...iterations.values()], result.split(' ')[1])
  }

  return { ready, search, terminate }
}
