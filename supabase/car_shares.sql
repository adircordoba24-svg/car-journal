-- Sharing a car with one more person (partner, family member). The owner makes an invite link; the other person
-- (also a Car Journal user) opens it and accepts. From then on both see and add records for that car.
-- The records stay in the owner's account: the member reads and writes them through the policy below.
-- Shared: the car, fill-ups and charges, services, expenses, reminders and the car's insurance and documents.
-- Never shared: tickets, the driver's details, receipts' files of the other person, anything of the owner's other cars.
-- Applied via migration car_shares.
create table if not exists public.car_shares (
  id text primary key default encode(extensions.gen_random_bytes(9), 'hex'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  car_id text not null,
  car_name text not null default '',
  token text unique,
  member_id uuid references auth.users(id) on delete cascade,
  owner_email text not null default '',
  member_email text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz
);
create index if not exists car_shares_member on public.car_shares(member_id) where accepted_at is not null;
create index if not exists car_shares_owner on public.car_shares(owner_id, car_id);
alter table public.car_shares enable row level security;
drop policy if exists "owner or member reads" on public.car_shares;
create policy "owner or member reads" on public.car_shares for select to authenticated using (owner_id = auth.uid() or member_id = auth.uid());
revoke all on public.car_shares from anon, authenticated;
grant select (id, owner_id, car_id, car_name, member_id, owner_email, member_email, created_at, expires_at, accepted_at) on public.car_shares to authenticated;

-- is this row part of a car shared with the caller?
create or replace function public.shared_with_me(p_owner uuid, p_collection text, p_id text, p_data jsonb)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.car_shares s
     where s.member_id = auth.uid() and s.owner_id = p_owner and s.accepted_at is not null
       and ((p_collection = 'garage' and p_id = s.car_id)
         or (p_collection in ('fuel','service','expense','reminder','paper') and coalesce(p_data->>'carId','car') = s.car_id)));
$$;
revoke all on function public.shared_with_me(uuid, text, text, jsonb) from public, anon;
grant execute on function public.shared_with_me(uuid, text, text, jsonb) to authenticated;

drop policy if exists "shared car docs" on public.docs;
create policy "shared car docs" on public.docs for all to authenticated
  using (public.shared_with_me(user_id, collection, id, data))
  with check (public.shared_with_me(user_id, collection, id, data));

-- the owner makes (or renews) the invite for one car; one other person per car
create or replace function public.share_car_invite(p_car text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := auth.uid(); g public.docs; s public.car_shares; tok text := encode(gen_random_bytes(18), 'base64');
begin
  if me is null then raise exception 'unauthorized'; end if;
  select * into g from public.docs where user_id = me and collection = 'garage' and id = p_car;
  if g.id is null then return jsonb_build_object('error','no_car'); end if;
  tok := translate(tok, '+/=', '-_');
  select * into s from public.car_shares where owner_id = me and car_id = p_car;
  if s.id is not null and s.accepted_at is not null then return jsonb_build_object('error','already_shared'); end if;
  if s.id is null then
    insert into public.car_shares(owner_id, car_id, car_name, token, owner_email)
    values (me, p_car, trim(coalesce(nullif(g.data->>'nickname',''), coalesce(g.data->>'make','') || ' ' || coalesce(g.data->>'model',''))), tok, coalesce((select email from auth.users where id = me), ''))
    returning * into s;
  else
    update public.car_shares set token = tok, expires_at = now() + interval '7 days', created_at = now() where id = s.id returning * into s;
  end if;
  return jsonb_build_object('token', s.token, 'expires_at', s.expires_at);
end $$;

create or replace function public.share_car_preview(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.car_shares;
begin
  if auth.uid() is null then raise exception 'unauthorized'; end if;
  select * into s from public.car_shares where token = p_token;
  if s.id is null then return jsonb_build_object('error','not_found'); end if;
  if s.accepted_at is not null then return jsonb_build_object('error','used'); end if;
  if s.expires_at < now() then return jsonb_build_object('error','expired'); end if;
  if s.owner_id = auth.uid() then return jsonb_build_object('error','own'); end if;
  return jsonb_build_object('name', s.car_name, 'owner', s.owner_email);
end $$;

create or replace function public.share_car_accept(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); s public.car_shares;
begin
  if me is null then raise exception 'unauthorized'; end if;
  select * into s from public.car_shares where token = p_token for update;
  if s.id is null then return jsonb_build_object('error','not_found'); end if;
  if s.accepted_at is not null then return jsonb_build_object('error','used'); end if;
  if s.expires_at < now() then return jsonb_build_object('error','expired'); end if;
  if s.owner_id = me then return jsonb_build_object('error','own'); end if;
  update public.car_shares set member_id = me, accepted_at = now(), token = null,
         member_email = coalesce((select email from auth.users where id = me), '') where id = s.id;
  return jsonb_build_object('ok', true, 'id', s.id, 'car', s.car_id, 'name', s.car_name);
end $$;

-- the owner stops sharing, or the member leaves
create or replace function public.share_car_remove(p_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'unauthorized'; end if;
  delete from public.car_shares where id = p_id and (owner_id = auth.uid() or member_id = auth.uid());
  return jsonb_build_object('ok', found);
end $$;

revoke all on function public.share_car_invite(text), public.share_car_preview(text), public.share_car_accept(text), public.share_car_remove(text) from public, anon;
grant execute on function public.share_car_invite(text), public.share_car_preview(text), public.share_car_accept(text), public.share_car_remove(text) to authenticated;

-- when the owner deletes the car, the share ends too
create or replace function public.car_shares_cleanup() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.collection = 'garage' then delete from public.car_shares where owner_id = old.user_id and car_id = old.id; end if;
  return old;
end $$;
drop trigger if exists car_shares_cleanup on public.docs;
-- it only runs as a trigger, so nobody may call it from outside
revoke all on function public.car_shares_cleanup() from public, anon, authenticated;
create trigger car_shares_cleanup after delete on public.docs for each row execute function public.car_shares_cleanup();

-- monthly summary: 1st of every month, 07:00 UTC (09:00 in Israel in winter)
select cron.unschedule('car-journal-push-monthly') where exists (select 1 from cron.job where jobname = 'car-journal-push-monthly');
select cron.schedule('car-journal-push-monthly', '0 7 1 * *', $$
  select net.http_post(
    url := 'https://tvsmdynvnhvibimnmdla.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-token',(select cron_token from public.push_config where id = 1)),
    body := '{"action":"monthly"}'::jsonb,
    timeout_milliseconds := 300000);
$$);
