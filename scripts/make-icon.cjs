// Renders build/icon.svg into build/icon.ico (16–256 px) and build/icon.png, using Electron's renderer.
// Run: node_modules\electron\dist\electron.exe scripts/make-icon.cjs
const { app, BrowserWindow, nativeImage } = require('electron')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const dir = join(__dirname, '..', 'build')
const SIZES = [16, 24, 32, 48, 64, 128, 256]

/** ICO file with PNG-compressed images (supported since Windows Vista). */
function ico(pngs) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2) // icon
  header.writeUInt16LE(pngs.length, 4)
  const entries = []
  let offset = 6 + 16 * pngs.length
  for (const { size, data } of pngs) {
    const e = Buffer.alloc(16)
    e.writeUInt8(size >= 256 ? 0 : size, 0)
    e.writeUInt8(size >= 256 ? 0 : size, 1)
    e.writeUInt16LE(1, 4) // colour planes
    e.writeUInt16LE(32, 6) // bits per pixel
    e.writeUInt32LE(data.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += data.length
    entries.push(e)
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)])
}

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const svg = readFileSync(join(dir, 'icon.svg'), 'utf8')
  const pngs = []
  const win = new BrowserWindow({ show: false, transparent: true, frame: false, width: 512, height: 512, webPreferences: { offscreen: true } })
  for (const size of SIZES) {
    // Render each size from the vector (sharper small sizes than scaling one bitmap down).
    const html = `<html><body style="margin:0;background:transparent">${svg.replace('width="256" height="256"', `width="${size}" height="${size}"`)}</body></html>`
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    await new Promise((r) => setTimeout(r, 150))
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size })
    const exact = img.getSize().width === size ? img : nativeImage.createFromBuffer(img.toPNG()).resize({ width: size, height: size, quality: 'best' })
    pngs.push({ size, data: exact.toPNG() })
  }
  writeFileSync(join(dir, 'icon.ico'), ico(pngs))
  writeFileSync(join(dir, 'icon.png'), pngs[pngs.length - 1].data)
  console.log('wrote build/icon.ico and build/icon.png:', pngs.map((p) => `${p.size}px ${p.data.length}B`).join(', '))
  app.quit()
})
