-- Box stickers (Dispatch tab): the Blinkit store list with contacts, and each order's box split and
-- confirmed "deliver to" details, so stickers can be printed (A4, one per box) and reprinted.
-- The store list itself is loaded from the team's sheet by a script, not kept in this public repo.

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,          -- as the team knows it, e.g. "GS Delhi Vasant Kunj GS8" or "Faridabad (Facility ID: 5096)"
  kind text not null default 'store' check (kind in ('store', 'warehouse')),
  city text,
  address text,
  contacts text,                      -- names and phone numbers, one per line
  facility_id text,                   -- feeder warehouses
  updated_by uuid references public.people (id),
  updated_at timestamptz not null default now()
);

create table public.dispatch_stickers (
  order_id uuid primary key references public.orders (id) on delete cascade,
  boxes jsonb not null default '[]',  -- [{ weight_kg, lines: [{ sku, qty }] }]
  to_name text,
  to_address text,
  to_contacts text,
  store_id uuid references public.stores (id) on delete set null,
  checked boolean not null default false, -- someone confirmed a difference from the PO / store list
  saved_by uuid references public.people (id),
  updated_at timestamptz not null default now()
);

alter table public.stores enable row level security;
alter table public.dispatch_stickers enable row level security;
create policy stores_read on public.stores for select to authenticated using (public.me_ok() and public.my_role() not in ('sales', 'marketing'));
create policy dispatch_stickers_read on public.dispatch_stickers for select to authenticated
  using (public.me_ok() and exists (select 1 from public.orders o where o.id = order_id));
revoke all on public.stores, public.dispatch_stickers from anon;
revoke insert, update, delete, truncate on public.stores, public.dispatch_stickers from authenticated;

-- Add or fix a store (contacts change often). p = { id?, name, kind?, city?, address?, contacts?, facility_id? }
create or replace function public.save_store(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
begin
  if not public.my_role_in(array['ops']) then raise exception 'Only ops, managers and admins can change stores.'; end if;
  if nullif(trim(p ->> 'name'), '') is null then raise exception 'Store name?'; end if;
  if v_id is null then
    insert into public.stores (name, kind, city, address, contacts, facility_id, updated_by)
    values (trim(p ->> 'name'), coalesce(nullif(p ->> 'kind', ''), 'store'), nullif(trim(p ->> 'city'), ''), nullif(trim(p ->> 'address'), ''),
            nullif(trim(p ->> 'contacts'), ''), nullif(trim(p ->> 'facility_id'), ''), auth.uid())
    returning id into v_id;
    perform public.log_activity('store_added', public.my_name() || ' added store ' || trim(p ->> 'name'), 'store', v_id::text);
  else
    update public.stores set name = trim(p ->> 'name'), city = nullif(trim(p ->> 'city'), ''), address = nullif(trim(p ->> 'address'), ''),
      contacts = nullif(trim(p ->> 'contacts'), ''), facility_id = nullif(trim(p ->> 'facility_id'), ''), updated_by = auth.uid(), updated_at = now()
    where id = v_id;
    if not found then raise exception 'Store not found.'; end if;
    perform public.log_activity('store_updated', public.my_name() || ' updated store ' || trim(p ->> 'name'), 'store', v_id::text);
  end if;
  return v_id;
end;
$$;

-- Save an order's boxes and "deliver to" details. Also sets the order's box count for dispatch.
-- p = { boxes: [{ weight_kg, lines: [{ sku, qty }] }], to_name, to_address, to_contacts, store_id?, checked }
create or replace function public.save_stickers(p_order uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.orders;
  n int := jsonb_array_length(coalesce(p -> 'boxes', '[]'));
begin
  if not public.my_role_in(array['ops']) then raise exception 'Only ops, managers and admins can make stickers.'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if n = 0 then raise exception 'Add at least one box.'; end if;
  insert into public.dispatch_stickers (order_id, boxes, to_name, to_address, to_contacts, store_id, checked, saved_by, updated_at)
  values (p_order, p -> 'boxes', nullif(trim(p ->> 'to_name'), ''), nullif(trim(p ->> 'to_address'), ''), nullif(trim(p ->> 'to_contacts'), ''),
          nullif(p ->> 'store_id', '')::uuid, coalesce((p ->> 'checked')::boolean, false), auth.uid(), now())
  on conflict (order_id) do update set boxes = excluded.boxes, to_name = excluded.to_name, to_address = excluded.to_address,
    to_contacts = excluded.to_contacts, store_id = excluded.store_id, checked = excluded.checked, saved_by = excluded.saved_by, updated_at = now();
  update public.orders set boxes = n, updated_at = now() where id = p_order;
  perform public.log_activity('stickers_saved', public.my_name() || ' made ' || n || ' box sticker' || case when n = 1 then '' else 's' end || ' for ' || o.order_no
    || case when coalesce((p ->> 'checked')::boolean, false) then ' (address checked)' else '' end, 'order', p_order::text);
end;
$$;

revoke all on function public.save_store(jsonb), public.save_stickers(uuid, jsonb) from public, anon;
grant execute on function public.save_store(jsonb), public.save_stickers(uuid, jsonb) to authenticated;
