import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import ReceiptsTab from './Receipts'
import { formatMMK, toNumber } from './lib/format'
import { dueFor } from './lib/receipts'
import { db, isLocal, resetDemo } from './lib/db'

const TABS = [
  { id: 'extract', label: 'Extract' },
  { id: 'receipts', label: 'Receipts' },
  { id: 'ledger', label: 'Ledger' },
]

const THEMES = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'system', label: 'System', ariaLabel: 'System: follow your device setting' },
]

// Sample conversations so a first-time visitor can try extraction without
// having to write realistic Burmese sales chat themselves.
const SAMPLE_CHATS = [
  {
    id: 'named',
    label: 'With names',
    hint: '3 orders · Telegram style',
    text: `Ma Hnin: ဆပ်ပြာ 6 ခု လိုချင်တယ်
Shop: 2500 each ပါ, total 15000
Ma Hnin: North Dagon ပို့ပေးပါ
Ma Hnin: ငွေလွှဲပြီးပါပြီ KBZPay နဲ့

Ko Zaw: rice bag 1 ခု ဘယ်လောက်လဲ
Shop: 68000 ပါ
Ko Zaw: ok ယူမယ်, Thaketa
Ko Zaw: Wave Pay နဲ့ လွှဲလိုက်ပြီ

Daw Khin: မုန့် 20 ခု order တင်ချင်တယ်
Shop: တစ်ခု 1200, total 24000
Daw Khin: Mayangone, နက်ဖြန် ပို့ပေးပါ`,
  },
  {
    id: 'nameless',
    label: 'No names',
    hint: '2 orders · Messenger style',
    text: `မင်္ဂလာပါ
အဲဒီ bag က ရှိသေးလား
ရှိပါတယ်
ဘယ်လောက်လဲ
45000 ပါရှင့်
ဟုတ်ကဲ့ ကျေးဇူးပါ
2 ခု ယူချင်တယ်
ok ရပါတယ် ဘယ်ကို ပို့ရမလဲ
Sanchaung ပါ
ရပါပြီ

နောက်တစ်ခု မေးချင်လို့
tea mix ရှိလား
ရှိပါတယ် တစ်ထုပ် 3500
5 ထုပ် လိုချင်တယ်
17500 ပါ
Insein ကို ပို့ပေးပါ
ငွေလွှဲပြီးပါပြီ`,
  },
  {
    id: 'messy',
    label: 'Messy',
    hint: '1 order · corrections and small talk',
    text: `Ma Ei: hello
Ma Ei: ရှင်
Ma Ei: ဟို power bank ရှိလား
Shop: ဟုတ်ကဲ့ ရှိပါတယ်
Ma Ei: ok
Shop: ဘာအရောင် လိုချင်လဲ
Ma Ei: အနက်
Ma Ei: မဟုတ်ဘူး အဖြူ ပဲ ယူမယ်
Shop: ရပါတယ်
Ma Ei: ဘယ်လောက်လဲ ပြောမပြောရသေးဘူး
Shop: 35000 ပါ
Ma Ei: 2 ခု
Ma Ei: အင်း 3 ခု ပဲ လုပ်လိုက်
Shop: 105000 ပါ
Ma Ei: မရမ်းကုန်း
Shop: ok မနက်ဖြန် ပို့ပေးမယ်

Ko Myo: ဈေးလျှော့လို့ရလား
Shop: ဘာလိုချင်တာလဲ
Ko Myo: ဘာမှ မဟုတ်ပါဘူး မေးကြည့်တာ`,
  },
]

// Gemini can return extra keys or strings where numbers belong; Postgres will not.
const toOrderRow = (row) => {
  const quantity = toNumber(row.quantity)
  const unitPrice = toNumber(row.unit_price)
  const total = toNumber(row.total)

  return {
    customer: row.customer ?? null,
    item: row.item ?? null,
    quantity,
    unit_price: unitPrice,
    total: total ?? (quantity !== null && unitPrice !== null ? quantity * unitPrice : null),
    area: row.area ?? null,
    paid: Boolean(row.paid),
  }
}

const iconProps = {
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': 'true',
  className: 'h-3.5 w-3.5 shrink-0',
}

const CheckIcon = () => (
  <svg {...iconProps}>
    <path d="M3.5 8.5l3 3 6-7" />
  </svg>
)

const ClockIcon = () => (
  <svg {...iconProps}>
    <circle cx="8" cy="8" r="5.75" />
    <path d="M8 4.75V8l2.25 1.5" />
  </svg>
)

// Sits beside the label instead of replacing it, so the button keeps its width.
const Spinner = () => (
  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-spin-fast">
    <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
    <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
)

const ShieldIcon = () => (
  <svg {...iconProps}>
    <path d="M8 1.75l5 2v4c0 3-2.1 5.4-5 6.5-2.9-1.1-5-3.5-5-6.5v-4z" />
    <path d="M5.75 8l1.5 1.5 3-3" />
  </svg>
)

const MessageIcon = () => (
  <svg {...iconProps}>
    <path d="M13.5 10.5a1.5 1.5 0 01-1.5 1.5H7l-3 2.5V12H4a1.5 1.5 0 01-1.5-1.5v-6A1.5 1.5 0 014 3h8a1.5 1.5 0 011.5 1.5z" />
  </svg>
)

// Only figures the owner acts on get colour; the rest stay neutral so they recede.
const STAT_TONES = {
  neutral: 'text-slate-900 dark:text-slate-50',
  accent: 'text-emerald-600 dark:text-emerald-400',
  warning: 'text-amber-600 dark:text-amber-400',
}

function StatCard({ label, value, hint, tone = 'neutral' }) {
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-gradient-to-b from-white to-slate-100/70 p-6 shadow-md shadow-slate-900/10 sm:p-7 xl:p-5 dark:border-slate-800 dark:from-slate-900 dark:to-slate-900/40 dark:shadow-slate-950/40">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-500">
        {label}
      </p>
      {/* Sizes step down where the grid gets to five columns, so long values
          like "341,000 MMK" wrap to two lines at worst instead of clipping. */}
      <p
        className={`mt-3 line-clamp-2 break-words text-2xl font-semibold leading-snug tracking-tight sm:text-3xl lg:text-2xl xl:text-xl ${STAT_TONES[tone]}`}
      >
        {value}
      </p>
      {hint ? (
        <p className="mt-2 text-xs leading-relaxed text-slate-500">{hint}</p>
      ) : null}
    </div>
  )
}

function SectionHeading({ title, description, action }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl dark:text-slate-100">
          {title}
        </h2>
        {description ? (
          <p className="mt-1.5 max-w-prose break-words text-sm leading-relaxed text-slate-500 dark:text-slate-500">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="w-full sm:w-auto">{action}</div> : null}
    </div>
  )
}

function EmptyState({ title, description }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-950/40">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <span
          aria-hidden="true"
          className="h-2 w-2 rounded-full bg-slate-400 dark:bg-slate-600"
        />
      </div>
      <p className="mt-4 text-base font-medium text-slate-800 dark:text-slate-200">
        {title}
      </p>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-500 dark:text-slate-500">
        {description}
      </p>
    </div>
  )
}

function TabBar({ activeTab, onSelect }) {
  return (
    <div className="mt-8 flex w-full gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 sm:inline-flex sm:w-auto dark:border-slate-800 dark:bg-slate-900/60">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onSelect(tab.id)}
          aria-current={activeTab === tab.id ? 'page' : undefined}
          className={`flex min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium pressable focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 sm:flex-none sm:px-5 ${
            activeTab === tab.id
              ? 'bg-white text-slate-900 shadow-sm shadow-slate-900/10 dark:bg-slate-800 dark:text-slate-50 dark:shadow-slate-950/50'
              : 'text-slate-500 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-300'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full transition-colors duration-150 ${
              activeTab === tab.id
                ? 'bg-emerald-500 dark:bg-emerald-400'
                : 'bg-transparent'
            }`}
          />
          {tab.label}
        </button>
      ))}
    </div>
  )
}

function ThemeSwitcher({ theme, onSelect }) {
  return (
    <div
      role="group"
      aria-label="Colour theme"
      className="flex gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900/60"
    >
      {THEMES.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={(event) => onSelect(option.id, event)}
          aria-pressed={theme === option.id}
          aria-label={option.ariaLabel}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium pressable focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
            theme === option.id
              ? 'bg-white text-slate-900 shadow-sm shadow-slate-900/10 dark:bg-slate-800 dark:text-slate-50 dark:shadow-slate-950/50'
              : 'text-slate-500 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-300'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function ExtractTab({
  messages,
  onMessagesChange,
  onExtract,
  extracting,
  draft,
  onSave,
  onDiscard,
  onCustomerChange,
  saving,
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-lg shadow-slate-900/10 ring-1 ring-slate-900/5 sm:p-8 dark:border-slate-800 dark:bg-slate-900/60 dark:shadow-slate-950/30 dark:ring-0">
      <SectionHeading
        title="Extract orders from chat"
        description="Paste raw messages from any app. Nothing is saved until you review and confirm."
      />

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-500 dark:text-slate-400">
          New here? Try a sample:
        </span>
        {SAMPLE_CHATS.map((sample) => (
          <button
            key={sample.id}
            type="button"
            onClick={() => onMessagesChange(sample.text)}
            className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 pressable hover:border-emerald-500/60 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-emerald-500/60 dark:hover:text-emerald-400"
          >
            {sample.label}
            {/* The hint used to hide in a native tooltip; on wider screens it's just shown. */}
            <span className="ml-1.5 hidden font-normal text-slate-400 sm:inline dark:text-slate-500">
              {sample.hint}
            </span>
          </button>
        ))}
      </div>

      <textarea
        value={messages}
        onChange={(event) => onMessagesChange(event.target.value)}
        rows={8}
        placeholder="Paste your Messenger, Viber or Telegram messages here — with or without speaker names..."
        className="mt-3 w-full resize-y rounded-xl border border-slate-300 bg-slate-50 p-4 text-base leading-relaxed text-slate-900 transition-colors placeholder:text-slate-400 hover:border-slate-400 focus:border-emerald-500/60 focus:outline-none focus:ring-1 focus:ring-emerald-500/40 sm:text-sm sm:leading-loose dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-600 dark:hover:border-slate-700"
      />

      <button
        type="button"
        onClick={onExtract}
        disabled={extracting || !messages.trim()}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 pressable hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 sm:w-auto dark:disabled:bg-slate-700 dark:disabled:text-slate-400"
      >
        {extracting ? <Spinner /> : null}
        {extracting ? 'Reading messages…' : 'Extract Orders'}
      </button>

      {draft?.length ? (
        <div className="mt-7 animate-enter rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-emerald-600 dark:text-emerald-400">
              {draft.length}
            </span>
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {draft.length === 1 ? 'order found' : 'orders found'}
            </span>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-500">
            Review before saving. A dash means the message did not say. Add any missing
            customer names, or leave them blank.
          </p>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-[11px] uppercase tracking-[0.14em] text-slate-500 dark:border-slate-800 dark:text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Customer</th>
                  <th className="px-3 py-2 font-medium">Item</th>
                  <th className="px-3 py-2 text-right font-medium">Qty</th>
                  <th className="px-3 py-2 text-right font-medium">Unit Price</th>
                  <th className="px-3 py-2 text-right font-medium">Total</th>
                  <th className="px-3 py-2 font-medium">Area</th>
                  <th className="px-3 py-2 font-medium">Paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {draft.map((row, index) => (
                  <tr key={index} className="hover:bg-emerald-500/5">
                    <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {row.needsName ? (
                        <input
                          type="text"
                          value={row.customer ?? ''}
                          onChange={(event) => onCustomerChange(index, event.target.value)}
                          placeholder="Add name"
                          aria-label={`Customer name for order ${index + 1}`}
                          className="w-32 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-normal text-slate-900 transition-colors placeholder:text-slate-400 hover:border-slate-400 focus:border-emerald-500/60 focus:outline-none focus:ring-1 focus:ring-emerald-500/40 sm:w-40 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-600 dark:hover:border-slate-600"
                        />
                      ) : (
                        row.customer
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                      {row.item ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {row.quantity ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {formatMMK(row.unit_price)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-900 dark:text-slate-100">
                      {formatMMK(row.total)}
                    </td>
                    <td className="px-3 py-2.5 text-slate-500 dark:text-slate-400">
                      {row.area ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                      {row.paid ? 'Paid' : 'Unpaid'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 pressable hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-700"
            >
              {saving ? <Spinner /> : null}
              {saving ? 'Saving…' : 'Save to Ledger'}
            </button>
            <button
              type="button"
              onClick={onDiscard}
              disabled={saving}
              className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 pressable hover:border-slate-400 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500/60 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800"
            >
              Discard
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}

function InsightsPanel({ onGenerate, generating, insights, hasOrders }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-lg shadow-slate-900/10 ring-1 ring-slate-900/5 sm:p-8 dark:border-slate-800 dark:bg-slate-900/60 dark:shadow-slate-950/30 dark:ring-0">
      <SectionHeading
        title="AI Insights"
        description={
          hasOrders
            ? 'A quick read of your order book, in plain language.'
            : 'Save some orders first and there will be something to read.'
        }
        action={
          <button
            type="button"
            onClick={onGenerate}
            disabled={generating || !hasOrders}
            className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 pressable hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 sm:w-auto dark:disabled:bg-slate-800"
          >
            {generating ? <Spinner /> : null}
            {generating ? 'Reading your numbers…' : 'Generate insights'}
          </button>
        }
      />

      {insights?.length ? (
        <ul className="mt-6 space-y-3">
          {insights.map((insight, index) => (
            <li
              key={index}
              // Short, uneven stagger: reads as a cascade without making anyone wait.
              style={{ animationDelay: `${[0, 60, 110, 150][index] ?? 150}ms` }}
              className="flex animate-enter gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <span className="shrink-0 text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {String(index + 1).padStart(2, '0')}
              </span>
              {/* Burmese runs without spaces, so long strings need an explicit break. */}
              <p className="min-w-0 break-words text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                {insight}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-4 text-center dark:border-slate-800 dark:bg-slate-950/40">
          <p className="text-sm text-slate-500 dark:text-slate-500">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {generating ? 'Looking through your orders…' : 'Nothing read yet.'}
            </span>{' '}
            {hasOrders
              ? 'Generate a short summary of what is selling, who owes you, and who keeps coming back.'
              : 'Your insights will appear here once there are orders to read.'}
          </p>
        </div>
      )}
    </section>
  )
}

function LedgerTab({
  orders,
  payments,
  verifiedIds,
  visibleOrders,
  query,
  onQueryChange,
  stats,
  loading,
  onTogglePaid,
  pendingId,
  onRemind,
  remindingId,
  onGenerateInsights,
  generatingInsights,
  insights,
  editingCustomerId,
  customerValue,
  onCustomerEditStart,
  onCustomerEditChange,
  onCustomerCommit,
  onCustomerCancel,
}) {
  const searching = query.trim().length > 0
  return (
    <div className="divide-y divide-slate-200 dark:divide-slate-800">
      <div className="pb-12 sm:pb-16">
        <InsightsPanel
          onGenerate={onGenerateInsights}
          generating={generatingInsights}
          insights={insights}
          hasOrders={orders.length > 0}
        />
      </div>

      <section className="grid grid-cols-1 gap-4 py-12 sm:grid-cols-2 sm:gap-5 sm:py-16 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Total Revenue" value={formatMMK(stats.revenue)} tone="accent" />
        <StatCard label="Orders" value={stats.count} />
        <StatCard
          label="Top Product"
          value={stats.topItem ?? '—'}
          hint={stats.topItem ? `${stats.topQuantity} sold` : undefined}
        />
        <StatCard
          label="Unpaid Amount"
          value={formatMMK(stats.unpaid)}
          hint={`${orders.filter((order) => !order.paid).length} unpaid orders`}
          tone="warning"
        />
        <StatCard
          label="Business Health"
          value={formatMMK(stats.averageOrder)}
          hint={`Average order · ${stats.repeatCustomers} repeat ${
            stats.repeatCustomers === 1 ? 'customer' : 'customers'
          }`}
        />
      </section>

      <section className="pt-12 sm:pt-16">
        <SectionHeading
          title="Orders"
          description={
            searching
              ? `${visibleOrders.length} of ${orders.length} ${
                  orders.length === 1 ? 'order' : 'orders'
                } match “${query.trim()}”`
              : 'Every order, newest first. Tap a status to mark it paid.'
          }
          action={
            <input
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search customer, item or area"
              aria-label="Search orders"
              className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 transition-colors placeholder:text-slate-400 hover:border-slate-400 focus:border-emerald-500/60 focus:outline-none focus:ring-1 focus:ring-emerald-500/40 sm:w-72 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-600 dark:hover:border-slate-700"
            />
          }
        />

        <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-900/10 ring-1 ring-slate-900/5 dark:border-slate-800 dark:bg-slate-900/60 dark:shadow-slate-950/30 dark:ring-0">
          {/* relative keeps absolutely positioned descendants (the sr-only label
              below) inside this scroller instead of the initial containing block,
              where they would widen the whole document. */}
          <div className="relative overflow-x-auto">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-[0.14em] text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Item</th>
                <th className="px-4 py-3 text-right font-medium">Qty</th>
                <th className="px-4 py-3 text-right font-medium">Unit Price</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3 font-medium">Area</th>
                <th className="px-4 py-3 font-medium">Paid</th>
                <th className="relative px-4 py-3 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center text-sm text-slate-500">
                    Loading orders…
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-5">
                    <EmptyState
                      title="No orders yet"
                      description="Head to the Extract tab and paste a few chat messages. Anything you save will show up here."
                    />
                  </td>
                </tr>
              ) : visibleOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-5">
                    <EmptyState
                      title="No matching orders"
                      description="Nothing here matches that search. Try a customer name, an item or an area."
                    />
                  </td>
                </tr>
              ) : (
                visibleOrders.map((order) => {
                  const verified = order.paid && verifiedIds.has(order.id)
                  const due = order.paid ? 0 : dueFor(order, payments)
                  return (
                  <tr
                    key={order.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3.5 font-medium text-slate-900 dark:text-slate-100">
                      {editingCustomerId === order.id ? (
                        <input
                          type="text"
                          autoFocus
                          value={customerValue}
                          onChange={(event) => onCustomerEditChange(event.target.value)}
                          onBlur={() => onCustomerCommit(order)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') onCustomerCommit(order)
                            else if (event.key === 'Escape') onCustomerCancel()
                          }}
                          placeholder="Add name"
                          aria-label="Customer name"
                          className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-emerald-500/60 focus:outline-none focus:ring-1 focus:ring-emerald-500/40 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-600"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => onCustomerEditStart(order)}
                          className="pressable rounded-lg px-2 py-1 text-left hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:hover:bg-slate-800"
                        >
                          {order.customer ?? (
                            <span className="font-normal text-slate-400 dark:text-slate-600">
                              Add name
                            </span>
                          )}
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-slate-700 dark:text-slate-300">
                      {order.item}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {order.quantity}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {formatMMK(order.unit_price)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {formatMMK(order.total)}
                    </td>
                    <td className="px-4 py-3.5 text-slate-500 dark:text-slate-400">
                      {order.area}
                    </td>
                    <td className="px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => onTogglePaid(order)}
                        disabled={pendingId === order.id}
                        aria-label={
                          verified
                            ? 'Verified against a receipt. Mark as unpaid'
                            : order.paid
                              ? 'Paid. Mark as unpaid'
                              : 'Unpaid. Mark as paid'
                        }
                        // Hovering previews the opposite state, so the pill reads as a toggle.
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 pressable focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 disabled:opacity-50 ${
                          order.paid
                            ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/30 hover:bg-slate-100 hover:text-slate-600 hover:ring-slate-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:ring-emerald-500/40 dark:hover:bg-slate-800 dark:hover:text-slate-300 dark:hover:ring-slate-600'
                            : 'bg-amber-50 text-amber-700 ring-amber-600/30 hover:bg-emerald-50 hover:text-emerald-700 hover:ring-emerald-600/30 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30 dark:hover:bg-emerald-500/20 dark:hover:text-emerald-300 dark:hover:ring-emerald-500/40'
                        }`}
                      >
                        {verified ? <ShieldIcon /> : order.paid ? <CheckIcon /> : <ClockIcon />}
                        {verified ? 'Verified' : order.paid ? 'Paid' : 'Unpaid'}
                      </button>
                      {/* Only part-paid orders owe less than their total. */}
                      {!order.paid && due < (Number(order.total) || 0) ? (
                        <p className="mt-1 whitespace-nowrap text-[11px] tabular-nums text-amber-600 dark:text-amber-400">
                          {formatMMK(due)} due
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {order.paid ? null : (
                        <button
                          type="button"
                          onClick={() => onRemind(order)}
                          disabled={remindingId === order.id}
                          aria-label={`Draft a payment reminder for ${order.customer ?? 'this order'}`}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 pressable hover:border-emerald-500/40 hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-300"
                        >
                          {remindingId === order.id ? <Spinner /> : <MessageIcon />}
                          {remindingId === order.id ? 'Writing…' : 'Remind'}
                        </button>
                      )}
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
    </div>
  )
}

function App() {
  const [activeTab, setActiveTab] = useState('extract')
  const [orders, setOrders] = useState([])
  const [payments, setPayments] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [pendingId, setPendingId] = useState(null)
  const [messages, setMessages] = useState('')
  const [extracting, setExtracting] = useState(false)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [remindingId, setRemindingId] = useState(null)
  const [reminder, setReminder] = useState(null)
  const [copied, setCopied] = useState(false)
  const reminderDialog = useRef(null)

  // The reminder stays in state after closing so the dialog keeps its content while
  // it animates out; a new reminder replaces it and reopens the dialog.
  useEffect(() => {
    if (reminder) reminderDialog.current?.showModal()
  }, [reminder])

  const closeReminder = () => reminderDialog.current?.close()
  const [insights, setInsights] = useState(null)
  const [generatingInsights, setGeneratingInsights] = useState(false)
  const [query, setQuery] = useState('')
  const [editingCustomerId, setEditingCustomerId] = useState(null)
  const [customerValue, setCustomerValue] = useState('')
  const [theme, setTheme] = useState('dark')
  const [systemPrefersDark, setSystemPrefersDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true,
  )

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) return
    const onChange = (event) => setSystemPrefersDark(event.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const isDark = theme === 'dark' || (theme === 'system' && systemPrefersDark)

  // On <html>, not the app div, so native UI (scrollbars, pickers) and the page edge
  // follow the theme. Layout effect: applied before paint, so switching never flashes.
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.add('theme-switching')
    root.classList.toggle('dark', isDark)
    void getComputedStyle(root).color // commit the new colours before transitions return
    const frame = requestAnimationFrame(() => root.classList.remove('theme-switching'))
    return () => cancelAnimationFrame(frame)
  }, [isDark])

  // Theme changes are rare, so they get room to breathe: the new theme spreads out in
  // a circle from the button that was pressed (index.css, ::view-transition-new).
  // The browser animates snapshots of the whole page, so nothing changes in waves.
  const selectTheme = (next, event) => {
    const nextDark = next === 'dark' || (next === 'system' && systemPrefersDark)
    if (nextDark === isDark || !document.startViewTransition) {
      setTheme(next)
      return
    }

    // Keyboard presses report 0,0, so fall back to the button's centre.
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX || box.left + box.width / 2
    const y = event.clientY || box.top + box.height / 2
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    const root = document.documentElement
    root.style.setProperty('--reveal-x', `${x}px`)
    root.style.setProperty('--reveal-y', `${y}px`)
    root.style.setProperty('--reveal-r', `${radius}px`)

    // flushSync so the new theme is in the DOM when the browser takes its "after" snapshot.
    document.startViewTransition(() => flushSync(() => setTheme(next)))
  }

  const fetchOrders = useCallback(async () => {
    setLoading(true)
    const { data, error: fetchError } = await db
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false })

    if (fetchError) {
      setError(fetchError.message)
    } else {
      setError(null)
      setOrders(data ?? [])
    }
    setLoading(false)
  }, [])

  // Kept apart from fetchOrders so a missing payments table never hides the orders.
  const fetchPayments = useCallback(async () => {
    const { data, error: fetchError } = await db
      .from('payments')
      .select('*')
      .order('created_at', { ascending: false })

    if (fetchError) {
      setError(`Could not load payments: ${fetchError.message}. Run the payments SQL from the README in Supabase.`)
    } else {
      setPayments(data ?? [])
    }
  }, [])

  const refresh = useCallback(async () => {
    await fetchOrders()
    await fetchPayments()
  }, [fetchOrders, fetchPayments])

  useEffect(() => {
    refresh()
  }, [refresh])

  const verifiedIds = useMemo(
    () =>
      new Set(
        payments
          .filter((payment) => payment.status === 'verified')
          .map((payment) => payment.order_id),
      ),
    [payments],
  )

  const stats = useMemo(() => {
    const revenue = orders.reduce((sum, order) => sum + (Number(order.total) || 0), 0)
    const unpaid = orders
      .filter((order) => !order.paid)
      .reduce((sum, order) => sum + dueFor(order, payments), 0)

    const quantityByItem = new Map()
    for (const order of orders) {
      const item = order.item ?? 'Unknown'
      quantityByItem.set(
        item,
        (quantityByItem.get(item) ?? 0) + (Number(order.quantity) || 0),
      )
    }
    const [topItem, topQuantity] = [...quantityByItem.entries()].sort(
      (a, b) => b[1] - a[1],
    )[0] ?? [null, 0]

    const ordersByCustomer = new Map()
    for (const order of orders) {
      // Names arrive from chat, so casing and stray spaces vary between messages.
      const customer = order.customer?.trim().toLowerCase()
      if (!customer) continue
      ordersByCustomer.set(customer, (ordersByCustomer.get(customer) ?? 0) + 1)
    }
    const repeatCustomers = [...ordersByCustomer.values()].filter(
      (count) => count > 1,
    ).length

    return {
      revenue,
      unpaid,
      topItem,
      topQuantity,
      count: orders.length,
      averageOrder: orders.length ? revenue / orders.length : 0,
      repeatCustomers,
    }
  }, [orders, payments])

  // Search only narrows the table; the stat cards stay on the full order list.
  const visibleOrders = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return orders

    return orders.filter((order) =>
      [order.customer, order.item, order.area].some((field) =>
        String(field ?? '').toLowerCase().includes(needle),
      ),
    )
  }, [orders, query])

  const togglePaid = async (order) => {
    const nextPaid = !order.paid

    setPendingId(order.id)
    setOrders((current) =>
      current.map((row) => (row.id === order.id ? { ...row, paid: nextPaid } : row)),
    )

    const { error: updateError } = await db
      .from('orders')
      .update({ paid: nextPaid })
      .eq('id', order.id)

    if (updateError) {
      setError(updateError.message)
      setOrders((current) =>
        current.map((row) =>
          row.id === order.id ? { ...row, paid: order.paid } : row,
        ),
      )
    } else {
      setError(null)
    }
    setPendingId(null)
  }

  const startEditingCustomer = (order) => {
    setEditingCustomerId(order.id)
    setCustomerValue(order.customer ?? '')
  }

  const cancelEditingCustomer = () => {
    setEditingCustomerId(null)
    setCustomerValue('')
  }

  const commitCustomer = async (order) => {
    const trimmed = customerValue.trim()
    const nextCustomer = trimmed || null
    const previousCustomer = order.customer ?? null

    setEditingCustomerId(null)
    setCustomerValue('')
    // Enter closes the input, which also fires blur; skip the second, identical write.
    if (nextCustomer === previousCustomer) return

    setOrders((current) =>
      current.map((row) =>
        row.id === order.id ? { ...row, customer: nextCustomer } : row,
      ),
    )

    const { error: updateError } = await db
      .from('orders')
      .update({ customer: nextCustomer })
      .eq('id', order.id)

    if (updateError) {
      setError(updateError.message)
      setOrders((current) =>
        current.map((row) =>
          row.id === order.id ? { ...row, customer: previousCustomer } : row,
        ),
      )
    } else {
      setError(null)
    }
  }

  const extractOrders = async () => {
    setExtracting(true)
    setDraft(null)

    try {
      const response = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: messages }),
      })
      const payload = await response.json()

      if (!response.ok) {
        setError(payload?.error ?? `Extraction failed (HTTP ${response.status}).`)
      } else if (!Array.isArray(payload) || payload.length === 0) {
        setError('No orders were found in those messages.')
      } else {
        setError(null)
        setDraft(
          payload.map((row) => {
            const order = toOrderRow(row)
            // Rows the model could not name get a text input in the preview.
            return { ...order, needsName: order.customer === null }
          }),
        )
      }
    } catch {
      setError(
        'Could not reach the extraction function. Is the dev server or Docker container running?',
      )
    }

    setExtracting(false)
  }

  const updateDraftCustomer = (index, value) => {
    setDraft((current) =>
      current.map((row, rowIndex) =>
        rowIndex === index ? { ...row, customer: value } : row,
      ),
    )
  }

  const saveDraft = async () => {
    if (!draft?.length) return
    setSaving(true)

    // needsName is preview-only, and a name left blank stays null.
    const rows = draft.map(({ needsName, ...row }) => ({
      ...row,
      customer: row.customer?.trim() ? row.customer.trim() : null,
    }))

    const { error: insertError } = await db.from('orders').insert(rows)

    if (insertError) {
      setError(insertError.message)
    } else {
      setError(null)
      setDraft(null)
      setMessages('')
      await refresh()
      setActiveTab('ledger')
    }
    setSaving(false)
  }

  const draftReminder = async (order) => {
    setRemindingId(order.id)
    setCopied(false)

    try {
      const response = await fetch('/api/remind', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer: order.customer,
          item: order.item,
          quantity: order.quantity,
          // A part-paid order is reminded for what is left, not the full total.
          total: dueFor(order, payments),
        }),
      })
      const payload = await response.json()

      if (!response.ok) {
        setError(payload?.error ?? `Reminder failed (HTTP ${response.status}).`)
      } else {
        setError(null)
        setReminder({ order, amount: dueFor(order, payments), message: payload.message })
      }
    } catch {
      setError(
        'Could not reach the reminder function. Is the dev server or Docker container running?',
      )
    }

    setRemindingId(null)
  }

  const generateInsights = async () => {
    setGeneratingInsights(true)

    try {
      const response = await fetch('/api/insight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orders }),
      })
      const payload = await response.json()

      if (!response.ok) {
        setError(payload?.error ?? `Insights failed (HTTP ${response.status}).`)
      } else {
        setError(null)
        setInsights(payload.insights)
      }
    } catch {
      setError(
        'Could not reach the insights function. Is the dev server or Docker container running?',
      )
    }

    setGeneratingInsights(false)
  }

  const copyReminder = async () => {
    try {
      await navigator.clipboard.writeText(reminder.message)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Could not copy to the clipboard. Select the text and copy it manually.')
    }
  }

  return (
    <div
      className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-700 dark:bg-slate-950 dark:text-slate-200">
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-16 lg:px-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <header className="border-l-2 border-emerald-500 pl-4 sm:pl-5">
            <h1 className="break-words text-2xl font-semibold tracking-tight text-slate-900 sm:text-4xl lg:text-5xl dark:text-slate-50">
              Chat to Ledger
            </h1>
            <p className="mt-3 max-w-xl break-words text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-400">
              Turn everyday sales chatter into a clean, searchable order book, and check every payment screenshot against it.
            </p>
            {isLocal ? (
              <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                Demo: sample data, saved in this browser only
                <button
                  type="button"
                  onClick={resetDemo}
                  className="pressable rounded-full font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">
                  Reset
                </button>
              </p>
            ) : null}
          </header>
          <ThemeSwitcher theme={theme} onSelect={selectTheme} />
        </div>

        <TabBar activeTab={activeTab} onSelect={setActiveTab} />

        {error ? (
          <div role="alert" className="mt-8 animate-enter rounded-xl border border-rose-300 bg-rose-50 p-5 dark:border-rose-500/30 dark:bg-rose-500/10">
            <p className="text-sm font-semibold text-rose-700 dark:text-rose-200">
              Something went wrong
            </p>
            <p className="mt-1.5 break-words text-sm leading-relaxed text-rose-600 dark:text-rose-200/70">
              {error}
            </p>
          </div>
        ) : null}

        {/* Keying on the tab remounts the panel, so the entrance animation replays. */}
        <div key={activeTab} className="mt-8 animate-enter sm:mt-10">
          {activeTab === 'extract' ? (
            <ExtractTab
              messages={messages}
              onMessagesChange={setMessages}
              onExtract={extractOrders}
              extracting={extracting}
              draft={draft}
              onSave={saveDraft}
              onDiscard={() => setDraft(null)}
              onCustomerChange={updateDraftCustomer}
              saving={saving}
            />
          ) : activeTab === 'receipts' ? (
            <ReceiptsTab
              orders={orders}
              payments={payments}
              onChanged={refresh}
              onError={setError}
            />
          ) : (
            <LedgerTab
              orders={orders}
              payments={payments}
              verifiedIds={verifiedIds}
              visibleOrders={visibleOrders}
              query={query}
              onQueryChange={setQuery}
              stats={stats}
              loading={loading}
              onTogglePaid={togglePaid}
              pendingId={pendingId}
              onRemind={draftReminder}
              remindingId={remindingId}
              onGenerateInsights={generateInsights}
              generatingInsights={generatingInsights}
              insights={insights}
              editingCustomerId={editingCustomerId}
              customerValue={customerValue}
              onCustomerEditStart={startEditingCustomer}
              onCustomerEditChange={setCustomerValue}
              onCustomerCommit={commitCustomer}
              onCustomerCancel={cancelEditingCustomer}
            />
          )}
        </div>
      </div>

      {/* Native <dialog>: Escape, focus trapping and the top layer come for free.
          Enter 200ms, exit 150ms; centred, so it scales from the middle. */}
      <dialog
        ref={reminderDialog}
        aria-labelledby="reminder-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) closeReminder()
        }}
        className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-700 shadow-2xl shadow-slate-900/20 transition-[opacity,scale,display,overlay] transition-discrete duration-150 ease-out not-open:scale-96 not-open:opacity-0 open:duration-200 starting:open:scale-96 starting:open:opacity-0 backdrop:bg-slate-900/40 backdrop:backdrop-blur-sm backdrop:transition-[opacity,display,overlay] backdrop:transition-discrete backdrop:duration-150 not-open:backdrop:opacity-0 open:backdrop:duration-200 starting:open:backdrop:opacity-0 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:shadow-slate-950/60 dark:backdrop:bg-slate-950/80"
      >
        {reminder ? (
          <div className="p-6 sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2
                  id="reminder-title"
                  className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100"
                >
                  Payment reminder
                </h2>
                <p className="mt-1.5 break-words text-sm text-slate-500 dark:text-slate-500">
                  {reminder.order.customer ?? 'Customer'} · {formatMMK(reminder.amount)} due
                </p>
              </div>
              <button
                type="button"
                onClick={closeReminder}
                className="shrink-0 rounded-lg px-2 py-1 text-sm text-slate-500 pressable hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500/60 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                Close
              </button>
            </div>

            {/* Burmese needs a larger size and looser leading than Latin to stay legible. */}
            <p className="mt-5 whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50 p-4 text-base leading-loose text-slate-900 sm:p-5 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100">
              {reminder.message}
            </p>

            <button
              type="button"
              onClick={copyReminder}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 pressable hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 sm:w-auto"
            >
              {/* Keyed so the label re-enters when it changes. */}
              <span key={String(copied)} className="inline-flex animate-swap items-center gap-2">
                {copied ? <CheckIcon /> : null}
                {copied ? 'Copied' : 'Copy'}
              </span>
            </button>
          </div>
        ) : null}
      </dialog>
    </div>
  )
}

export default App
