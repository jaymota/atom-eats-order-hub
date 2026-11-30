import { describe, expect, it } from 'vitest'
import { totals, type ReturnRow } from '../src/lib/returns'

const r = (channel: string, reason: string, lines: [number, number, string][]) => ({
  id: channel + reason, return_no: 'RET-1', received_on: '2026-11-30', for_month: '2026-11-01', channel, reason, order_id: null, ref: null,
  customer_name: null, notes: null, created_at: '', order: null,
  return_lines: lines.map(([qty, rate, outcome]) => ({ sku: 'TPC01', product_name: null, qty, rate, outcome })),
}) as ReturnRow

describe('returns', () => {
  const rows = [r('Quick Commerce', 'damaged_transit', [[4, 87.5, 'destroyed'], [2, 87.5, 'restock']]), r('Website', 'rto', [[3, 100, 'restock']])]
  it('adds up units and value by channel, reason and outcome', () => {
    const t = totals(rows)
    expect(t.units).toBe(9)
    expect(t.value).toBe(825)
    expect(t.channel).toEqual([['Quick Commerce', { units: 6, value: 525 }], ['Website', { units: 3, value: 300 }]])
    expect(t.reason.map(([k]) => k)).toEqual(['Damaged in transit', 'Courier RTO'])
    expect(Object.fromEntries(t.outcome)).toEqual({ Destroyed: { units: 4, value: 350 }, 'Back in stock': { units: 5, value: 475 } })
  })
})
