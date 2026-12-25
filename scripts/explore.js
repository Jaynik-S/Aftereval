import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { setTimeout as pause } from 'node:timers/promises'
import { CLASSIFICATION_VERSION } from '../src/classify.js'

export async function verifyExploration(tab, sw) {
  const square = sq => tab.locator('.square[data-square="' + sq + '"]')
  const piece = sq => square(sq).locator('img.piece').getAttribute('src')
  const arrow = () => tab.locator('.best-arrow-path').getAttribute('d')
  const graph = () => tab.locator('.graph-svg path[fill="none"]').first().getAttribute('d')
  const storage = () => sw.evaluate(() => chrome.storage.local.get(null))
  const snapshot = await storage()
  const line = await graph()
  const summarySnapshot = () => tab.evaluate(() => ({
    accW: document.querySelector('#strip-acc-w')?.textContent,
    accB: document.querySelector('#strip-acc-b')?.textContent,
    eloW: document.querySelector('#strip-elo-w')?.textContent,
    eloB: document.querySelector('#strip-elo-b')?.textContent,
    counts: [...document.querySelectorAll('.cls-count')].map(el => el.textContent),
  }))
  const beforeSummary = await summarySnapshot()
  const clickMove = async (from, to) => {
    await square(from).click()
    await square(to).click()
  }
  const board = new Chess()
  async function checkSuggestion(flipped = false) {
    await tab.locator('.move-card--exploring .move-card-best').waitFor()
    const san = await tab.innerText('.move-card-best')
    const move = board.moves({ verbose: true }).find(m => m.san === san)
    const candidates = await tab.locator('.top-move strong').allTextContents()
    const suggestions = candidates.map(label => label.split(' ')[1])
    assert.equal(new Set(suggestions).size, 3)
    assert.equal(suggestions[0], san)
    assert.ok(suggestions.every(s => board.moves().includes(s)))
    assert.ok(move, 'Expected a legal suggestion for ' + board.fen() + ', got ' + san)
    assert.notEqual(await tab.innerText('#move-card-eval'), '—')
    // Resolve shaft and tip of the actual SVG arrow back to squares.
    const points = [...(await arrow()).matchAll(/[ML]([\d.]+),([\d.]+)/g)]
    const at = i => {
      const col = Math.floor(+points[i][1] / 100)
      const row = Math.floor(+points[i][2] / 100)
      return 'abcdefgh'[flipped ? 7 - col : col] + (flipped ? row + 1 : 8 - row)
    }
    assert.equal(at(0) + at(3), move.from + move.to)
  }

  await clickMove('e2', 'e5')
  assert.equal(await piece('e2'), 'pieces/wP.svg')
  await clickMove('e2', 'e4')
  board.move('e4')
  await tab.keyboard.press('ArrowLeft')
  assert.equal(await piece('e2'), 'pieces/wP.svg')
  await tab.keyboard.press('ArrowRight')
  assert.equal(await piece('e4'), 'pieces/wP.svg')
  await checkSuggestion()
  await tab.click('#btn-flip')
  await square('e7').dragTo(square('e5'))
  board.move('e5')
  assert.equal(await piece('e5'), 'pieces/bP.svg')
  await checkSuggestion(true)
  await clickMove('g1', 'f3')
  await tab.keyboard.press('ArrowLeft')
  await clickMove('b1', 'c3')
  await tab.locator('#variation-siblings').waitFor()
  await tab.click('#btn-var-prev-sib')
  assert.equal(await piece('f3'), 'pieces/wN.svg')
  await tab.keyboard.press(']')
  assert.equal(await piece('c3'), 'pieces/wN.svg')
  await tab.click('#btn-prev')
  await tab.click('#btn-next')
  board.move('Nc3')
  await checkSuggestion(true)
  assert.equal(await graph(), line)
  await tab.screenshot({path:'test-output/variation.png'})
  await tab.click('#btn-return-mainline')
  assert.equal(await piece('e2'), 'pieces/wP.svg')
  await tab.click('#btn-flip')
  await tab.locator('.var-chip[data-node-id]').first().click()
  await tab.keyboard.press('End')
  await checkSuggestion()

  // Switch lines while the previous search is still running.
  await clickMove('b8', 'c6')
  await tab.keyboard.press('ArrowLeft')
  await clickMove('g8', 'f6')
  board.move('Nf6')
  await checkSuggestion()
  await pause(300)
  await checkSuggestion()
  await tab.click('.move-btn[data-ply="1"]')
  await clickMove('e7', 'e5')
  assert.equal(await tab.locator('.move-btn--anchor').getAttribute('data-ply'), '1')
  await tab.keyboard.press('Escape')
  const mainArrow = await arrow()
  await pause(300)
  assert.equal(await arrow(), mainArrow)
  assert.equal(await tab.locator('.move-btn--active').getAttribute('data-ply'), '1')
  await tab.keyboard.press('Home')

  for (const move of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) await clickMove(move.slice(0,2), move.slice(2))
  assert.match(await tab.innerText('#move-card-detail'), /Checkmate/)
  assert.equal(await arrow(), '')
  await tab.click('#btn-return-mainline')
  for (const move of ['a2a4','b7b5','a4b5','a7a6','b5a6','b8c6','a6a7','c6b8','a7b8']) {
    await clickMove(move.slice(0,2), move.slice(2))
  }
  await tab.click('[data-promotion="n"]')
  assert.equal(await piece('b8'), 'pieces/wN.svg')
  await tab.setViewportSize({width:390,height:844})
  await tab.screenshot({path:'test-output/variation-mobile.png',fullPage:true})
  assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await tab.setViewportSize({width:1366,height:768})
  await tab.locator('#graph-container').click()
  assert.equal(await tab.locator('#btn-return-mainline').isVisible(), false)
  assert.deepEqual(await summarySnapshot(), beforeSummary)
  assert.deepEqual(await storage(), snapshot)
  console.log('Click, flipped drag, nested lines, legal arrows, rapid switching, mate, promotion and mainline isolation OK')
}

export async function verifyMigration(tab, sw) {
  const id = new URL(tab.url()).hash.slice(1)
  const keys = ['review:' + id, 'info:' + id]
  const read = () => sw.evaluate(keys => chrome.storage.local.get(keys), keys)
  const original = await read()
  const { scores, pgn, url } = original[keys[0]]
  const legacy = { pgn, url, labels: scores.slice(1).map(() => 'Blunder'),
    scores: scores.map(({cp, mate, best, second}) => ({cp, mate, best, second})) }
  await sw.evaluate(data => chrome.storage.local.set(data), {[keys[0]]: legacy})
  await tab.reload()
  await tab.getByText('Cached', {exact:true}).waitFor()
  await tab.waitForFunction(async key => (await chrome.storage.local.get(key))[key].classificationVersion, keys[0])
  const result = await read()
  const record = result[keys[0]]
  assert.deepEqual(result[keys[1]], original[keys[1]])
  assert.equal(record.classificationVersion, CLASSIFICATION_VERSION)
  assert.equal(record.pgn, pgn)
  assert.equal(record.labels[0], 'Book')
  assert.deepEqual(record.scores.map(s => s.cp), scores.map(s => s.cp))
  assert.equal(await tab.locator('#variation-panel').isVisible(), false)
  assert.match(await tab.innerText('#strip-acc-w'), /^\d+(\.\d)?$/)
  assert.match(await tab.innerText('#strip-elo-w'), /^\d+$/)
  await tab.click('#tab-moves')
  await tab.locator('.top-move').nth(2).waitFor()
  const alternative = tab.locator('.top-move').filter({ hasNot: tab.locator('strong', { hasText: '1. c4' }) }).first()
  const label = await alternative.locator('strong').innerText()
  await alternative.click()
  assert.equal(await tab.locator('.var-chip--active').first().innerText(), label)
  await tab.locator('.top-move').nth(2).waitFor()
  assert.ok((await tab.locator('.top-move strong').allTextContents()).every(s => s.startsWith('1... ')))
  await tab.locator('.top-move').first().click()
  await tab.locator('.top-move').nth(2).waitFor()
  assert.ok((await tab.locator('.top-move strong').allTextContents()).every(s => s.startsWith('2. ')))
  assert.deepEqual(await read(), result)
  // A saved three-line position should render immediately without another worker.
  record.scores[0].lines = ['e2e4', 'd2d4', 'c2c4'].map((best, i) => ({ best, cp: 32 - i }))
  record.scores[1].lines = ['e7e5', 'g8f6', 'e7e6'].map((best, i) => ({ best, cp: 15 + i }))
  await sw.evaluate(data => chrome.storage.local.set(data), { [keys[0]]: record })
  await tab.reload()
  await tab.getByText('Cached', { exact: true }).waitFor()
  await tab.click('#tab-moves')
  assert.deepEqual(await tab.locator('.top-move strong').allTextContents(), ['1. e4', '1. d4', '1. c4'])
  await tab.locator('.top-move').last().click()
  assert.equal(await tab.locator('.move-btn--active').getAttribute('data-ply'), '1')
  assert.deepEqual(await tab.locator('.top-move strong').allTextContents(), ['1... e5', '1... Nf6', '1... e6'])
  await tab.click('#tab-summary')
  console.log('Legacy migration preserved scores, metadata and PGN, refreshed labels and discarded temporary lines')
}
