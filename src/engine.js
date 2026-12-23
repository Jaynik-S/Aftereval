import { createEngine, parseScore } from './uci.js'

export { parseScore }

const SEARCH_NODES = 18000
const SEARCH_MOVETIME = 38

export async function analyze(game, update) {
  const engine = createEngine({ multiPV: 2, hash: 16 })
  try {
    await engine.ready
    let position = 'position startpos'
    for (let i = 0; i < game.fens.length; i++) {
      if (i === game.moves.length && (game.checkmate || game.drawn)) {
        const cp = game.checkmate ? (i % 2 ? 10000 : -10000) : 0
        update(i, {
          cp,
          mate: game.checkmate ? 0 : null,
          best: null,
          second: null,
          secondBest: null,
          secondMate: null,
        })
        break
      }
      const turn = i % 2 ? 'b' : 'w'
      const score = await engine.search(position, {
        turn,
        movetime: SEARCH_MOVETIME,
        nodes: SEARCH_NODES,
      })
      update(i, score)
      if (game.moves[i]) position += (i ? ' ' : ' moves ') + game.moves[i].lan
    }
  } finally {
    engine.terminate()
  }
}
