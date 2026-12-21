-- Selling a car: the seller makes a one-time code, the buyer (also a Car Journal user) enters it and gets the car
-- with its service history. The history is copied when the code is made (a snapshot), so the seller can delete
-- the car afterwards. Personal things never move: insurance, documents, receipts, tickets, the driver's details.
-- Applied via migration car_transfers.
create table if not exists public.car_transfers (
  code text primary key,
  from_user uuid not null references auth.users(id) on delete cascade,
  car_id text not null,
  car_name text not null default '',
  payload jsonb not null,
  with_costs boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  claimed_by uuid references auth.users(id) on delete set null,
  claimed_at timestamptz,
  revoked boolean not null default false
);
alter table public.car_transfers enable row level security;
drop policy if exists "seller reads own transfers" on public.car_transfers;
create policy "seller reads own transfers" on public.car_transfers for select to authenticated using (from_user = auth.uid());
revoke all on public.car_transfers from anon, authenticated;
grant select on public.car_transfers to authenticated;

create or replace function public.create_car_transfer(p_car text, p_costs boolean default false)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := auth.uid(); g public.docs; items jsonb; c text := ''; alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; i int; nm text;
begin
  if me is null then raise exception 'unauthorized'; end if;
  select * into g from public.docs where user_id = me and collection = 'garage' and id = p_car;
  if g.id is null then return jsonb_build_object('error','no_car'); end if;
  if (select count(*) from public.car_transfers where from_user = me and created_at > now() - interval '1 day') >= 10 then return jsonb_build_object('error','too_many'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('collection', d.collection, 'id', d.id, 'data',
      case d.collection
        when 'service' then (d.data - 'receipt' - 'files' - 'carId') - (case when p_costs then '' else 'cost' end)
        when 'fuel' then (d.data - 'receipt' - 'files' - 'carId' - 'station') - (case when p_costs then '' else 'total' end) - (case when p_costs then '' else 'pricePerL' end)
        when 'reminder' then d.data - 'carId' - 'estimate' - 'snoozeDate' - 'snoozeKm'
        else d.data - 'receipt' - 'files' - 'carId' end)), '[]'::jsonb)
    into items
    from public.docs d
   where d.user_id = me and coalesce(d.data->>'carId', 'car') = p_car
     and (d.collection in ('service','fuel')
          or (d.collection = 'reminder' and coalesce(d.data->>'docKey','') not like 'ins%' and coalesce(d.data->>'docKey','') not like 'rent:%' and coalesce(d.data->>'once','false') <> 'true')
          or (d.collection = 'expense' and p_costs and coalesce(d.data->>'category', d.data->>'cat', '') in ('service','tires','parts','test')));
  nm := trim(coalesce(nullif(g.data->>'make',''),'') || ' ' || coalesce(g.data->>'model',''));
  b := gen_random_bytes(12);
  for i in 0..11 loop c := c || substr(alpha, (get_byte(b, i) % 32) + 1, 1); end loop;
  insert into public.car_transfers(code, from_user, car_id, car_name, payload, with_costs)
  values (c, me, p_car, nm, jsonb_build_object('garage', g.data - 'driver' - 'example' - 'nickname' - 'tankL' - 'recallSeen', 'items', items, 'since', (select min(x->'data'->>'date') from jsonb_array_elements(items) x)), p_costs);
  return jsonb_build_object('code', c, 'expires_at', now() + interval '14 days', 'count', jsonb_array_length(items));
end $$;

create or replace function public.transfer_preview(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.car_transfers; k text := upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g'));
begin
  if auth.uid() is null then raise exception 'unauthorized'; end if;
  select * into t from public.car_transfers where code = k;
  if t.code is null or t.revoked then return jsonb_build_object('error','not_found'); end if;
  if t.claimed_at is not null then return jsonb_build_object('error','claimed'); end if;
  if t.expires_at < now() then return jsonb_build_object('error','expired'); end if;
  if t.from_user = auth.uid() then return jsonb_build_object('error','own'); end if;
  return jsonb_build_object('name', t.car_name, 'year', t.payload->'garage'->'year', 'odometer', t.payload->'garage'->'odometer',
    'since', t.payload->>'since', 'costs', t.with_costs,
    'services', (select count(*) from jsonb_array_elements(t.payload->'items') x where x->>'collection' = 'service'),
    'fuel', (select count(*) from jsonb_array_elements(t.payload->'items') x where x->>'collection' = 'fuel'),
    'reminders', (select count(*) from jsonb_array_elements(t.payload->'items') x where x->>'collection' = 'reminder'));
end $$;

create or replace function public.claim_car_transfer(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t public.car_transfers; k text := upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g')); cid text := 'car'; i int := 2; x jsonb;
begin
  if me is null then raise exception 'unauthorized'; end if;
  select * into t from public.car_transfers where code = k for update;
  if t.code is null or t.revoked then return jsonb_build_object('error','not_found'); end if;
  if t.claimed_at is not null then return jsonb_build_object('error','claimed'); end if;
  if t.expires_at < now() then return jsonb_build_object('error','expired'); end if;
  if t.from_user = me then return jsonb_build_object('error','own'); end if;
  while exists (select 1 from public.docs where user_id = me and collection = 'garage' and id = cid) loop cid := 'car' || i; i := i + 1; end loop;
  begin
    insert into public.docs(id, collection, data, user_id) values (cid, 'garage',
      (t.payload->'garage') || jsonb_build_object('createdAt', (extract(epoch from now())*1000)::bigint, 'fromPrevOwner', jsonb_build_object('at', to_char(now(),'YYYY-MM-DD'), 'costs', t.with_costs)), me);
  exception when others then
    if sqlerrm like '%car_limit%' then return jsonb_build_object('error','car_limit'); end if; raise;
  end;
  for x in select * from jsonb_array_elements(t.payload->'items') loop
    insert into public.docs(id, collection, data, user_id)
    values ('h' || left(k,4) || '_' || (x->>'id'), x->>'collection', (x->'data') || jsonb_build_object('carId', cid, 'prevOwner', true), me)
    on conflict (user_id, collection, id) do nothing;
  end loop;
  update public.car_transfers set claimed_by = me, claimed_at = now(), payload = jsonb_build_object('claimed', true) where code = k;
  return jsonb_build_object('car_id', cid, 'count', jsonb_array_length(t.payload->'items'));
end $$;

create or replace function public.revoke_car_transfer(p_code text)
returns void language sql security definer set search_path = public as $$
  update public.car_transfers set revoked = true, payload = jsonb_build_object('revoked', true) where code = p_code and from_user = auth.uid() and claimed_at is null;
$$;

revoke execute on function public.create_car_transfer(text, boolean), public.transfer_preview(text), public.claim_car_transfer(text), public.revoke_car_transfer(text) from public, anon;
grant execute on function public.create_car_transfer(text, boolean), public.transfer_preview(text), public.claim_car_transfer(text), public.revoke_car_transfer(text) to authenticated;
