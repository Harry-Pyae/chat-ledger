// Serves every api/*.js file on Netlify at /api/<name>, the same URLs the Vite dev server uses.
import * as extract from '../../api/extract.js'
import * as insight from '../../api/insight.js'
import * as remind from '../../api/remind.js'
import * as verify from '../../api/verify.js'

const routes = { extract, insight, remind, verify }

export default async (request) => {
  const name = new URL(request.url).pathname.replace(/^\/api\//, '')
  const route = Object.hasOwn(routes, name) ? routes[name] : null
  if (!route) return Response.json({ error: 'Not found.' }, { status: 404 })
  const handler = route[request.method]
  if (typeof handler !== 'function') return Response.json({ error: `${request.method} not allowed.` }, { status: 405 })
  return handler(request)
}

export const config = { path: '/api/*' }
