// Returns: stock that came back from any channel, what was done with each product, and photos.
// Knocked off against a Hub order when there is one; otherwise counted in its month.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Badge, Button, Card, ErrorBox, Field, Input, OkBox, Select } from '../components/ui'
import { useAuth } from '../lib/auth'
import { fetchAll, productLabel } from '../lib/catalog'
import { norm } from '../lib/match'
import { compressImage } from '../lib/readers'
import { OUTCOMES, REASONS, RETURN_CHANNELS, totals, units, value, type ReturnRow } from '../lib/returns'
import { can, rupees, todayIST } from '../lib/stages'
import { supabase } from '../lib/supabase'
import { ProductPicker } from './Checks'

const COLS = `id, return_no, received_on, for_month, channel, reason, order_id, ref, customer_name, notes, created_at,
  order:orders(order_no, invoice_no), return_lines(sku, product_name, qty, rate, outcome)`

interface OrderPick {
  id: string; order_no: string; invoice_no: string | null; po_number: string | null; customer_name: string; channel: string
  order_date: string; invoice_date: string | null; order_lines: { sku: string; qty: number; rate: number | null; product_name: string | null }[]
}
interface DraftLine { sku: string; name: string; qty: string; rate: string; outcome: string }
interface Draft {
  id?: string; received_on: string; month: string; channel: string; reason: string; order: OrderPick | null
  ref: string; customer_name: string; notes: string; lines: DraftLine[]; files: File[]
}

const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const monthName = (m: string) => new Date(`${m}-01`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
const blank = (): Draft => ({ received_on: todayIST(), month: todayIST().slice(0, 7), channel: '', reason: '', order: null, ref: '', customer_name: '', notes: '', lines: [], files: [] })
const fromOrder = (d: Draft, o: OrderPick): Draft => ({
  ...d, order: o, channel: o.channel, customer_name: o.customer_name, month: (o.invoice_date ?? o.order_date).slice(0, 7),
  // The order's products, ready for a quantity; lines left empty are not saved.
  lines: o.order_lines.map((l) => ({ sku: l.sku, name: l.product_name ?? l.sku, qty: '', rate: String(l.rate ?? 0), outcome: 'restock' })),
})

export default function Returns() {
  const { me } = useAuth()
  const loc = useLocation() as { state?: { orderId?: string } }
  const [rows, setRows] = useState<ReturnRow[] | null>(null)
  const [month, setMonth] = useState(todayIST().slice(0, 7))
  const [channel, setChannel] = useState('')
  const [q, setQ] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const mayEdit = can.dispatch(me?.role)

  const load = useCallback(() => fetchAll<ReturnRow>('returns', COLS, (x) => x.order('received_on', { ascending: false }).order('created_at', { ascending: false }))
    .then(setRows).catch((e) => setError(e.message)), [])
  useEffect(() => { load() }, [load])

  // Opened from an order page with "+ Return": start a return for that order.
  useEffect(() => {
    const id = loc.state?.orderId
    if (!id || !mayEdit) return
    supabase.from('orders').select('id, order_no, invoice_no, po_number, customer_name, channel, order_date, invoice_date, order_lines(sku, qty, rate, product_name)').eq('id', id).single()
      .then(({ data }) => data && setDraft(fromOrder(blank(), data as OrderPick)))
  }, [loc.state?.orderId, mayEdit])

  const list = useMemo(() => (rows ?? []).filter((r) => {
    if (month && r.for_month.slice(0, 7) !== month) return false
    if (channel && r.channel !== channel) return false
    if (q && !norm(`${r.return_no} ${r.order?.order_no ?? ''} ${r.order?.invoice_no ?? ''} ${r.ref ?? ''} ${r.customer_name ?? ''} ${r.return_lines.map((l) => `${l.sku} ${l.product_name}`).join(' ')}`).includes(norm(q))) return false
    return true
  }), [rows, month, channel, q])
  const t = useMemo(() => totals(list), [list])

  const download = async () => {
    const X = await import('xlsx')
    const ws = X.utils.json_to_sheet(list.flatMap((r) => r.return_lines.map((l) => ({
      'Return': r.return_no, 'Received': r.received_on, 'Month': r.for_month.slice(0, 7), 'Channel': r.channel, 'Reason': REASONS[r.reason] ?? r.reason,
      'Order': r.order?.order_no ?? '', 'Invoice': r.order?.invoice_no ?? '', 'Other ref.': r.ref ?? '', 'Customer': r.customer_name ?? '',
      'SKU': l.sku, 'Product': l.product_name ?? '', 'Units': l.qty, 'Rate': Number(l.rate), 'Value': l.qty * Number(l.rate),
      'Outcome': OUTCOMES[l.outcome] ?? l.outcome, 'Notes': r.notes ?? '',
    }))))
    const wb = X.utils.book_new()
    X.utils.book_append_sheet(wb, ws, 'Returns')
    X.writeFile(wb, `returns-${month || 'all'}.xlsx`)
  }

  if (draft) return <ReturnForm draft={draft} setDraft={setDraft} onDone={(m) => { setDraft(null); setMsg(m); load() }} />

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-ae-blue">Returns</h2>
        <div className="flex gap-2">
          <Button tone="plain" disabled={!list.length} onClick={download}>⬇ Excel</Button>
          {mayEdit && <Button onClick={() => setDraft(blank())}>+ New return</Button>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" />
        <Select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Channel"><option value="">All channels</option>{RETURN_CHANNELS.map((c) => <option key={c}>{c}</option>)}</Select>
        <Input className="col-span-2 sm:col-span-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
      </div>
      <OkBox>{msg}</OkBox>
      <ErrorBox>{error}</ErrorBox>

      <div className="grid grid-cols-3 gap-2 text-center">
        <Card className="p-3 sm:p-3"><div className="text-2xl font-bold text-ae-blue">{list.length}</div><div className="text-xs text-stone-500">Returns</div></Card>
        <Card className="p-3 sm:p-3"><div className="text-2xl font-bold text-ae-blue">{t.units}</div><div className="text-xs text-stone-500">Units</div></Card>
        <Card className="p-3 sm:p-3"><div className="text-2xl font-bold text-ae-blue">{rupees(Math.round(t.value))}</div><div className="text-xs text-stone-500">Value</div></Card>
      </div>
      {list.length > 0 && (
        <div className="grid gap-2 md:grid-cols-3">
          {([['Channel', t.channel], ['Reason', t.reason], ['Outcome', t.outcome]] as const).map(([h, rowsOf]) => (
            <Card key={h} className="p-3 sm:p-3">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase text-stone-500"><tr><th className="text-left">{h}</th><th className="text-right">Units</th><th className="text-right">Value</th></tr></thead>
                <tbody>{rowsOf.map(([k, v]) => <tr key={k}><td>{k}</td><td className="text-right tabular-nums">{v.units}</td><td className="text-right tabular-nums">{rupees(Math.round(v.value))}</td></tr>)}</tbody>
              </table>
            </Card>
          ))}
        </div>
      )}

      {!rows ? <p className="text-sm text-stone-500">Loading…</p> : !list.length ? <Card><p className="text-stone-600">No returns{month ? ` in ${monthName(month)}` : ''}.</p></Card> : (
        <ul className="space-y-2">
          {list.map((r) => (
            <li key={r.id}>
              <Card className="space-y-1 p-3 sm:p-4">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-stone-900">{r.return_no}</span>
                  <span className="text-sm text-stone-500">{day(r.received_on)} · {r.channel}</span>
                  <Badge tone="amber">{REASONS[r.reason] ?? r.reason}</Badge>
                  <span className="ml-auto font-semibold tabular-nums">{units(r)} units · {rupees(value(r))}</span>
                </div>
                <div className="text-sm text-stone-600">
                  {r.customer_name}
                  {r.order_id && r.order ? <> · <Link to={`/orders/${r.order_id}`} className="font-semibold text-ae-blue underline">{r.order.order_no}</Link>{r.order.invoice_no && ` · ${r.order.invoice_no}`}</> : r.ref ? ` · ${r.ref}` : ` · ${monthName(r.for_month.slice(0, 7))}`}
                </div>
                <ul className="text-sm text-stone-800">
                  {r.return_lines.map((l, i) => <li key={i}>{l.qty}× {l.product_name ?? l.sku} <span className="text-xs text-stone-500">· {OUTCOMES[l.outcome] ?? l.outcome}</span></li>)}
                </ul>
                {r.notes && <p className="text-sm text-stone-500">{r.notes}</p>}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {mayEdit && <Button tone="plain" className="ml-auto min-h-9 px-3 text-sm" onClick={() => editRow(r).then(setDraft)}>Edit</Button>}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

async function editRow(r: ReturnRow): Promise<Draft> {
  let order: OrderPick | null = null
  if (r.order_id) {
    const { data } = await supabase.from('orders').select('id, order_no, invoice_no, po_number, customer_name, channel, order_date, invoice_date, order_lines(sku, qty, rate, product_name)').eq('id', r.order_id).single()
    order = data as OrderPick | null
  }
  return {
    id: r.id, received_on: r.received_on, month: r.for_month.slice(0, 7), channel: r.channel, reason: r.reason, order, ref: r.ref ?? '',
    customer_name: r.customer_name ?? '', notes: r.notes ?? '', files: [],
    lines: r.return_lines.map((l) => ({ sku: l.sku, name: l.product_name ?? l.sku, qty: String(l.qty), rate: String(l.rate), outcome: l.outcome })),
  }
}

function ReturnForm({ draft: d, setDraft, onDone }: { draft: Draft; setDraft: (d: Draft | null) => void; onDone: (msg: string) => void }) {
  const [orders, setOrders] = useState<OrderPick[]>([])
  const [find, setFind] = useState('')
  const [photos, setPhotos] = useState<{ id: string; name: string | null; url?: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const set = (p: Partial<Draft>) => setDraft({ ...d, ...p })
  const setLine = (i: number, p: Partial<DraftLine>) => set({ lines: d.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) })

  useEffect(() => {
    fetchAll<OrderPick>('orders', 'id, order_no, invoice_no, po_number, customer_name, channel, order_date, invoice_date, order_lines(sku, qty, rate, product_name)',
      (x) => x.neq('stage', 'cancelled').order('order_date', { ascending: false })).then(setOrders)
    if (d.id) supabase.from('return_files').select('id, name, path').eq('return_id', d.id).then(async ({ data }) => {
      const fs = data ?? []
      const signed = fs.length ? (await supabase.storage.from('order-files').createSignedUrls(fs.map((f) => f.path), 3600)).data ?? [] : []
      setPhotos(fs.map((f, i) => ({ id: f.id, name: f.name, url: signed[i]?.signedUrl ?? undefined })))
    })
  }, [d.id])
  const hits = useMemo(() => {
    const n = norm(find)
    return n ? orders.filter((o) => norm(`${o.order_no} ${o.invoice_no ?? ''} ${o.po_number ?? ''} ${o.customer_name}`).includes(n)).slice(0, 6) : []
  }, [orders, find])

  const filled = d.lines.filter((l) => Number(l.qty) > 0)
  const total = filled.reduce((s, l) => s + Number(l.qty) * Number(l.rate || 0), 0)
  const need = !d.channel ? 'Channel?' : !d.reason ? 'Reason?' : !filled.length ? 'Add units' : ''

  const save = async () => {
    setBusy(true); setError('')
    try {
      const { data: id, error: e } = await supabase.rpc('save_return', { p_id: d.id ?? null, p: {
        received_on: d.received_on, for_month: d.order ? '' : `${d.month}-01`, channel: d.channel, reason: d.reason, order_id: d.order?.id ?? '',
        ref: d.order ? '' : d.ref, customer_name: d.customer_name, notes: d.notes,
        lines: filled.map((l) => ({ sku: l.sku, qty: Number(l.qty), rate: Number(l.rate || 0), outcome: l.outcome })),
      } })
      if (e) throw new Error(e.message)
      for (const f of d.files) {
        const blob = f.type.startsWith('image/') ? await compressImage(f) : f
        const path = `returns/${id}/${Date.now()}-${f.name.replace(/[^\w.-]+/g, '-').slice(0, 50)}`
        const up = await supabase.storage.from('order-files').upload(path, blob, { contentType: blob.type || f.type })
        if (up.error) throw new Error(up.error.message)
        await supabase.rpc('add_return_file', { p_return: id, p_path: path, p_name: f.name, p_size: blob.size })
      }
      onDone(d.id ? 'Return saved.' : 'Return recorded.')
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const remove = async () => {
    if (!d.id || !confirm('Delete this return?')) return
    const { error: e } = await supabase.rpc('delete_return', { p_id: d.id })
    if (e) setError(e.message); else onDone('Return deleted.')
  }

  return (
    <div className="space-y-3 pb-24">
      <h2 className="text-xl font-bold text-ae-blue">{d.id ? 'Edit return' : 'New return'}</h2>
      <Card className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Received ✱"><Input type="date" value={d.received_on} onChange={(e) => set({ received_on: e.target.value })} /></Field>
          <Field label="Channel ✱">
            <Select value={d.channel} disabled={!!d.order} onChange={(e) => set({ channel: e.target.value })}>
              <option value="">Choose…</option>{RETURN_CHANNELS.map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Reason ✱">
            <Select value={d.reason} onChange={(e) => set({ reason: e.target.value })}>
              <option value="">Choose…</option>{Object.entries(REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
        </div>

        {d.order ? (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-ae-cream/60 px-3 py-2 text-sm">
            <div><b>{d.order.order_no}</b> · {d.order.customer_name}{d.order.invoice_no && ` · ${d.order.invoice_no}`} · counts in {monthName(d.month)}</div>
            <button type="button" className="font-semibold text-ae-blue underline" onClick={() => set({ order: null, lines: d.lines.filter((l) => Number(l.qty) > 0) })}>Change</button>
          </div>
        ) : (
          <div className="space-y-2">
            <Field label="Order"><Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="ORD no., invoice, PO or customer" /></Field>
            {hits.length > 0 && (
              <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white">
                {hits.map((o) => (
                  <li key={o.id}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-ae-cream/50" onClick={() => { setFind(''); setDraft(fromOrder(d, o)) }}>
                    <b>{o.order_no}</b> · {o.customer_name} <span className="text-stone-500">· {o.invoice_no ?? 'no invoice'}{o.po_number && ` · PO ${o.po_number}`}</span>
                  </button></li>
                ))}
              </ul>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Other ref." hint="Website / Amazon order no."><Input value={d.ref} onChange={(e) => set({ ref: e.target.value })} /></Field>
              <Field label="Customer"><Input value={d.customer_name} onChange={(e) => set({ customer_name: e.target.value })} /></Field>
              <Field label="Month ✱"><Input type="month" value={d.month} onChange={(e) => set({ month: e.target.value })} /></Field>
            </div>
          </div>
        )}
      </Card>

      <Card className="space-y-2">
        <h3 className="font-semibold text-ae-blue">Products</h3>
        {d.lines.map((l, i) => (
          <div key={`${l.sku}-${i}`} className="grid grid-cols-[1fr_auto] items-center gap-2 border-b border-stone-100 pb-2 sm:grid-cols-[1fr_5rem_6rem_10rem_auto]">
            <div className="text-sm font-semibold text-stone-900">{l.name} <span className="font-mono text-xs font-normal text-stone-500">{l.sku}</span></div>
            <button type="button" aria-label="Remove" className="px-2 text-stone-400 sm:order-last" onClick={() => set({ lines: d.lines.filter((_, j) => j !== i) })}>✕</button>
            <Input inputMode="numeric" className="min-h-10 text-sm" placeholder="Units" aria-label="Units" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value.replace(/\D/g, '') })} />
            <Input inputMode="decimal" className="min-h-10 text-sm" placeholder="Rate ₹" aria-label="Rate" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value.replace(/[^\d.]/g, '') })} />
            <Select className="col-span-2 min-h-10 text-sm sm:col-span-1" aria-label="Outcome" value={l.outcome} onChange={(e) => setLine(i, { outcome: e.target.value })}>
              {Object.entries(OUTCOMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </div>
        ))}
        <ProductPicker autoFocus={false} placeholder="Add a product…" onPick={(p) => set({ lines: [...d.lines, { sku: p.sku, name: productLabel(p), qty: '', rate: String(p.mrp ?? 0), outcome: 'restock' }] })} />
        <div className="text-right text-sm">{filled.reduce((s, l) => s + Number(l.qty), 0)} units · <b>{rupees(total)}</b></div>
      </Card>

      <Card className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-ae-blue">Photos</h3>
          <Button tone="plain" className="min-h-9 px-3 text-sm" onClick={() => fileRef.current?.click()}>+ Photo</Button>
          <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; set({ files: [...d.files, ...f] }) }} />
        </div>
        <div className="flex flex-wrap gap-2">
          {photos.map((p) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer">{p.url ? <img src={p.url} alt={p.name ?? ''} className="h-20 w-20 rounded-lg border object-cover" /> : p.name}</a>)}
          {d.files.map((f, i) => <span key={i} className="rounded-lg border border-dashed border-stone-300 px-2 py-1 text-xs">{f.name}</span>)}
          {!photos.length && !d.files.length && <span className="text-sm text-stone-500">None</span>}
        </div>
        <Input value={d.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Note" />
      </Card>

      <ErrorBox>{error}</ErrorBox>
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-stone-200 bg-white/95 px-4 py-3 shadow-lg">
        <div className="mx-auto flex max-w-5xl gap-2">
          <Button tone="plain" onClick={() => setDraft(null)}>Back</Button>
          {d.id && <Button tone="danger" disabled={busy} onClick={remove}>Delete</Button>}
          <Button className="flex-1" disabled={busy || !!need} onClick={save}>{busy ? 'Saving…' : need || 'Save'}</Button>
        </div>
      </div>
    </div>
  )
}
