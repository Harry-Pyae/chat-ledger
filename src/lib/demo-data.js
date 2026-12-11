// DEMO DATA: invented sample orders and receipts so testers see a working ledger on
// first visit. None of it is real. Dates are relative to the moment it is loaded.
const DAY = 864e5
const ago = (days, hours = 0) => new Date(Date.now() - days * DAY - hours * 36e5).toISOString()

const order = (id, days, customer, item, quantity, unit_price, area, paid) => ({
  id, customer, item, quantity, unit_price, total: quantity * unit_price, area, paid, created_at: ago(days, id % 5),
})

// Listed newest first, the order the local store keeps.
export const DEMO_ORDERS = [
  order(14, 0, 'Ma Hnin', 'ဆပ်ပြာ', 6, 2500, 'North Dagon', true),
  order(13, 0, 'Daw Khin', 'မုန့်', 20, 1200, 'Mayangone', false),
  order(12, 1, 'Ko Zaw', 'Rice bag', 2, 68000, 'Thaketa', false),
  order(11, 1, null, 'Tea mix', 5, 3500, 'Insein', true),
  order(10, 2, 'Ma Ei', 'Power bank (white)', 3, 35000, 'Hlaing', false),
  order(9, 3, 'U Tun Lin', 'Cooking oil 1L', 4, 9500, 'Sanchaung', true),
  order(8, 4, 'Ma Hnin', 'Shampoo', 2, 6500, 'North Dagon', true),
  order(7, 5, 'Ko Zaw', 'Rice bag', 1, 68000, 'Thaketa', true),
  order(6, 6, 'Ma Thida', 'Longyi', 2, 18000, 'Kamayut', false),
  order(5, 7, 'Daw Khin', 'မုန့်', 15, 1200, 'Mayangone', true),
  order(4, 8, 'Ko Aung', 'Bag', 1, 45000, 'Bahan', true),
  order(3, 9, 'Ma Thida', 'Thanaka', 6, 3000, 'Kamayut', true),
  order(2, 10, 'U Tun Lin', 'Cooking oil 1L', 2, 9500, 'Sanchaung', true),
  order(1, 12, 'Ma Ei', 'Phone case', 2, 8000, 'Hlaing', true),
]

export const DEMO_PAYMENTS = [
  {
    id: 3, order_id: null, amount: 24000, currency: 'MMK', transaction_id: 'WP20991400312',
    sender: 'Khin Myo', provider: 'WavePay', paid_at: ago(4), image_hash: 'demo-3', status: 'review',
    flags: ['No open order matches this amount or sender.', 'Transfer is 4 days old.'], created_at: ago(0, 1),
  },
  {
    id: 2, order_id: 12, amount: 100000, currency: 'MMK', transaction_id: 'KBZ0058812734',
    sender: 'Zaw Min Oo', provider: 'KBZPay', paid_at: ago(1), image_hash: 'demo-2', status: 'partial',
    flags: ['Amount short by 36,000 MMK.'], created_at: ago(1),
  },
  {
    id: 1, order_id: 14, amount: 15000, currency: 'MMK', transaction_id: 'KBZ0058799120',
    sender: 'Hnin W*** P***', provider: 'KBZPay', paid_at: ago(0, 2), image_hash: 'demo-1', status: 'verified',
    flags: [], created_at: ago(0, 2),
  },
]
