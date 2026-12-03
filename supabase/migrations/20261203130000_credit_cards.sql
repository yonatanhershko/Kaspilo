-- Credit cards (docs/spec.md "Credit cards", owner 2026-12-03): a label for which card paid.
-- Per wallet, a name and a color only (never card numbers), up to 10 active cards per wallet.
-- A switch per wallet hides the whole feature without deleting anything. Never changes a
-- total, budget or balance. Additive only: new table, new nullable columns, functions that
-- gain an optional argument or an extra returned column (older app builds keep working).

-- ---------------------------------------------------------------------------
-- Switch on the wallet
-- ---------------------------------------------------------------------------

alter table public.wallets add column cards_enabled boolean not null default false;
grant update (cards_enabled) on public.wallets to authenticated;

-- ---------------------------------------------------------------------------
-- Cards
-- ---------------------------------------------------------------------------

create table public.cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  wallet_id uuid not null,
  name text not null check (char_length(trim(name)) between 1 and 30),
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order integer not null default 0,
  -- a card that has transactions is archived instead of deleted (hidden from the picker)
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  constraint cards_wallet_fk foreign key (wallet_id, user_id)
    references public.wallets (id, user_id) on delete cascade,
  constraint cards_id_wallet_key unique (id, wallet_id)
);

create index cards_wallet_idx on public.cards (wallet_id, sort_order);

alter table public.cards enable row level security;

create policy "cards: own with access" on public.cards for all to authenticated
using (user_id = (select auth.uid()) and (select public.has_access()))
with check (user_id = (select auth.uid()) and (select public.has_access()));

revoke all on public.cards from anon, authenticated;
grant select, delete on public.cards to authenticated;
grant insert (wallet_id, name, color, sort_order) on public.cards to authenticated;
grant update (name, color, sort_order, archived) on public.cards to authenticated;

-- At most 10 active cards per wallet, whatever inserts them (or brings one back).
create function public.enforce_card_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.archived or not old.archived) then
    return new;
  end if;
  if not new.archived then
    perform pg_advisory_xact_lock(hashtextextended('cards:' || new.wallet_id::text, 0));
    if (select count(*) from public.cards where wallet_id = new.wallet_id and not archived and id <> new.id) >= 10 then
      raise exception 'card_limit' using errcode = 'P0001', hint = 'A wallet can have up to 10 cards.';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.enforce_card_limit() from public, anon, authenticated;

create trigger cards_limit before insert or update on public.cards
  for each row execute function public.enforce_card_limit();
create trigger cards_keep_wallet before update on public.cards
  for each row execute function public.keep_wallet();
create trigger rate_limit before insert on public.cards
  for each row execute function public.rate_limit_insert('cards', '30', '500');
create trigger rate_limit_change before update or delete on public.cards
  for each row execute function public.rate_limit_change();

-- ---------------------------------------------------------------------------
-- Which card paid: on transactions and on repeat rules, always a card of the same wallet.
-- A used card cannot be deleted (the app archives it); deleting the wallet removes all.
-- ---------------------------------------------------------------------------

alter table public.transactions add column card_id uuid;
alter table public.transactions add constraint transactions_card_wallet_fk
  foreign key (card_id, wallet_id) references public.cards (id, wallet_id);
create index transactions_card_wallet_idx on public.transactions (card_id, wallet_id) where card_id is not null;

alter table public.recurring_rules add column card_id uuid;
alter table public.recurring_rules add constraint recurring_rules_card_wallet_fk
  foreign key (card_id, wallet_id) references public.cards (id, wallet_id);
create index recurring_rules_card_wallet_idx on public.recurring_rules (card_id, wallet_id) where card_id is not null;

-- ---------------------------------------------------------------------------
-- Repeats carry the card into every row they make
-- ---------------------------------------------------------------------------

drop function public.create_recurring(public.transaction_type, uuid, text, bigint, public.repeat_frequency, date, date);

create function public.create_recurring(
  p_type public.transaction_type,
  p_category_id uuid,
  p_description text,
  p_amount bigint,
  p_frequency public.repeat_frequency,
  p_start_date date,
  p_end_date date default null,
  p_card_id uuid default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.recurring_rules (kind, type, category_id, description, amount, frequency, start_date, end_date, card_id)
  values ('recurring', p_type, p_category_id, coalesce(p_description, ''), p_amount, p_frequency, p_start_date, p_end_date, p_card_id)
  returning id into v_id;
  perform public.materialize_recurring();
  return v_id;
end;
$$;

drop function public.create_installments(public.transaction_type, uuid, text, bigint, integer, date);

create function public.create_installments(
  p_type public.transaction_type,
  p_category_id uuid,
  p_description text,
  p_total bigint,
  p_count integer,
  p_first_date date,
  p_card_id uuid default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  v_base bigint;
  v_remainder bigint;
begin
  if p_count is null or p_count < 2 or p_count > 120 then
    raise exception 'installments count must be 2-120' using errcode = 'P0001';
  end if;
  v_base := p_total / p_count;
  v_remainder := p_total - v_base * p_count;
  if v_base < 1 then
    raise exception 'total is too small for that many payments' using errcode = 'P0001';
  end if;

  insert into public.recurring_rules (kind, type, category_id, description, amount, frequency, start_date, installments_count, occurrences_generated, active, card_id)
  values ('installments', p_type, p_category_id, coalesce(p_description, ''), p_total, 'monthly', p_first_date, p_count, p_count, false, p_card_id)
  returning id into v_id;

  insert into public.transactions (type, amount, description, date, category_id, recurring_rule_id, card_id)
  select
    p_type,
    case when n = 0 then v_base + v_remainder else v_base end,
    coalesce(p_description, ''),
    public.occurrence_date(p_first_date, 'monthly', n),
    p_category_id,
    v_id,
    p_card_id
  from generate_series(0, p_count - 1) as n;

  return v_id;
end;
$$;

create or replace function public.materialize_recurring()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  r public.recurring_rules;
  v_date date;
  v_n integer;
  v_added integer := 0;
begin
  for r in
    select * from public.recurring_rules
    where user_id = (select auth.uid()) and active and kind = 'recurring'
    for update
  loop
    v_n := r.occurrences_generated;
    loop
      v_date := public.occurrence_date(r.start_date, r.frequency, v_n);
      exit when v_date > current_date or (r.end_date is not null and v_date > r.end_date);
      exit when v_n - r.occurrences_generated >= 500;
      insert into public.transactions (user_id, type, amount, description, date, category_id, recurring_rule_id, card_id)
      values (r.user_id, r.type, r.amount, r.description, v_date, r.category_id, r.id, r.card_id);
      v_n := v_n + 1;
      v_added := v_added + 1;
    end loop;
    if v_n <> r.occurrences_generated then
      update public.recurring_rules set occurrences_generated = v_n where id = r.id;
    end if;
  end loop;
  return v_added;
end;
$$;

revoke execute on function public.create_recurring(public.transaction_type, uuid, text, bigint, public.repeat_frequency, date, date, uuid) from public, anon;
revoke execute on function public.create_installments(public.transaction_type, uuid, text, bigint, integer, date, uuid) from public, anon;
grant execute on function public.create_recurring(public.transaction_type, uuid, text, bigint, public.repeat_frequency, date, date, uuid) to authenticated;
grant execute on function public.create_installments(public.transaction_type, uuid, text, bigint, integer, date, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Stats → Cards: expenses per card (null = no card) in one wallet. Runs as the caller (RLS).
-- ---------------------------------------------------------------------------

create function public.card_totals(p_wallet_id uuid, p_from date, p_to date)
returns table (card_id uuid, total bigint, count bigint)
language sql
stable
set search_path = ''
as $$
  select t.card_id, sum(t.amount)::bigint, count(*)
  from public.transactions t
  where t.user_id = (select auth.uid()) and t.wallet_id = p_wallet_id
    and t.type = 'expense' and t.date between p_from and p_to
  group by t.card_id;
$$;

revoke execute on function public.card_totals(uuid, date, date) from public, anon;
grant execute on function public.card_totals(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- History and the CSV export carry the card
-- ---------------------------------------------------------------------------

drop function public.wallet_history(uuid, date, boolean, date, date, timestamptz, uuid, integer);

create function public.wallet_history(
  p_wallet_id uuid,
  p_today date,
  p_upcoming boolean default false,
  p_since date default null,
  p_cursor_date date default null,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 50
)
returns table (
  kind text, id uuid, date date, created_at timestamptz, type public.transaction_type, amount bigint,
  description text, category_id uuid, recurring_rule_id uuid, goal_id uuid, wallet_id uuid, user_id uuid,
  source text, card_id uuid
)
language sql
stable
set search_path = ''
as $$
  with rows as (
    select 'tx'::text as kind, t.id, t.date, t.created_at, t.type, t.amount, t.description,
           t.category_id, t.recurring_rule_id, null::uuid as goal_id, t.wallet_id, t.user_id,
           'new'::text as source, t.card_id
    from public.transactions t
    where t.wallet_id = p_wallet_id
    union all
    select 'deposit'::text, d.id, d.date, d.created_at, null::public.transaction_type, d.amount, ''::text,
           null::uuid, null::uuid, d.goal_id, d.wallet_id, d.user_id, d.source, null::uuid
    from public.goal_deposits d
    where d.wallet_id = p_wallet_id
  )
  select r.*
  from rows r
  where case when p_upcoming then r.date > p_today else r.date <= p_today end
    and (p_since is null or r.date >= p_since)
    and (
      p_cursor_date is null
      or case
           when p_upcoming then (r.date, r.created_at, r.id) > (p_cursor_date, p_cursor_at, p_cursor_id)
           else (r.date, r.created_at, r.id) < (p_cursor_date, p_cursor_at, p_cursor_id)
         end
    )
  order by
    case when p_upcoming then r.date end asc,
    case when p_upcoming then r.created_at end asc,
    case when p_upcoming then r.id end asc,
    r.date desc,
    r.created_at desc,
    r.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 1000);
$$;

revoke execute on function public.wallet_history(uuid, date, boolean, date, date, timestamptz, uuid, integer) from public, anon;
grant execute on function public.wallet_history(uuid, date, boolean, date, date, timestamptz, uuid, integer) to authenticated;
