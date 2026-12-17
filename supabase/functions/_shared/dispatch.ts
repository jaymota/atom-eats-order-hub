// Rows for the team's Google Sheet ("Goods Dispatch Sheet"): one line per invoiced or dispatched order, with what needs
// checking. Used by the dispatch-feed function and the tests, so it has no imports.

export interface DispatchOrder {
  order_no: string; channel: string | null; stage: string; customer_name: string | null; same_as_billing: boolean | null; delivery_name: string | null
  po_number: string | null; po_date: string | null; po_expiry: string | null; invoice_no: string | null; invoice_date: string | null
  invoice_value: number | string | null; estimate_value: number | string | null; dispatch_date: string | null; courier: string | null; tracking_no: string | null
}

export const HEAD = ['Dispatch date', 'PO number', 'PO date', 'PO expiry', 'Invoice number', 'Invoice date', 'Customer', 'Store', 'Channel', 'Invoice value', 'Courier', 'Tracking number', 'Status', 'Order', 'To check', 'Updated']

const clean = (s: string | null | undefined) => String(s ?? '').replace(/\s+/g, ' ').trim()
const STATUS: Record<string, string> = { invoiced: 'Invoiced', dispatched: 'Dispatched', delivered: 'Delivered' }

/** What doesn't add up on this order; empty when it is fine. */
export function toCheck(o: DispatchOrder): string {
  const out: string[] = []
  if (o.stage === 'invoiced') out.push('Not dispatched')
  else if (!clean(o.tracking_no) && !/pick\s*-?up|self/i.test(o.courier ?? '')) out.push('No tracking') // collected orders have none
  if (o.estimate_value != null && o.invoice_value != null && Math.abs(Number(o.invoice_value) - Number(o.estimate_value)) > 1) out.push(`Invoice ≠ order value (${Number(o.estimate_value)})`)
  if (o.po_expiry && o.dispatch_date && o.dispatch_date > o.po_expiry) out.push('Dispatched after PO expiry')
  return out.join(', ')
}

function store(o: DispatchOrder): string {
  const s = clean(o.delivery_name).replace(/^(ZHPL|BCPL)\s*-\s*/i, '')
  return o.same_as_billing || /^buyer\b/i.test(s) || s.toLowerCase() === clean(o.customer_name).toLowerCase() ? '' : s
}

export function dispatchRows(orders: DispatchOrder[], updated: string): (string | number)[][] {
  return orders
    .filter((o) => STATUS[o.stage] && o.channel !== 'FOC' && o.invoice_no)
    .sort((a, b) => (b.dispatch_date ?? '9999').localeCompare(a.dispatch_date ?? '9999') || b.order_no.localeCompare(a.order_no))
    .map((o) => [o.dispatch_date ?? '', clean(o.po_number), o.po_date ?? '', o.po_expiry ?? '', clean(o.invoice_no), o.invoice_date ?? '', clean(o.customer_name), store(o),
      o.channel ?? '', o.invoice_value == null ? '' : Number(o.invoice_value), clean(o.courier), clean(o.tracking_no), STATUS[o.stage], o.order_no, toCheck(o), updated])
}

export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(',')).join('\n')
