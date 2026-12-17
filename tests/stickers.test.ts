import { describe, expect, it } from 'vitest'
import { differences, fullName, matchStore, placeLabel, shortName, splitBoxes, stickerPages, type Dest, type Store } from '../src/lib/stickers'

const dest = (x: Partial<Dest>): Dest => ({ customer_name: 'Zomato Hyperpure Pvt Ltd', delivery_name: null, delivery_address: null, delivery_city: null, delivery_state: null,
  delivery_pin: null, delivery_contact: null, delivery_phone: null, same_as_billing: false, billing_address: null, billing_city: null, billing_state: null, billing_pin: null, ...x })
const store = (name: string, city = 'NCR'): Store => ({ id: name, name, kind: 'store', city, address: null, contacts: '1. A - 999', facility_id: null })
const stores = [store('GS UP-NCR Noida Sector 4 GS3'), store('Gourmet Store – Sector 49, Gurugram (GS3)'), store('GS Delhi Vasant Kunj GS8'), store('Gurgaon Sector 65'), store('Gurgaon Sector 49'), { ...store('Bangalore B5 (Facility ID: 5397)'), kind: 'warehouse', facility_id: '5397' }, store('Green park'), store('GS Gurgaon Golf Course GS1'), store('UP-NCR Gaur City GS1'), store('HSR', 'BLR'),
  { ...store('Faridabad (Facility ID: 5096)'), kind: 'warehouse', facility_id: '5096' }]

describe('placeLabel', () => {
  it('shows the PO store without ZHPL', () => expect(placeLabel({ delivery_name: 'ZHPL - ES Delhi Vasant Kunj ES290' })).toBe('ES Delhi Vasant Kunj ES290'))
  it('falls back to the city', () => expect(placeLabel({ delivery_name: null, delivery_city: 'Pune' })).toBe('Pune'))
})

describe('matchStore', () => {
  const m = (name: string, city?: string) => matchStore(dest({ delivery_name: name, delivery_city: city ?? null }), stores)
  it('matches by place words', () => expect(m('ZHPL - GS Delhi Green Park GS13')?.store.name).toBe('Green park'))
  it('a one-word store name is enough', () => expect(m('ZHPL - GS Bengaluru HSR GS2')?.store.name).toBe('HSR'))
  it('uses the code to tell same-code stores apart', () => expect(m('ZHPL - GS UP-NCR Gaur City GS1')).toEqual({ store: stores.find((x) => x.name === 'UP-NCR Gaur City GS1'), sure: true }))
  it('same place, different code: a match the team must check', () => expect(m('ZHPL - ES Delhi Vasant Kunj ES290')).toEqual({ store: stores.find((x) => x.name === 'GS Delhi Vasant Kunj GS8'), sure: false }))
  it('matches a feeder warehouse', () => expect(m('BCPL - Faridabad Feeder', 'Faridabad')?.store.facility_id).toBe('5096'))
  it('sector numbers and warehouse codes count', () => {
    expect(m('ZHPL - GS Gurgaon Sector 65 GS4')?.store.name).toBe('Gurgaon Sector 65')
    expect(m('BLINK COMMERCE PRIVATE LIMITED Bengaluru B5 Feeder Warehouse')?.store.facility_id).toBe('5397')
  })
  it('the same name as the list is a sure match', () => expect(m('ZHPL - GS UP-NCR Noida Sector 4 GS3')).toEqual({ store: stores[0], sure: true }))
  it('finds nothing rather than guessing', () => expect(m('ZHPL - ES Bengaluru Hulimavu ES199')).toBeNull())
  it('a city alone is not enough', () => expect(m('ZHPL - ES Delhi Kalkaji ES362')).toBeNull())
})

describe('boxes', () => {
  it('splits evenly, keeping products together where it can', () => {
    expect(splitBoxes([{ sku: 'A', qty: 26 }, { sku: 'B', qty: 8 }, { sku: 'C', qty: 5 }], 2)).toEqual([[{ sku: 'A', qty: 20 }], [{ sku: 'A', qty: 6 }, { sku: 'B', qty: 8 }, { sku: 'C', qty: 5 }]])
    expect(splitBoxes([{ sku: 'A', qty: 3 }], 1)).toEqual([[{ sku: 'A', qty: 3 }]])
  })
  it('spots missing and extra units', () => {
    expect(differences([{ sku: 'A', qty: 10 }, { sku: 'B', qty: 2 }], [{ weight_kg: '', lines: [{ sku: 'A', qty: 9 }] }, { weight_kg: '', lines: [{ sku: 'B', qty: 3 }] }]))
      .toEqual([{ sku: 'A', order: 10, boxed: 9 }, { sku: 'B', order: 2, boxed: 3 }])
  })
})

describe('sticker pages', () => {
  it('one sheet per box: contents on top, addresses below, with PO, box x/y, pieces and call signs', () => {
    const html = stickerPages({ order_no: 'ORD-1', po_number: '354602', invoice_no: 'AT/1' }, [{ weight_kg: '7', lines: [{ sku: 'A', qty: 20 }] }, { weight_kg: '5', lines: [{ sku: 'B', qty: 5 }] }],
      { name: 'Zomato <Hyperpure>', address: 'Shed 2\nNew Delhi 110070', contacts: 'Soham - 790' }, new Map([['A', 'Hot Honey Potato Chips (60 g)']]), 'logo.png')
    expect(html.match(/class="page"/g)).toHaveLength(2)
    expect(html.match(/class="half top/g)).toHaveLength(2)
    expect(html.match(/class="half bottom/g)).toHaveLength(2)
    expect(html).toContain('<div>☎ Soham - 790</div>')
    expect(html).toContain('BOX 2/2')
    expect(html).toContain('Qty: 20 PCS &nbsp;|&nbsp; Total Weight: 7 kg')
    expect(html).toContain('<b>Hot Honey Potato Chips (60 g) (20 Pcs)</b>')
    expect(html).toContain('Zomato &lt;Hyperpure&gt;')
    expect(html).toContain('ATOM FOODS LLP - MUMBAI')
  })
  it('full store names', () => expect(fullName('ZHPL - ES Delhi Vasant Kunj ES290')).toBe('Zomato Hyperpure Private Limited ES Delhi Vasant Kunj ES290'))
  it('short names', () => expect(shortName('Hot Honey Potato Chips - Pack of 1 · 60 g', 'X')).toBe('Hot Honey Potato Chips (60 g)'))
  it('variety packs show the whole pack (5 × 30 g = 150 g), not one packet', () => {
    expect(shortName('Spicy Pretzels Variety Pack - Pack of 1 · 30 g', 'X')).toBe('Spicy Pretzels Variety Pack (150 g – 5 × 30 g)')
    expect(shortName('Choco Pretzel Variety Pack - Pack of 3 · 30 g', 'X')).toBe('Choco Pretzel Variety Pack - Pack of 3 (150 g – 5 × 30 g)')
    expect(shortName('Spicy Pretzels Variety Pack - Pack of 1 · 150 g', 'X')).toBe('Spicy Pretzels Variety Pack (150 g – 5 × 30 g)')
    expect(shortName('Variety Pack - White, Milk & Dark Chocolate Dipped Pretzels (Pack of 3) · 30 g', 'X')).toBe('Variety Pack - White, Milk & Dark Chocolate Dipped Pretzels (Pack of 3) (30 g)')
    expect(shortName('Hot Honey Potato Chips · 60 g', 'X')).toBe('Hot Honey Potato Chips (60 g)')
  })
})
