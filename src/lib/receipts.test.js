// Run with: node --test src/lib/receipts.test.js
import assert from 'node:assert/strict'
import test from 'node:test'
import { dueFor, findDuplicate, reconcile } from './receipts.js'

const now = Date.parse('2026-12-06T10:00:00+06:30')
const orders = [
  { id: 1, customer: 'Ma Hnin', total: 15000, paid: false, created_at: '2026-12-05T09:00:00Z' },
  { id: 2, customer: 'Ko Zaw', total: 68000, paid: false, created_at: '2026-12-05T10:00:00Z' },
  { id: 3, customer: 'Daw Khin', total: 24000, paid: true, created_at: '2026-12-05T11:00:00Z' },
]
const receipt = (overrides) => ({
  is_receipt: true,
  amount: 15000,
  currency: 'MMK',
  transaction_id: 'TX1',
  sender_name: 'Hnin Wai Phyo',
  paid_at: '2026-12-06T09:30:00+06:30',
  tamper_signs: [],
  ...overrides,
})

test('exact amount from the matching sender is verified', () => {
  assert.deepEqual(reconcile(receipt(), orders, [], now), { status: 'verified', orderId: 1, flags: [] })
})

test('short payment is recorded as partial, and the remainder then verifies', () => {
  const first = reconcile(receipt({ amount: 10000 }), orders, [], now)
  assert.equal(first.status, 'partial')
  assert.equal(first.orderId, 1)
  assert.deepEqual(first.flags, ['Amount short by 5,000 MMK.'])

  const payments = [{ order_id: 1, amount: 10000, status: 'partial', transaction_id: 'TX1' }]
  assert.equal(dueFor(orders[0], payments), 5000)
  assert.equal(reconcile(receipt({ amount: 5000, transaction_id: 'TX2' }), orders, payments, now).status, 'verified')
})

test('right amount from a stranger needs review', () => {
  const result = reconcile(receipt({ sender_name: 'Aung Kyaw' }), orders, [], now)
  assert.equal(result.status, 'review')
  assert.equal(result.orderId, 1)
})

test('model-matched customer covers Burmese and Latin spellings', () => {
  const result = reconcile(receipt({ sender_name: 'မဟနင်း', matched_customer: 'Ma Hnin' }), orders, [], now)
  assert.equal(result.status, 'verified')
})

test('tamper signs and stale receipts block auto-verify', () => {
  assert.equal(reconcile(receipt({ tamper_signs: ['amount digits use a different font'] }), orders, [], now).status, 'review')
  const stale = reconcile(receipt({ paid_at: '2026-11-20T09:00:00+06:30' }), orders, [], now)
  assert.equal(stale.status, 'review')
  assert.match(stale.flags[0], /days old/)
})

test('paid orders and non-receipts never match', () => {
  assert.equal(reconcile(receipt({ amount: 24000, sender_name: 'Khin' }), orders, [], now).orderId, null)
  assert.equal(reconcile({ is_receipt: false }, orders, [], now).orderId, null)
})

test('duplicate transaction IDs and images are found', () => {
  const payments = [{ id: 9, transaction_id: 'TX1', image_hash: 'abc' }]
  assert.equal(findDuplicate(payments, { transactionId: 'TX1' })?.id, 9)
  assert.equal(findDuplicate(payments, { imageHash: 'abc' })?.id, 9)
  assert.equal(findDuplicate(payments, { transactionId: 'TX2', imageHash: 'def' }), null)
})
