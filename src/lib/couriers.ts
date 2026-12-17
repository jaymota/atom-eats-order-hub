// The courier partners the team picks from. Ops, managers and admins can add one anywhere a courier is picked;
// admins take one off on the Team page. Orders keep the name as text, so old orders never change.
import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export interface Courier { name: string; online: boolean }

let list: Courier[] = []
let loadedAt = 0
const listeners = new Set<(l: Courier[]) => void>()

export async function loadCouriers(force = false): Promise<Courier[]> {
  if (!force && list.length && Date.now() - loadedAt < 60_000) return list
  const { data } = await supabase.from('couriers').select('name, online').order('sort').order('name')
  if (data?.length) { list = data; loadedAt = Date.now(); listeners.forEach((f) => f(list)) }
  return list
}

export function useCouriers(): Courier[] {
  const [l, setL] = useState(list)
  useEffect(() => {
    listeners.add(setL)
    loadCouriers().then(setL)
    return () => { listeners.delete(setL) }
  }, [])
  return l
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
/** The listed courier a typed name means ("bluedart" → "Blue Dart"). */
export const findCourier = (l: Courier[], typed: string) => l.find((c) => key(c.name) === key(typed))?.name

/** Asks for a name and adds it. Returns the listed name, or null if they changed their mind. */
export async function askCourier(): Promise<string | null> {
  const name = prompt('Courier name?')?.trim()
  if (!name) return null
  const { data, error } = await supabase.rpc('add_courier', { p_name: name })
  if (error) { alert(error.message); return null }
  await loadCouriers(true)
  return data as string
}

export async function removeCourier(name: string) {
  const { error } = await supabase.rpc('remove_courier', { p_name: name })
  if (error) throw new Error(error.message)
  await loadCouriers(true)
}
