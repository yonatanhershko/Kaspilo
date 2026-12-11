-- Repeat every two months (docs/spec.md, repeat options).
alter type public.repeat_frequency add value if not exists 'bimonthly' before 'yearly';

-- Compared as text: a new enum value cannot be used in the transaction that adds it.
create or replace function public.occurrence_date(p_first date, p_frequency public.repeat_frequency, p_n integer)
returns date
language sql
immutable
set search_path = ''
as $$
  select case p_frequency::text
    when 'weekly' then p_first + (p_n * 7)
    when 'monthly' then (p_first + make_interval(months => p_n))::date
    when 'bimonthly' then (p_first + make_interval(months => p_n * 2))::date
    else (p_first + make_interval(years => p_n))::date
  end;
$$;
