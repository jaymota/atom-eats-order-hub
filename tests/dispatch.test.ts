import { describe, expect, it } from 'vitest'
import { HEAD, dispatchRows, toCheck, toCsv, type DispatchOrder } from '../supabase/functions/_shared/dispatch'

const o = (x: Partial<DispatchOrder>): DispatchOrder => ({ order_no: 'TEST-1', channel: 'Quick Commerce', stage: 'dispatched', customer_name: 'Zomato', same_as_billing: false, delivery_name: 'ZHPL - GS Pune GS2',
  po_number: '123', po_date: '2026-12-01', po_expiry: '2026-12-10', invoice_no: 'AT/1', invoice_date: '2026-12-02', invoice_value: 100, estimate_value: 99.5, dispatch_date: '2026-12-03', courier: 'DTDC', tracking_no: 'D1', ...x })

describe('dispatch sheet', () => {
  it('says what needs checking', () => {
    expect(toCheck(o({}))).toBe('')
    expect(toCheck(o({ tracking_no: ' ' }))).toBe('No tracking')
    expect(toCheck(o({ tracking_no: null, courier: 'Customer pickup' }))).toBe('')
    expect(toCheck(o({ stage: 'invoiced', dispatch_date: null, tracking_no: null }))).toBe('Not dispatched')
    expect(toCheck(o({ invoice_value: 150, dispatch_date: '2026-12-11' }))).toBe('Invoice ≠ order value (99.5), Dispatched after PO expiry')
  })
  it('leaves out FOC and unfinished orders, newest first, and tidies text', () => {
    const r = dispatchRows([o({}), o({ order_no: 'TEST-2', dispatch_date: '2026-12-05', tracking_no: 'A\tB' }), o({ channel: 'FOC' }), o({ stage: 'cancelled' }), o({ stage: 'planned' })], 'now')
    expect(r.map((x) => x[13])).toEqual(['TEST-2', 'TEST-1'])
    expect(r[0][11]).toBe('A B')
    expect(r[0][7]).toBe('GS Pune GS2')
    expect(r[0]).toHaveLength(HEAD.length)
  })
  it('quotes commas in the CSV', () => expect(toCsv([['a,b', 'c"d', 1]])).toBe('"a,b","c""d",1'))
})
