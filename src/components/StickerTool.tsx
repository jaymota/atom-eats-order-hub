// Box stickers (Dispatch tab): who it goes to (PO address + the store list's contacts), how the products are
// split into boxes (prefilled, the team adjusts), then A4 pages, one per box, to print or save as PDF.
// Anything uncertain or changed by hand has to be ticked as checked before printing.
import { useEffect, useMemo, useState } from 'react'
import { Button, Card, ErrorBox, Input } from './ui'
import { boxCount, differences, fullName, matchStore, shortName, splitBoxes, stickerPages, type Box, type Dest, type Store } from '../lib/stickers'
import { supabase } from '../lib/supabase'

const LOGO = 'https://atomeats.com/cdn/shop/files/AtomEats_Logo.png?v=1729704984&width=320'

interface Order extends Dest {
  id: string; order_no: string; po_number: string | null; invoice_no: string | null; boxes: number | null
  order_lines: { line_no: number; sku: string; qty: number; product_name: string | null }[]
}
interface To { name: string; address: string; contacts: string }

const addressOf = (o: Order) => (o.same_as_billing
  ? [o.billing_address, [o.billing_city, o.billing_state, o.billing_pin].filter(Boolean).join(', ')]
  : [o.delivery_address, [o.delivery_city, o.delivery_state, o.delivery_pin].filter(Boolean).join(', ')]).filter(Boolean).join('\n')

export default function StickerTool({ orderId, onClose, onSaved }: { orderId: string; onClose: () => void; onSaved: (boxes: number) => void }) {
  const [o, setO] = useState<Order | null>(null)
  const [stores, setStores] = useState<Store[]>([])
  const [to, setTo] = useState<To>({ name: '', address: '', contacts: '' })
  const [first, setFirst] = useState<To | null>(null) // what was prefilled, to spot hand changes
  const [boxes, setBoxes] = useState<Box[]>([])
  const [n, setN] = useState('1')
  const [weight, setWeight] = useState('')
  const [checked, setChecked] = useState(false)
  const [saveStore, setSaveStore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([
      supabase.from('orders').select(`id, order_no, po_number, invoice_no, boxes, customer_name, delivery_name, delivery_address, delivery_city, delivery_state, delivery_pin,
        delivery_contact, delivery_phone, same_as_billing, billing_address, billing_city, billing_state, billing_pin, order_lines(line_no, sku, qty, product_name)`).eq('id', orderId).single(),
      supabase.from('stores').select('id, name, kind, city, address, contacts, facility_id'),
      supabase.from('dispatch_stickers').select('boxes, to_name, to_address, to_contacts, checked').eq('order_id', orderId).maybeSingle(),
    ]).then(([a, b, c]) => {
      if (a.error) { setError(a.error.message); return }
      const ord = a.data as unknown as Order
      ord.order_lines.sort((x, y) => x.line_no - y.line_no)
      setO(ord); setStores((b.data ?? []) as Store[])
      const saved = c.data as { boxes: Box[]; to_name: string | null; to_address: string | null; to_contacts: string | null; checked: boolean } | null
      if (saved) {
        // Saved without contacts (e.g. before the store was matched): take them from the store list now.
        const t = { name: saved.to_name ?? '', address: saved.to_address ?? '', contacts: saved.to_contacts || matchStore(ord, (b.data ?? []) as Store[])?.store.contacts || '' }
        setTo(t); setFirst(t); setBoxes(saved.boxes); setN(String(saved.boxes.length)); setChecked(saved.checked)
        setWeight(saved.boxes.every((x) => x.weight_kg === saved.boxes[0]?.weight_kg) ? saved.boxes[0]?.weight_kg ?? '' : '')
        return
      }
      const m = matchStore(ord, (b.data ?? []) as Store[])
      const contacts = m?.store.contacts ?? [ord.delivery_contact, ord.delivery_phone].filter(Boolean).join(' - ')
      const t = { name: fullName(ord.delivery_name || ord.customer_name), address: addressOf(ord), contacts }
      setTo(t); setFirst(t)
      const units = ord.order_lines.reduce((s, l) => s + l.qty, 0)
      const count = boxCount(units, ord.boxes)
      setN(String(count))
      setBoxes(splitBoxes(ord.order_lines.map((l) => ({ sku: l.sku, qty: l.qty })), count).map((lines) => ({ weight_kg: '', lines })))
    })
  }, [orderId])

  const match = useMemo(() => (o ? matchStore(o, stores) : null), [o, stores])
  const names = useMemo(() => new Map((o?.order_lines ?? []).map((l) => [l.sku, shortName(l.product_name, l.sku)])), [o])
  const orderLines = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of o?.order_lines ?? []) m.set(l.sku, (m.get(l.sku) ?? 0) + l.qty)
    return [...m].map(([sku, qty]) => ({ sku, qty }))
  }, [o])
  const diff = differences(orderLines, boxes)
  const edited = !!first && (first.name !== to.name || first.address !== to.address || first.contacts !== to.contacts)
  // Reasons the team must tick "checked" before printing.
  const doubts = [
    !match && 'This store is not in the store list yet.',
    match && !match.sure && `Store list match is not certain: "${match.store.name}" (different store code). Check the contacts.`,
    !to.contacts.trim() && 'No contact name or number.',
    edited && 'Details were changed by hand.',
  ].filter(Boolean) as string[]
  const ready = !diff.length && boxes.length > 0 && to.name.trim() && to.address.trim() && (!doubts.length || checked)

  const resplit = (count: number) => {
    if (!o || count < 1 || count > 50) return
    setBoxes(splitBoxes(orderLines, count).map((lines) => ({ weight_kg: weight, lines })))
  }
  const setCell = (b: number, sku: string, qty: number) => setBoxes(boxes.map((x, i) => {
    if (i !== b) return x
    const rest = x.lines.filter((l) => l.sku !== sku)
    return { ...x, lines: qty > 0 ? [...rest, { sku, qty }].sort((p, q) => orderLines.findIndex((l) => l.sku === p.sku) - orderLines.findIndex((l) => l.sku === q.sku)) : rest }
  }))
  const qtyIn = (b: Box, sku: string) => b.lines.find((l) => l.sku === sku)?.qty ?? 0

  const print = async () => {
    if (!o) return
    const win = window.open('', '_blank') // opened now, before any waiting, so the browser allows it
    setBusy(true); setError('')
    try {
      const final = boxes.map((b) => ({ ...b, weight_kg: b.weight_kg || weight }))
      if (saveStore) {
        const { error: e } = await supabase.rpc('save_store', { p: match ? { ...match.store, contacts: to.contacts } : { name: to.name, kind: 'store', address: to.address, contacts: to.contacts } })
        if (e) throw new Error(e.message)
      }
      const { error: e } = await supabase.rpc('save_stickers', { p_order: o.id, p: { boxes: final, to_name: to.name, to_address: to.address, to_contacts: to.contacts, store_id: match?.store.id ?? '', checked } })
      if (e) throw new Error(e.message)
      const html = stickerPages(o, final, { ...to, facility_id: match?.store.facility_id }, names, LOGO)
      if (win) {
        win.document.open(); win.document.write(html); win.document.close()
        win.onload = () => win.print()
        setTimeout(() => { try { win.print() } catch { /* already printing */ } }, 1500)
      }
      onSaved(final.length)
    } catch (e) { win?.close(); setError((e as Error).message) }
    setBusy(false)
  }

  if (!o) return <Card><p className="text-sm text-stone-500">{error || 'Loading…'}</p></Card>
  return (
    <Card className="space-y-3 border-ae-blue/40 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-ae-blue">Box stickers · {o.order_no}{o.po_number && ` · PO ${o.po_number}`}</h3>
        <button type="button" className="text-sm text-stone-500 underline" onClick={onClose}>Close</button>
      </div>

      <div className="space-y-2">
        <div className="text-sm font-semibold text-stone-700">Deliver to</div>
        <Input aria-label="Name" value={to.name} onChange={(e) => setTo({ ...to, name: e.target.value })} />
        <textarea aria-label="Address" rows={3} className="w-full rounded-lg border border-stone-300 bg-white p-2 text-sm" value={to.address} onChange={(e) => setTo({ ...to, address: e.target.value })} />
        <textarea aria-label="Contacts" rows={3} placeholder="Contact names and numbers" className="w-full rounded-lg border border-stone-300 bg-white p-2 text-sm" value={to.contacts} onChange={(e) => setTo({ ...to, contacts: e.target.value })} />
        <div className="text-xs text-stone-500">
          {match ? <>Contacts from store list: <b>{match.store.name}</b>{match.store.facility_id && ` · Facility ID ${match.store.facility_id}`}</> : 'Not in the store list'}
          {' · '}Billed to: {o.customer_name}
        </div>
        {(edited || !match) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saveStore} onChange={(e) => setSaveStore(e.target.checked)} /> {match ? 'Save these contacts to the store list' : 'Add this store to the store list'}</label>}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold text-stone-700">Boxes</span>
          <Input aria-label="Boxes" inputMode="numeric" className="min-h-9 w-16 text-sm" value={n} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setN(v); if (Number(v) > 0) resplit(Number(v)) }} />
          <span className="font-semibold text-stone-700">Weight per box (kg)</span>
          <Input aria-label="Weight per box" inputMode="decimal" className="min-h-9 w-20 text-sm" value={weight} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ''); setWeight(v); setBoxes(boxes.map((b) => ({ ...b, weight_kg: v }))) }} />
          <span className="ml-auto flex gap-3">
            <button type="button" className="font-semibold text-ae-blue underline" onClick={() => setBoxes(boxes.map((b) => ({ ...b, lines: [] })))}>Clear all</button>
            <button type="button" className="font-semibold text-ae-blue underline" onClick={() => resplit(boxes.length)}>Auto-fill</button>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead className="text-xs text-stone-500"><tr><th className="pr-2 text-left">Product</th><th className="px-1">Order</th>{boxes.map((_, i) => <th key={i} className="px-1">Box {i + 1}</th>)}</tr></thead>
            <tbody>
              {orderLines.map((l) => {
                const boxed = boxes.reduce((t, b) => t + qtyIn(b, l.sku), 0)
                return (
                  <tr key={l.sku} className={boxed !== l.qty ? 'bg-red-50' : ''}>
                    <td className="max-w-56 pr-2">{names.get(l.sku)}</td>
                    <td className="px-1 text-center tabular-nums">{l.qty}{boxed !== l.qty && <span className="text-red-700"> ({boxed})</span>}</td>
                    {boxes.map((b, i) => (
                      <td key={i} className="px-1"><Input aria-label={`Box ${i + 1} ${l.sku}`} inputMode="numeric" className="min-h-8 w-14 px-1 text-center text-sm" value={qtyIn(b, l.sku) || ''}
                        onChange={(e) => setCell(i, l.sku, Number(e.target.value.replace(/\D/g, '')) || 0)} /></td>
                    ))}
                  </tr>
                )
              })}
              <tr className="text-xs text-stone-500"><td className="pr-2">Pieces</td><td />{boxes.map((b, i) => <td key={i} className="px-1 text-center">{b.lines.reduce((t, x) => t + x.qty, 0)}</td>)}</tr>
            </tbody>
          </table>
        </div>
        {diff.length > 0 && <p className="text-sm text-red-700">Boxes don't match the order for: {diff.map((d) => `${names.get(d.sku) ?? d.sku} (order ${d.order}, boxed ${d.boxed})`).join(', ')}</p>}
      </div>

      {doubts.length > 0 && (
        <div className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {doubts.map((d) => <div key={d}>⚠ {d}</div>)}
          <label className="flex items-center gap-2 pt-1 font-semibold"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> Checked: the address and contacts are right</label>
        </div>
      )}
      <ErrorBox>{error}</ErrorBox>
      <Button disabled={busy || !ready} onClick={print}>{busy ? 'Saving…' : `🖨 Print ${boxes.length} sticker${boxes.length === 1 ? '' : 's'}`}</Button>
    </Card>
  )
}
