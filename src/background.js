const local = chrome.storage.local
const badge = pending => chrome.action.setBadgeText({ text: pending ? '✓' : '' })

async function initialize() {
  await local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
  await chrome.action.setBadgeBackgroundColor({ color: '#358350' })
  await badge((await local.get('pending')).pending)
}
chrome.runtime.onInstalled.addListener(initialize)
chrome.runtime.onStartup.addListener(initialize)

async function handle(message, sender) {
  if (message.type === 'reviewed' && sender.url === chrome.runtime.getURL('popup.html')) {
    if ((await local.get('pending')).pending?.key === message.key) {
      await local.remove('pending')
      await badge(false)
    }
    return
  }
  if (message.type !== 'finished' || !sender.tab || sender.frameId !== 0) return
  const { origin, pathname } = new URL(sender.url)
  if (!['https://www.chess.com', 'https://chess.com'].includes(origin)) return
  const url = origin + pathname
  const at = Date.now()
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
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  queue = queue.then(() => handle(message, sender)).catch(console.error)
  queue.then(() => respond(true))
  return true
})
