// Observe only the presence of a visible end-of-game dialog. Never read the board,
// moves, player details, cookies or page scripts. Chess.com can navigate in-place.
const routes = /^\/(?:game|live|play|daily|computer)(?:\/|$)/
const dialogs = [
  '.game-over-modal', '.game-over-modal-component', '.game-over-header-component', '.game-over-modal-container', '.game-over-modal-content', '.game-over-header',
  '.game-over-modal-header', 'wc-game-over-modal', '[data-cy="game-over-modal"]',
  '[data-test="game-over-modal"]', '[data-cy="game-over-header"]',
  '[class*="game-over-modal-"] [class*="game-over-header"]',
].join(',')
let notifiedPath = ''
let scheduled = false
function check() {
  scheduled = false
  const shown = routes.test(location.pathname) && [...document.querySelectorAll(dialogs)]
    .some(node => node.getClientRects().length && node.checkVisibility({visibilityProperty: true}))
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
new MutationObserver(schedule).observe(document.documentElement, {
  subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'class', 'open', 'style'],
})
window.addEventListener('pageshow', schedule)
window.navigation?.addEventListener('navigatesuccess', schedule)
schedule()
