import { useEffect, useState } from 'react'
import { formatMMK, toNumber } from './lib/format'
import {
  dueFor,
  findDuplicate,
  normalizeTransactionId,
  reconcile,
  sha256Hex,
  toImagePayload,
} from './lib/receipts'
import { db } from './lib/db'

// `pressable` (index.css) gives every button the same 150ms press and colour ease.
const buttonBase = 'pressable focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed'
const primaryButton = `${buttonBase} rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 focus-visible:ring-emerald-500/60 disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-700`
const secondaryButton = `${buttonBase} rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:border-slate-400 hover:bg-slate-100 focus-visible:ring-slate-500/60 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800`

const STATUS = {
  verified: {
    label: 'Paid & verified',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-600/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/40',
  },
  partial: {
    label: 'Part paid',
    className: 'bg-amber-50 text-amber-700 ring-amber-600/30 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30',
  },
  review: {
    label: 'Needs review',
    className: 'bg-amber-50 text-amber-700 ring-amber-600/30 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30',
  },
  duplicate: {
    label: 'Duplicate',
    className: 'bg-rose-50 text-rose-700 ring-rose-600/30 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30',
  },
}

const formatTime = (value) => {
  const time = Date.parse(value ?? '')
  return Number.isFinite(time)
    ? new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Yangon',
      }).format(time)
    : '—'
}

// ponytail: newest 50 only; add paging when a shop checks more than that between visits.
const HISTORY_LIMIT = 50

const formatAmount = (payment) =>
  payment.currency && !/^mmk$/i.test(payment.currency)
    ? `${payment.amount ?? '—'} ${payment.currency}`
    : formatMMK(payment.amount)

const describeOrder = (order) =>
  [order.customer ?? 'No name', order.item, formatMMK(order.total)].filter(Boolean).join(' · ')

function ReceiptCard({ payment, preview, orders, payments, acting, onConfirm, onRemove, onDismiss }) {
  const [picked, setPicked] = useState('')
  const orderId = picked || payment?.order_id || ''
  const reading = !payment
  const order = orders.find((row) => row.id === payment?.order_id)
  const openOrders = orders.filter((row) => !row.paid || row.id === payment?.order_id)

  return (
    <article
      className={`grid animate-enter gap-5 rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950/60 ${
        preview ? 'sm:grid-cols-[8.5rem_minmax(0,1fr)]' : ''
      }`}
    >
      {preview ? (
        <div className="relative mx-auto h-56 w-full max-w-40 overflow-hidden rounded-lg border border-slate-200 bg-white sm:h-60 dark:border-slate-800 dark:bg-slate-900">
          <img src={preview} alt="Payment screenshot" className="h-full w-full object-contain" />
          {reading ? (
            <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
              <div className="h-1/3 animate-scan bg-gradient-to-b from-transparent via-emerald-400/30 to-transparent" />
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="min-w-0" aria-live="polite">
        {reading ? (
          <>
            <p className="text-base font-medium text-slate-800 dark:text-slate-200">Reading receipt…</p>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
              Pulling out the amount, transaction ID, sender and time, then checking them
              against your open orders.
            </p>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ring-1 ${STATUS[payment.status].className}`}
              >
                {STATUS[payment.status].label}
              </span>
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-slate-50">
                {formatAmount(payment)}
              </span>
            </div>

            <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              {[
                ['Sender', payment.sender],
                ['Time', formatTime(payment.paid_at)],
                ['Transaction ID', payment.transaction_id],
                ['Paid with', payment.provider],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">{label}</dt>
                  <dd
                    className={`mt-0.5 break-words text-slate-800 dark:text-slate-200 ${
                      label === 'Transaction ID' ? 'break-all font-mono text-[13px]' : ''
                    }`}
                  >
                    {value || '—'}
                  </dd>
                </div>
              ))}
            </dl>

            {payment.flags?.length ? (
              <ul className="mt-4 space-y-1.5">
                {payment.flags.map((flag) => (
                  <li key={flag} className="flex gap-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    <span
                      aria-hidden="true"
                      className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${
                        payment.status === 'duplicate' ? 'bg-rose-500' : 'bg-amber-500'
                      }`}
                    />
                    <span className="min-w-0 break-words">{flag}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {payment.status === 'review' ? (
              <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
                <select
                  value={orderId}
                  onChange={(event) => setPicked(event.target.value ? Number(event.target.value) : '')}
                  aria-label="Order this payment is for"
                  className={`select min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base transition-[border-color,box-shadow] duration-150 ease-out hover:border-slate-400 focus:border-emerald-500/60 focus:outline-none focus:ring-1 focus:ring-emerald-500/40 sm:flex-1 sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:hover:border-slate-600 ${
                    orderId ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {/* Placeholder: shown in the closed field, never offered in the list. */}
                  <option value="" disabled hidden>
                    Pick the order it pays…
                  </option>
                  {openOrders.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.customer ?? 'No name'} · {row.item ?? '—'} — {formatMMK(dueFor(row, payments))} due
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onConfirm(payment, orderId)}
                  disabled={acting || !orderId}
                  className={primaryButton}
                >
                  Confirm payment
                </button>
                <button type="button" onClick={() => onRemove(payment)} disabled={acting} className={secondaryButton}>
                  Discard
                </button>
              </div>
            ) : (
              <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="min-w-0 break-words text-sm text-slate-500">
                  {order ? (
                    <>
                      {payment.status === 'duplicate' ? 'First used for ' : 'Matched to '}
                      <span className="font-medium text-slate-800 dark:text-slate-200">{describeOrder(order)}</span>
                      {payment.status === 'partial' ? ` · ${formatMMK(dueFor(order, payments))} still due` : ''}
                    </>
                  ) : null}
                </p>
                {payment.status === 'duplicate' ? (
                  <button type="button" onClick={onDismiss} className={secondaryButton}>
                    Dismiss
                  </button>
                ) : (
                  <button type="button" onClick={() => onRemove(payment)} disabled={acting} className={secondaryButton}>
                    Undo
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </article>
  )
}

function ReceiptHistory({ payments, total, orders }) {
  return (
    <section>
      <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">History</h2>
      <p className="mt-1.5 text-sm text-slate-500">
        {total > payments.length
          ? `The latest ${payments.length} of ${total} receipts checked.`
          : 'Every receipt checked so far, newest first.'}
      </p>

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-900/10 ring-1 ring-slate-900/5 dark:border-slate-800 dark:bg-slate-900/60 dark:shadow-slate-950/30 dark:ring-0">
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-[0.14em] text-slate-500 dark:border-slate-800 dark:bg-slate-950/40">
              <tr>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Sender</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Transaction ID</th>
                <th className="px-4 py-3 font-medium">Paid at</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-sm text-slate-500">
                    No receipts yet. Drop one above and it will be listed here.
                  </td>
                </tr>
              ) : (
                payments.map((payment) => {
                  const order = orders.find((row) => row.id === payment.order_id)
                  return (
                    <tr key={payment.id}>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${STATUS[payment.status]?.className ?? ''}`}
                        >
                          {STATUS[payment.status]?.label ?? payment.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {formatAmount(payment)}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{payment.sender ?? '—'}</td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                        {order ? `${order.customer ?? 'No name'} · ${order.item ?? '—'}` : '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-[13px] text-slate-600 dark:text-slate-400">
                        {payment.transaction_id ?? '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-500 dark:text-slate-400">
                        {formatTime(payment.paid_at)}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}

export default function ReceiptsTab({ orders, payments, onChanged, onError }) {
  // { preview, payment }: payment is null while reading, and unsaved for duplicates.
  const [current, setCurrent] = useState(null)
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [acting, setActing] = useState(false)

  const preview = current?.preview
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview])

  const showDuplicate = (payment, flag) =>
    setCurrent((state) => ({ ...state, payment: { ...payment, status: 'duplicate', flags: [flag] } }))

  const handleFile = async (file) => {
    if (reading || !file) return
    if (!file.type.startsWith('image/')) {
      onError('That file is not an image. Drop a screenshot of the receipt.')
      return
    }

    setReading(true)
    setCurrent({ preview: URL.createObjectURL(file), payment: null })

    try {
      const imageHash = await sha256Hex(file)
      const sameImage = findDuplicate(payments, { imageHash })
      if (sameImage) {
        showDuplicate(sameImage, `This exact screenshot was already checked on ${formatTime(sameImage.created_at)}.`)
        return
      }

      const { data, mimeType } = await toImagePayload(file)
      const customers = [...new Set(orders.filter((order) => !order.paid && order.customer).map((order) => order.customer))]
      const response = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: data, mimeType, customers }),
      })
      const receipt = await response.json().catch(() => null)
      if (!response.ok || !receipt) {
        onError(receipt?.error ?? `Could not read the receipt (HTTP ${response.status}).`)
        setCurrent(null)
        return
      }

      const transactionId = normalizeTransactionId(receipt.transaction_id)
      const paidAt = Date.parse(receipt.paid_at ?? '')
      const row = {
        amount: toNumber(receipt.amount),
        currency: receipt.currency ?? null,
        transaction_id: transactionId,
        sender: receipt.sender_name ?? null,
        provider: receipt.provider ?? null,
        paid_at: Number.isFinite(paidAt) ? new Date(paidAt).toISOString() : null,
        image_hash: imageHash,
      }

      const usedBefore = findDuplicate(payments, { transactionId })
      if (usedBefore) {
        showDuplicate(
          { ...row, order_id: usedBefore.order_id },
          `Transaction ID ${transactionId} was already used on ${formatTime(usedBefore.created_at)}.`,
        )
        return
      }

      const result = reconcile({ ...receipt, transaction_id: transactionId }, orders, payments)
      const { data: saved, error } = await db
        .from('payments')
        .insert({ ...row, order_id: result.orderId, status: result.status, flags: result.flags })
        .select()
        .single()

      if (error) {
        // The unique constraints catch a duplicate that arrived from another device.
        if (error.code === '23505') showDuplicate(row, 'This receipt was already submitted.')
        else {
          onError(error.message)
          setCurrent(null)
        }
        return
      }

      if (saved.status === 'verified') {
        const { error: orderError } = await db.from('orders').update({ paid: true }).eq('id', saved.order_id)
        if (orderError) onError(orderError.message)
      }
      setCurrent((state) => ({ ...state, payment: saved }))
      onError(null)
      await onChanged()
    } catch {
      onError('Could not reach /api/verify. Is the dev server running?')
      setCurrent(null)
    } finally {
      setReading(false)
    }
  }

  // Copying a screenshot out of Messenger and pasting it here skips the file picker.
  useEffect(() => {
    const onPaste = (event) => {
      const file = [...(event.clipboardData?.files ?? [])].find((item) => item.type.startsWith('image/'))
      if (file) handleFile(file)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })

  const act = async (work) => {
    setActing(true)
    const message = await work()
    onError(message ?? null)
    await onChanged()
    setActing(false)
  }

  const confirm = (payment, orderId) =>
    act(async () => {
      const order = orders.find((row) => row.id === orderId)
      const status = Number(payment.amount) >= dueFor(order, payments) ? 'verified' : 'partial'
      const { data, error } = await db
        .from('payments')
        .update({ status, order_id: orderId })
        .eq('id', payment.id)
        .select()
        .single()
      if (error) return error.message
      if (current?.payment?.id === payment.id) setCurrent((state) => ({ ...state, payment: data }))
      if (status === 'verified') {
        const { error: orderError } = await db.from('orders').update({ paid: true }).eq('id', orderId)
        if (orderError) return orderError.message
      }
    })

  // Undo and discard are the same: forget the receipt, and reopen an order it closed.
  const remove = (payment) =>
    act(async () => {
      const { error } = await db.from('payments').delete().eq('id', payment.id)
      if (error) return error.message
      if (current?.payment?.id === payment.id) setCurrent(null)
      if (payment.status === 'verified' && payment.order_id) {
        const { error: orderError } = await db.from('orders').update({ paid: false }).eq('id', payment.order_id)
        if (orderError) return orderError.message
      }
    })

  const queue = payments.filter((payment) => payment.status === 'review' && payment.id !== current?.payment?.id)
  const history = payments.slice(0, HISTORY_LIMIT)
  const cardProps = { orders, payments, acting, onConfirm: confirm, onRemove: remove, onDismiss: () => setCurrent(null) }

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-lg shadow-slate-900/10 ring-1 ring-slate-900/5 sm:p-8 dark:border-slate-800 dark:bg-slate-900/60 dark:shadow-slate-950/30 dark:ring-0">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl dark:text-slate-100">
          Verify payment screenshots
        </h2>
        <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-slate-500">
          Drop a KBZPay, WavePay or bank transfer screenshot. It is checked against your open
          orders, and an exact match from the right customer is marked paid on the spot.
        </p>

        {/* relative keeps the sr-only input inside the label, not the page. */}
        <label
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            handleFile(event.dataTransfer.files[0])
          }}
          className={`relative mt-6 flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-[background-color,border-color] duration-150 ease-out focus-within:ring-2 focus-within:ring-emerald-500/60 ${
            reading ? 'cursor-wait opacity-60' : 'cursor-pointer'
          } ${
            dragging
              ? 'border-emerald-500 bg-emerald-500/5'
              : 'border-slate-300 bg-slate-50 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-950/40 dark:hover:border-slate-600'
          }`}
        >
          <input
            type="file"
            accept="image/*"
            disabled={reading}
            className="sr-only"
            onChange={(event) => {
              handleFile(event.target.files[0])
              event.target.value = ''
            }}
          />
          <span className="pointer-events-none text-base font-medium text-slate-800 dark:text-slate-200">
            {dragging ? 'Drop it here' : 'Drop a receipt screenshot, or tap to choose'}
          </span>
          <span className="pointer-events-none mt-1.5 text-sm text-slate-500">
            You can also paste one straight from your clipboard.
          </span>
        </label>

        {current ? (
          <div className="mt-6">
            <ReceiptCard key={current.preview} {...current} {...cardProps} />
          </div>
        ) : null}
      </section>

      {queue.length ? (
        <section>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Waiting for you
          </h2>
          <p className="mt-1.5 text-sm text-slate-500">
            {queue.length} {queue.length === 1 ? 'receipt needs' : 'receipts need'} a decision before they count as paid.
          </p>
          <div className="mt-5 space-y-4">
            {queue.map((payment) => (
              <ReceiptCard key={payment.id} payment={payment} {...cardProps} />
            ))}
          </div>
        </section>
      ) : null}

      <ReceiptHistory payments={history} total={payments.length} orders={orders} />
    </div>
  )
}
