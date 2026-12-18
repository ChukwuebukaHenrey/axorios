-- Phase A money integrity (Nigeria roadmap).
-- Target: axorios-dev only until production push is explicitly approved.

-- Capture mismatches and operator review (audit F5).
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in (
    'pending',
    'approved',
    'paid',
    'failed',
    'cancelled',
    'refunded',
    'partially_refunded',
    'needs_review'
  ));

/**
 * Mark an order paid and decrement stock in one transaction (audit F1 + F4).
 * Idempotent when already paid. Refuses refunded / cancelled / needs_review.
 */
create or replace function public.settle_order(
  p_order_id uuid,
  p_store_id uuid,
  p_capture_id text,
  p_paid_at timestamptz,
  p_customer_ref text,
  p_fee_minor bigint,
  p_net_minor bigint,
  p_buyer_country char(2)
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.orders;
  line jsonb;
  pid uuid;
  qty integer;
  newly boolean := false;
begin
  select * into o
  from public.orders
  where id = p_order_id and store_id = p_store_id
  for update;

  if not found then
    raise exception 'order_not_found';
  end if;

  if o.status = 'paid' then
    return jsonb_build_object('order', to_jsonb(o), 'newly_paid', false);
  end if;

  if o.status not in ('pending', 'approved', 'failed') then
    raise exception 'order_not_settleable';
  end if;

  update public.orders
  set
    status = 'paid',
    paypal_capture_id = p_capture_id,
    paid_at = p_paid_at,
    customer_ref = coalesce(customer_ref, p_customer_ref),
    paypal_fee_minor = p_fee_minor,
    paypal_net_minor = p_net_minor,
    buyer_country = case
      when p_buyer_country is not null and p_buyer_country ~ '^[A-Z]{2}$' then p_buyer_country
      else buyer_country
    end
  where id = p_order_id and store_id = p_store_id
  returning * into o;

  newly := true;

  for line in select value from jsonb_array_elements(o.items)
  loop
    pid := (line->>'productId')::uuid;
    qty := greatest(0, coalesce((line->>'quantity')::integer, 0));
    if qty > 0 then
      update public.products
      set stock = greatest(0, stock - qty)
      where id = pid and store_id = p_store_id;
    end if;
  end loop;

  return jsonb_build_object('order', to_jsonb(o), 'newly_paid', newly);
end;
$$;

revoke all on function public.settle_order(uuid, uuid, text, timestamptz, text, bigint, bigint, char) from public;
grant execute on function public.settle_order(uuid, uuid, text, timestamptz, text, bigint, bigint, char) to service_role;

-- Best-effort durable checkout throttle (audit F9).
create table if not exists public.checkout_attempts (
  id bigint generated always as identity primary key,
  attempt_key text not null,
  created_at timestamptz not null default now()
);
create index if not exists checkout_attempts_key_created_idx
  on public.checkout_attempts (attempt_key, created_at desc);
alter table public.checkout_attempts enable row level security;
-- No policies: service role only.
