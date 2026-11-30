-- Returns: stock that comes back (customer returns, courier RTOs, damaged in transit, expiry, GRN short or
-- wrong items) from any channel, what happened to each product (back in stock, free gifting, sampling,
-- repacked, destroyed), and photos. Knocked off against a Hub order when there is one, otherwise counted
-- in a month. Recorded by ops, managers and admins; read by everyone except sales and FOC only.

create sequence public.return_no_seq;

create table public.returns (
  id uuid primary key default gen_random_uuid(),
  return_no text not null unique default ('RET-' || lpad(nextval('public.return_no_seq')::text, 4, '0')),
  received_on date not null,
  for_month date not null,              -- first day of the month the return counts in
  channel text not null,
  reason text not null check (reason in ('customer_return', 'rto', 'damaged_transit', 'expiry', 'grn_short', 'wrong_item', 'other')),
  order_id uuid references public.orders (id) on delete set null,
  ref text,                             -- website / Amazon order no., PO, or anything else when there is no Hub order
  customer_name text,
  notes text,
  created_by uuid references public.people (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.returns (for_month);
create index on public.returns (order_id);

create table public.return_lines (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.returns (id) on delete cascade,
  line_no int not null,
  sku text not null references public.products (sku) on update cascade,
  product_name text,
  qty int not null check (qty > 0),
  rate numeric(12, 2) not null default 0 check (rate >= 0),
  outcome text not null check (outcome in ('restock', 'free_gifting', 'sampling', 'repacked', 'destroyed'))
);
create index on public.return_lines (return_id);

create table public.return_files (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.returns (id) on delete cascade,
  path text not null,
  name text,
  size_bytes int,
  uploaded_by uuid references public.people (id),
  created_at timestamptz not null default now()
);
create index on public.return_files (return_id);

alter table public.returns enable row level security;
alter table public.return_lines enable row level security;
alter table public.return_files enable row level security;
create policy returns_read on public.returns for select to authenticated using (public.me_ok() and public.my_role() not in ('sales', 'marketing'));
create policy return_lines_read on public.return_lines for select to authenticated using (exists (select 1 from public.returns r where r.id = return_id));
create policy return_files_read on public.return_files for select to authenticated using (exists (select 1 from public.returns r where r.id = return_id));
revoke all on public.returns, public.return_lines, public.return_files from anon;
revoke insert, update, delete, truncate on public.returns, public.return_lines, public.return_files from authenticated;

-- Add or change a return. p = { received_on, for_month?, channel, reason, order_id?, ref?, customer_name?, notes?,
--   lines: [{ sku, qty, rate?, outcome }] }. With a Hub order, channel/customer/month default to the order's.
create or replace function public.save_return(p_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := p_id;
  o public.orders;
  r public.returns;
  l jsonb;
  pr public.products;
  n int := 0;
  v_received date := coalesce(nullif(p ->> 'received_on', '')::date, (now() at time zone 'Asia/Kolkata')::date);
  v_month date;
begin
  if not public.my_role_in(array['ops']) then raise exception 'Only ops, managers and admins can record returns.'; end if;
  if nullif(p ->> 'order_id', '') is not null then
    select * into o from public.orders where id = (p ->> 'order_id')::uuid;
    if not found then raise exception 'Order not found.'; end if;
  end if;
  v_month := date_trunc('month', coalesce(nullif(p ->> 'for_month', '')::date, o.invoice_date, o.order_date, v_received))::date;
  if coalesce(nullif(trim(p ->> 'channel'), ''), o.channel) is null then raise exception 'Channel?'; end if;
  if nullif(p ->> 'reason', '') is null then raise exception 'Reason?'; end if;
  if jsonb_array_length(coalesce(p -> 'lines', '[]')) = 0 then raise exception 'Please add the products that came back.'; end if;

  if v_id is null then
    insert into public.returns (received_on, for_month, channel, reason, created_by)
    values (v_received, v_month, coalesce(nullif(trim(p ->> 'channel'), ''), o.channel), p ->> 'reason', auth.uid())
    returning id into v_id;
  else
    select * into r from public.returns where id = v_id for update;
    if not found then raise exception 'Return not found.'; end if;
  end if;

  update public.returns set
    received_on = v_received,
    for_month = v_month,
    channel = coalesce(nullif(trim(p ->> 'channel'), ''), o.channel),
    reason = p ->> 'reason',
    order_id = o.id,
    ref = nullif(trim(p ->> 'ref'), ''),
    customer_name = coalesce(nullif(trim(p ->> 'customer_name'), ''), o.customer_name),
    notes = nullif(trim(p ->> 'notes'), ''),
    updated_at = now()
  where id = v_id
  returning * into r;

  delete from public.return_lines where return_id = v_id;
  for l in select * from jsonb_array_elements(p -> 'lines') loop
    if coalesce((l ->> 'qty')::int, 0) <= 0 then continue; end if;
    select * into pr from public.products where sku = l ->> 'sku';
    if not found then raise exception 'There is no product %.', l ->> 'sku'; end if;
    n := n + 1;
    insert into public.return_lines (return_id, line_no, sku, product_name, qty, rate, outcome)
    values (v_id, n, pr.sku, pr.name || coalesce(' · ' || pr.size, ''), (l ->> 'qty')::int, coalesce(nullif(l ->> 'rate', '')::numeric, 0), l ->> 'outcome');
  end loop;
  if n = 0 then raise exception 'Please give a quantity for at least one product.'; end if;

  perform public.log_activity(case when p_id is null then 'return_added' else 'return_updated' end,
    public.my_name() || case when p_id is null then ' recorded return ' else ' changed return ' end || r.return_no
      || coalesce(' against ' || o.order_no, coalesce(' (' || r.ref || ')', '')),
    case when o.id is null then 'return' else 'order' end, coalesce(o.id, v_id)::text);
  return v_id;
end;
$$;

create or replace function public.delete_return(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.returns;
begin
  if not public.my_role_in(array['ops']) then raise exception 'Only ops, managers and admins can delete returns.'; end if;
  select * into r from public.returns where id = p_id;
  if not found then raise exception 'Return not found.'; end if;
  delete from public.returns where id = p_id;
  perform public.log_activity('return_deleted', public.my_name() || ' deleted return ' || r.return_no,
    case when r.order_id is null then 'return' else 'order' end, coalesce(r.order_id, r.id)::text);
end;
$$;

create or replace function public.add_return_file(p_return uuid, p_path text, p_name text, p_size int)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.my_role_in(array['ops']) then raise exception 'Only ops, managers and admins can add photos.'; end if;
  insert into public.return_files (return_id, path, name, size_bytes, uploaded_by) values (p_return, p_path, p_name, p_size, auth.uid());
end;
$$;

revoke all on function public.save_return(uuid, jsonb), public.delete_return(uuid),
  public.add_return_file(uuid, text, text, int) from public, anon;
grant execute on function public.save_return(uuid, jsonb), public.delete_return(uuid),
  public.add_return_file(uuid, text, text, int) to authenticated;
