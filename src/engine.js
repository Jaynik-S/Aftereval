// One local worker per uncached review. UCI scores are relative to the side to move.
export function parseScore(line, turn) {
  const score = line.match(/\bscore (cp|mate) (-?\d+)\b/)
  const best = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)\b/)?.[1]
  if (!best || !score || /\b(upperbound|lowerbound)\b/.test(line)) return null
  const value = Number(score[2]) * (turn === 'w' ? 1 : -1)
  const mate = score[1] === 'mate' ? value : null
  return { best, mate, cp: mate === null ? value : Math.sign(mate) * 10000 }
}

export async function analyze(game, update) {
  const worker = new Worker('engine/stockfish.js')
  const send = command => worker.postMessage(command)
  function request(command, done, onInfo) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Stockfish timed out. Reload to retry.')), 15000)
      worker.onerror = () => {
        clearTimeout(timer)
        reject(Error('Could not start local Stockfish. Reload the extension and retry.'))
      }
      worker.onmessage = ({ data }) => {
        if (data.startsWith(done)) {
          clearTimeout(timer)
          resolve(data)
        } else if (data.startsWith('info depth ')) onInfo?.(data)
      }
      send(command)
    })
  }
  try {
    await request('uci', 'uciok')
    send('setoption name Hash value 16')
    send('setoption name MultiPV value 2')
    send('ucinewgame')
    await request('isready', 'readyok')
    let position = 'position startpos'
    for (let i = 0; i < game.fens.length; i++) {
      if (i === game.moves.length && (game.checkmate || game.drawn)) {
        const cp = game.checkmate ? (i % 2 ? 10000 : -10000) : 0
        update(i, { cp, mate: game.checkmate ? 0 : null, best: null })
        break
      }
      const turn = i % 2 ? 'b' : 'w'
      const lines = []
      send(position)
      const result = await request('go nodes 18000 movetime 38', 'bestmove', line => {
        const score = parseScore(line, turn)
        const index = Number(line.match(/multipv (\d+)/)?.[1] || 1)
        if (score) lines[index - 1] = score
      })
      const best = result.split(' ')[1]
      const primary = lines.find(line => line?.best === best) || lines[0]
      if (!primary) throw Error('Stockfish returned no evaluation. Reload to retry.')
      const other = lines.find(line => line?.best !== best)
      update(i, { ...primary, best, second: other?.cp ?? null })
      if (game.moves[i]) position += (i ? ' ' : ' moves ') + game.moves[i].lan
    }
  } finally {
    worker.terminate()
  }
}
