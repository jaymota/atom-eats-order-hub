// The private read-only link behind the team's Google Sheet: invoiced and dispatched orders as a CSV.
// Needs ?key= to match the DISPATCH_FEED_KEY secret; change that secret to switch an old link off.
import { adminDb } from '../_shared/server.ts'
import { HEAD, dispatchRows, toCsv, type DispatchOrder } from '../_shared/dispatch.ts'

const KEY = Deno.env.get('DISPATCH_FEED_KEY') ?? ''
const text = (body: string, status = 200, type = 'text/plain') => new Response(body, { status, headers: { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' } })
const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))

Deno.serve(async (req) => {
  if (req.method !== 'GET') return text('Not allowed', 405)
  const [a, b] = await Promise.all([hash(new URL(req.url).searchParams.get('key') ?? ''), hash(KEY)])
  if (KEY.length < 32 || a.reduce((d, x, i) => d | (x ^ b[i]), 0) !== 0) return text('Not found', 404)

  const db = adminDb()
  const orders: DispatchOrder[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db.from('orders')
      .select('order_no, channel, stage, customer_name, same_as_billing, delivery_name, po_number, po_date, po_expiry, invoice_no, invoice_date, invoice_value, estimate_value, dispatch_date, courier, tracking_no')
      .in('stage', ['invoiced', 'dispatched', 'delivered']).order('order_no').range(i, i + 999)
    if (error) return text('Could not read the orders', 500)
    orders.push(...(data as DispatchOrder[]))
    if (data.length < 1000) break
  }
  const now = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
  return text(toCsv([HEAD, ...dispatchRows(orders, now)]), 200, 'text/csv')
})
