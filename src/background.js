import { gameUrlsMatch, parseGameLink } from './archive.js'
import { prepareShortcutImport } from './library.js'

const local = chrome.storage.local
const session = chrome.storage.session
const COMMAND = 'analyze-finished-game'
const badge = pending => chrome.action.setBadgeText({ text: pending ? '✓' : '' })

async function initialize() {
  await local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
  await chrome.action.setBadgeBackgroundColor({ color: '#358350' })
  await badge((await local.get('pending')).pending)
}
chrome.runtime.onInstalled.addListener(initialize)
chrome.runtime.onStartup.addListener(initialize)

async function openReview(id) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('Invalid review ID')
  await chrome.tabs.create({ url: chrome.runtime.getURL('review.html#' + id) })
}

async function clearPending(key, url) {
  if (!key) return
  /** @type {{ pending?: {key: string, url?: string} }} */
  const { pending } = await local.get('pending')
  if (pending?.key !== key) return
  if (url && !gameUrlsMatch(pending.url, url)) {
    const target = parseGameLink(pending.url)
    if (!target || target.type || target.id !== parseGameLink(url)?.id) return
  }
  await local.remove('pending')
  await badge(false)
}

async function handle(message, sender) {
  if (sender.url === chrome.runtime.getURL('popup.html')) {
    if (message.type === 'open') {
      await openReview(message.id)
    } else if (message.type !== 'dismiss') return
    await clearPending(message.key)
    return
  }
  if (message.type !== 'finished' || !sender.tab || sender.frameId !== 0) return
  // In-page navigation may leave sender.url pointing at the original document.
  const { origin } = new URL(sender.url)
  const { pathname } = message
  if (typeof pathname !== 'string' || !/^\/(game|live|play|daily|computer)(?:\/|$)/.test(pathname)) return
  if (!['https://www.chess.com', 'https://chess.com'].includes(origin)) return
  const url = origin + pathname
  const at = Date.now()
  /** @type {{ lastFinish?: {url: string, at: number} }} */
  const { lastFinish } = await local.get('lastFinish')
  const numbered = /\/(?:live|daily|game)\/\d+\/?$/.test(pathname)
  if (lastFinish?.url === url && at - lastFinish.at < (numbered ? 86400000 : 3000)) return

  const pending = { key: crypto.randomUUID(), at, url }
  await local.set({ pending, lastFinish: { url, at } })
  await badge(true)
  const { id, windowId } = sender.tab
  const active = await chrome.tabs.query({ active: true, windowId })
  if (active[0]?.id === id && (await chrome.windows.get(windowId)).focused) {
    // Browser focus can change during the request. The badge remains until reviewed.
    await chrome.action.openPopup({ windowId }).catch(() => {})
  }
}

let queue = Promise.resolve()
/** @template T @param {() => Promise<T>} task */
function enqueue(task) {
  const next = queue.then(task)
  queue = next.then(() => undefined, console.error)
  return next
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  enqueue(() => handle(message, sender)).then(() => respond(true), () => respond(false))
  return true
})

async function failShortcut(message, windowId) {
  await session.set({ shortcutError: message })
  const open = windowId != null
    ? chrome.action.openPopup({ windowId })
    : chrome.action.openPopup()
  await open.catch(() => {})
}

async function getActiveTab(tab) {
  if (typeof tab?.id === 'number') return tab
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  return active
}

let shortcutRunning = false
async function handleShortcut(commandTab) {
  if (shortcutRunning) return
  shortcutRunning = true
  let windowId = commandTab?.windowId
  try {
    const tab = await getActiveTab(commandTab)
    windowId = tab?.windowId
    if (typeof tab?.id !== 'number') {
      throw Error('Open a finished Chess.com game to use the shortcut.')
    }
    const startPending = await enqueue(async () => {
      /** @type {{ pending?: {key?: string, url?: string} }} */
      const { pending } = await local.get('pending')
      return pending
    })
    let response
    try {
      response = await chrome.tabs.sendMessage(tab.id, { type: 'export-finished-pgn' }, { frameId: 0 })
    } catch {
      throw Error('Open a finished Chess.com game to use the shortcut.')
    }
    if (!response || typeof response !== 'object') {
      throw Error('Could not export the finished game. Open Aftereval to import manually.')
    }
    if (typeof response.error === 'string' && response.error.trim()) {
      throw Error(response.error.trim())
    }
    const { id, url } = await prepareShortcutImport(response.pgn, response.url, response.result)
    await session.remove('shortcutError')
    await openReview(id)
    if (startPending?.key) {
      await enqueue(() => clearPending(startPending.key, url))
    }
  } catch (err) {
    const message = err instanceof Error && err.message
      ? err.message
      : 'Could not analyze this game. Open Aftereval to import manually.'
    await failShortcut(message, windowId)
  } finally {
    shortcutRunning = false
  }
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === COMMAND) void handleShortcut(tab)
})
