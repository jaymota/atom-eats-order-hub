// Returns: words for reasons and outcomes, and the month totals (by channel, reason and outcome).
import { CHANNELS } from './channels'

export const RETURN_CHANNELS = [...CHANNELS, 'Website', 'Amazon'] as const

export const REASONS: Record<string, string> = {
  customer_return: 'Customer return',
  rto: 'Courier RTO',
  damaged_transit: 'Damaged in transit',
  expiry: 'Expired / near expiry',
  grn_short: 'GRN short',
  wrong_item: 'Wrong item',
  other: 'Other',
}

export const OUTCOMES: Record<string, string> = {
  restock: 'Back in stock',
  repacked: 'Repacked',
  free_gifting: 'Free gifting',
  sampling: 'Sampling',
  destroyed: 'Destroyed',
}

export interface ReturnLine { sku: string; product_name: string | null; qty: number; rate: number; outcome: string }
export interface ReturnRow {
  id: string; return_no: string; received_on: string; for_month: string; channel: string; reason: string
  order_id: string | null; ref: string | null; customer_name: string | null; notes: string | null
  created_at: string; order: { order_no: string; invoice_no: string | null } | null; return_lines: ReturnLine[]
}

export const units = (r: { return_lines: ReturnLine[] }) => r.return_lines.reduce((t, l) => t + l.qty, 0)
export const value = (r: { return_lines: ReturnLine[] }) => r.return_lines.reduce((t, l) => t + l.qty * Number(l.rate), 0)

/** Units and value per channel, reason and outcome. */
export function totals(rows: ReturnRow[]) {
  const by = (key: (r: ReturnRow, l: ReturnLine) => string) => {
    const m = new Map<string, { units: number; value: number }>()
    for (const r of rows) for (const l of r.return_lines) {
      const k = key(r, l)
      const t = m.get(k) ?? { units: 0, value: 0 }
      t.units += l.qty; t.value += l.qty * Number(l.rate)
      m.set(k, t)
    }
    return [...m.entries()].sort((a, b) => b[1].value - a[1].value || b[1].units - a[1].units)
  }
  return {
    units: rows.reduce((t, r) => t + units(r), 0),
    value: rows.reduce((t, r) => t + value(r), 0),
    channel: by((r) => r.channel),
    reason: by((r) => REASONS[r.reason] ?? r.reason),
    outcome: by((_, l) => OUTCOMES[l.outcome] ?? l.outcome),
  }
}
