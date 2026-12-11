import { createClient } from '@supabase/supabase-js'
import { DEMO_ORDERS, DEMO_PAYMENTS } from './demo-data'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// Stands in for Supabase when no project is configured, so the app can be tested
// (in Docker or dev) with nothing but a Gemini key. It covers only the query shapes
// this app uses: select+order, insert(+select+single), update/delete+eq(+select+single).
// ponytail: data lives in this browser's localStorage (per origin, ~5 MB, no sync);
// set the Supabase env vars to share it across devices.
function localClient() {
  const key = (table) => `chat-ledger:${table}`
  const read = (table) => JSON.parse(localStorage.getItem(key(table)) ?? '[]')
  const write = (table, rows) => localStorage.setItem(key(table), JSON.stringify(rows))

  // First visit (or after a reset): start from the labelled demo data, not an empty ledger.
  if (localStorage.getItem(key('orders')) === null) {
    write('orders', DEMO_ORDERS)
    write('payments', DEMO_PAYMENTS)
  }

  const run = (table, { op, payload, id, single }) => {
    let rows = read(table) // stored newest first, which is the only order the app asks for
    let out = rows

    if (op === 'insert') {
      const list = [].concat(payload)
      // Mirrors the unique constraints on payments in the README's SQL.
      const clash = (row) =>
        rows.some(
          (existing) =>
            (row.transaction_id && existing.transaction_id === row.transaction_id) ||
            (row.image_hash && existing.image_hash === row.image_hash),
        )
      if (table === 'payments' && list.some(clash)) {
        return { data: null, error: { code: '23505', message: 'Duplicate receipt.' } }
      }
      const firstId = rows.reduce((max, row) => Math.max(max, row.id), 0) + 1
      const now = new Date().toISOString()
      out = list.map((row, index) => ({ flags: [], ...row, id: firstId + index, created_at: now }))
      rows = [...[...out].reverse(), ...rows]
    } else if (op === 'update') {
      rows = rows.map((row) => (row.id === id ? (out = { ...row, ...payload }) : row))
    } else if (op === 'delete') {
      rows = rows.filter((row) => row.id !== id)
      out = null
    }

    if (op !== 'select') write(table, rows)
    return { data: single ? ([].concat(out)[0] ?? null) : out, error: null }
  }

  return {
    from(table) {
      const query = { op: 'select', single: false }
      const builder = {
        select: () => builder,
        order: () => builder,
        insert: (rows) => Object.assign(query, { op: 'insert', payload: rows }) && builder,
        update: (patch) => Object.assign(query, { op: 'update', payload: patch }) && builder,
        delete: () => Object.assign(query, { op: 'delete' }) && builder,
        eq: (_column, value) => Object.assign(query, { id: value }) && builder,
        single: () => Object.assign(query, { single: true }) && builder,
        then: (resolve, reject) => Promise.resolve().then(() => run(table, query)).then(resolve, reject),
      }
      return builder
    },
  }
}

// createClient throws on malformed credentials; fall back rather than blank the page.
const connect = () => {
  try {
    return createClient(supabaseUrl, supabaseAnonKey)
  } catch {
    return null
  }
}

// VITE_DEMO (set in netlify.toml) keeps the public demo off any real database.
const remote = !import.meta.env.VITE_DEMO && supabaseUrl && supabaseAnonKey ? connect() : null

export const isLocal = !remote
export const db = remote ?? localClient()

export const resetDemo = () => {
  localStorage.removeItem('chat-ledger:orders')
  localStorage.removeItem('chat-ledger:payments')
  location.reload()
}
