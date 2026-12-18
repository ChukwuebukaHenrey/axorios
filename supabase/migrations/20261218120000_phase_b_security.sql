-- Phase B: tenant isolation, atomic AI quotas, private receipts (audit S1, S2, S4, S5).
-- Target: axorios-dev until a production push is explicitly approved.

-- ───────── B1. Owners read; the server writes ─────────

drop policy if exists stores_owner_all on public.stores;
drop policy if exists stores_public_read_live on public.stores;
create policy stores_owner_read on public.stores for select to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists products_owner_all on public.products;
create policy products_owner_read on public.products for select to authenticated
  using (public.owns_store(store_id));

drop policy if exists messages_owner_all on public.messages;
create policy messages_owner_read on public.messages for select to authenticated
  using (public.owns_store(store_id));

drop policy if exists media_owner_all on public.media;
create policy media_owner_read on public.media for select to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists site_versions_owner_all on public.site_versions;
create policy site_versions_owner_read on public.site_versions for select to authenticated
  using (public.owns_store(store_id));

drop policy if exists account_settings_owner_all on public.account_settings;
create policy account_settings_owner_read on public.account_settings for select to authenticated
  using (owner_id = (select auth.uid()));

-- Public product reads must not depend on anon being able to select stores.
create or replace function public.is_live_store(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.stores where id = target and status = 'live');
$$;
revoke all on function public.is_live_store(uuid) from public;
grant execute on function public.is_live_store(uuid) to anon, authenticated;

drop policy if exists products_public_read_live on public.products;
create policy products_public_read_live on public.products for select to anon, authenticated
  using (active and public.is_live_store(store_id));

-- Named columns only. No owner_id, usage counters, VAT, or business profile.
create or replace view public.live_stores
with (security_barrier = true, security_invoker = false)
as
select
  id,
  slug,
  brand_kit,
  store_language,
  contact_channels,
  currency,
  status
from public.stores
where status = 'live';

revoke all on public.live_stores from public;
grant select on public.live_stores to anon, authenticated;

-- ───────── B2. Atomic, separate daily quotas ─────────

create table if not exists public.agent_usage (
  store_id uuid not null references public.stores (id) on delete cascade,
  day date not null default current_date,
  bucket text not null check (bucket in ('seller', 'chat', 'creative')),
  used integer not null default 0 check (used >= 0),
  primary key (store_id, day, bucket)
);
alter table public.agent_usage enable row level security;
create policy agent_usage_owner_read on public.agent_usage for select to authenticated
  using (public.owns_store(store_id));

create or replace function public.consume_quota(p_store_id uuid, p_bucket text, p_cap integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  new_used integer;
begin
  if p_bucket not in ('seller', 'chat', 'creative') or p_cap < 1 then
    raise exception 'bad_quota';
  end if;

  insert into public.agent_usage (store_id, day, bucket, used)
  values (p_store_id, current_date, p_bucket, 1)
  on conflict (store_id, day, bucket) do update
    set used = public.agent_usage.used + 1
    where public.agent_usage.used < p_cap
  returning used into new_used;

  if new_used is null then
    return false;
  end if;

  -- Keep the existing settings counter as today's total across buckets.
  update public.stores
  set
    agent_requests_today = case
      when agent_requests_date = current_date then agent_requests_today + 1
      else 1
    end,
    agent_requests_date = current_date
  where id = p_store_id;

  return true;
end;
$$;

revoke all on function public.consume_quota(uuid, text, integer) from public;
grant execute on function public.consume_quota(uuid, text, integer) to service_role;

-- ───────── B3. Private bucket for receipts and other non-storefront files ─────────

insert into storage.buckets (id, name, public)
values ('store-private', 'store-private', false)
on conflict (id) do update set public = false;
