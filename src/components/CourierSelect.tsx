// Pick a courier, or "+ Add courier" to put a new one on everyone's list.
import { useAuth } from '../lib/auth'
import { askCourier, useCouriers } from '../lib/couriers'
import { can } from '../lib/stages'
import { Select } from './ui'

const ADD = '__add__'

export default function CourierSelect({ value, onChange, empty, online, label = 'Courier', className, disabled }: {
  value: string; onChange: (v: string) => void; empty?: string; online?: boolean; label?: string; className?: string; disabled?: boolean
}) {
  const { me } = useAuth()
  const names = useCouriers().filter((c) => !online || c.online).map((c) => c.name)
  return (
    <Select className={className} aria-label={label} value={value} disabled={disabled} onChange={async (e) => {
      const v = e.target.value
      if (v !== ADD) return onChange(v)
      const added = await askCourier()
      if (added) onChange(added)
    }}>
      {empty != null && <option value="">{empty}</option>}
      {value && !names.includes(value) && <option>{value}</option>}
      {names.map((c) => <option key={c}>{c}</option>)}
      {can.dispatch(me?.role) && <option value={ADD}>+ Add courier…</option>}
    </Select>
  )
}
