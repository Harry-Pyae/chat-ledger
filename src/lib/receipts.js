import { formatMMK, toNumber } from './format.js'

// A receipt older than this is more likely a reused screenshot than a fresh transfer.
const MAX_AGE_DAYS = 3
const DAY = 864e5

// Verified and part payments are money received; review ones count once confirmed.
const COUNTED = new Set(['verified', 'partial'])

const HONORIFICS = new Set([
  'ma', 'ko', 'u', 'daw', 'mg', 'maung', 'mr', 'mrs', 'ms', 'miss', 'dr',
  'ဦး', 'ဒေါ်', 'ကို', 'မ', 'မောင်',
])

// Wallets mask names ("Hnin W*** P***"), so masked tokens are dropped, not compared.
const nameTokens = (name) =>
  String(name ?? '')
    .toLowerCase()
    .split(/[\s.,_/-]+/)
    .filter((token) => token && !token.includes('*') && !HONORIFICS.has(token))

const sharesName = (a, b) => {
  const other = new Set(nameTokens(b))
  return nameTokens(a).some((token) => other.has(token))
}

const sameText = (a, b) =>
  Boolean(a && b) && a.trim().toLowerCase() === b.trim().toLowerCase()

export const normalizeTransactionId = (value) =>
  value ? String(value).replace(/\s+/g, '').toUpperCase() || null : null

export const dueFor = (order, payments) => {
  const received = payments
    .filter((payment) => payment.order_id === order.id && COUNTED.has(payment.status))
    .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  return Math.max(0, (Number(order.total) || 0) - received)
}

export const findDuplicate = (payments, { transactionId, imageHash }) =>
  payments.find(
    (payment) =>
      (transactionId && payment.transaction_id === transactionId) ||
      (imageHash && payment.image_hash === imageHash),
  ) ?? null

// Decides what a receipt pays for. Only an exact amount from a matching sender with
// nothing suspicious is auto-verified; everything else waits for the seller.
export function reconcile(receipt, orders, payments, now = Date.now()) {
  if (!receipt?.is_receipt) {
    return { status: 'review', orderId: null, flags: ['This does not look like a payment receipt.'] }
  }

  const warnings = []
  const currency = receipt.currency?.trim()
  if (currency && !/^(mmk|ks|kyats?|ကျပ်)$/i.test(currency)) {
    warnings.push(`Currency is ${currency}, not MMK.`)
  }
  const paidAt = Date.parse(receipt.paid_at ?? '')
  if (!Number.isFinite(paidAt)) warnings.push('No transfer time on the receipt.')
  else if (paidAt > now + DAY / 24) warnings.push('Transfer time is in the future.')
  else if (now - paidAt > MAX_AGE_DAYS * DAY) {
    warnings.push(`Transfer is ${Math.floor((now - paidAt) / DAY)} days old.`)
  }
  if (!receipt.transaction_id) warnings.push('No transaction ID on the receipt.')
  for (const sign of receipt.tamper_signs ?? []) warnings.push(`Possible edit: ${sign}`)

  const amount = toNumber(receipt.amount)
  if (amount === null) {
    return { status: 'review', orderId: null, flags: ['Could not read the amount.', ...warnings] }
  }

  const settle = (candidate, status, flags) => ({
    status: warnings.length ? 'review' : status,
    orderId: candidate.order.id,
    flags: [...flags, ...warnings],
  })
  const unmatched = (flag) => ({ status: 'review', orderId: null, flags: [flag, ...warnings] })

  // Oldest first, so a customer with two identical orders pays off the earlier one.
  const open = orders
    .filter((order) => !order.paid)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .map((order) => ({
      order,
      due: dueFor(order, payments),
      named:
        sharesName(receipt.sender_name, order.customer) ||
        sameText(receipt.matched_customer, order.customer),
    }))

  const exact = open.filter((candidate) => candidate.due === amount)
  const exactNamed = exact.find((candidate) => candidate.named)
  if (exactNamed) return settle(exactNamed, 'verified', [])
  if (exact.length === 1) {
    const [candidate] = exact
    return settle(candidate, 'review', [
      `Sender "${receipt.sender_name ?? 'unknown'}" doesn't match ${candidate.order.customer ?? 'this order'}.`,
    ])
  }
  if (exact.length > 1) {
    return {
      status: 'review',
      orderId: exact[0].order.id,
      flags: [`${exact.length} open orders are due ${formatMMK(amount)}. Check which one this pays.`, ...warnings],
    }
  }

  const named = open.filter((candidate) => candidate.named)
  if (named.length === 1) {
    const [candidate] = named
    const difference = amount - candidate.due
    return difference < 0
      ? settle(candidate, 'partial', [`Amount short by ${formatMMK(-difference)}.`])
      : settle(candidate, 'review', [`Overpaid by ${formatMMK(difference)}.`])
  }
  if (named.length > 1) {
    return unmatched(`${receipt.sender_name} has ${named.length} open orders and none is due ${formatMMK(amount)}.`)
  }
  return unmatched('No open order matches this amount or sender.')
}

// Function requests are capped (6 MB on Netlify, 4.5 MB in server.js) and base64 adds a third, so bigger files are re-encoded.
const SEND_AS_IS_BYTES = 3_000_000

export async function toImagePayload(file) {
  const blob =
    file.size <= SEND_AS_IS_BYTES && /^image\/(jpeg|png|webp)$/.test(file.type)
      ? file
      : await downscale(file)
  return { mimeType: blob.type, data: await toBase64(blob) }
}

async function downscale(file, maxSide = 2000) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
}

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

// Catches the same file sent twice before spending a Gemini call on it. Messenger
// recompresses forwarded images, so the transaction ID check is the stronger one.
export async function sha256Hex(file) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
