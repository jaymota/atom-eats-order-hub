-- Courier partners as a list the team can add to (it was fixed in the code). Orders keep the courier's name as text,
-- so taking one off the list never changes past orders.
create table public.couriers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  online boolean not null default true,   -- offered for website orders too (not Customer pickup / Other)
  sort int not null default 50,
  added_by uuid references public.people (id) on delete set null,
  added_at timestamptz not null default now()
);
-- "Blue Dart", "bluedart" and "BLUE DART" are the same courier.
create unique index couriers_name_key on public.couriers (lower(regexp_replace(name, '[^A-Za-z0-9]', '', 'g')));
insert into public.couriers (name, online, sort) values
  ('DTDC', true, 1), ('Porter', true, 2), ('Blue Dart', true, 3), ('Delhivery', true, 4), ('Customer pickup', false, 90), ('Other', false, 99);

alter table public.couriers enable row level security;
create policy couriers_read on public.couriers for select to authenticated using (public.me_ok());
revoke all on public.couriers from anon;
revoke insert, update, delete, truncate on public.couriers from authenticated;

-- Adds a courier, or gives back the one already there under another spelling.
create or replace function public.add_courier(p_name text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_key text := lower(regexp_replace(v, '[^A-Za-z0-9]', '', 'g'));
  v_old text;
begin
  if not public.my_role_in(array['ops']) then raise exception 'Only ops, managers and admins can add couriers.'; end if;
  if length(v_key) < 2 or length(v) > 40 then raise exception 'Courier name?'; end if;
  select name into v_old from public.couriers where lower(regexp_replace(name, '[^A-Za-z0-9]', '', 'g')) = v_key;
  if found then return v_old; end if;
  insert into public.couriers (name, added_by) values (v, auth.uid());
  perform public.log_activity('courier_added', public.my_name() || ' added courier ' || v, 'courier', v);
  return v;
end;
$$;

create or replace function public.remove_courier(p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(public.my_role(), '') not in ('super_admin', 'admin') then raise exception 'Only admins can remove couriers.'; end if;
  if p_name in ('DTDC', 'Customer pickup', 'Other') then raise exception '% is needed by the Hub.', p_name; end if;
  delete from public.couriers where name = p_name;
  if not found then raise exception 'Courier not found.'; end if;
  perform public.log_activity('courier_removed', public.my_name() || ' removed courier ' || p_name, 'courier', p_name);
end;
$$;
revoke all on function public.add_courier(text), public.remove_courier(text) from public, anon;
grant execute on function public.add_courier(text), public.remove_courier(text) to authenticated;
