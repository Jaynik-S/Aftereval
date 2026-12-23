import book from './book.txt'
import { parseGame } from './game.js'
import { getReview, saveReview } from './library.js'
import { analyze } from './engine.js'
import {
  CLASSIFICATION_VERSION,
  bookLength,
  classify,
  classifyAll,
  hasUsableScores,
  normalizeScores,
} from './classify.js'

export async function startReview(onUpdate) {
  const id = location.hash.slice(1)
  const record = await getReview(id)
  const { username } = await chrome.storage.local.get('username')
  const game = parseGame(record.pgn, typeof username === 'string' ? username : '')
  if (hasUsableScores(record.scores, game)) {
    const hasCurrentLabels =
      record.classificationVersion === CLASSIFICATION_VERSION &&
      Array.isArray(record.labels) &&
      record.labels.length === game.moves.length &&
      record.labels.every(label => typeof label === 'string')
    if (hasCurrentLabels) {
      onUpdate({ game, scores: record.scores, labels: record.labels, cached: true })
      return
    }
    const scores = normalizeScores(record.scores)
    const theory = bookLength(game.moves, book)
    const labels = classifyAll(game, scores, theory)
    onUpdate({ game, scores, labels, cached: true })
    try {
      await saveReview(
        id,
        { ...record, scores, labels, classificationVersion: CLASSIFICATION_VERSION },
        game,
        { preserveMetadata: true }
      )
    } catch {
      // Keep the upgraded cached review usable even if storage persistence fails.
    }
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
  await saveReview(
    id,
    { ...record, scores, labels, classificationVersion: CLASSIFICATION_VERSION },
    game,
    { preserveMetadata: true }
  )
}
