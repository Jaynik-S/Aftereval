import { parseGame } from './game.js'
import { DEFAULT_RECENT_LIMIT, gameUrlsMatch, parseChessComGameUrl, parseGameLink } from './archive.js'

// Keep PGNs out of tab URLs. Imports are available even before analysis finishes.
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

async function stageReview(pgn, url) {
  const bytes = new TextEncoder().encode(pgn)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const id = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
  const key = prefix + id
  if (!(await local.get(key))[key]) await session.set({ [key]: { pgn, url } })
  return id
}

export async function preparePgn(pgn, url) {
  parseGame(pgn)
  return stageReview(pgn.trim(), url)
}

export async function prepareImport(pgn, pending = null) {
  pgn = pgn.trim()
  const game = parseGame(pgn)
  const { headers } = game
  const link = parseChessComGameUrl(headers.Link) || parseChessComGameUrl(headers.Site)
  const url = link?.canonicalUrl || ''
  if (link && parseChessComGameUrl(pending?.url) && !gameUrlsMatch(url, pending.url)) {
    throw Error('This PGN belongs to a different game. Copy the detected game or import separately with + Import Game.')
  }
  return storeImport(pgn, game, url)
}

// A shortcut must prove the export belongs to this game. Unlike a manual
// paste, missing identity is never enough to open a review.
export async function prepareShortcutImport(pgn, pageUrl, result) {
  const page = parseGameLink(pageUrl)
  if (!page) throw Error('Open a finished numbered Chess.com game before using the shortcut.')
  const game = parseGame(pgn)
  const link = parseGameLink(game.headers.Link)
  if (!link) throw Error('Exported PGN is missing a valid Chess.com game link.')
  if (page.id !== link.id || (page.type && link.type && page.type !== link.type)) {
    throw Error('Exported PGN belongs to a different game.')
  }
  if (result !== 'finished' && result !== game.result) throw Error('The exported game result does not match.')
  // Both links can omit the type. Keep the verified ID without guessing Live or Daily.
  const url = page.canonicalUrl || link.canonicalUrl || `https://www.chess.com/game/${page.id}`
  const id = await storeImport(pgn.trim(), game, url)
  return { id, url }
}

async function storeImport(pgn, game, url) {
  const { white, black, result } = game
  const reviewId = await stageReview(pgn, url)
  const imported = { reviewId, pgn, url, white, black, result, endTime: Date.now(),
    identity: parseChessComGameUrl(url) ? null : gameIdentity(game) }
  // Two review tabs can import concurrently. Keep a small, independent recent list.
  await navigator.locks.request('recent-imports', async () => {
    const { imports = [] } = await local.get('imports')
    const rest = (Array.isArray(imports) ? imports : []).filter(item =>
      item.reviewId !== reviewId && !gameUrlsMatch(item.url, url) &&
      !(imported.identity && imported.identity === item.identity && (!item.url || !url)))
    await local.set({ imports: [imported, ...rest].slice(0, DEFAULT_RECENT_LIMIT) })
  })
  return reviewId
}

// Some exports omit Link. Require exact UTC start, players, result and mainline
// before combining different PGN representations without a game ID.
function gameIdentity({ headers, white, black, result, moves }) {
  if (!/^\d{4}\.\d{2}\.\d{2}$/.test(headers.UTCDate) || !/^\d{2}:\d{2}:\d{2}$/.test(headers.UTCTime) ||
      !headers.White || !headers.Black || headers.White === '?' || headers.Black === '?') return null
  return JSON.stringify([headers.UTCDate, headers.UTCTime, white.name.toLowerCase(),
    black.name.toLowerCase(), result, moves.map(move => move.lan)])
}

export function mergeRecent(imports, games) {
  const remaining = new Set(imports)
  const merged = games.map(game => {
    let match = imports.find(item => gameUrlsMatch(item.url, game.url))
    if (!match) match = imports.find(item => !item.url && item.pgn === game.pgn.trim())
    if (!match && imports.some(item => item.identity && item.result === game.result &&
        item.white.name.toLowerCase() === game.white.name.toLowerCase() &&
        item.black.name.toLowerCase() === game.black.name.toLowerCase())) {
      try {
        const identity = gameIdentity(parseGame(game.pgn))
        if (identity) match = imports.find(item => identity === item.identity &&
          (!item.url || parseGameLink(item.url)?.id === parseChessComGameUrl(game.url)?.id))
      } catch {
        // A malformed archive PGN must not hide a valid local game.
      }
    }
    if (!match) return game
    remaining.delete(match)
    // Retain the exact imported PGN so a change in clock annotations doesn't
    // invalidate the existing review hash. Use archive metadata for the row.
    return { ...game, reviewId: match.reviewId, pgn: match.pgn }
  })
  return [...remaining, ...merged].sort((a, b) => b.endTime - a.endTime).slice(0, DEFAULT_RECENT_LIMIT)
}
