import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { buildExtension } from './build.js'

const REQUIRED_FILES = [
  'manifest.json',
  'icon16.png',
  'icon32.png',
  'icon48.png',
  'icon128.png',
  'background.js',
  'detect.js',
  'theme-init.js',
  'popup.html',
  'popup.css',
  'popup.js',
  'review.html',
  'review.css',
  'review.js',
  'themes.css',
  'engine/stockfish.js',
  'engine/stockfish.wasm',
  'GPL-3.0.txt',
  'chess-js-license.txt',
  'NOTICE.txt',
]

const CRC32_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
  }
  CRC32_TABLE[i] = c >>> 0
}

function crc32(buf) {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function toDosDateTime(date) {
  const year = Math.max(1980, date.getFullYear())
  const month = date.getMonth() + 1
  const day = date.getDate()
  const hours = date.getHours()
  const minutes = date.getMinutes()
  const seconds = Math.floor(date.getSeconds() / 2)
  const dosDate = ((year - 1980) << 9) | (month << 5) | day
  const dosTime = (hours << 11) | (minutes << 5) | seconds
  return { dosDate, dosTime }
}

async function listFilesRecursive(rootDir, currentDir = rootDir) {
  const entries = await readdir(currentDir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name)
    if (entry.isDirectory()) {
      files.push(...await listFilesRecursive(rootDir, fullPath))
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, fullPath).split(path.sep).join('/')
      files.push({ fullPath, name: rel })
    }
  }
  return files.sort((a, b) => a.name.localeCompare(b.name))
}

function buildZip(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const data = entry.data
    const crc = crc32(data)
    const deflated = deflateRawSync(data, { level: 9 })
    const useDeflate = deflated.length < data.length
    const method = useDeflate ? 8 : 0
    const body = useDeflate ? deflated : data
    const { dosDate, dosTime } = toDosDateTime(entry.mtime)

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0) // local file header signature
    localHeader.writeUInt16LE(20, 4)         // version needed to extract
    localHeader.writeUInt16LE(0x0800, 6)     // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8)     // compression method
    localHeader.writeUInt16LE(dosTime, 10)
    localHeader.writeUInt16LE(dosDate, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(body.length, 18)
    localHeader.writeUInt32LE(data.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)         // extra field length

    localParts.push(localHeader, nameBuf, body)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)       // central file header signature
    centralHeader.writeUInt16LE(0x0314, 4)           // version made by (Unix, 2.0)
    centralHeader.writeUInt16LE(20, 6)               // version needed to extract
    centralHeader.writeUInt16LE(0x0800, 8)           // UTF-8 filename flag
    centralHeader.writeUInt16LE(method, 10)
    centralHeader.writeUInt16LE(dosTime, 12)
    centralHeader.writeUInt16LE(dosDate, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(body.length, 20)
    centralHeader.writeUInt32LE(data.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)               // extra field length
    centralHeader.writeUInt16LE(0, 32)               // file comment length
    centralHeader.writeUInt16LE(0, 34)               // disk number start
    centralHeader.writeUInt16LE(0, 36)               // internal file attributes
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38)  // external file attributes (regular file)
    centralHeader.writeUInt32LE(offset, 42)          // relative offset of local header

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + body.length
  }

  const centralDirSize = centralParts.reduce((sum, buf) => sum + buf.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)        // end of central dir signature
  eocd.writeUInt16LE(0, 4)                 // number of this disk
  eocd.writeUInt16LE(0, 6)                 // disk where central dir starts
  eocd.writeUInt16LE(entries.length, 8)    // entries on this disk
  eocd.writeUInt16LE(entries.length, 10)   // total entries
  eocd.writeUInt32LE(centralDirSize, 12)   // size of central directory
  eocd.writeUInt32LE(offset, 16)           // offset of start of central directory
  eocd.writeUInt16LE(0, 20)                // comment length

  return Buffer.concat([...localParts, ...centralParts, eocd])
}

async function main() {
  await buildExtension()

  const pkg = JSON.parse(await readFile('package.json', 'utf8'))
  const staticManifest = JSON.parse(await readFile('static/manifest.json', 'utf8'))
  const distManifest = JSON.parse(await readFile('dist/manifest.json', 'utf8'))

  if (pkg.version !== staticManifest.version || pkg.version !== distManifest.version) {
    throw new Error(
      `Version mismatch: package.json=${pkg.version}, static/manifest.json=${staticManifest.version}, dist/manifest.json=${distManifest.version}`
    )
  }

  const version = pkg.version
  const fileList = await listFilesRecursive('dist')
  const fileSet = new Set(fileList.map(f => f.name))

  const missing = REQUIRED_FILES.filter(f => !fileSet.has(f))
  if (missing.length > 0) {
    throw new Error(`Missing required release files in dist/: ${missing.join(', ')}`)
  }

  const pieceSvgs = fileList.filter(f => f.name.startsWith('pieces/') && f.name.endsWith('.svg'))
  if (pieceSvgs.length === 0) {
    throw new Error('Missing required piece SVGs in dist/pieces/*.svg')
  }

  const entries = await Promise.all(fileList.map(async f => {
    const [data, info] = await Promise.all([readFile(f.fullPath), stat(f.fullPath)])
    return { name: f.name, data, mtime: info.mtime }
  }))

  const zipBuf = buildZip(entries)
  await mkdir('release', { recursive: true })
  const outPath = path.posix.join('release', `aftereval-${version}.zip`)
  await writeFile(outPath, zipBuf)

  const sizeMb = (zipBuf.length / (1024 * 1024)).toFixed(2)
  console.log(`Packaged ${outPath} (${entries.length} files, ${sizeMb} MB)`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
