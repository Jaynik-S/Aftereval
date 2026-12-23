import { parseGame } from './game.js'

// Keep PGNs out of tab URLs. Only completed reviews survive a browser restart.
const local = chrome.storage.local
const session = chrome.storage.session
const prefix = 'review:'
const limit = 100

export async function savedReviews() {
  const all = local.getKeys ? await local.getKeys() : Object.keys(await local.get(null))
  const keys = all.filter(key => key.startsWith('info:'))
  return Object.values(await local.get(keys)).sort((a, b) => b.savedAt - a.savedAt)
}

export async function getReview(id) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('Select a game from the Replay toolbar popup.')
  const key = prefix + id
  const record = (await local.get(key))[key] || (await session.get(key))[key]
  if (!record) throw Error('This review has expired. Open the game again from the toolbar.')
  return record
}

export async function saveReview(id, record, game) {
  const { white, black, result } = game
  const info = { id, white, black, result, savedAt: Date.now(), url: record.url }
  const old = (await savedReviews()).filter(item => item.id !== id).slice(limit - 1)
  if (old.length) await local.remove(old.flatMap(item => ['info:' + item.id, prefix + item.id]))
  await local.set({ ['info:' + id]: info, [prefix + id]: record })
  await session.remove(prefix + id)
}

export async function openSaved(id, key) {
  if (!await chrome.runtime.sendMessage({ type: 'open', id, key })) {
    throw Error('Could not open the review tab.')
  }
}

export async function openPgn(pgn, url = '', pendingKey) {
  pgn = pgn.trim()
  parseGame(pgn)
  const bytes = new TextEncoder().encode(pgn)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const id = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
  const key = prefix + id
  if (!(await local.get(key))[key]) await session.set({ [key]: { pgn, url } })
  await openSaved(id, pendingKey)
}
