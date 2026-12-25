import { verifyExploration, verifyMigration } from './explore.js'
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'

const dist = resolve('dist')
const pgn = await readFile('test/sample.pgn', 'utf8')
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true,
  args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist],
  viewport: { width: 1366, height: 768 },
})
context.setDefaultTimeout(10000)
const errors = []
let workers = 0
context.on('page', page => {
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()) })
  page.on('worker', worker => {
    assert.match(page.url(), /^chrome-extension:.*review\.html/)
    assert.match(worker.url(), /stockfish\.js/)
    workers++
  })
})

try {
  const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const root = sw.url().replace('background.js', '')
  const url = 'https://www.chess.com/game/live/123456'
  const base = 'https://api.chess.com/pub/player/fischer/games/'
  const archive = base + '2026/12'
  const game = { url, rules: 'chess', pgn, end_time: 1798000000, time_class: 'rapid',
    white: { username: 'Fischer', rating: 2785, result: 'win' },
    black: { username: 'Spassky', rating: 2660, result: 'resigned' } }
  await context.route('https://www.chess.com/**', route => route.fulfill({
    contentType: 'text/html', body: '<div class="game-over-modal-component" hidden>Game over</div>',
  }))
  let offline = false
  let published = []
  await context.route('https://api.chess.com/**', route => {
    if (offline) return route.abort('internetdisconnected')
    const json = route.request().url() === base + 'archives' ? { archives: [archive] } : { games: [...published, game] }
    return route.fulfill({ json })
  })
  const site = context.pages()[0]
  await site.goto(url)
  await pause(400)
  const badge = () => sw.evaluate(() => chrome.action.getBadgeText({}))
  assert.equal(await badge(), '')
  await site.evaluate(() => document.querySelector('div').hidden = false)
  const popupCount = () => sw.evaluate(async () =>
    (await chrome.runtime.getContexts({contextTypes: ['POPUP']})).length)
  for (let i = 0; i < 40 && !await popupCount(); i++) await pause(100)
  assert.equal(await popupCount(), 1)
  assert.equal(await badge(), '✓')
  assert.equal(workers, 0)
  console.log('Game-end signal, auto-opened Chrome popup and badge OK')
  async function popup() {
    const page = await context.newPage()
    await page.setViewportSize({ width: 400, height: 600 })
    await page.goto(root + 'popup.html')
    return page
  }
  const menu = await popup()
  // Verify Chrome extension popup intrinsic width isn't clamped by a narrow initial viewport (e.g. 100vw trap)
  await menu.setViewportSize({ width: 50, height: 600 })
  assert.equal(await menu.evaluate(() => document.querySelector('.app').getBoundingClientRect().width), 400)
  await menu.setViewportSize({ width: 400, height: 600 })
  assert.ok(await menu.evaluate(() => document.querySelector('.header').scrollWidth <= 400))
  await menu.screenshot({ path: 'test-output/menu-initial.png' })
  await menu.fill('#username-input', 'Fischer')
  await menu.click('#username-save')
  await menu.getByRole('button', {name:'Analyze', exact:true}).waitFor()
  await menu.screenshot({ path: 'test-output/menu.png' })
  const start = Date.now()
  const newTab = context.waitForEvent('page')
  await menu.getByRole('button', { name: 'Analyze', exact: true }).first().click()
  const tab = await newTab
  const status = tab.locator('#status-text')
  await tab.waitForFunction(() => ['Complete','Cached'].includes(document.querySelector('#status-text')?.textContent)
    || document.querySelector('#inline-error:not([hidden]),#error-view:not([hidden])'), null, {timeout: 20000})
  console.log('81 plies including tab creation', Date.now() - start, 'ms', await status.textContent(), errors)
  assert.equal(await status.textContent(), 'Complete', await tab.locator('body').innerText())
  assert.equal(await badge(), '')
  const cachedData = await sw.evaluate(async () => {
    const data = await chrome.storage.local.get(null)
    return Object.entries(data).find(([key]) => key.startsWith('review:'))?.[1]
  })
  assert.equal(cachedData.scores.length, 82)
  assert.equal(cachedData.labels.length, 81)
  for (const entry of cachedData.scores) {
    assert.ok(Number.isFinite(entry.cp))
    assert.match(entry.best, /^[a-h][1-8][a-h][1-8][qrbn]?$/)
  }
  assert.equal(await tab.locator('.move-btn').count(), 81)
  assert.equal(await tab.locator('.move-badge-slot:empty').count(), 0)

  // Initial load shows Review stats first with eval graph above, then auto-switches to Moves (~2.5s)
  assert.equal(await tab.locator('#tab-summary').getAttribute('aria-selected'), 'true')
  assert.equal(await tab.locator('#graph-container').isVisible(), true)
  const graphBox = await tab.locator('#graph-container').boundingBox()
  const summaryBox = await tab.locator('#panel-summary').boundingBox()
  assert.ok(graphBox.y + graphBox.height <= summaryBox.y + 40, 'Eval graph should remain above review summary')
  const countTotals = await tab.evaluate(() => {
    const sum = (side) => [...document.querySelectorAll(`.cls-count[data-side="${side}"]`)]
      .reduce((acc, el) => acc + Number(el.textContent || 0), 0)
    return { w: sum('w'), b: sum('b'), rows: document.querySelectorAll('.cls-row').length }
  })
  assert.equal(countTotals.rows, 11)
  assert.equal(countTotals.w, 41)
  assert.equal(countTotals.b, 40)
  assert.match(await tab.innerText('[data-metric="phase-opening-w"]'), /^\d+$/)
  assert.match(await tab.innerText('[data-metric="phase-middlegame-w"]'), /^\d+$/)
  await tab.screenshot({ path: 'test-output/review-summary-studio-charcoal.png' })

  await tab.waitForFunction(() => document.querySelector('#tab-moves')?.getAttribute('aria-selected') === 'true', null, { timeout: 6000 })
  assert.equal(await tab.locator('#graph-container').isVisible(), true)

  await tab.locator('.top-move').nth(2).waitFor()
  const suggestionsHeight = (await tab.locator('#top-moves').boundingBox()).height
  assert.equal((await tab.locator('#graph-container').boundingBox()).y, graphBox.y)
  // Manually returning to Review stays there (no second auto-switch) and supports interactive breakdown expansion
  await tab.click('#summary-strip')
  assert.equal(await tab.locator('#tab-summary').getAttribute('aria-selected'), 'true')
  // Zero-count categories are disabled and non-expandable; non-zero categories expand and jump cleanly
  assert.equal(await tab.locator('.cls-row[data-classification="Brilliant"]').isDisabled(), true)
  const bestRow = tab.locator('.cls-row[data-classification="Best"]')
  await bestRow.click()
  assert.equal(await bestRow.getAttribute('aria-expanded'), 'true')
  assert.equal(await tab.locator('#cls-drawer-best').isVisible(), true)
  const firstBestChip = tab.locator('#cls-drawer-best .cls-move-chip').first()
  const targetPly = await firstBestChip.getAttribute('data-ply')
  await firstBestChip.click()
  // Stays on Review tab, highlights clicked chip, updates graph playhead & board, keeps eval graph on top
  assert.equal(await tab.locator('#tab-summary').getAttribute('aria-selected'), 'true')
  assert.equal(await firstBestChip.getAttribute('aria-pressed'), 'true')
  assert.equal(await tab.locator('#graph-container').getAttribute('aria-valuenow'), targetPly)
  assert.equal(await tab.locator('#graph-container').isVisible(), true)
  await tab.screenshot({ path: 'test-output/review-breakdown-expanded.png' })
  // Clicking again collapses cleanly
  await bestRow.click()
  assert.equal(await bestRow.getAttribute('aria-expanded'), 'false')
  assert.equal(await tab.locator('#cls-drawer-best').isVisible(), false)
  // Switching to Moves tab reflects the ply selected from the breakdown
  await tab.click('#tab-moves')
  assert.equal(await tab.locator('#tab-moves').getAttribute('aria-selected'), 'true')
  assert.equal(await tab.locator('.move-btn[aria-current="step"]').getAttribute('data-ply'), targetPly)
  await tab.keyboard.press('Home')

  // Verify compact summary strip and move navigation
  assert.match(await tab.innerText('#strip-acc-w'), /^\d+(\.\d)?$/)
  assert.match(await tab.innerText('#strip-acc-b'), /^\d+(\.\d)?$/)
  assert.match(await tab.innerText('#strip-elo-w'), /^\d+$/)
  assert.match(await tab.innerText('#strip-elo-b'), /^\d+$/)
  await tab.keyboard.press('ArrowRight')
  const ply = () => tab.locator('[aria-current="step"]').getAttribute('data-ply')
  assert.equal(await ply(), '1')
  await tab.click('#btn-next')
  assert.equal(await ply(), '2')
  await tab.click('.move-btn[data-ply="75"]')
  assert.equal(await ply(), '75')
  assert.ok(await tab.locator('.best-arrow-path').getAttribute('d'))
  assert.equal(await tab.locator('.board-badge').count(), 1)
  await tab.locator('.top-move').nth(2).waitFor()
  assert.equal((await tab.locator('#top-moves').boundingBox()).height, suggestionsHeight)
  assert.ok((await tab.locator('.top-move strong').allTextContents()).every(label => label.startsWith('38... ')))
  await tab.screenshot({ path: 'test-output/desktop.png' })
  const top = () => tab.locator('#player-top').innerText()
  const player = await top()
  await tab.click('#btn-flip')
  assert.notEqual(await top(), player)
  const graph = await tab.locator('#graph-container').boundingBox()
  await tab.mouse.click(graph.x + graph.width / 2, graph.y + graph.height / 2)
  assert.ok(Math.abs(Number(await ply()) - 40) < 3)
  await tab.mouse.move(graph.x + graph.width / 2, graph.y + graph.height / 2)
  await tab.mouse.down()
  await tab.mouse.move(graph.x + graph.width * .8, graph.y + graph.height / 2, {steps:3})
  await tab.mouse.up()
  assert.ok(Number(await ply()) > 60)
  await tab.setViewportSize({ width: 390, height: 844 })
  await pause(200)
  await tab.screenshot({ path: 'test-output/mobile.png', fullPage: true })
  assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(workers, 2)
  offline = true
  await context.setOffline(true)
  const saved = await popup()
  await saved.getByText('Couldn’t load recent games', { exact: true }).waitFor()
  await saved.click('#tab-saved')
  const cachedTab = context.waitForEvent('page')
  const reopen = Date.now()
  await saved.click('#saved-content .game-row')
  const cached = await cachedTab
  await cached.getByText('Cached', {exact:true}).waitFor()
  console.log('Cached reopen', Date.now() - reopen, 'ms')
  assert.equal(await cached.locator('#tab-summary').getAttribute('aria-selected'), 'true')
  assert.equal(workers, 2) // No interactive worker while the cached summary is open.
  await cached.click('#tab-moves')
  assert.equal(await cached.locator('#tab-moves').getAttribute('aria-selected'), 'true')
  await cached.locator('.top-move').nth(2).waitFor()
  assert.equal(workers, 3)
  await verifyExploration(cached, sw)
  assert.equal(workers, 3)
  await verifyMigration(cached, sw)
  assert.equal(workers, 4)
  offline = false
  await context.setOffline(false)
  await site.evaluate(() => document.querySelector('div').hidden = true)
  await pause(350)
  await site.evaluate(() => {
    history.pushState({}, '', '/game/live/987654')
    document.querySelector('div').hidden = false
  })
  for (let i = 0; i < 30 && !await badge(); i++) await pause(100)
  assert.equal(await sw.evaluate(async () => (await chrome.storage.local.get('pending')).pending?.url),
    'https://www.chess.com/game/live/987654')
  assert.equal(await badge(), '✓')
  assert.equal(await popupCount(), 0)
  const paste = await popup()
  await paste.getByText(/not in your public archive/).waitFor()
  assert.equal(await paste.getByRole('button', {name:'Open review'}).count(), 0)
  assert.equal(await paste.getByRole('button', {name:'Analyze', exact:true}).count(), 0)
  await paste.getByText('Dismiss', {exact:true}).click()
  await paste.locator('#pending-section').waitFor({state:'hidden'})
  assert.equal(await badge(), '')
  await paste.click('#paste-toggle')
  await paste.fill('#pgn-input', '1. e4 e5 *')
  await paste.click('#pgn-submit')
  await paste.waitForSelector('#pgn-error')
  assert.equal(workers, 4)
  await paste.fill('#pgn-input', '1. f3 e5 2. g4 Qh4# 0-1')
  const pasted = context.waitForEvent('page')
  await paste.click('#pgn-submit')
  const short = await pasted
  await short.getByText('Complete', {exact:true}).waitFor()
  // Stepping through moves cancels auto-switch cleanly while keeping Review accessible
  await short.keyboard.press('End')
  await short.click('#tab-moves')
  assert.equal(await short.locator('.top-move').count(), 0)
  assert.match(await short.innerText('#top-moves'), /Checkmate/)
  assert.equal(await short.locator('#move-card-eval').innerText(), '0-1')
  // Short unrated game: Opening has grounded predicted ratings; Middlegame & Endgame gracefully show —
  await short.click('#tab-summary')
  assert.match(await short.innerText('[data-metric="rating-w"]'), /^\d+$/)
  assert.match(await short.innerText('[data-metric="rating-b"]'), /^\d+$/)
  assert.match(await short.innerText('[data-metric="phase-opening-b"]'), /^\d+$/)
  assert.equal(await short.innerText('[data-metric="phase-middlegame-w"]'), '—')
  assert.equal(await short.innerText('[data-metric="phase-endgame-w"]'), '—')
  // The Opera Game ends with a queen sacrifice, one legal reply and mate.
  const opera = '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 ' +
    '8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 ' +
    '14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0'
  const importMenu = await popup()
  await importMenu.click('#paste-toggle')
  await importMenu.fill('#pgn-input', opera)
  const nextTab = context.waitForEvent('page')
  await importMenu.click('#pgn-submit')
  const liveReview = await nextTab
  await liveReview.click('[data-square="d2"]')
  await liveReview.click('[data-square="d4"]')
  await liveReview.locator('.move-card--exploring .move-card-best').waitFor()
  await liveReview.getByText('Complete', {exact:true}).waitFor()
  assert.equal(await liveReview.locator('.var-chip--active').first().textContent(), '1. d4')
  await liveReview.click('.move-btn[data-ply="32"]')
  assert.match(await liveReview.innerText('#move-card-title'), /Nxb8.*Forced/)
  assert.equal(await liveReview.locator('.board-badge svg').count(), 1)
  console.log('Concurrent exploration during full-game analysis and Forced badge OK')

  // Verify Chess.com-style Show / Play tactical continuation on Opera Game 16. Qb8+ (ply 31)
  await liveReview.click('.move-btn[data-ply="31"]')
  await liveReview.locator('.top-move').click()
  assert.match(await liveReview.innerText('#move-card-title'), /Nxb8.*Forced/)
  assert.equal(await liveReview.locator('#btn-return-mainline').isVisible(), false)
  await liveReview.keyboard.press('ArrowLeft')
  assert.deepEqual(await liveReview.locator('.top-move strong').allTextContents(), ['16... Nxb8'])
  const showBtn = liveReview.locator('.show-btn').first()
  await showBtn.waitFor()
  await liveReview.screenshot({ path: 'test-output/show-btn-opera.png' })
  await showBtn.click()
  await liveReview.locator('.playback-status').waitFor()
  await liveReview.waitForFunction(() =>
    document.querySelector('.playback-status')?.textContent?.includes('Done'), null, { timeout: 6000 })
  assert.match(await liveReview.innerText('#move-card-detail'), /Checkmate/)
  assert.equal(await liveReview.locator('#graph-container').isVisible(), true)
  await liveReview.screenshot({ path: 'test-output/show-playback-opera.png' })
  // Clicking a breakdown move while inside a Show/variation branch cleanly exits the branch and jumps to that ply
  await liveReview.click('#tab-summary')
  await liveReview.click('.cls-row[data-classification="Brilliant"]')
  await liveReview.click('#cls-drawer-brilliant .cls-move-chip[data-ply="31"]')
  assert.equal(await liveReview.locator('#tab-summary').getAttribute('aria-selected'), 'true')
  assert.equal(await liveReview.locator('#graph-container').getAttribute('aria-valuenow'), '31')
  await liveReview.click('#tab-moves')
  assert.equal(await liveReview.locator('#btn-return-mainline').isVisible(), false)
  console.log('Tactical Show / Play continuation, auto-play to mate, and breakdown branch exit OK')

  // Verify 5-theme persistence, zero-FOUC reload, and live sync between popup and review tab
  const themePopup = await popup()
  await themePopup.waitForSelector('#theme-select')
  assert.equal(await themePopup.evaluate(() => document.documentElement.dataset.theme), 'studio-charcoal')
  assert.equal(await tab.evaluate(() => document.documentElement.dataset.theme), 'studio-charcoal')
  await tab.setViewportSize({ width: 1366, height: 768 })
  await tab.click('#btn-flip')
  await tab.click('.move-btn[data-ply="75"]')
  await themePopup.selectOption('#theme-select', 'archival-linen')
  await tab.waitForFunction(() => document.documentElement.dataset.theme === 'archival-linen')
  assert.equal(await tab.locator('#theme-select').inputValue(), 'archival-linen')
  await themePopup.screenshot({ path: 'test-output/menu-archival-linen.png' })
  await tab.screenshot({ path: 'test-output/desktop-archival-linen.png' })
  await tab.click('#tab-summary')
  await tab.screenshot({ path: 'test-output/review-summary-archival-linen.png' })
  await tab.selectOption('#theme-select', 'slate-nordic')
  await themePopup.waitForFunction(() => document.documentElement.dataset.theme === 'slate-nordic')
  await tab.screenshot({ path: 'test-output/review-summary-slate-nordic.png' })
  await tab.click('#tab-moves')
  await tab.screenshot({ path: 'test-output/desktop-slate-nordic.png' })
  await tab.selectOption('#theme-select', 'espresso-walnut')
  await themePopup.waitForFunction(() => document.documentElement.dataset.theme === 'espresso-walnut')
  await tab.screenshot({ path: 'test-output/desktop-espresso-walnut.png' })
  await tab.click('#tab-summary')
  await tab.screenshot({ path: 'test-output/review-summary-espresso-walnut.png' })
  await tab.selectOption('#theme-select', 'midnight-graphite')
  await themePopup.waitForFunction(() => document.documentElement.dataset.theme === 'midnight-graphite')
  await tab.screenshot({ path: 'test-output/review-summary-midnight-graphite.png' })
  await tab.click('#tab-moves')
  await tab.screenshot({ path: 'test-output/desktop-midnight-graphite.png' })
  // Check light theme variation mode legibility too
  await tab.selectOption('#theme-select', 'archival-linen')
  await tab.click('[data-square="h6"]')
  await tab.click('[data-square="h5"]')
  await tab.locator('.move-card--exploring .move-card-best').waitFor()
  await tab.screenshot({ path: 'test-output/variation-archival-linen.png' })
  // Verify persisted reload applies theme before paint
  await tab.reload()
  assert.equal(await tab.evaluate(() => document.documentElement.dataset.theme), 'archival-linen')
  console.log('5-theme switching, persistence, reload and live sync OK')

  const importUrl = 'https://www.chess.com/game/live/999888'
  const copied = '[Link "' + importUrl + '"]\n[White "Fischer"]\n[Black "NewOpponent"]\n\n1. e4 e5 1-0'
  await sw.evaluate(url => chrome.storage.local.set({ pending: {
    key: crypto.randomUUID(), at: Date.now(), url,
  } }), importUrl)
  const clipMenu = await popup()
  await clipMenu.getByText(/not in your public archive/).waitFor()
  const analyze = clipMenu.locator('#pending-actions').getByText('Analyze from clipboard')
  const beforeImport = workers
  for (const [text, error] of [['1. e4 *', /finished games/], [copied.replace('999888','123456'), /different game/]]) {
    await clipMenu.evaluate(pgn => { navigator.clipboard.readText = async () => pgn }, text)
    await analyze.click()
    await clipMenu.locator('#pending-error').filter({hasText:error}).waitFor()
  }
  assert.equal(workers, beforeImport)
  await clipMenu.evaluate(pgn => { navigator.clipboard.readText = async () => pgn }, copied)
  const directTab = context.waitForEvent('page')
  await analyze.click()
  const direct = await directTab
  await direct.getByText('Complete', {exact:true}).waitFor()
  assert.match(direct.url(), /review\.html#[a-f0-9]{64}$/)
  assert.equal(await sw.evaluate(async () => (await chrome.storage.local.get('pending')).pending), undefined)
  const imported = await popup()
  await imported.locator('#recent-content').getByText('vs NewOpponent').waitFor()
  published = [{ ...game, url: importUrl, end_time: Math.floor(Date.now()/1000),
    pgn: copied.replace('e4', 'e4 {comment}'), black: { ...game.black, username: 'NewOpponent' } }]
  await imported.click('#refresh-btn')
  await imported.waitForSelector('#refresh-btn:enabled')
  assert.equal(await imported.locator('#recent-content').getByText('vs NewOpponent').count(), 1)
  assert.equal(await imported.locator('#recent-content').getByText('Imported', {exact:true}).count(),
    (await sw.evaluate(async () => (await chrome.storage.local.get('imports')).imports.length)) - 1)
  // Synthetic finished game using the short link format, never the live website.
  const shortLink = 'https://www.chess.com/game/190728462400'
  const fullLink = shortLink.replace('/game/', '/game/live/')
  published = [{ ...game, url: fullLink, pgn: '[Link "' + fullLink + '"]\n\n1. d4 d5 2. c4 1-0' }]
  const links = await popup()
  await links.click('#paste-toggle')
  await links.waitForSelector('#refresh-btn:enabled')
  await links.screenshot({ path: 'test-output/link-import.png' })
  await links.fill('#pgn-input', shortLink + '1')
  await links.click('#pgn-submit')
  await links.locator('#pgn-error').filter({hasText: /not found/}).waitFor()
  await links.fill('#pgn-input', shortLink)
  const reviewFromLink = context.waitForEvent('page')
  await links.click('#pgn-submit')
  const linked = await reviewFromLink
  await linked.getByText('Complete', {exact:true}).waitFor()
  assert.equal(await linked.locator('.move-btn[data-ply="3"]').count(), 1)
  await sw.evaluate(() => chrome.storage.local.remove('username'))
  const offlineLink = await popup()
  await offlineLink.click('#paste-toggle')
  await offlineLink.evaluate(link => { navigator.clipboard.readText = async () => link }, shortLink)
  const cachedLink = context.waitForEvent('page')
  await offlineLink.click('#pgn-clipboard')
  const linkedAgain = await cachedLink
  await linkedAgain.getByText('Cached', {exact:true}).waitFor()
  assert.equal(linkedAgain.url(), linked.url())
  console.log('Short game link, missing archive entry, full review and cached clipboard link OK')
  const localOnly = await popup()
  await localOnly.locator('#recent-content').getByText('NewOpponent').waitFor()
  await localOnly.click('#paste-toggle')
  await localOnly.evaluate(() => { navigator.clipboard.readText = async () => { throw Error('denied') } })
  await localOnly.click('#pgn-clipboard')
  await localOnly.getByText(/Clipboard access unavailable/).waitFor()
  await localOnly.evaluate(pgn => { navigator.clipboard.readText = async () => pgn }, copied)
  const fromClipboard = context.waitForEvent('page')
  await localOnly.click('#pgn-clipboard')
  const reopened = await fromClipboard
  await reopened.getByText('Cached', {exact:true}).waitFor()
  assert.equal(reopened.url(), direct.url())
  console.log('Username-free Recent, clipboard denial fallback and cached popup import OK')

  assert.deepEqual(errors, [])
  console.log('Review, navigation, chart, caching and paste OK')
} finally {
  await context.close()
}
