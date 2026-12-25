import { parseGameLink } from './archive.js'

function visible(node) {
  return node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    node.getClientRects().length > 0
}

function onlyVisible(root, selector) {
  const nodes = [...root.querySelectorAll(selector)].filter(visible)
  if (nodes.length > 1) throw Error('Multiple game controls found. Open just one finished game.')
  return nodes[0]
}

function finishedResult(target) {
  const row = onlyVisible(document, '.result-row .game-result')
  const result = row?.textContent.trim()
  if (result && /^(1-0|0-1|1\/2-1\/2|½-½)$/.test(result)) {
    return result === '½-½' ? '1/2-1/2' : result
  }
  // The board's game-over overlay can appear before the final row renders.
  const modal = onlyVisible(document, '.game-over-modal-shell-container')
  if (!modal?.querySelector('.game-over-modal-header-component')) return null
  const link = modal.querySelector('a[href*="/analysis/game/"]')
  const game = link && parseGameLink(link.href.replace('/analysis/game/', '/game/'))
  return game && game.id === target.id && (!target.type || game.type === target.type) ? 'finished' : null
}

function pgnButton(dialog) {
  return [...dialog.querySelectorAll('button, [role="tab"]')].find(button =>
    visible(button) && button.textContent.trim() === 'PGN')
}

export async function exportFinishedPgn() {
  const path = location.pathname
  const url = location.origin + path.replace(/^\/analysis\/game\//, '/game/')
  const target = parseGameLink(url)
  if (!target || document.hidden || !finishedResult(target)) {
    throw Error('Open a finished Chess.com game with its final result visible, then try again.')
  }

  // Only wait in response to this command. The page can change games in place.
  const deadline = Date.now() + 3500
  async function waitFor(read) {
    do {
      if (location.pathname !== path || document.hidden) throw Error('The active game changed. Try again.')
      const value = read()
      if (value) return value
      await new Promise(resolve => setTimeout(resolve, 60))
    } while (Date.now() < deadline)
    throw Error('Could not read Share → PGN. Copy the finished PGN and use Import Game.')
  }

  const currentDialog = () => onlyVisible(document, 'dialog[open], [role="dialog"]')
  let dialog = currentDialog()
  const wasOpen = Boolean(dialog)
  if (wasOpen && !pgnButton(dialog)) throw Error('Close the other dialog and try again.')
  try {
    if (!dialog) {
      const share = await waitFor(() => onlyVisible(document,
        'button[aria-label="Share"], button:has(svg[data-glyph="graph-nodes-share"])'))
      if (!finishedResult(target)) throw Error('Cannot confirm that this game has ended.')
      share.click()
      dialog = await waitFor(currentDialog)
    }
    const tab = await waitFor(() => pgnButton(dialog))
    const field = () => onlyVisible(dialog, 'textarea')?.value?.trim()
    if (!field()) tab.click()
    const pgn = await waitFor(field)
    const result = finishedResult(target)
    if (!result) throw Error('Cannot confirm that this game has ended.')
    return { pgn, url, result }
  } finally {
    if (!wasOpen && dialog?.isConnected && location.pathname === path && pgnButton(dialog)) {
      dialog.querySelector('button[aria-label="Close"], button.cc-modal-header-close')?.click()
    }
  }
}
