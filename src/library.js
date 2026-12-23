import { parseGame } from './game.js'

// Keep PGNs out of tab URLs. Only completed reviews survive a browser restart.
const local = chrome.storage.local
const session = chrome.storage.session
const prefix = 'review:'
const limit = 100

/** @typedef {{ id: string, savedAt: number, url?: string }} ReviewInfo */
/** @typedef {{ pgn: string, url: string, scores?: object[], labels?: string[], classificationVersion?: number }} ReviewRecord */

export async function savedReviews() {
  const all = local.getKeys ? await local.getKeys() : Object.keys(await local.get(null))
  const keys = all.filter(key => key.startsWith('info:'))
  const entries = /** @type {Record<string, ReviewInfo>} */ (await local.get(keys))
  return Object.values(entries).sort((a, b) => b.savedAt - a.savedAt)
}

export async function getReview(id) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('Select a game from the Aftereval toolbar popup.')
  const key = prefix + id
  const record = (await local.get(key))[key] || (await session.get(key))[key]
  if (!record) throw Error('This review has expired. Open the game again from the toolbar.')
  return /** @type {ReviewRecord} */ (record)
}

export async function saveReview(id, record, game, { preserveMetadata = false } = {}) {
  const { white, black, result } = game
  const infoKey = 'info:' + id
  const existingInfo = preserveMetadata ? /** @type {ReviewInfo} */ ((await local.get(infoKey))[infoKey]) : null
  const info = {
    ...existingInfo,
    id,
    white,
    black,
    result,
    savedAt: existingInfo?.savedAt ?? Date.now(),
    url: record.url ?? existingInfo?.url,
  }
  const old = (await savedReviews()).filter(item => item.id !== id).slice(limit - 1)
  if (old.length) await local.remove(old.flatMap(item => ['info:' + item.id, prefix + item.id]))
  await local.set({ [infoKey]: info, [prefix + id]: record })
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
