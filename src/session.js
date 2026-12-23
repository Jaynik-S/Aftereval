import book from './book.txt'
import { parseGame } from './game.js'
import { getReview, saveReview } from './library.js'
import { analyze } from './engine.js'
import { bookLength, classify } from './classify.js'

export async function startReview(onUpdate) {
  const id = location.hash.slice(1)
  const record = await getReview(id)
  const { username } = await chrome.storage.local.get('username')
  const game = parseGame(record.pgn, username)
  if (record.scores) {
    onUpdate({ game, scores: record.scores, labels: record.labels, cached: true })
    return
  }
  const scores = game.fens.map(() => null)
  const labels = game.moves.map(() => null)
  const state = { game, scores, labels, cached: false }
  onUpdate(state)
  const theory = bookLength(game.moves, book)
  await analyze(game, (index, score) => {
    scores[index] = score
    if (index) labels[index - 1] = classify(game, scores, index - 1, theory)
    onUpdate(state)
  })
  await saveReview(id, { ...record, scores, labels }, game)
}
