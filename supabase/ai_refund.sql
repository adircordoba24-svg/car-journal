-- Gives back one use of the monthly AI quota when the call failed on our side (called only by the claude edge function).
create or replace function public.ai_refund(p_user uuid, p_kind text)
returns void language sql security definer set search_path = public as $$
  update public.ai_usage set count = greatest(count - 1, 0)
  where user_id = p_user and kind = p_kind and month = to_char(now() at time zone 'Asia/Jerusalem', 'YYYY-MM');
$$;
revoke all on function public.ai_refund(uuid, text) from public, anon, authenticated;
grant execute on function public.ai_refund(uuid, text) to service_role;

-- car_shares_cleanup only runs as a trigger; nobody should be able to call it from outside
revoke all on function public.car_shares_cleanup() from public, anon, authenticated;
