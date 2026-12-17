// Made-up POs in the same layouts as the real ones (no real customer data in the repo).
import { describe, expect, it } from 'vitest'
import { blinkitPdfItems, blinkitSheet, poDate, readPo } from '../src/lib/po'
import { customerForStore, guessCustomerNames } from '../src/lib/resolve'

const FOODSTORIES = `FOODSTORIES PRIVATE LIMITED
PURCHASE ORDER
Vendor Address  ATOM FOODS LLP  P.O. Number  :4500000001
SOME ROAD  Date  :  14.10.2026
Delivered By  ATOM FOODS LLP  Payment Terms  :Due in 45 days
SOME ROAD  PO Delivery date  :20.10.2026
Delivery &  FOODSTORIES PRIVATE LIMITED  GST No.  :36AAAAA0000A1ZZ
Billing  FOODSTORIES TEST STORE
Address  SHOP 1, TEST TOWER
HYDERABAD-500001,TELANGANA
Article Code  M  Cost  Value  IGST Amt  Amt
Description of Goods
762497332162  19054000  550.00  10.000  EA  314.29  3,142.90  5.00  %  3,300.05
1000018956  157.15
ATOM EATS CLASSIC
PRETZEL VARIETY
30GX5
745314460736  190  99.00  20.000  EA  56.57  1,131.40  2.50  %  2.50  %  1,187.97
1000012556  540  28.29  28.29
ATOM EATS  00
SALTED MINI STICK 30G
Total  30.000  9,400.10  470.01  9,870.11`

const FOODSQUARE = `Purchase Order
FOOD SQUARE - Landcraft Retail Pvt. Ltd, TEST PARK
BILLING ADDRESS  SHIPPING ADDRESS
FOOD SQUARE TESTNAGAR  ,  Shop 2  FOOD SQUARE TESTNAGAR  ,  Shop 2
Test Rd, Mumbai,W  ,  Maharashtra  ,  400054  Test Rd, Mumbai,W  ,  Maharashtra  ,  400054
GST No :  27AAAAA1111A1ZZ  GST No :  27AAAAA1111A1ZZ
Vendor Name & Address  ATOM FOODS LLP  PO No :  49362
PO Date :  14/10/2026
5  ,  Mumbai  ,  Maharashtra  Delivery Date :  16/10/2026
1  0745314461054  ATOM EATS CARAMEL  190540  24  Unit  120  68.57  1645.68  2.5  2.5  0  1727.96
9054607  CHOCO PRETZELS 30G  00  41.14  41.14  0
0745314461054
2  0745314460729  ATOM EATS SALTED  190590  12  Unit  99  56.57  678.84  2.5  2.5  0  712.78
9041025  PRETZEL MINI KNOTS 30  30  16.97  16.97  0
0745314460729  G
Total  9  186  13745.04`

describe('PO readers', () => {
  it('reads dates in every layout', () => {
    expect(poDate('14.10.2026')).toBe('2026-10-14')
    expect(poDate('02/09/2024')).toBe('2024-09-02')
    expect(poDate('29-05-2026')).toBe('2026-05-29')
    expect(poDate('Oct. 12, 2026, 4:20 p.m.')).toBe('2026-10-12')
  })

  it('Foodstories: both GST layouts, item codes, rates incl. GST, delivery address', () => {
    const r = readPo([{ name: 'po.pdf', text: FOODSTORIES }], 'Revised PO: 4500000001')!
    expect(r.format).toBe('foodstories')
    expect(r).toMatchObject({ po_number: '4500000001', po_date: '2026-10-14', delivery_date: '2026-10-20', revised: true, gstin: '36AAAAA0000A1ZZ', buyer: 'FOODSTORIES TEST STORE' })
    expect(r.ship).toMatchObject({ pin: '500001', city: 'HYDERABAD' })
    expect(r.items.map((i) => [i.qty, i.ean, i.code, i.rate, i.mrp])).toEqual([
      [10, '762497332162', '1000018956', 330, 550],
      [20, '745314460736', '1000012556', 59.4, 99],
    ])
    expect(r.items[0].text).toBe('ATOM EATS CLASSIC PRETZEL VARIETY 30g pack of 5')
    expect(r.items[1].text).toBe('ATOM EATS SALTED MINI STICK 30G')
  })

  it('Food Square 2026: two-column address, wrapped names', () => {
    const r = readPo([{ name: 'po.pdf', text: FOODSQUARE }])!
    expect(r).toMatchObject({ format: 'foodsquare', po_number: '49362', po_date: '2026-10-14', delivery_date: '2026-10-16', buyer: 'FOOD SQUARE TESTNAGAR', gstin: '27AAAAA1111A1ZZ' })
    expect(r.ship).toMatchObject({ name: 'FOOD SQUARE TESTNAGAR', pin: '400054', city: 'Mumbai' })
    expect(r.items.map((i) => [i.text, i.qty, i.ean, i.code, i.rate])).toEqual([
      ['ATOM EATS CARAMEL CHOCO PRETZELS 30G', 24, '745314461054', '9054607', 72],
      ['ATOM EATS SALTED PRETZEL MINI KNOTS 30G', 12, '745314460729', '9041025', 59.4],
    ])
  })

  it('Blinkit: items from the Excel, PO number from its file name', () => {
    const rows = [
      ['#', 'Item Code', 'HSN Code', 'Product UPC', 'Product Description', 'Grammage', 'Basic Cost Price', 'IGST %', 'Landing Rate', 'Quantity', 'MRP'],
      [1, 10329421, '21069099', '762497332315', 'Atom Eats Dill Pickle Potato Chips(Packet)', '60 g', 83.33, 5, 87.5, 31, 125],
    ]
    expect(blinkitSheet(rows)[0]).toMatchObject({ text: 'Atom Eats Dill Pickle Potato Chips 60 g', qty: 31, ean: '762497332315', code: '10329421', rate: 87.5, mrp: 125 })
    const r = readPo([{ name: '35460210002616_20261023_120702.xlsx', rows }])!
    expect(r).toMatchObject({ format: 'blinkit', po_number: '35460210002616' })
  })

  it('returns null for POs it does not know', () => {
    expect(readPo([{ name: 'x.pdf', text: 'PURCHASE ORDER\nSome shop\n1 Chips 10' }])).toBeNull()
  })

  it('Blinkit PDF alone: wrapped rows, split barcode, expiry, PO type', () => {
    const pdf = `Purchase Order
Zomato Hyperpure Private Limited
ZHPL - GS Test Store GS1
Vendor  : ATOM FOODS LLP - MUMBAI  P.O. Number  : 52900000000001
PAN  : XXXXX0000X  Date  : Oct. 21, 2026, 4:20 p.m.
Registered  : Test Road  PO Type  : PO
PO expiry date  : Nov. 10, 2026, 11:59 p.m.
PO delivery date  : Oct. 23, 2026, 11:59 p.m.
Delivered  : Zomato Hyperpure Private Limited  GST No.  : 36AAAAA2222A1ZZ
To  1-2/3, Test Layout, Hyderabad-500001
#  Item  HSN  Produc  Product  Basic
1  102867  2106  745314  Atom Eats  83.33  5.00  0.00  0  4.17  87.50  5  125.00  30.0  437.50
60  9099  460712  Truffle  .
Potato  0
Chips(Pouc  0
h) (40 g)
2  102867  2008  745314  Atom Eats  166.67  5.00  0.00  0  8.33  175.0  5  250.00  30.0  875.00
67  1100  460781  Truffle  .  0
Peanut  0
Namkeen(J  0
ar) (120 g)
Total Amount  1312.50`
    expect(blinkitPdfItems(pdf).map((i) => [i.text, i.qty, i.ean, i.code, i.rate])).toEqual([
      ['Atom Eats Truffle Potato Chips 40 g', 5, '745314460712', '10286760', 87.5],
      ['Atom Eats Truffle Peanut Namkeen 120 g', 5, '745314460781', '10286767', 175],
    ])
    const r = readPo([{ name: '52900000000001_20261021.pdf', text: pdf }])!
    expect(r).toMatchObject({ format: 'blinkit', po_number: '52900000000001', po_date: '2026-10-21', delivery_date: '2026-10-23', expiry_date: '2026-11-10', revised: false, gstin: '36AAAAA2222A1ZZ' })
    expect(readPo([{ name: 'x.pdf', text: pdf.replace('PO Type  : PO', 'PO Type  : Amendment') }])!.revised).toBe(true)
    expect(readPo([{ name: 'Revised PO 5290.pdf', text: pdf }])!.revised).toBe(true)
  })
})

describe('Blinkit PO from Blink Commerce (BCPL feeder warehouses)', () => {
  const pdf = `Purchase Order
BLINK COMMERCE PRIVATE LIMITED
BCPL - Test M1 - Feeder
Vendor  : ATOM FOODS LLP - MUMBAI  P.O. Number  : 50030000000001
PAN  : ACAFA7039D  Date  : Sept. 17, 2026, 11:46 a.m.
Registered  : 1 Test Road,  PO Type  : PO
Currency  : INR
Shipping Spoc Details  Payment Terms  : 15 Days
Delivered  : ATOM FOODS LLP - MUMBAI
PO expiry date  : March 21, 2027, 11:59 p.m.
By
PO delivery  : Dec. 18, 2026, 11:59 p.m.
Address  : 1 Test Road,
date
Mumbai, Maharashtra Mumbai 400014  GST No.  : 27ACAFA7039D1ZP
SPOC  : Some Person
Name
Delivered  : BLINK COMMERCE PRIVATE LIMITED  GST No.  : 27AAAAA1111A1ZB
To  sy. no. 1/2, 3/4,
Reference  :
Test Village ,Bhiwandi Tahashil, ,Maharashtra-
421302
#  Item  HSN  Produc`
  const rows = [['Item Code', 'Product UPC', 'Product Description', 'Grammage', 'Landing Rate', 'Quantity', 'MRP'], ['1', '745314460712', 'Test Chips(Pouch)', '40 g', '87.5', '58', '125']]
  it('reads the buyer, their GSTIN (not ours), dates and delivery address', () => {
    const r = readPo([{ name: 'a.pdf', text: pdf }, { name: '50030000000001_20261217_061653.xlsx', rows }])
    expect(r).toMatchObject({ format: 'blinkit', po_number: '50030000000001', po_date: '2026-09-17', delivery_date: '2026-12-18', expiry_date: '2027-03-21', revised: false,
      buyer: 'BCPL - Test M1 - Feeder', company: 'BLINK COMMERCE PRIVATE LIMITED', gstin: '27AAAAA1111A1ZB',
      ship: { name: 'BCPL - Test M1 - Feeder', city: 'Bhiwandi', state: 'Maharashtra', pin: '421302' } })
    expect(r!.items).toHaveLength(1)
  })
})

describe('customer for a store', () => {
  const c = (id: string, gstin: string, pin = '', active = true) => ({ id, code: id, name: id, phone: null, gstin, billing_city: null, billing_pin: pin, default_channel: null, default_margin: null, active })
  const list = [c('a', 'G1', '1'), c('b', 'G1', '2'), c('x', 'G2'), c('old', 'G1', '', false)]
  const p = (customer_id: string, created_at: string) => ({ customer_id, created_at })
  it('most used, then latest; never another GSTIN or a switched-off customer', () => {
    expect(customerForStore(list, [p('a', '1'), p('b', '2'), p('b', '3')], 'G1', '')?.c.id).toBe('b')
    expect(customerForStore(list, [p('a', '1'), p('b', '2')], 'G1', '')?.c.id).toBe('b')
    expect(customerForStore(list, [p('x', '1'), p('old', '2')], 'G1', '')).toBeNull()
  })
  it('a new store goes by its PIN, or the only customer with that GSTIN, else asks', () => {
    expect(customerForStore(list, [], 'G1', '1')?.c.id).toBe('a')
    expect(customerForStore(list, [], 'G1', '9')).toBeNull()
    expect(customerForStore(list, [], 'G2', '')?.c.id).toBe('x')
    expect(customerForStore(list, [p('a', '1')], '', '')).toBeNull()
  })
  it('never offers a PO form’s own labels as a customer name', () => {
    expect(guessCustomerNames(['Currency : INR', 'SPOC : Raveena Singh', 'Name', 'P.O. to accompany every delivery', 'Colaba outlet'], new Set(), null, new Set())).toEqual(['Colaba outlet'])
  })
})
