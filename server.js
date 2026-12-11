// Local production preview (`npm run build && node server.js`): serves dist/ and runs api/*.js
// (a named export per HTTP method, taking a Request and returning a Response).
// On Netlify, netlify/functions/api.js runs the same files.
// The Vite dev server reuses handleApi, so `npm run dev` runs the same functions.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'

// Netlify caps buffered function payloads at 6 MB; 4.5 MB here keeps local tests on the safe side.
const MAX_BODY_BYTES = 4.5 * 1024 * 1024

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

export async function handleApi(req, res, load = (name) => import(`./api/${name}.js`)) {
  const name = new URL(req.url, 'http://localhost').pathname.slice('/api/'.length)
  if (!/^[a-z][a-z-]*$/.test(name)) return send(res, 404, { error: 'Not found.' })

  let handler
  try {
    handler = (await load(name))[req.method]
  } catch {
    return send(res, 404, { error: 'Not found.' })
  }
  if (typeof handler !== 'function') return send(res, 405, { error: `${req.method} not allowed.` })

  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) return send(res, 413, { error: 'Request body is over 4.5 MB.' })
    chunks.push(chunk)
  }

  try {
    const response = await handler(
      new Request(`http://${req.headers.host ?? 'localhost'}${req.url}`, {
        method: req.method,
        headers: req.headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
    )
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch (error) {
    console.error(error)
    send(res, 500, { error: 'The function crashed. See the server log.' })
  }
}

const DIST = resolve('dist')
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

async function serveStatic(req, res) {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  let file = resolve(join(DIST, pathname))
  if (file !== DIST && !file.startsWith(DIST + sep)) return send(res, 404, { error: 'Not found.' })

  // Anything that isn't a built file is a client route, so it gets the app shell.
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) file = join(DIST, 'index.html')

  res.writeHead(200, {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    // Vite fingerprints everything in assets/, so those never change under the same name.
    'Cache-Control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  createReadStream(file).pipe(res)
}

if (import.meta.main) {
  const port = Number(process.env.PORT) || 3000
  createServer((req, res) =>
    req.url.startsWith('/api/') ? handleApi(req, res) : serveStatic(req, res),
  ).listen(port, () => console.log(`Listening on http://localhost:${port}`))
}
