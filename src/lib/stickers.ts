// Box stickers for the Dispatch tab: where an order is going (PO store, matched to the team's store list),
// a first split of its products into boxes for the team to adjust, and the A4 sticker pages (one per box).

export interface StickerLine { sku: string; qty: number }
export interface Box { weight_kg: string; lines: StickerLine[] }
export interface Store { id: string; name: string; kind: string; city: string | null; address: string | null; contacts: string | null; facility_id: string | null }
export interface Dest {
  customer_name: string; delivery_name: string | null; delivery_address: string | null; delivery_city: string | null
  delivery_state: string | null; delivery_pin: string | null; delivery_contact: string | null; delivery_phone: string | null
  same_as_billing: boolean; billing_address: string | null; billing_city: string | null; billing_state: string | null; billing_pin: string | null
}

export const SHIP_FROM = {
  name: 'ATOM FOODS LLP - MUMBAI',
  address: '215, BGTA Ganga Premises A3, Mukundrao Ambedkar Rd, Behind Indian Oil Petrol Pump, Wadala Truck Terminal, Wadala East, Mumbai, Maharashtra 400037',
  phone: '+91 89288 78511',
}

const words = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const codes = (s: string | null | undefined) => [...words(s).matchAll(/\b(gs|es|ss)\s?(\d+)\b/g)].map((m) => `${m[1]}${m[2]}`)
// Words every Blinkit store shares, so they say nothing about which one it is.
const COMMON = new Set(['zhpl', 'bcpl', 'zomato', 'hyperpure', 'private', 'limited', 'pvt', 'ltd', 'gs', 'es', 'ss', 'gourmet', 'store', 'super', 'the', 'and', 'facility', 'id',
  // and cities: many stores share one, so a city alone never decides
  'delhi', 'new', 'ncr', 'gurgaon', 'gurugram', 'noida', 'mumbai', 'bengaluru', 'bangalore', 'banglore', 'hyderabad', 'pune', 'sector', 'road', 'nagar'])

/** Where an order goes, as the team says it: the PO's store name without "ZHPL - ", else the city. */
export function placeLabel(o: { delivery_name?: string | null; delivery_city?: string | null; billing_city?: string | null; same_as_billing?: boolean }) {
  const n = (o.delivery_name ?? '').replace(/^\s*(ZHPL|BCPL)\s*-\s*/i, '').trim()
  return n || (o.same_as_billing ? o.billing_city : o.delivery_city ?? o.billing_city) || ''
}

/** The store-list entry for an order, by the place words they share. `sure` only when the store codes
 *  (GS13, ES290…) agree too: otherwise the team must check the match before printing. */
export function matchStore(d: Dest, stores: Store[]): { store: Store; sure: boolean } | null {
  const target = `${d.delivery_name ?? ''} ${d.delivery_address ?? ''} ${d.delivery_city ?? ''}`
  const tWords = new Set(words(target).split(' '))
  const tCodes = codes(d.delivery_name)
  // The PO's store name is exactly a name in the list: that store, for certain.
  const poName = words((d.delivery_name ?? '').replace(/^\s*(ZHPL|BCPL)\s*-\s*/i, ''))
  const same = poName ? stores.filter((s) => words(s.name) === poName) : []
  if (same.length === 1) return { store: same[0], sure: true }
  let best: { store: Store; sure: boolean } | null = null, bestScore = 0, tie = false
  for (const s of stores) {
    const sCodes = codes(s.name)
    const sameCode = sCodes.some((c) => tCodes.includes(c))
    let score = sameCode ? 3 : 0
    const nameWords = new Set(words(d.delivery_name).split(' '))
    for (const w of new Set(words(`${s.name} ${s.facility_id ?? ''}`).split(' '))) {
      if (COMMON.has(w) || sCodes.some((c) => c.endsWith(w))) continue
      // Place words, warehouse codes like B5 / M12, and numbers such as "Sector 65" (only from the PO's store name).
      if ((w.length > 2 && !/^\d+$/.test(w) && tWords.has(w)) || (/^[a-z]\d+$/.test(w) && tWords.has(w)) || (/^\d{1,3}$/.test(w) && nameWords.has(w))) score += 2
    }
    if (score < 2 || (sameCode && score < 5)) continue // a code alone (GS1 is in many cities) is not enough
    const sure = sameCode || !tCodes.length || !sCodes.length
    if (score > bestScore) { best = { store: s, sure }; bestScore = score; tie = false } else if (score === bestScore) tie = true
  }
  return best && !tie ? best : null
}

/** The PO's store name written out the way the stickers say it ("ZHPL - …" → "Zomato Hyperpure Private Limited …"). */
export const fullName = (n: string) => n.replace(/^\s*ZHPL\s*-\s*/i, 'Zomato Hyperpure Private Limited ').replace(/^\s*BCPL\s*-\s*/i, 'Blink Commerce Private Limited ').trim()

/** Suggested number of boxes: the one already saved, else about 30 packs a box. */
export const boxCount = (units: number, saved?: number | null) => Math.max(1, saved || Math.ceil(units / 30))

/** First split: products in order, each box filled to an even share, a product carried over to the next box
 *  only when the box is full. The team adjusts it before printing. */
export function splitBoxes(lines: StickerLine[], n: number): StickerLine[][] {
  const total = lines.reduce((t, l) => t + l.qty, 0)
  const boxes: StickerLine[][] = Array.from({ length: Math.max(1, n) }, () => [])
  const cap = Math.ceil(total / boxes.length)
  let b = 0, room = cap
  for (const l of lines) {
    let left = l.qty
    while (left > 0) {
      if (room === 0 && b < boxes.length - 1) { b++; room = cap }
      const put = b === boxes.length - 1 ? left : Math.min(left, room)
      boxes[b].push({ sku: l.sku, qty: put })
      left -= put; room -= put
    }
  }
  return boxes
}

/** Each product's units across the boxes, against the order. Not zero = something is missing or extra. */
export function differences(order: StickerLine[], boxes: Box[]): { sku: string; order: number; boxed: number }[] {
  const m = new Map<string, { order: number; boxed: number }>()
  for (const l of order) m.set(l.sku, { order: (m.get(l.sku)?.order ?? 0) + l.qty, boxed: m.get(l.sku)?.boxed ?? 0 })
  for (const b of boxes) for (const l of b.lines) m.set(l.sku, { order: m.get(l.sku)?.order ?? 0, boxed: (m.get(l.sku)?.boxed ?? 0) + l.qty })
  return [...m].filter(([, v]) => v.order !== v.boxed).map(([sku, v]) => ({ sku, ...v }))
}

/** "Hot Honey Potato Chips (60 g)" from "Hot Honey Potato Chips - Pack of 1 · 60 g". */
export function shortName(name: string | null | undefined, sku: string) {
  if (!name) return sku
  const [base, size] = name.split(' · ')
  // The Pretzel variety packs are 5 × 30 g. Older orders were saved with one packet's size (30 g), newer ones
  // with the pack's (150 g). Other variety packs (e.g. White, Milk & Dark: 3 packets) keep their own size.
  const five = /pretzels? variety pack/i.test(base) && /^(30|150)\s*g$/i.test(size?.trim() ?? '')
  const shown = five ? '150 g – 5 × 30 g' : size?.trim()
  return `${base.replace(/\s*-\s*Pack of 1$/i, '').trim()}${shown ? ` (${shown})` : ''}`
}

const esc = (s: string | number | null | undefined) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const lines = (s: string | null | undefined) => esc(s).split(/\n+/).filter(Boolean).join('<br>')

/** One A4 sheet per box: what's in the box on the top half, the addresses on the bottom half, with a dashed
 *  line between them to fold or perforate along. The bottom half repeats the PO and box number. */
export function stickerPages(o: { order_no: string; po_number: string | null; invoice_no: string | null }, boxes: Box[],
  to: { name: string; address: string; contacts: string; facility_id?: string | null }, names: Map<string, string>, logo: string) {
  const contactLines = esc(to.contacts).split(/\n+/).map((l) => l.trim()).filter(Boolean)
  const contacts = contactLines.map((l) => `<div>☎ ${l}</div>`).join('')
  const pages = boxes.map((b, i) => {
    const pcs = b.lines.reduce((t, l) => t + l.qty, 0)
    const box = `BOX ${i + 1}/${boxes.length}`
    return `<section class="page">
<div class="half top${b.lines.length > 8 ? ' many' : ''}">
  <header><img src="${esc(logo)}" alt=""><div class="box">${box}</div></header>
  <div class="po">PO: ${esc(o.po_number ?? '—')}</div>
  <div class="meta">Invoice: ${esc(o.invoice_no ?? '—')} &nbsp;·&nbsp; ${esc(o.order_no)}</div>
  <div class="qty">Qty: ${pcs} PCS${b.weight_kg ? ` &nbsp;|&nbsp; Total Weight: ${esc(b.weight_kg)} kg` : ''}</div>
  <ol>${b.lines.map((l) => `<li><b>${esc(names.get(l.sku) ?? l.sku)} (${l.qty} Pcs)</b></li>`).join('')}</ol>
</div>
<div class="cut"></div>
<div class="half bottom">
  <div class="again">PO: ${esc(o.po_number ?? '—')} &nbsp;·&nbsp; ${box}</div>
  <h3>Delivery Address:</h3>
  <p class="to"><b>${esc(to.name)}</b>${to.facility_id ? ` (Facility ID: ${esc(to.facility_id)})` : ''}<br>${lines(to.address)}</p>
  ${contacts ? `<div class="contacts${contactLines.length > 5 ? ' two' : ''}">${contacts}</div>` : ''}
  <h3>Shipping From:</h3>
  <p class="from"><b>${esc(SHIP_FROM.name)}</b><br>${esc(SHIP_FROM.address)}<br>☎ ${esc(SHIP_FROM.phone)}</p>
</div>
</section>`
  })
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(o.order_no)} box stickers</title><style>
@page { size: A4; margin: 8mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
.page { height: 281mm; display: flex; flex-direction: column; page-break-after: always; break-after: page; }
.page:last-child { page-break-after: auto; break-after: auto; }
.half { height: 140mm; overflow: hidden; padding: 3mm 5mm; }
.cut { border-top: 1.5px dashed #000; height: 0; }
header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #000; padding-bottom: 2mm; }
header img { height: 16mm; }
.box { font-size: 30pt; font-weight: 800; }
.po { font-size: 26pt; font-weight: 800; margin-top: 3mm; }
.meta { font-size: 12pt; }
.qty { font-size: 18pt; font-weight: 700; margin-top: 2mm; }
ol { font-size: 16pt; margin: 2mm 0; padding-left: 9mm; line-height: 1.3; }
.many ol { columns: 2; column-gap: 8mm; font-size: 13pt; }
.again { font-size: 13pt; font-weight: 700; margin-bottom: 2mm; }
h3 { font-size: 14pt; margin: 3mm 0 1mm; text-decoration: underline; }
.to { font-size: 19pt; margin: 0; line-height: 1.25; }
.contacts { font-size: 16pt; font-weight: 700; margin-top: 2mm; line-height: 1.3; }
.contacts.two { columns: 2; column-gap: 6mm; font-size: 14pt; }
.from { font-size: 14pt; margin: 0; line-height: 1.25; }
</style></head><body>${pages.join('\n')}</body></html>`
}
