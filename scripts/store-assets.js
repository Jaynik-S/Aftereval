import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdir, readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

const dist = resolve('dist')
const outDir = resolve('docs/store')
await mkdir(outDir, { recursive: true })

const samplePgn = await readFile('test/sample.pgn', 'utf8')
const operaPgn = [
  '[Event "Paris Opera Game"]',
  '[Site "Paris"]',
  '[Date "1858.11.02"]',
  '[White "Morphy"]',
  '[Black "Duke of Brunswick"]',
  '[Result "1-0"]',
  '',
  '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7',
  '8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7',
  '14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0',
].join('\n')

// Exact Advantage Pawn (Emerald Canopy) brand mark from static/popup.html
function brandMarkSvg(size, clipId) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <defs>
      <clipPath id="${clipId}">
        <path d="M25.5 6 A10.2 10.2 0 1 1 25.49 6 Z M15.5 26.5 H35.5 V31.5 H32 C33 39 36.5 45.5 41 50 V57.5 H10 V50 C14.5 45.5 18 39 19 31.5 H15.5 Z"></path>
      </clipPath>
    </defs>
    <g clip-path="url(#${clipId})">
      <rect x="6" y="4" width="38" height="27.5" fill="#3e7d4a"></rect>
      <rect x="6" y="31.5" width="38" height="28" fill="#f6f4ec"></rect>
      <line x1="6" y1="31.5" x2="44" y2="31.5" stroke="#18271b" stroke-width="2.2"></line>
    </g>
    <circle cx="25.5" cy="16.2" r="10.2" fill="none" stroke="#18271b" stroke-width="2.4"></circle>
    <path d="M15.5 26.5 H35.5 V31.5 H32 C33 39 36.5 45.5 41 50 V57.5 H10 V50 C14.5 45.5 18 39 19 31.5 H15.5 Z" fill="none" stroke="#18271b" stroke-width="2.4" stroke-linejoin="round"></path>
    <path d="M43 31.5 L58.5 22 V41 Z" fill="#7be067" stroke="#18271b" stroke-width="1.8" stroke-linejoin="round"></path>
  </svg>`
}

function buildSmallPromoHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 440px;
      height: 280px;
      overflow: hidden;
      background: #111211;
      color: #eef0ec;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .canvas {
      position: relative;
      width: 440px;
      height: 280px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 28px 30px 26px;
      background:
        radial-gradient(280px 180px at 82% 18%, rgba(109, 179, 87, 0.22), transparent 72%),
        radial-gradient(240px 160px at 15% 88%, rgba(92, 139, 176, 0.14), transparent 72%),
        linear-gradient(155deg, #161916 0%, #111211 55%, #141714 100%);
      border: 1px solid #262a26;
    }
    .grid-bg {
      position: absolute;
      inset: 0;
      opacity: 0.055;
      background-image:
        linear-gradient(#eef0ec 1px, transparent 1px),
        linear-gradient(90deg, #eef0ec 1px, transparent 1px);
      background-size: 32px 32px;
      mask-image: radial-gradient(circle at 75% 30%, #000 0%, transparent 72%);
      -webkit-mask-image: radial-gradient(circle at 75% 30%, #000 0%, transparent 72%);
      pointer-events: none;
    }
    .top-row {
      position: relative;
      z-index: 1;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(109, 179, 87, 0.14);
      border: 1px solid rgba(109, 179, 87, 0.38);
      color: #8fd07a;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.02em;
    }
    .pill-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #7be067;
    }
    .center {
      position: relative;
      z-index: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 10px;
      margin-top: 2px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 12px;
    }
    .mark-wrap {
      width: 56px;
      height: 56px;
      border-radius: 14px;
      background: #1c1f1c;
      border: 1px solid #343a34;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45);
    }
    .wordmark {
      font-size: 40px;
      font-weight: 700;
      letter-spacing: -0.03em;
      line-height: 1;
      color: #eef0ec;
    }
    .wordmark .light {
      font-weight: 400;
      opacity: 0.78;
    }
    .subtitle {
      font-size: 15px;
      font-weight: 500;
      color: #c2c8bf;
      letter-spacing: -0.005em;
    }
    .eval-strip {
      position: relative;
      z-index: 1;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .eval-meta {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      font-weight: 600;
      color: #9aa198;
      letter-spacing: 0.02em;
    }
    .eval-meta strong {
      color: #eef0ec;
      font-weight: 700;
    }
    .eval-bar {
      height: 10px;
      border-radius: 999px;
      overflow: hidden;
      background: #282b28;
      border: 1px solid #363c36;
      display: flex;
    }
    .eval-white {
      width: 72%;
      background: linear-gradient(90deg, #ecebe4 0%, #dfe6db 100%);
    }
    .eval-accent {
      width: 4px;
      background: #6db357;
    }
  </style>
</head>
<body>
  <div class="canvas">
    <div class="grid-bg"></div>
    <div class="top-row">
      <span class="pill"><span class="pill-dot"></span>100% Local &amp; Private</span>
      <span style="font-size: 11px; font-weight: 600; color: #9aa198;">WASM Engine</span>
    </div>
    <div class="center">
      <div class="brand">
        <div class="mark-wrap">${brandMarkSvg(40, 'promo-small-pawn')}</div>
        <div class="wordmark">After<span class="light">eval</span></div>
      </div>
      <div class="subtitle">Local Stockfish 19 Chess Review</div>
    </div>
    <div class="eval-strip">
      <div class="eval-meta">
        <span><strong>+3.4</strong>&nbsp; Best Move &amp; Variations</span>
        <span>Accuracy <strong>94.2</strong></span>
      </div>
      <div class="eval-bar">
        <div class="eval-white"></div>
        <div class="eval-accent"></div>
      </div>
    </div>
  </div>
</body>
</html>`
}

function buildMarqueePromoHtml(reviewMovesDataUrl) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1400px;
      height: 560px;
      overflow: hidden;
      background: #111211;
      color: #eef0ec;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .canvas {
      position: relative;
      width: 1400px;
      height: 560px;
      padding: 48px 56px;
      display: grid;
      grid-template-columns: 540px 1fr;
      gap: 44px;
      align-items: center;
      background:
        radial-gradient(560px 420px at 78% 50%, rgba(109, 179, 87, 0.18), transparent 70%),
        radial-gradient(420px 320px at 10% 15%, rgba(109, 179, 87, 0.11), transparent 70%),
        radial-gradient(360px 280px at 22% 95%, rgba(92, 139, 176, 0.1), transparent 70%),
        linear-gradient(135deg, #141714 0%, #111211 52%, #151815 100%);
    }
    .grid-bg {
      position: absolute;
      inset: 0;
      opacity: 0.045;
      background-image:
        linear-gradient(#eef0ec 1px, transparent 1px),
        linear-gradient(90deg, #eef0ec 1px, transparent 1px);
      background-size: 40px 40px;
      mask-image: linear-gradient(90deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.2) 60%, transparent 100%);
      -webkit-mask-image: linear-gradient(90deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.2) 60%, transparent 100%);
      pointer-events: none;
    }
    .left {
      position: relative;
      z-index: 2;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 14px;
    }
    .mark-wrap {
      width: 52px;
      height: 52px;
      border-radius: 13px;
      background: #1c1f1c;
      border: 1px solid #343a34;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.45);
    }
    .wordmark {
      font-size: 30px;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: #eef0ec;
    }
    .wordmark .light {
      font-weight: 400;
      opacity: 0.78;
    }
    h1 {
      font-size: 48px;
      font-weight: 750;
      line-height: 1.08;
      letter-spacing: -0.03em;
      color: #eef0ec;
    }
    .subhead {
      font-size: 16.5px;
      line-height: 1.45;
      color: #a9b1a7;
      max-width: 520px;
    }
    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 6px;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 8px 14px;
      border-radius: 999px;
      background: #181a18;
      border: 1px solid #2f352f;
      color: #d8ddd6;
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.005em;
    }
    .pill-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #6db357;
    }
    .right {
      position: relative;
      z-index: 2;
      display: flex;
      justify-content: flex-end;
      align-items: center;
    }
    .window-frame {
      width: 100%;
      max-width: 704px;
      border-radius: 14px;
      overflow: hidden;
      background: #181a18;
      border: 1px solid #363c36;
      box-shadow:
        0 28px 64px rgba(0, 0, 0, 0.62),
        0 0 0 1px rgba(255, 255, 255, 0.03) inset;
    }
    .window-chrome {
      height: 26px;
      padding: 0 12px;
      background: #1d201d;
      border-bottom: 1px solid #2a2f2a;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #363c36;
    }
    .dot-r { background: #5a3836; }
    .dot-y { background: #5c5032; }
    .dot-g { background: #3b5735; }
    .window-title {
      margin-left: 8px;
      font-size: 11px;
      font-weight: 600;
      color: #828a80;
      letter-spacing: 0.01em;
    }
    .window-img {
      display: block;
      width: 100%;
      height: auto;
    }
  </style>
</head>
<body>
  <div class="canvas">
    <div class="grid-bg"></div>
    <div class="left">
      <div class="brand">
        <div class="mark-wrap">${brandMarkSvg(36, 'promo-marquee-pawn')}</div>
        <div class="wordmark">After<span class="light">eval</span></div>
      </div>
      <h1>Post-Game Chess Review, Right in Chrome</h1>
      <p class="subhead">Instant Stockfish 19 analysis, 100% local in your browser.</p>
      <div class="pills">
        <span class="pill"><span class="pill-dot"></span>Stockfish 19 WASM</span>
        <span class="pill"><span class="pill-dot"></span>Accuracy &amp; Phase Ratings</span>
        <span class="pill"><span class="pill-dot"></span>100% Local &amp; Private</span>
      </div>
    </div>
    <div class="right">
      <div class="window-frame">
        <div class="window-chrome">
          <span class="dot dot-r"></span>
          <span class="dot dot-y"></span>
          <span class="dot dot-g"></span>
          <span class="window-title">Aftereval — Review</span>
        </div>
        <img class="window-img" src="${reviewMovesDataUrl}" alt="Aftereval move review interface">
      </div>
    </div>
  </div>
</body>
</html>`
}

async function assertNoHorizontalOverflow(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  assert.ok(
    scrollWidth <= innerWidth,
    `${label}: horizontal overflow detected (scrollWidth=${scrollWidth}, innerWidth=${innerWidth})`,
  )
}

async function openPgnReview(context, root, pgnText) {
  const popup = await context.newPage()
  await popup.setViewportSize({ width: 400, height: 600 })
  await popup.goto(root + 'popup.html')
  await popup.click('#paste-toggle')
  await popup.fill('#pgn-input', pgnText)
  const newTabPromise = context.waitForEvent('page')
  await popup.click('#pgn-submit')
  const tab = await newTabPromise
  await tab.setViewportSize({ width: 1280, height: 800 })
  await tab.waitForFunction(
    () => ['Complete', 'Cached'].includes(document.querySelector('#status-text')?.textContent),
    null,
    { timeout: 30000 },
  )
  await popup.close()
  return tab
}

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist],
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
})
context.setDefaultTimeout(15000)

const errors = []
context.on('page', page => {
  page.on('pageerror', e => errors.push(e.message))
})

try {
  const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const root = sw.url().replace('background.js', '')

  // 1. Analyze Fischer vs Spassky Game 6 (test/sample.pgn)
  const mainTab = await openPgnReview(context, root, samplePgn)
  assert.equal(await mainTab.evaluate(() => document.documentElement.dataset.theme), 'studio-charcoal')

  // Screenshot 02: Review Summary tab (Studio Charcoal)
  await mainTab.click('#tab-summary')
  await mainTab.waitForTimeout(200)
  await assertNoHorizontalOverflow(mainTab, '02-review-summary.png')
  await mainTab.screenshot({ path: resolve(outDir, '02-review-summary.png') })
  console.log('Captured 02-review-summary.png')

  // Screenshot 03: Breakdown Expanded — Best category + first chip selected
  const bestRow = mainTab.locator('.cls-row[data-classification="Best"]')
  await bestRow.click()
  assert.equal(await bestRow.getAttribute('aria-expanded'), 'true')
  const firstBestChip = mainTab.locator('#cls-drawer-best .cls-move-chip').first()
  await firstBestChip.click()
  assert.equal(await firstBestChip.getAttribute('aria-pressed'), 'true')
  await mainTab.waitForTimeout(200)
  await assertNoHorizontalOverflow(mainTab, '03-breakdown-expanded.png')
  await mainTab.screenshot({ path: resolve(outDir, '03-breakdown-expanded.png') })
  console.log('Captured 03-breakdown-expanded.png')

  // Screenshot 01: Review Moves tab at ply 75 (Studio Charcoal)
  await mainTab.click('#tab-moves')
  await mainTab.click('.move-btn[data-ply="75"]')
  await mainTab.waitForSelector('.best-arrow-path')
  await mainTab.locator('.top-move').nth(2).waitFor()
  await mainTab.waitForTimeout(200)
  await assertNoHorizontalOverflow(mainTab, '01-review-moves.png')
  await mainTab.screenshot({ path: resolve(outDir, '01-review-moves.png') })
  console.log('Captured 01-review-moves.png')

  // Screenshot 05: Archival Linen light theme + interactive variation branch (h6 -> h5)
  await mainTab.selectOption('#theme-select', 'archival-linen')
  await mainTab.waitForFunction(() => document.documentElement.dataset.theme === 'archival-linen')
  await mainTab.click('[data-square="h6"]')
  await mainTab.click('[data-square="h5"]')
  await mainTab.locator('.move-card--exploring .move-card-best').waitFor({ timeout: 15000 })
  await mainTab.locator('.top-move').nth(2).waitFor()
  await assertNoHorizontalOverflow(mainTab, '05-themes-variations.png')
  await mainTab.screenshot({ path: resolve(outDir, '05-themes-variations.png') })
  console.log('Captured 05-themes-variations.png')

  // Switch back to Studio Charcoal before capturing Opera Game
  await mainTab.selectOption('#theme-select', 'studio-charcoal')
  await mainTab.waitForFunction(() => document.documentElement.dataset.theme === 'studio-charcoal')
  await mainTab.close()

  // Screenshot 04: Opera Game 16. Qb8+ (ply 31) Show continuation playback to Rd8#
  const operaTab = await openPgnReview(context, root, operaPgn)
  await operaTab.click('#tab-moves')
  await operaTab.click('.move-btn[data-ply="31"]')
  const showBtn = operaTab.locator('.show-btn').first()
  await showBtn.waitFor()
  await showBtn.click()
  await operaTab.locator('.playback-status').waitFor()
  await operaTab.waitForFunction(
    () => document.querySelector('.playback-status')?.textContent?.includes('Done'),
    null,
    { timeout: 10000 },
  )
  await operaTab.waitForTimeout(200)
  await assertNoHorizontalOverflow(operaTab, '04-show-continuation.png')
  await operaTab.screenshot({ path: resolve(outDir, '04-show-continuation.png') })
  console.log('Captured 04-show-continuation.png')
  await operaTab.close()

  // Promo tile 1: Small 440x280
  const promoSmall = await context.newPage()
  await promoSmall.setViewportSize({ width: 440, height: 280 })
  await promoSmall.setContent(buildSmallPromoHtml(), { waitUntil: 'load' })
  await promoSmall.waitForTimeout(100)
  await promoSmall.screenshot({ path: resolve(outDir, 'promo-small-440x280.png') })
  await promoSmall.close()
  console.log('Captured promo-small-440x280.png')

  // Promo tile 2: Marquee 1400x560 embedding 01-review-moves.png
  const reviewMovesBase64 = (await readFile(resolve(outDir, '01-review-moves.png'))).toString('base64')
  const reviewMovesDataUrl = `data:image/png;base64,${reviewMovesBase64}`
  const promoMarquee = await context.newPage()
  await promoMarquee.setViewportSize({ width: 1400, height: 560 })
  await promoMarquee.setContent(buildMarqueePromoHtml(reviewMovesDataUrl), { waitUntil: 'load' })
  await promoMarquee.waitForTimeout(150)
  await promoMarquee.screenshot({ path: resolve(outDir, 'promo-marquee-1400x560.png') })
  await promoMarquee.close()
  console.log('Captured promo-marquee-1400x560.png')

  assert.deepEqual(errors, [], `Page errors occurred: ${errors.join('; ')}`)
} finally {
  await context.close()
}

// Convert all 7 PNGs to 24-bit RGB (no alpha channel) and verify exact dimensions + PixelFormat
const expected = [
  { name: '01-review-moves.png', w: 1280, h: 800 },
  { name: '02-review-summary.png', w: 1280, h: 800 },
  { name: '03-breakdown-expanded.png', w: 1280, h: 800 },
  { name: '04-show-continuation.png', w: 1280, h: 800 },
  { name: '05-themes-variations.png', w: 1280, h: 800 },
  { name: 'promo-small-440x280.png', w: 440, h: 280 },
  { name: 'promo-marquee-1400x560.png', w: 1400, h: 560 },
]

const psScript = `
Add-Type -AssemblyName System.Drawing
$files = @(
${expected.map(f => `  @{ Path = '${resolve(outDir, f.name).replaceAll("'", "''")}'; W = ${f.w}; H = ${f.h}; Name = '${f.name}' }`).join('\n')}
)
foreach ($f in $files) {
  $bytes = [System.IO.File]::ReadAllBytes($f.Path)
  $ms = New-Object System.IO.MemoryStream(,$bytes)
  $src = [System.Drawing.Image]::FromStream($ms)
  $bmp = New-Object System.Drawing.Bitmap($src.Width, $src.Height, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::FromArgb(17, 18, 17))
  $g.DrawImage($src, 0, 0, $src.Width, $src.Height)
  $g.Dispose()
  $src.Dispose()
  $ms.Dispose()
  $bmp.Save($f.Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()

  $check = [System.Drawing.Image]::FromFile($f.Path)
  $w = $check.Width
  $h = $check.Height
  $fmt = $check.PixelFormat.ToString()
  $check.Dispose()
  if ($w -ne $f.W -or $h -ne $f.H -or $fmt -ne 'Format24bppRgb') {
    throw "Verification failed for $($f.Name): got $($w)x$($h) $fmt, expected $($f.W)x$($f.H) Format24bppRgb"
  }
  Write-Output "$($f.Name) : $($w)x$($h) ($fmt)"
}
`

const verifyOutput = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
  encoding: 'utf8',
})
console.log('\nChrome Web Store PNG normalization & verification:')
console.log(verifyOutput.trim())
