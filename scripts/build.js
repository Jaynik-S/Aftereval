import { build } from 'esbuild'
import { cp, copyFile, mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function buildExtension() {
  await rm('dist', { recursive: true, force: true })
  await cp('static', 'dist', { recursive: true })
  await mkdir('dist/engine', { recursive: true })
  for (const ext of ['js', 'wasm']) {
    await copyFile('node_modules/stockfish/bin/stockfish-19-lite-single.' + ext, 'dist/engine/stockfish.' + ext)
  }
  await copyFile('node_modules/stockfish/Copying.txt', 'dist/GPL-3.0.txt')
  await copyFile('node_modules/chess.js/LICENSE', 'dist/chess-js-license.txt')
  await build({
    entryPoints: ['src/detect.js', 'src/background.js', 'src/theme-init.js', 'src/popup.js', 'src/review.js'],
    bundle: true,
    outdir: 'dist',
    target: 'chrome127',
    minify: true,
    loader: { '.txt': 'text' },
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await buildExtension()
}
