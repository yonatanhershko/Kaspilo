-- Home card order (docs/spec.md "Screens", owner 2026-12-03): the category that got the
-- transaction saved last comes first. category_totals also returns, per category, when its
-- newest transaction dated up to today was saved. p_today is the phone's calendar date
-- (dates are never shifted by time zone); old app versions call without it and get null.
-- Only the function changes, no data.

drop function public.category_totals(uuid, date, date);

create function public.category_totals(p_wallet_id uuid, p_from date, p_to date, p_today date default null)
returns table (category_id uuid, type public.transaction_type, total bigint, count bigint, last_saved_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select t.category_id, t.type, sum(t.amount)::bigint, count(*),
         max(t.created_at) filter (where p_today is not null and t.date <= p_today)
  from public.transactions t
  where t.user_id = (select auth.uid()) and t.wallet_id = p_wallet_id and t.date between p_from and p_to
  group by t.category_id, t.type;
$$;

revoke execute on function public.category_totals(uuid, date, date, date) from public, anon;
grant execute on function public.category_totals(uuid, date, date, date) to authenticated;
