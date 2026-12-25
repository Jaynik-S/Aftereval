import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'

function storage() {
  const data = {}
  return {
    get: async key => ({ [key]: data[key] }),
    set: async values => Object.assign(data, values),
  }
}
const local = storage()
globalThis.chrome = { storage: { local, session: storage() } }
const { prepareImport, prepareShortcutImport, mergeRecent } = await import('../src/library.js')
const imports = async () => (await local.get('imports')).imports
beforeEach(() => local.set({ imports: [] }))

const url = 'https://www.chess.com/game/live/123'
const pgn = '[White "Alice"]\n[Black "Bob"]\n[UTCDate "2026.12.01"]\n[UTCTime "09:00:01"]\n\n1. e4 e5 1-0'
const game = {
  url, result: '1-0', white: { name: 'Alice' }, black: { name: 'Bob' },
  pgn: '[Link "' + url + '"]\n' + pgn.replace('e4', 'e4 {[%clk 0:04:57]}'),
  endTime: Date.now(),
}

test('rejects unfinished games and wrong game types before persisting an import', async () => {
  await assert.rejects(prepareImport('1. e4 *'), /finished/)
  await assert.rejects(prepareImport(game.pgn, { url: url.replace('live', 'daily') }), /different game/)
  assert.deepEqual(await imports(), [])
})

test('unlinked exports require matching timestamp, players, result and moves to reconcile annotations', async () => {
  const reviewId = await prepareImport(pgn, { url })
  const items = await imports()
  assert.equal(items[0].url, '')
  const merged = mergeRecent(items, [game])
  assert.equal(merged.length, 1)
  assert.equal(merged[0].reviewId, reviewId)
  assert.equal(merged[0].pgn, pgn)
  for (const [from, to] of [['09:00:01', '09:00:02'], ['Alice', 'Ann'], ['1-0', '0-1'], ['e5', 'c5']]) {
    assert.equal(mergeRecent(items, [{ ...game, pgn: game.pgn.replace(from, to) }]).length, 2)
  }
})

test('retains the latest ten local imports, combining link aliases and repeated imports', async () => {
  for (let i = 1; i <= 11; i++) await prepareImport(game.pgn.replace('/123', '/' + i))
  await prepareImport(game.pgn.replace('game/live/123', 'live/game/11'))
  const items = await imports()
  assert.equal(items.length, 10)
  assert.equal(items[0].url, 'https://www.chess.com/game/live/11')
  assert.equal(items.at(-1).url, 'https://www.chess.com/game/live/2')
})

test('shortcut requires a matching finished export and retains the canonical URL for short links', async () => {
  const short = url.replace('/live', '')
  const shortPgn = game.pgn.replace(url, short)
  await assert.rejects(prepareShortcutImport(shortPgn, short + '4', '1-0'), /different game/)
  await assert.rejects(prepareShortcutImport(game.pgn, url, '0-1'), /result/)
  await assert.rejects(prepareShortcutImport(game.pgn, url.replace('live', 'daily'), '1-0'), /different game/)
  await assert.rejects(prepareShortcutImport(pgn, url, '1-0'), /missing/)
  assert.deepEqual(await imports(), [])
  const { id } = await prepareShortcutImport(shortPgn, url, '1-0')
  assert.equal((await imports())[0].url, url)
  assert.equal((await imports())[0].reviewId, id)
})

test('matching short links keep the game ID without guessing a game type', async () => {
  const short = 'https://www.chess.com/game/190731870710'
  const exported = game.pgn.replace(url, short + '?move=0')
  const result = await prepareShortcutImport(exported, short + '/', '1-0')
  assert.equal(result.url, short)
  assert.equal((await imports())[0].url, short)
  const { createArchiveClient } = await import('../src/archive.js')
  const found = await createArchiveClient().resolveGameLink(short, { imports: await imports(), localOnly: true })
  assert.equal(found.reviewId, result.id)
  const archived = { ...game, url: short.replace('/game/', '/game/live/') }
  assert.equal(mergeRecent(await imports(), [archived]).length, 1)
  assert.equal(mergeRecent(await imports(), [game]).length, 2)
})
