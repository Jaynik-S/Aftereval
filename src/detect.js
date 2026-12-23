// Observe only the presence of a visible end-of-game dialog. Never read the board,
// moves, player details, cookies or page scripts. Chess.com can navigate in-place.
const routes = /^\/(?:game|live|play|daily|computer)(?:\/|$)/
const dialogs = [
  '.game-over-modal', '.game-over-modal-component', '.game-over-modal-container',
  '.game-over-modal-content', '.game-over-modal-header', '.game-over-header',
  '.game-over-header-component', 'wc-game-over-modal', '[data-cy="game-over-modal"]',
  '[data-test="game-over-modal"]', '[data-cy="game-over-header"]',
  '[class*="game-over-modal-"] [class*="game-over-header"]',
  '[role="dialog"] [data-cy="game-review-button"]',
  '[role="dialog"] a[href*="/analysis/game/"]',
].join(',')
let notifiedPath = ''
let scheduled = false
function check() {
  scheduled = false
  const shown = routes.test(location.pathname) && [...document.querySelectorAll(dialogs)]
    .some(node => {
      const rect = node.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && node.checkVisibility({ visibilityProperty: true })
    })
  if (shown && notifiedPath !== location.pathname && chrome.runtime?.id) {
    chrome.runtime.sendMessage({ type: 'finished', pathname: location.pathname }).catch(() => {})
  }
  notifiedPath = shown ? location.pathname : ''
}

function schedule() {
  if (scheduled || (!notifiedPath && !routes.test(location.pathname))) return
  scheduled = true
  setTimeout(check, 150)
}
const observer = new MutationObserver(schedule)
function watchGame() {
  observer.disconnect()
  if (routes.test(location.pathname)) {
    observer.observe(document.documentElement, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['hidden', 'aria-hidden', 'class', 'open', 'style'],
    })
    schedule()
  } else {
    notifiedPath = ''
  }
}
window.addEventListener('pageshow', watchGame)
window.navigation?.addEventListener('navigatesuccess', watchGame)
watchGame()
