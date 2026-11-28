-- Admin deletes a user (docs/spec.md "Admin web" → "Delete user").
-- Same path as delete_account: removing the auth user cascades every row of theirs.

-- Kept after the user is gone: who deleted which id, when. No email or name (the person is deleted).
create table public.admin_user_deletions (
  id bigint generated always as identity primary key,
  deleted_user_id uuid not null,
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.admin_user_deletions enable row level security;
-- No policies: written only by the function below; read with SQL by the owner.
revoke all on public.admin_user_deletions from anon, authenticated;

create function public.admin_delete_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'you cannot delete yourself' using errcode = 'P0001';
  end if;

  select role::text into v_role from public.profiles where id = p_user_id;
  if not found then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  if v_role <> 'client' then
    raise exception 'admins cannot be deleted here' using errcode = 'P0001';
  end if;
  -- A running store subscription would keep billing: cancel or refund it in the store first.
  if exists (
    select 1 from public.store_subscriptions s
    where s.user_id = p_user_id and s.expires_at > now() and s.refunded_at is null
  ) then
    raise exception 'user has a running store subscription' using errcode = 'P0001';
  end if;

  insert into public.admin_user_deletions (deleted_user_id, actor_id) values (p_user_id, (select auth.uid()));
  -- Like delete_account: the change rate limit does not apply to this delete.
  perform set_config('kaspilo.deleting_account', 'on', true);
  delete from auth.users where id = p_user_id;
end;
$$;

revoke execute on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;
