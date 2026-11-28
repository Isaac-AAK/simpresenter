import { app } from 'electron'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { networkInterfaces } from 'node:os'
import { extname, join, normalize, sep } from 'node:path'
import { Readable } from 'node:stream'
import { REMOTE_ACTIONS, type Action, type ShowState } from '../shared/types'
import { serveFile } from './media'
import { MAX_UPLOAD_BYTES, receiveUpload } from './received'
import type { StateStore } from './state'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2'
}

/** What LAN clients may see: no PIN, no file paths on this computer. */
function publicState(state: ShowState): ShowState {
  return {
    ...state,
    lan: { ...state.lan, pin: '' },
    media: state.media.map((m) => ({ ...m, path: '' })),
    received: [],
    serviceFile: null
  }
}

function lanAddresses(port: number): string[] {
  const urls: string[] = []
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal) urls.push(`http://${a.address}:${port}`)
    }
  }
  return urls
}

/**
 * Small HTTP server for other devices on the network:
 *  /stage     stage display in any browser (tablet, TV)
 *  /audience  audience output (e.g. an OBS browser source; add ?alpha=1 for a transparent background)
 *  /remote    phone remote control (needs the PIN)
 *  /lower     scripture lower third with a transparent background (OBS browser source)
 *  /upload    send pictures, videos, presentations or any file from a phone (needs the PIN)
 */
export class LanServer {
  private server: Server | null = null
  private port: number | null = null
  private clients = new Set<ServerResponse>()
  private pushTimer: NodeJS.Timeout | null = null
  private lastState: ShowState | null = null

  constructor(private store: StateStore) {}

  sync(state: ShowState): void {
    const want = state.lan.enabled ? state.lan.port : null
    if (want !== this.port) {
      this.stop()
      if (want !== null) this.start(want)
    }
    if (this.lastState !== state && this.clients.size > 0) this.schedulePush()
    this.lastState = state
  }

  private start(port: number): void {
    this.port = port
    const server = createServer((req, res) => {
      this.handle(req, res).catch((e) => {
        if (!res.headersSent) res.writeHead(500)
        res.end(String(e))
      })
    })
    server.on('error', (e: NodeJS.ErrnoException) => {
      const msg = e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Pick another port.` : e.message
      this.store.patch({ lanStatus: msg, lanUrls: [] })
      this.server = null
    })
    server.listen(port, '0.0.0.0', () => {
      this.store.patch({ lanStatus: 'running', lanUrls: lanAddresses(port) })
    })
    this.server = server
  }

  stop(): void {
    for (const c of this.clients) c.end()
    this.clients.clear()
    this.server?.close()
    this.server = null
    if (this.port !== null && this.store.get().lanStatus) this.store.patch({ lanStatus: '', lanUrls: [] })
    this.port = null
  }

  private schedulePush(): void {
    if (this.pushTimer) return
    // At most 10 updates a second, however fast the operator clicks.
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null
      const data = `data: ${JSON.stringify({ state: publicState(this.store.get()), serverNow: Date.now() })}\n\n`
      for (const c of this.clients) c.write(data)
    }, 100)
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://lan')
    const path = url.pathname

    if (path === '/api/state') {
      return json(res, { state: publicState(this.store.get()), serverNow: Date.now() })
    }
    if (path === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
      res.write(`data: ${JSON.stringify({ state: publicState(this.store.get()), serverNow: Date.now() })}\n\n`)
      this.clients.add(res)
      const ping = setInterval(() => res.write(': ping\n\n'), 15_000)
      req.on('close', () => {
        clearInterval(ping)
        this.clients.delete(res)
      })
      return
    }
    if (path === '/api/pin') {
      return json(res, { ok: req.headers['x-pin'] === this.store.get().lan.pin })
    }
    if (path === '/api/action' && req.method === 'POST') {
      if (req.headers['x-pin'] !== this.store.get().lan.pin) return json(res, { error: 'Wrong PIN' }, 403)
      let action = JSON.parse(await readBody(req)) as Action
      if (!action || !REMOTE_ACTIONS.includes(action.type)) return json(res, { error: 'Not allowed' }, 403)
      // The remote may show or hide the lower third, not restyle it.
      if (action.type === 'lowerThird') action = { type: 'lowerThird', patch: { visible: !!action.patch?.visible } }
      this.store.dispatch(action)
      return json(res, { ok: true })
    }
    if (path === '/api/upload' && req.method === 'POST') {
      // One file per request, sent as the raw body (so big videos stream straight to disk); its name in X-Filename.
      if (req.headers['x-pin'] !== this.store.get().lan.pin) return json(res, { error: 'Wrong PIN' }, 403)
      if (Number(req.headers['content-length'] ?? 0) > MAX_UPLOAD_BYTES) return json(res, { error: 'File is too big (8 GB at most).' }, 413)
      let name = 'file'
      try {
        name = decodeURIComponent(String(req.headers['x-filename'] ?? 'file'))
      } catch {
        // keep the plain name
      }
      try {
        const file = await receiveUpload(this.store, req, name)
        return json(res, { ok: true, name: file.name, kind: file.kind })
      } catch (e) {
        return json(res, { error: e instanceof Error ? e.message : String(e) }, 400)
      }
    }
    if (path.startsWith('/media/')) {
      const id = decodeURIComponent(path.slice('/media/'.length))
      const file = this.store.get().media.find((m) => m.id === id)
      if (!file) return void res.writeHead(404).end()
      const headers = new Headers()
      if (req.headers.range) headers.set('range', req.headers.range)
      return send(res, serveFile(file.path, new Request('http://lan' + path, { headers })))
    }

    // Pages: /, /stage, /audience, /remote all load lan.html, which picks the view from the path.
    const page = ['/', '/stage', '/audience', '/remote', '/lower', '/upload'].includes(path) ? '/lan.html' : path
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (!app.isPackaged && devUrl) return proxy(devUrl + page + (page === path ? url.search : ''), req, res)
    return serveStatic(join(__dirname, '../renderer'), page, res)
  }
}

function json(res: ServerResponse, body: unknown, status = 200): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', (c: Buffer) => {
      body += c.toString()
      if (body.length > 100_000) reject(new Error('Too large'))
    })
    req.on('end', () => resolve(body))
    req.on('error', reject)
  })
}

async function send(res: ServerResponse, response: Response): Promise<void> {
  const headers: Record<string, string> = {}
  response.headers.forEach((v, k) => (headers[k] = v))
  res.writeHead(response.status, headers)
  if (!response.body) return void res.end()
  Readable.fromWeb(response.body as import('node:stream/web').ReadableStream).pipe(res)
}

function serveStatic(root: string, path: string, res: ServerResponse): void {
  const file = normalize(join(root, decodeURIComponent(path)))
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(res)
}

/** In development, pages come from the Vite dev server. */
function proxy(target: string, req: IncomingMessage, res: ServerResponse): void {
  const p = httpRequest(target, { method: req.method, headers: { ...req.headers, host: new URL(target).host } }, (up) => {
    res.writeHead(up.statusCode ?? 502, up.headers)
    up.pipe(res)
  })
  p.on('error', () => res.writeHead(502).end())
  req.pipe(p)
}
