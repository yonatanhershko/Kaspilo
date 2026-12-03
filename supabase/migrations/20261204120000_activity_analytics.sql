-- Activity analytics (docs/spec.md "Analytics" → Activity, owner 2026-12-04): how many users
-- are active / fading / inactive / never started, every day, kept forever; monthly churn and
-- month-cohort retention (M1, M3, M6, M12). Numbers only, no user ids in the kept tables.
-- Raw events are deleted after 25 months, so these tables are what keeps the history.
-- Additive only: new tables and functions, the daily rollup gains three steps.

-- ---------------------------------------------------------------------------
-- Kept tables (admins read them only through admin_activity_report)
-- ---------------------------------------------------------------------------

create table public.analytics_activity_daily (
  day date primary key,
  active integer not null,
  fading integer not null,
  inactive integer not null,
  never_started integer not null,
  computed_at timestamptz not null default now()
);

create table public.analytics_monthly (
  month date primary key check (extract(day from month) = 1),
  mau integer not null,
  -- churn: of the users active in the month before (base), how many had no app open in this one
  base integer not null,
  churned integer not null,
  computed_at timestamptz not null default now()
);

create table public.analytics_cohort_monthly (
  month date primary key check (extract(day from month) = 1),
  users integer not null,
  -- retained in the n-th calendar month after the first app entry; null until that month ended
  m1 integer,
  m3 integer,
  m6 integer,
  m12 integer,
  computed_at timestamptz not null default now()
);

alter table public.analytics_activity_daily enable row level security;
alter table public.analytics_monthly enable row level security;
alter table public.analytics_cohort_monthly enable row level security;
revoke all on public.analytics_activity_daily, public.analytics_monthly, public.analytics_cohort_monthly
  from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Status of every counted user with access on a day (Israel time). One status each:
--   never_started: no transaction saved yet (takes precedence)
--   active:        opened the app in the 7 days up to that day
--   fading:        last open 8–30 days before
--   inactive:      last open more than 30 days before (or none kept)
-- Access on a past day: got access on or before it, and the account is active or expired with
-- an expiry on or after that day (admins and excluded test users are never counted).
-- ---------------------------------------------------------------------------

create function public.analytics_compute_activity(p_day date)
returns public.analytics_activity_daily
language sql
stable
security definer
set search_path = ''
as $$
  with counted as (
    select p.id from public.profiles p
    where p.role = 'client' and not p.analytics_excluded
      and p.status in ('active', 'expired')
      and (p.expires_at is null or (p.expires_at at time zone 'Asia/Jerusalem')::date >= p_day)
  ),
  got_access as (
    select x.user_id from (
      select e.user_id, e.occurred_at as at from public.analytics_events e
      where e.name in ('trial_started', 'subscribed', 'access_granted', 'first_app_entry')
      union all
      select s.user_id, s.created_at from public.subscription_events s where s.action = 'approve'
    ) x
    where x.at < ((p_day + 1)::timestamp at time zone 'Asia/Jerusalem')
    group by x.user_id
  ),
  users as (select c.id from counted c join got_access g on g.user_id = c.id),
  last_open as (
    select e.user_id, max((e.occurred_at at time zone 'Asia/Jerusalem')::date) as d
    from public.analytics_events e join users u on u.id = e.user_id
    where e.name in ('app_open', 'first_app_entry')
      and e.occurred_at < ((p_day + 1)::timestamp at time zone 'Asia/Jerusalem')
    group by e.user_id
  ),
  started as (
    select distinct t.user_id from public.transactions t join users u on u.id = t.user_id
    where t.created_at < ((p_day + 1)::timestamp at time zone 'Asia/Jerusalem')
  ),
  classed as (
    select case
      when s.user_id is null then 'never_started'
      when l.d >= p_day - 6 then 'active'
      when l.d >= p_day - 29 then 'fading'
      else 'inactive'
    end as status
    from users u
    left join started s on s.user_id = u.id
    left join last_open l on l.user_id = u.id
  )
  select p_day,
    (count(*) filter (where status = 'active'))::int,
    (count(*) filter (where status = 'fading'))::int,
    (count(*) filter (where status = 'inactive'))::int,
    (count(*) filter (where status = 'never_started'))::int,
    now()
  from classed;
$$;

-- MAU of a calendar month and churn against the month before.
create function public.analytics_compute_month(p_month date)
returns public.analytics_monthly
language sql
stable
security definer
set search_path = ''
as $$
  with counted as (
    select id from public.profiles where role = 'client' and not analytics_excluded
  ),
  act as (
    select distinct e.user_id, date_trunc('month', e.occurred_at at time zone 'Asia/Jerusalem')::date as m
    from public.analytics_events e join counted c on c.id = e.user_id
    where e.name in ('app_open', 'first_app_entry')
      and e.occurred_at >= ((p_month - interval '1 month')::timestamp at time zone 'Asia/Jerusalem')
      and e.occurred_at < ((p_month + interval '1 month')::timestamp at time zone 'Asia/Jerusalem')
  )
  select p_month,
    (select count(*) from act where m = p_month)::int,
    (select count(*) from act where m = (p_month - interval '1 month')::date)::int,
    (select count(*) from act a where a.m = (p_month - interval '1 month')::date
       and not exists (select 1 from act b where b.user_id = a.user_id and b.m = p_month))::int,
    now();
$$;

-- Users whose first app entry fell in a month, and how many opened the app 1, 3, 6 and 12
-- calendar months later (only once that month has ended).
create function public.analytics_compute_cohort(p_month date)
returns public.analytics_cohort_monthly
language sql
stable
security definer
set search_path = ''
as $$
  with counted as (
    select id from public.profiles where role = 'client' and not analytics_excluded
  ),
  cohort as (
    select e.user_id from public.analytics_events e join counted c on c.id = e.user_id
    where e.name = 'first_app_entry'
    group by e.user_id
    having date_trunc('month', min(e.occurred_at) at time zone 'Asia/Jerusalem')::date = p_month
  ),
  act as (
    select distinct e.user_id, date_trunc('month', e.occurred_at at time zone 'Asia/Jerusalem')::date as m
    from public.analytics_events e join cohort c on c.user_id = e.user_id
    where e.name in ('app_open', 'first_app_entry')
  ),
  now_month as (select date_trunc('month', now() at time zone 'Asia/Jerusalem')::date as m)
  select p_month,
    (select count(*) from cohort)::int,
    case when (p_month + interval '1 month')::date < (select m from now_month)
      then (select count(*) from act where m = (p_month + interval '1 month')::date)::int end,
    case when (p_month + interval '3 months')::date < (select m from now_month)
      then (select count(*) from act where m = (p_month + interval '3 months')::date)::int end,
    case when (p_month + interval '6 months')::date < (select m from now_month)
      then (select count(*) from act where m = (p_month + interval '6 months')::date)::int end,
    case when (p_month + interval '12 months')::date < (select m from now_month)
      then (select count(*) from act where m = (p_month + interval '12 months')::date)::int end,
    now();
$$;

revoke execute on function public.analytics_compute_activity(date) from public, anon, authenticated;
revoke execute on function public.analytics_compute_month(date) from public, anon, authenticated;
revoke execute on function public.analytics_compute_cohort(date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Keep them: one function for the daily job and the first fill
-- ---------------------------------------------------------------------------

create function public.analytics_activity_rollup(p_from date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Jerusalem')::date;
  v_this_month date := date_trunc('month', v_today)::date;
  v_day date;
begin
  for v_day in select generate_series(p_from, v_today - 1, interval '1 day')::date loop
    insert into public.analytics_activity_daily select * from public.analytics_compute_activity(v_day)
    on conflict (day) do update set
      active = excluded.active, fading = excluded.fading, inactive = excluded.inactive,
      never_started = excluded.never_started, computed_at = excluded.computed_at;
  end loop;
  for v_day in select generate_series(date_trunc('month', p_from)::date, v_this_month, interval '1 month')::date loop
    insert into public.analytics_monthly select * from public.analytics_compute_month(v_day)
    on conflict (month) do update set
      mau = excluded.mau, base = excluded.base, churned = excluded.churned, computed_at = excluded.computed_at;
  end loop;
  -- Cohorts change until their 12th month has passed.
  for v_day in select generate_series(
      greatest(date_trunc('month', p_from)::date, (v_this_month - interval '13 months')::date),
      v_this_month, interval '1 month')::date loop
    insert into public.analytics_cohort_monthly select * from public.analytics_compute_cohort(v_day)
    on conflict (month) do update set
      users = excluded.users, m1 = excluded.m1, m3 = excluded.m3, m6 = excluded.m6, m12 = excluded.m12,
      computed_at = excluded.computed_at;
  end loop;
end;
$$;

revoke execute on function public.analytics_activity_rollup(date) from public, anon, authenticated;

-- The daily job (same body as 20261124180000) also keeps the activity numbers.
create or replace function public.analytics_rollup()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Jerusalem')::date;
  v_day date;
begin
  for v_day in select generate_series(v_today - 8, v_today - 1, interval '1 day')::date loop
    insert into public.analytics_daily select * from public.analytics_compute_day(v_day)
    on conflict (day) do update set
      dau = excluded.dau, wau = excluded.wau, mau = excluded.mau,
      new_users = excluded.new_users, returning_users = excluded.returning_users,
      first_opens = excluded.first_opens, signups_started = excluded.signups_started,
      signups_completed = excluded.signups_completed, approved = excluded.approved,
      first_entries = excluded.first_entries, computed_at = excluded.computed_at,
      dau_ios = excluded.dau_ios, dau_android = excluded.dau_android,
      paywall_views = excluded.paywall_views, paid = excluded.paid;
  end loop;
  -- Before old events go: last 8 days of statuses, this and last month, recent cohorts.
  perform public.analytics_activity_rollup(v_today - 8);
  delete from public.analytics_events where occurred_at < now() - interval '25 months';
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin page: today's statuses (live), the last N months, cohorts
-- ---------------------------------------------------------------------------

create function public.admin_activity_report(p_months integer default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Jerusalem')::date;
  v_this_month date := date_trunc('month', v_today)::date;
  v_months integer := least(greatest(coalesce(p_months, 12), 1), 120);
  v_now jsonb;
  v_rows jsonb;
  v_cohorts jsonb;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;

  v_now := to_jsonb(public.analytics_compute_activity(v_today)) - 'computed_at';

  -- Each month: statuses on its last day (this month: today, live), MAU and churn.
  select coalesce(jsonb_agg(jsonb_build_object(
      'month', g.m,
      'partial', g.m = v_this_month,
      'active', case when g.m = v_this_month then (v_now->>'active')::int else a.active end,
      'fading', case when g.m = v_this_month then (v_now->>'fading')::int else a.fading end,
      'inactive', case when g.m = v_this_month then (v_now->>'inactive')::int else a.inactive end,
      'never_started', case when g.m = v_this_month then (v_now->>'never_started')::int else a.never_started end,
      'mau', m.mau,
      'base', m.base,
      'churned', m.churned
    ) order by g.m), '[]'::jsonb) into v_rows
  from (
    select gs::date as m
    from generate_series((v_this_month - make_interval(months => v_months - 1))::date, v_this_month, interval '1 month') gs
  ) g
  left join public.analytics_activity_daily a on a.day = (g.m + interval '1 month' - interval '1 day')::date
  left join public.analytics_monthly m on m.month = g.m;

  select coalesce(jsonb_agg(to_jsonb(c) - 'computed_at' order by c.month desc), '[]'::jsonb) into v_cohorts
  from public.analytics_cohort_monthly c
  where c.month >= (v_this_month - interval '13 months')::date and c.users > 0;

  return jsonb_build_object('today', v_now, 'months', v_rows, 'cohorts', v_cohorts);
end;
$$;

revoke execute on function public.admin_activity_report(integer) from public, anon;
grant execute on function public.admin_activity_report(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- First fill from the events still kept (up to 25 months back)
-- ---------------------------------------------------------------------------

select public.analytics_activity_rollup(coalesce(
  (select (min(occurred_at) at time zone 'Asia/Jerusalem')::date from public.analytics_events),
  (now() at time zone 'Asia/Jerusalem')::date
));
