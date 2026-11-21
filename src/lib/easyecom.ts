// The files Easy Ecom takes in, built from Hub orders. Column names and order follow Easy Ecom's
// own templates exactly (sample_order_import_format.csv, uploadOrderItemTemplate.csv, the
// "Add Wholesale Orders in Bulk" template, createCustomerTemplate.csv, create_product_template.csv
// and the team's "Combo Product" sheet).
import { isBulkPack } from './match'

export interface EeLine {
  line_no: number; sku: string; qty: number; rate: number | null; value: number; mrp: number | null
  ean: string | null; gst_rate: number | null; hsn: string | null; tally_name: string | null; product_name: string | null
}
export interface EeCustomer { code: string; ee_customer_code: string | null; in_easy_ecom: boolean }
export interface EeOrder {
  id: string; order_no: string; order_date: string; channel: string; stage: string; salesperson_id: string | null
  customer_id: string | null; customer_name: string; contact_name: string | null; phone: string | null; email: string | null; gstin: string | null; fssai: string | null
  billing_address: string | null; billing_city: string | null; billing_state: string | null; billing_pin: string | null
  same_as_billing: boolean; delivery_name: string | null; delivery_address: string | null; delivery_city: string | null; delivery_state: string | null
  delivery_pin: string | null; delivery_gstin: string | null; delivery_phone: string | null
  po_number: string | null; po_date: string | null; payment_type: string | null; payment_terms: string | null; notes: string | null
  invoice_no: string | null; invoice_date: string | null; invoice_value: number | null; shared_with: string | null
  dispatch_date: string | null; courier: string | null; tracking_no: string | null; ee_uploaded_at: string | null; ee_file_at?: string | null; estimate_value: number
  shipping_charge: number
  packaging_charge: number
  order_lines: EeLine[]
  customer: EeCustomer | null
}

/** One cell → CSV text, quoted only when needed, like Easy Ecom's own files. New lines become ", ". */
const cell = (v: unknown) => {
  const t = String(v ?? '').replace(/\r?\n/g, ', ')
  return /[",]|^\s|\s$/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'

/** The address the parcel went to. */
export function shipTo(o: EeOrder) {
  return o.same_as_billing || !o.delivery_address
    ? { name: o.customer_name, address: o.billing_address, city: o.billing_city, state: o.billing_state, pin: o.billing_pin, phone: o.phone }
    : { name: o.delivery_name || o.customer_name, address: o.delivery_address, city: o.delivery_city, state: o.delivery_state, pin: o.delivery_pin, phone: o.delivery_phone || o.phone }
}

/** September's B2B orders went into Easy Ecom as "B2B/<Tally invoice no.>". */
export const referenceFor = (o: EeOrder) => (o.invoice_no ? `B2B/${o.invoice_no}` : o.order_no)

const price = (n: number | null | undefined) => (n == null ? '' : Number(n).toFixed(2))

// ---------- What would stop an order going in the evening upload ----------
// Orders go to Easy Ecom as Shipped retail orders (Importing Wizard): stock comes off at once, no customer
// code is needed (the name, address and GSTIN go in the file), and only orders that have left count.
/** Custom products (a CUSTOM-… code) are never sent to Easy Ecom: no stock is kept for them there (Jay, 21 Nov). */
export const isCustom = (sku: string) => sku.startsWith('CUSTOM-')
/** The lines that go to Easy Ecom. An order with none of them (custom items only) has nothing to upload. */
export const eeLines = (o: { order_lines: EeLine[] }) => o.order_lines.filter((l) => !isCustom(l.sku))
export const customOnly = (o: { order_lines: EeLine[] }) => o.order_lines.length > 0 && !eeLines(o).length

export function problems(o: EeOrder, eeSkus: Set<string>): string[] {
  const p: string[] = []
  if (!['dispatched', 'delivered'].includes(o.stage)) p.push('Not dispatched yet')
  const bad = eeLines(o).filter((l) => !eeSkus.has(l.sku)).map((l) => l.sku)
  if (bad.length) p.push(`Not in Easy Ecom: ${bad.join(', ')}`)
  if (!o.invoice_no && o.channel !== 'FOC') p.push('No invoice') // FOC samples have no invoice
  if (!shipTo(o).pin) p.push('No PIN')
  return p
}

// ---------- 1. Wholesale bulk (+ → Add Wholesale Orders in Bulk) ----------
// Exactly Easy Ecom's bulkOrdersTemplate.csv. Like its sample, dates and barcodes start with ` so Excel
// doesn't change them. Payment is only Prepaid or COD here: credit, cheque and FOC orders go as Prepaid.
// EAN stays empty: Easy Ecom refuses a row that has both a SKU and an EAN ("provide only one").
export const WHOLESALE_HEAD = ['CustomerCode*', 'ReferenceNum*', 'OrderItemId', 'Sku*', 'Quantity*', 'Price', 'OrderDate*', 'PaymentMode', 'EAN', 'MRP']

export function wholesaleRows(orders: EeOrder[]): unknown[][] {
  const rows: unknown[][] = [WHOLESALE_HEAD]
  for (const o of orders) for (const l of o.order_lines) {
    rows.push([o.customer?.ee_customer_code ?? '', referenceFor(o), `${o.order_no}-${l.line_no}`, l.sku, l.qty, price(l.rate),
      `\`${o.invoice_date ?? o.order_date}`, o.payment_type === 'COD' ? 'COD' : 'Prepaid', '', isBulkPack(l.product_name) ? '' : price(l.mrp)])
  }
  return rows
}

// ---------- 2. The evening upload: Orders → Importing Wizard → Format EasyEcom → Import Order As "Shipped" ----------
export const OFFLINE_HEAD = ['Channel Name*', 'Sale Order Item Code*', 'Display Order Code*', 'Total Price*', 'Shipping Charges', 'Gift Wrap Charges', 'Total Discount',
  'Packet Number*', 'Date("YYYY-MM-DD")*', 'Item SKU Code*', 'Market Shipped*', 'Shipping provider', 'Shipping Address Name', 'Shipping Address Phone', 'Email',
  'Shipping Address Line 1', 'Shipping Address Line 2', 'Shipping Address City', 'Shipping Address State', 'Shipping Address Country', 'Shipping Address Pincode*',
  'Shipping Country Code', 'Billing Address Name', 'Billing Address Line 1', 'Billing Address Line 2', 'Billing Address City', 'Billing Address State',
  'Billing Address Country', 'Billing Address Pincode', 'Billing Address Phone', 'Invoice Code', 'Tracking Number', 'Payment Type*', 'Shipping Method',
  'Buyer GST Number', 'Use Default Currency(Yes/No)', 'Collectable Amount']

/** This import only knows COD, Prepaid and FOC. Credit and cheque orders are already paid for or billed, so Prepaid. */
const offlinePayment = (t: string | null) => (t === 'COD' ? 'COD' : t === 'FOC' ? 'FOC' : 'Prepaid')

/** The import has no quantity column: each row is one unit, so 10 packs = 10 rows with their own item code. */
/** Easy Ecom wants a phone of at most 10 characters: the last 10 digits ("+91 98194 55288" → 9819455288). */
export const phone10 = (p: string | null | undefined) => { const d = (p ?? '').replace(/\D/g, ''); return d.length > 10 ? d.slice(-10) : d }
/** An AWB is letters and digits only; text like "SELF COLLECTED" (no digits) is not one, so it's left out. */
export const awbOf = (t: string | null | undefined) => { const a = (t ?? '').replace(/[^0-9A-Za-z]/g, ''); return /\d/.test(a) ? a : '' }

export function offlineRows(orders: EeOrder[]): unknown[][] {
  const rows: unknown[][] = [OFFLINE_HEAD]
  // Easy Ecom refuses the same AWB on two orders in one file (one Porter trip for two orders): leave it out then.
  const awbOrders = new Map<string, Set<string>>()
  for (const o of orders) { const a = awbOf(o.tracking_no); if (a) awbOrders.set(a, (awbOrders.get(a) ?? new Set()).add(o.order_no)) }
  for (const o of orders) {
    const awb = awbOf(o.tracking_no)
    const tracking = awb && awbOrders.get(awb)!.size === 1 ? awb : ''
    const s = shipTo(o)
    const pay = offlinePayment(o.payment_type)
    // One row per product line: Packet Number is the quantity (Easy Ecom support, 4 Nov) and Total Price
    // the line's value. Shipping and packaging charges stay in the Hub and Tally: never sent to Easy Ecom.
    for (const l of eeLines(o)) {
      const total = price((l.rate ?? 0) * l.qty)
      rows.push(['Offline', `\`${o.order_no}-${l.line_no}`, o.order_no, total, '', '', '', l.qty, o.order_date, l.sku, 'N', o.courier ?? '',
        s.name, phone10(s.phone), o.email ?? '', s.address ?? '', '', s.city ?? '', s.state ?? '', 'India', s.pin ?? '', '',
        o.customer_name, o.billing_address ?? '', '', o.billing_city ?? '', o.billing_state ?? '', 'India', o.billing_pin ?? '', phone10(o.phone),
        o.invoice_no ?? '', tracking, pay, '', o.gstin ?? '', 'Yes', pay === 'COD' ? total : ''])
    }
  }
  return rows
}

// ---------- 3. One item file per order (B2B order screen → upload items) ----------
export const ITEM_HEAD = ['Sku', 'Quantity', 'Price', 'EAN']
export const itemRows = (o: EeOrder): unknown[][] => [ITEM_HEAD, ...o.order_lines.map((l) => [l.sku, l.qty, price(l.rate), ''])] // SKU only, as above

// ---------- 4. New customers (Easy Ecom createCustomerTemplate.csv) ----------
export const CUSTOMER_HEAD = ['Company Name', 'Email', 'Password', 'Tax Identification Number', 'Ship To GSTIN', 'Contact Number', 'Country', 'Billing_Name',
  'Billing_State', 'Billing_Street', 'Billing_City', 'Billing_Postal Code', 'Currency', 'Description', 'Dispatch_Name', 'Dispatch_Company_Name', 'Dispatch_State',
  'Dispatch_Street', 'Dispatch_City', 'Dispatch_Postal Code', 'Invoice_Group_Id', 'Shelf_Life', 'TCS Rate(Only for Indian Clients)', 'ERP CUSTOMER ID', 'Dl Number',
  'Dl Expiry', 'Fssai Number', 'Fssai Expiry', 'Route Code', 'B2B Order Validity (days)', 'Send Email Upon Invoice Generation', 'Cancel if partially fulfilled (Yes/No)',
  'Recipient Emails']

/** Customers on these orders that Easy Ecom doesn't know yet (one row each). */
export function newCustomerRows(orders: EeOrder[]): unknown[][] {
  const rows: unknown[][] = [CUSTOMER_HEAD]
  const seen = new Set<string>()
  for (const o of orders) {
    if (!o.customer || o.customer.in_easy_ecom || o.customer.ee_customer_code || seen.has(o.customer_id!)) continue
    seen.add(o.customer_id!)
    const s = shipTo(o)
    // The team's existing sheet uses dummy@gmail.com / 1234 when there is no email (Easy Ecom wants both).
    rows.push([o.customer_name, o.email || 'dummy@gmail.com', 1234, o.gstin ?? '', o.delivery_gstin ?? '', o.phone ?? '', 'India', o.customer_name,
      o.billing_state ?? '', o.billing_address ?? '', o.billing_city ?? '', o.billing_pin ?? '', 'Indian Rupee', '', s.name, o.customer_name, s.state ?? '', s.address ?? '',
      s.city ?? '', s.pin ?? '', '', '', '', o.customer.code, '', '', o.fssai ?? '', '', '', '', '', '', o.email ?? ''])
  }
  return rows
}

// ---------- 5. New products (Easy Ecom create_product_template.csv) ----------
// Laid out like the team's own past uploads: brand Atom Eats, Model Number = SKU, Material Type
// "Finished", GST as "GST5", no barcode (Easy Ecom keeps none).
export interface NewProduct {
  sku: string; name: string; mrp: number | null; size: string | null; gst_rate: number | null; image_url: string | null
  cost: number | null; weight_g: number | null; length_cm: number | null; height_cm: number | null; width_cm: number | null
  parts: { sku: string; qty: number }[]
}
export const PRODUCT_HEAD = ['Brand*', 'Category*', 'Model Name', 'Model Number*', 'Description', 'Manufacturer Description', 'EAN|UPC', 'SKU*', 'Parent SKU',
  'Material Type*', 'IS_MPS', 'Mrp', 'Cost*', 'Weight(gms)', 'Length(cms)', 'Height(cms)', 'Width(cms)', 'Primary Image URL', 'Product Tax Code', 'Color', 'Size',
  'AccountingSKU', 'AccountingUnit', 'Flammable*', 'ProductTaxRule*', 'CESS', 'DBK Rate', 'DBK Serial Number']

const n = (v: number | null | undefined) => (v == null ? '' : v)
export const isComboProduct = (p: NewProduct) => p.parts.length > 0

/** What still stops a new product from going in the file. */
export function productGaps(p: NewProduct): string[] {
  const g: string[] = []
  if (p.sku.startsWith('CUSTOM-')) g.push('SKU')
  if (p.cost == null) g.push('Cost')
  if (p.mrp == null) g.push('MRP')
  return g
}

export function productRows(ps: NewProduct[]): unknown[][] {
  return [PRODUCT_HEAD, ...ps.map((p) => ['Atom Eats', isComboProduct(p) ? 'Combo Pack' : 'Snacks', p.name, p.sku, '', '', '', p.sku, '', 'Finished', 'No',
    n(p.mrp), n(p.cost), n(p.weight_g), n(p.length_cm), n(p.height_cm), n(p.width_cm), p.image_url ?? '', '', '', p.size ?? '', '', '', 'No',
    `GST${p.gst_rate ?? 5}`, 0, '', ''])]
}

// ---------- 6. Virtual combos (Easy Ecom's Virtual Combo / Combo Product sheet: each component as SKU&qty) ----------
// Easy Ecom treats every combo, gift box and "pack of 3" as a virtual combo: SPK03 = SPK01&3.
// The template has 20 component columns; Easy Ecom's own export adds more when a box has more (ALLIN01 has 23).
const comboHead = (n: number) => ['PARENT SKU', ...Array.from({ length: Math.max(20, n) }, (_, i) => `Component ${i + 1} - SKU`)]
export const COMBO_HEAD = comboHead(20)

export function comboRows(ps: NewProduct[]): unknown[][] {
  const combos = ps.filter(isComboProduct)
  const n = Math.max(20, ...combos.map((p) => p.parts.length))
  return [comboHead(n), ...combos.map((p) => {
    const parts = p.parts.map((c) => `${c.sku}&${c.qty}`)
    return [p.sku, ...parts, ...Array(n - parts.length).fill('')]
  })]
}

// ---------- 7. Easy Ecom's Customer Master export → codes for the Hub ----------
/** One entry per customer code (the export has a Billing and a Dispatch row each). */
export function customerMasterCodes(rows: Record<string, unknown>[]): { code: string; name: string; gstin: string }[] {
  const seen = new Map<string, { code: string; name: string; gstin: string }>()
  for (const r of rows) {
    const code = String(r.Customer_Code ?? '').trim()
    if (code && !seen.has(code)) seen.set(code, { code, name: String(r.Company_Name ?? '').trim(), gstin: String(r.Gst_Number ?? '').trim() })
  }
  return [...seen.values()]
}

// ---------- 8. Master list (one row per product line) ----------
export function masterRows(orders: EeOrder[], people: Map<string, string>): Record<string, unknown>[] {
  return orders.flatMap((o) => {
    const s = shipTo(o)
    return o.order_lines.map((l) => ({
      'Order no.': o.order_no, 'Order date': o.order_date, 'Channel': o.channel, 'Salesperson': people.get(o.salesperson_id ?? '') ?? '', 'Stage': o.stage,
      'Customer': o.customer_name, 'Customer code': o.customer?.code ?? '', 'Easy Ecom code': o.customer?.ee_customer_code ?? '', 'GSTIN': o.gstin ?? '',
      'Billing address': [o.billing_address, o.billing_city, o.billing_state, o.billing_pin].filter(Boolean).join(', '),
      'Delivery address': [s.name, s.address, s.city, s.state, s.pin].filter(Boolean).join(', '),
      'PO no.': o.po_number ?? '', 'PO date': o.po_date ?? '', 'Payment': o.payment_type ?? '', 'Terms': o.payment_terms ?? '',
      'SKU': l.sku, 'Product': l.product_name ?? '', 'Tally item': l.tally_name ?? '', 'HSN': l.hsn ?? '', 'Qty': l.qty, 'Rate (incl. GST)': l.rate ?? '',
      'GST %': l.gst_rate ?? '', 'Line value': Number(l.value), 'MRP': isBulkPack(l.product_name) ? '' : l.mrp ?? '',
      'Shipping (order)': l === o.order_lines[0] ? Number(o.shipping_charge) || '' : '',
      'Packaging (order)': l === o.order_lines[0] ? Number(o.packaging_charge) || '' : '',
      'Invoice no.': o.invoice_no ?? '', 'Invoice date': o.invoice_date ?? '', 'Invoice value': o.invoice_value ?? '',
      'Dispatch date': o.dispatch_date ?? '', 'Courier': o.courier ?? '', 'Tracking': o.tracking_no ?? '', 'In Easy Ecom': o.ee_uploaded_at ? 'Yes' : 'No',
    }))
  })
}

/** Easy Ecom takes under 2,000 rows per upload (one row per product line). Splits the orders into files of
 *  at most `max` rows, each order whole (biggest first, so the parts stay few). Rarely more than one file now. */
export const MAX_ROWS = 1900
export const rowsOf = (o: EeOrder) => eeLines(o).length
export function batches(orders: EeOrder[], max = MAX_ROWS): EeOrder[][] {
  const parts: { rows: number; orders: EeOrder[] }[] = []
  for (const o of [...orders].sort((a, b) => rowsOf(b) - rowsOf(a))) {
    const n = rowsOf(o)
    const p = parts.find((x) => x.rows + n <= max)
    if (p) { p.rows += n; p.orders.push(o) } else parts.push({ rows: n, orders: [o] })
  }
  return parts.map((p) => p.orders.sort((a, b) => a.order_no.localeCompare(b.order_no)))
}

/** Orders already in Easy Ecom according to its sales report (a CSV): our order number as the Reference
 *  Code (Shipped uploads), or our invoice number inside MP Ref No / Reference Code (entered there as B2B). */
export function inSalesReport(orders: EeOrder[], rows: Record<string, string>[]): EeOrder[] {
  const refs = new Set<string>()
  for (const r of rows) for (const k of ['Reference Code', 'MP Ref No']) if (r[k]) refs.add(r[k].replace(/[`'\s]/g, '').toUpperCase())
  const inv = (o: EeOrder) => (o.invoice_no ?? '').toUpperCase().replace(/\s/g, '')
  return orders.filter((o) => refs.has(o.order_no.toUpperCase()) || (inv(o).length >= 5 && (refs.has(inv(o)) || refs.has(`B2B/${inv(o)}`))))
}
