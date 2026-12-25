import { chromium } from 'playwright'
import { resolve, join } from 'node:path'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'

const dist = resolve('dist')
const manifest = JSON.parse(await readFile(join(dist, 'manifest.json'), 'utf8'))
assert.equal(manifest.commands?.['analyze-finished-game']?.suggested_key?.default, 'Alt+A')
assert.deepEqual(manifest.permissions, ['storage'])
assert.deepEqual(manifest.host_permissions, ['https://api.chess.com/*'])

// Copy dist to a temp dir and capture the real chrome.commands.onCommand listener
// without modifying production source or build output.
const harnessDir = await mkdtemp(join(tmpdir(), 'aftereval-shortcut-'))
await cp(dist, harnessDir, { recursive: true })
const swPath = join(harnessDir, 'background.js')
const shim = `
// The popup consumes errors immediately, so capture their creation in the test worker.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.shortcutError?.newValue) {
    globalThis.__shortcutError = changes.shortcutError.newValue;
  }
});
const __cmdListeners = [];
const __origAddCmd = chrome.commands.onCommand.addListener.bind(chrome.commands.onCommand);
chrome.commands.onCommand.addListener = (fn) => {
  __cmdListeners.push(fn);
  return __origAddCmd(fn);
};
globalThis.__triggerCommand = async (command, tab) => {
  for (const fn of __cmdListeners) fn(command, tab);
};
`
await writeFile(swPath, shim + await readFile(swPath, 'utf8'))

const gameId = '190728462400'
const gameUrl = `https://www.chess.com/live/game/${gameId}`
const canonicalUrl = `https://www.chess.com/game/live/${gameId}`
const validPgn = `[Event "Live Chess"]\n[Link "${canonicalUrl}"]\n[White "Fischer"]\n[Black "Spassky"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`
const wrongIdPgn = validPgn.replace(gameId, '123456')
const wrongTypePgn = validPgn.replace('/game/live/', '/game/daily/')
const shortLinkPgn = validPgn.replace('/game/live/', '/game/')
const unfinishedPgn = `[Event "Live Chess"]\n[Link "${canonicalUrl}"]\n[White "Fischer"]\n[Black "Spassky"]\n[Result "*"]\n\n1. e4 e5 *`
const noLinkPgn = validPgn.replace(`[Link "${canonicalUrl}"]\n`, '')

const mockHtml = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Mock Game</title></head>
<body>
  <div class="game-over-modal-shell-container" style="width:320px;padding:16px">
    <div class="game-over-modal-header-component" style="padding:8px">
      <span>White Won</span>
      <a href="/analysis/game/live/${gameId}">Game Review</a>
    </div>
    <button type="button" aria-label="Share" style="width:80px;height:32px">Share</button>
  </div>
  <script>
    window.__mockPgn = ''
    window.__mockDelayMs = 0
    window.__clicks = { share: 0, pgn: 0, close: 0 }
    const openDialog = () => {
      document.querySelector('[role="dialog"]')?.remove()
      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      dialog.style.cssText = 'display:block;width:360px;padding:12px;border:1px solid #888'
      const pgnBtn = document.createElement('button')
      pgnBtn.type = 'button'
      pgnBtn.textContent = 'PGN'
      pgnBtn.style.cssText = 'width:64px;height:28px'
      const closeBtn = document.createElement('button')
      closeBtn.type = 'button'
      closeBtn.setAttribute('aria-label', 'Close')
      closeBtn.textContent = 'Close'
      closeBtn.style.cssText = 'width:64px;height:28px'
      pgnBtn.addEventListener('click', () => {
        window.__clicks.pgn++
        const mount = () => {
          let ta = dialog.querySelector('textarea')
          if (!ta) {
            ta = document.createElement('textarea')
            ta.readOnly = true
            ta.style.cssText = 'display:block;width:300px;height:120px'
            dialog.appendChild(ta)
          }
          ta.value = window.__mockPgn
        }
        if (window.__mockDelayMs > 0) setTimeout(mount, window.__mockDelayMs)
        else mount()
      })
      closeBtn.addEventListener('click', () => {
        window.__clicks.close++
        dialog.remove()
      })
      dialog.append(pgnBtn, closeBtn)
      document.body.appendChild(dialog)
    }
    document.querySelector('button[aria-label="Share"]').addEventListener('click', () => {
      window.__clicks.share++
      openDialog()
    })
  </script>
</body>
</html>`

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  args: ['--disable-extensions-except=' + harnessDir, '--load-extension=' + harnessDir],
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
  const binding = await sw.evaluate(async () =>
    (await chrome.commands.getAll()).find(item => item.name === 'analyze-finished-game')?.shortcut)
  assert.equal(binding, 'Alt+A')
  await context.route('https://www.chess.com/**', route => route.fulfill({
    contentType: 'text/html',
    body: mockHtml,
  }))
  await context.route('https://api.chess.com/**', route => route.abort('blockedbyclient'))

  const site = context.pages()[0]
  await site.addInitScript(() => {
    window.__clipboardCalls = 0
    const deny = async () => {
      window.__clipboardCalls++
      throw Error('Clipboard must not be used by Alt+A shortcut')
    }
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: deny, writeText: deny, read: deny, write: deny },
    })
  })

  const badge = () => sw.evaluate(() => chrome.action.getBadgeText({}))
  const getPending = () => sw.evaluate(async () => (await chrome.storage.local.get('pending')).pending)
  const getError = () => sw.evaluate(() => globalThis.__shortcutError)
  const clearError = () => sw.evaluate(() => { delete globalThis.__shortcutError })
  const setPending = (url) => sw.evaluate(async (u) => {
    await chrome.storage.local.set({ pending: { key: crypto.randomUUID(), at: Date.now(), url: u } })
    await chrome.action.setBadgeText({ text: '✓' })
  }, url)
  const popupCount = () => sw.evaluate(async () =>
    (await chrome.runtime.getContexts({ contextTypes: ['POPUP'] })).length)
  const activeTab = () => sw.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    return tab
  })
  const trigger = (command = 'analyze-finished-game', tab = undefined) =>
    sw.evaluate(([cmd, t]) => globalThis.__triggerCommand(cmd, t), [command, tab])
  const waitForError = async (pattern) => {
    for (let i = 0; i < 60; i++) {
      const err = await getError()
      if (typeof err === 'string' && err) {
        if (pattern) assert.match(err, pattern)
        return err
      }
      await pause(100)
    }
    throw Error('Timed out waiting for shortcutError')
  }
  const waitForCleared = async () => {
    for (let i = 0; i < 40; i++) {
      if ((await getPending()) === undefined && (await badge()) === '') return
      await pause(50)
    }
    assert.equal(await getPending(), undefined)
    assert.equal(await badge(), '')
  }
  const waitForReviewPage = async (action) => {
    const newTab = context.waitForEvent('page')
    await action()
    const page = await newTab
    await page.waitForURL(/review\.html#[a-f0-9]{64}$/)
    return page
  }
  const waitForNoNewTab = async () => {
    await pause(300)
    assert.equal(context.pages().filter(p => p.url().includes('review.html')).length, 0)
  }
  const resetClicks = () => site.evaluate(() => { window.__clicks = { share: 0, pgn: 0, close: 0 } })
  const clicks = () => site.evaluate(() => window.__clicks)
  const clipboardCalls = () => site.evaluate(() => window.__clipboardCalls)

  await site.goto(gameUrl)
  await site.evaluate((pgn) => { window.__mockPgn = pgn }, validPgn)

  // 1. No command => no automation (no Share/PGN/Close clicks, no review tab, no clipboard).
  await pause(500)
  assert.deepEqual(await clicks(), { share: 0, pgn: 0, close: 0 })
  await waitForNoNewTab()
  assert.equal(await clipboardCalls(), 0)
  console.log('No command => no automation OK')

  // 2. No end marker => no clicks, error recorded for popup fallback.
  await site.evaluate(() => { document.querySelector('.game-over-modal-shell-container').hidden = true })
  await resetClicks()
  await clearError()
  await trigger('analyze-finished-game', await activeTab())
  const noMarkerErr = await waitForError()
  assert.ok(noMarkerErr.length > 0)
  for (let i = 0; i < 40 && !await popupCount(); i++) await pause(100)
  assert.ok(await popupCount() >= 1, 'Failure should open popup fallback')
  assert.deepEqual(await clicks(), { share: 0, pgn: 0, close: 0 })
  await waitForNoNewTab()
  assert.equal(await clipboardCalls(), 0)
  console.log('No end marker => no clicks OK')

  // Exercise the final result row used on a replay page after the overlay is gone.
  await site.evaluate(pgn => {
    document.body.insertAdjacentHTML('beforeend', '<div class="result-row"><span class="game-result">0-1</span></div>')
    document.body.append(document.querySelector('button[aria-label="Share"]'))
    window.__mockPgn = pgn
  }, validPgn)
  await clearError()
  await trigger()
  await waitForError(/result does not match/i)
  await waitForNoNewTab()
  await site.evaluate(() => document.querySelector('.result-row').remove())

  // 3. Reject wrong game ID, wrong game type, unfinished game, and missing Link; keep pending/badge intact.
  await site.evaluate(() => { document.querySelector('.game-over-modal-shell-container').hidden = false })
  await setPending(gameUrl)
  const expectedKey = (await getPending())?.key
  for (const [label, pgn, pattern] of [
    ['wrong game id', wrongIdPgn, /different game/i],
    ['wrong game type', wrongTypePgn, /different game/i],
    ['unfinished game', unfinishedPgn, /finished games/i],
    ['missing link', noLinkPgn, /missing.*link/i],
  ]) {
    await site.evaluate((value) => { window.__mockPgn = value }, pgn)
    await resetClicks()
    await clearError()
    await trigger('analyze-finished-game', await activeTab())
    await waitForError(pattern)
    assert.equal((await getPending())?.key, expectedKey, `${label} must keep pending`)
    assert.equal(await badge(), '✓', `${label} must keep badge`)
    await waitForNoNewTab()
    assert.equal(await clipboardCalls(), 0)
    console.log(`Rejected ${label} OK`)
  }

  // 4. Success with different pending game => opens review tab, keeps unrelated pending/badge.
  const otherUrl = 'https://www.chess.com/game/live/999999'
  await setPending(otherUrl)
  await site.evaluate((value) => { window.__mockPgn = value }, validPgn)
  await resetClicks()
  await clearError()
  const otherTab = await activeTab()
  const otherReview = await waitForReviewPage(() => trigger('analyze-finished-game', otherTab))
  await otherReview.waitForFunction(() =>
    ['Complete', 'Cached'].includes(document.querySelector('#status-text')?.textContent),
  null, { timeout: 20000 })
  assert.match(otherReview.url(), /review\.html#[a-f0-9]{64}$/)
  assert.equal((await getPending())?.url, otherUrl)
  assert.equal(await badge(), '✓')
  assert.equal(await getError(), undefined)
  assert.deepEqual(await clicks(), { share: 1, pgn: 1, close: 1 })
  assert.equal(await clipboardCalls(), 0)
  await otherReview.close()
  console.log('Success keeps unrelated pending OK')

  // 5. Success with matching pending + fallback active tab lookup + repeated shortcut guard + short Link.
  await setPending(gameUrl)
  await site.evaluate((value) => { window.__mockPgn = value; window.__mockDelayMs = 250 }, shortLinkPgn)
  await resetClicks()
  await clearError()
  const created = []
  const onPage = p => created.push(p)
  context.on('page', onPage)
  const review = await waitForReviewPage(() => Promise.all([
    trigger('analyze-finished-game'),
    trigger('analyze-finished-game'),
  ]))
  await review.waitForFunction(() =>
    ['Complete', 'Cached'].includes(document.querySelector('#status-text')?.textContent),
  null, { timeout: 20000 })
  await pause(300)
  context.off('page', onPage)
  assert.equal(created.filter(p => p.url().includes('review.html')).length, 1, 'Repeated shortcut must open only one review tab')
  await waitForCleared()
  assert.equal(await getError(), undefined)
  assert.deepEqual(await clicks(), { share: 1, pgn: 1, close: 1 })
  assert.equal(await clipboardCalls(), 0)
  await review.close()
  console.log('Success review, short Link match, pending clear, repeated guard and no clipboard OK')

  // Chess.com can leave both the address bar and PGN Link in /game/<id> form.
  const shortUrl = 'https://www.chess.com/game/190731870710'
  await site.evaluate(({ url, pgn }) => {
    history.replaceState({}, '', url)
    document.querySelector('.game-over-modal-shell-container a').href = '/analysis/game/live/190731870710'
    window.__mockPgn = pgn
  }, { url: shortUrl, pgn: shortLinkPgn.replace(gameId, '190731870710?move=0') })
  await pause(400)
  await setPending(shortUrl)
  await sw.evaluate(() => chrome.storage.local.set({ username: 'spassky' }))
  const shortReview = await waitForReviewPage(() => trigger())
  await shortReview.getByText('Complete', { exact: true }).waitFor()
  async function verifyPerspective(name, black) {
    await shortReview.locator('#player-bottom').getByText(name, { exact: true }).waitFor()
    const a1 = await shortReview.locator('[data-square="a1"]').boundingBox()
    const h8 = await shortReview.locator('[data-square="h8"]').boundingBox()
    assert.equal(a1.y < h8.y, black)
    assert.equal(a1.x > h8.x, black)
    assert.equal(await shortReview.locator('#eval-bar.eval-bar--flipped').count(), Number(black))
  }
  await verifyPerspective('Spassky', true)
  await shortReview.click('#btn-flip')
  await verifyPerspective('Fischer', false)
  await shortReview.reload()
  await shortReview.getByText('Cached', { exact: true }).waitFor()
  await verifyPerspective('Spassky', true)
  await sw.evaluate(() => chrome.storage.local.set({ username: 'fischer' }))
  await verifyPerspective('Fischer', false)
  await sw.evaluate(() => chrome.storage.local.remove('username'))
  console.log('Username orientation, manual flip, cached reopen and live username change OK')
  await waitForCleared()
  assert.equal(await sw.evaluate(async () => (await chrome.storage.local.get('imports')).imports[0].url), shortUrl)
  await shortReview.close()
  console.log('Short page URL + short PGN Link opens full review and clears reminder OK')

  const popup = await context.newPage()
  await popup.setViewportSize({ width: 400, height: 600 })
  await popup.goto(sw.url().replace('background.js', 'popup.html'))
  await popup.waitForFunction(() => document.querySelector('#shortcut-key').textContent === 'Alt+A')
  await popup.screenshot({ path: 'test-output/shortcut-settings.png' })
  await sw.evaluate(() => chrome.storage.session.set({ shortcutError: 'Use a finished game.' }))
  await popup.getByText('Use a finished game.', { exact: true }).waitFor()
  assert.ok(await popup.isVisible('#pgn-input'))

  assert.deepEqual(errors, [])
  assert.ok(workers >= 1)
  console.log('Shortcut smoke test OK')
} finally {
  await context.close()
  await rm(harnessDir, { recursive: true, force: true })
}
