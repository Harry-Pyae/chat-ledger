# Chat to Ledger

**AI order book for Myanmar SMEs.** Paste your Messenger or Viber chat, get a structured sales ledger.

Built for the **Cursor Myanmar AI Hackathon 2026** — uab Bank topic, *AI for SMEs & Entrepreneurs*.

**Live demo:** https://chat-ledger.netlify.app

---

## The problem

Most Myanmar SMEs sell through chat. Facebook accounts for roughly 85% of the country's internet traffic, and formal e-commerce is a rounding error next to a $10–12 billion retail market that runs informally through Messenger, Viber and comment threads.

So orders arrive as messages, and nothing records them. The sale happens; the record never does.

These businesses can't answer basic questions about themselves — what sells best, who owes money, what they earned last week. Not because the analysis is hard, but because the data was never captured.

That gap also keeps them outside the banking system. **No records means no credit assessment, which means no loan.**

## The solution

The seller pastes their day's messages. Gemini reads the conversation as a thread and extracts each order — customer, item, quantity, unit price, total, delivery area, payment status. The seller reviews the rows before anything is saved, then gets a live dashboard.

Chat history becomes an order book.

---

## Features

### AI order extraction

The core feature. Raw chat in, structured rows out.

- Handles **mixed Burmese and English** in the same conversation
- Works **with or without speaker names** — Messenger pastes without them, so it infers who's speaking from context
- **Groups details scattered across multiple messages** into a single order; a price stated six lines after the item still attaches to it
- Applies **later corrections over earlier ones** ("two — actually make it three")
- Ignores greetings, small talk, and price questions that never became orders
- Returns `null` rather than inventing a value it can't support from the text

### Review before save

Nothing reaches the database unconfirmed. Extracted rows appear in a preview table first. Orders where the chat never stated a customer name show an editable field, so the seller can fill in what the AI honestly couldn't determine.

### Ledger dashboard

Total revenue, order count, top product, outstanding receivables, and business health (average order value and repeat customer count). Search across customer, item and area. One-tap paid/unpaid toggle. Editable customer names on saved rows.

### Payment screenshot verification

Chat sales end with a KBZPay, WavePay or bank transfer screenshot, and checking each one by hand is slow and easy to fool. Drop or paste the screenshot on the **Receipts** tab:

- **Gemini vision reads it:** amount and currency, transaction ID, sender name, transfer time, wallet or bank, plus any visual signs of editing (mismatched digit fonts, misaligned numbers, amount in words disagreeing with digits)
- **The ledger check runs in plain, tested code** (`src/lib/receipts.js`), not in the model:
  - an exact amount from the matching customer flips the order to **Paid & verified**
  - a short payment is recorded as a part payment ("Amount short by 5,000 MMK"), and the next receipt only has to cover what's left
  - a reused transaction ID or the same screenshot twice is rejected as a **duplicate**
  - wrong currency, stale or future timestamps, missing IDs, editing signs, or a sender who doesn't match go to **Needs review**, where the seller picks the order or discards the receipt
- Burmese and Latin spellings of the same name ("မဟနင်း" vs "Ma Hnin") are matched by the model against your customer list; masked wallet names ("Hnin W*** P***") are matched on the visible parts

### AI payment reminders

Drafts a short, warm reminder **in Burmese** for any unpaid order, written the way a shop owner would actually send it on Messenger rather than in corporate language.

### AI business insights

Reads the whole order book and returns two or three specific, actionable observations. Real output from the demo data:

> Ko Zaw is your biggest customer with 204,000 MMK in total orders, but he still owes you 136,000 MMK for his second order of 2 rice bags. You should reach out to him today to collect this payment.

---

## Why the AI matters

Remove the AI and this product doesn't get worse — it becomes impossible. Nothing else converts freeform bilingual chat into queryable rows.

This is not a chatbot wrapper. The AI performs data entry that would otherwise never happen, which is precisely why these businesses have no records in the first place.

## Why a bank should care

An order book isn't just convenience. It's the first structured financial record these businesses have ever produced — revenue history, repeat customer counts, outstanding receivables, average order value.

Those are exactly the inputs a lender needs. A shop that could never be underwritten now generates the evidence to be underwritten, as a side effect of something the owner wanted anyway.

---

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | React + Vite |
| Styling | Tailwind CSS v4 |
| Database | Supabase (Postgres with Row Level Security) |
| AI | Google Gemini (`gemini-4-hydrogen`, override with `GEMINI_MODEL`) |
| Serverless | Netlify Functions (`netlify/functions/api.js` serves `api/`), also served by Vite in dev and `server.js` for a local preview |
| Hosting | Netlify |

Every AI feature runs in a server-side function, so the Gemini API key never reaches the browser.

---

## Running locally

### Prerequisites

- Node.js 20.19+ or 22.12+
- A Supabase project
- A Gemini API key from [Google AI Studio](https://aistudio.google.com/app/apikey)

### Setup

```bash
git clone https://github.com/Harry-Pyae/chat-ledger.git
cd chat-ledger
npm install
```

Copy `.env.example` to `.env.local` in the project root and fill it in:

```
VITE_SUPABASE_URL=your-supabase-project-url
VITE_SUPABASE_ANON_KEY=your-supabase-publishable-key
GEMINI_API_KEY=your-gemini-api-key
```

The `VITE_` prefixed variables are exposed to the browser, which is safe for the Supabase publishable key because RLS policies guard the data. `GEMINI_API_KEY` has no prefix deliberately — only the serverless functions read it.

### Database

Optional for testing. With the two `VITE_SUPABASE_` values left empty, the app runs in **demo mode**: it starts from sample orders and receipts (invented, labelled as demo data in `src/lib/demo-data.js`) and keeps changes in the browser's localStorage (per browser and per URL). **Reset** in the header restores the sample data. The live Netlify demo always runs in this mode (`VITE_DEMO` in `netlify.toml`), so testers never touch a real database. Connect Supabase and remove `VITE_DEMO` before real use.


Run this in the Supabase SQL Editor:

```sql
create table orders (
  id bigint primary key generated always as identity,
  customer text,
  item text,
  quantity numeric,
  unit_price numeric,
  total numeric,
  area text,
  paid boolean default false,
  created_at timestamptz default now()
);

alter table orders enable row level security;

create policy "public access" on orders
  for all using (true) with check (true);

create table payments (
  id bigint primary key generated always as identity,
  order_id bigint references orders(id) on delete set null,
  amount numeric,
  currency text,
  transaction_id text unique,
  sender text,
  provider text,
  paid_at timestamptz,
  image_hash text unique,
  status text not null check (status in ('verified', 'partial', 'review')),
  flags jsonb not null default '[]',
  created_at timestamptz default now()
);

alter table payments enable row level security;

create policy "public access" on payments
  for all using (true) with check (true);
```

The unique constraints on `transaction_id` and `image_hash` are the last line of defence against a receipt being counted twice, even when two devices submit it at once.

The RLS policies are deliberately open for demo purposes. A production deployment would scope them to authenticated users.

### Run

```bash
npm run dev                                   # Vite, with api/ functions mounted
node --test src/lib/receipts.test.js          # reconciliation rules
```

### Local production preview

```bash
npm run build && node server.js
```

Open `http://localhost:3000`. `server.js` rejects request bodies over 4.5 MB, below Netlify's 6 MB function limit, so anything that passes here passes there.

### Deploy to Netlify

Connect the repo. `netlify.toml` sets the build, and `netlify/functions/api.js` serves every file in `api/` at `/api/<name>`. Add `GEMINI_API_KEY` under Environment Variables. For real use with Supabase, also add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` and remove `VITE_DEMO` from `netlify.toml`.

---

## Project structure

```
api/                 one file per function; export POST(request) → Response
  _gemini.js         shared Gemini call (not an endpoint)
  extract.js         order extraction from raw chat
  remind.js          Burmese payment reminder drafting
  insight.js         business insights from the order book
  verify.js          payment screenshot reading (Gemini vision)
src/
  lib/receipts.js    reconciliation rules, image hashing and resizing
  lib/format.js
  lib/db.js          Supabase, or the browser store in demo mode
  lib/demo-data.js   labelled sample orders and receipts
  Receipts.jsx       Receipts tab
  App.jsx
netlify/functions/
  api.js             routes /api/<name> to api/<name>.js on Netlify
netlify.toml
server.js            local preview server: dist/ plus api/
```

---

## How this was built

Built solo in roughly three hours during the hackathon build window.

**Cursor's agent wrote the implementation.** Each feature was directed prompt by prompt and verified before moving on, which is visible in the commit history: scaffold, Supabase integration, extraction function and prompt, reminder and insights functions, tab split, responsive fixes.

One example of Cursor doing more than code generation: a horizontal overflow bug on mobile resisted several attempted fixes. Cursor diagnosed it by measuring `scrollWidth` across elements and traced it to a Tailwind `sr-only` span escaping its overflow container because no ancestor had `position: relative`. Two-line fix.

**Claude** was used for planning and prompt engineering — evaluating the three hackathon topics against the scoring criteria, scoping the MVP to fit the build window, writing the Cursor prompts, and debugging (a Gemini 404 turned out to be a retired model name rather than a bad key).

---

## Roadmap

- **Voice note input** for owners who would rather speak than type
- **Direct Messenger integration** so orders are captured as they're agreed, with no pasting
- **Burmese interface** — the product is already Burmese-native in what it reads and writes; the UI is next
- **Export for loan applications** — turn the ledger into something a bank can actually accept

---

## License

MIT
