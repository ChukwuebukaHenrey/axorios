import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { env } from "@/lib/env";
import { t } from "@/lib/messages";
import { formatMinor } from "@/lib/money";
import { serviceRoleClient } from "@/lib/supabase/service-role";
import { BrandKitSchema } from "@/modules/brand";
import { getChannel } from "@/modules/channels";
import { listProducts } from "@/modules/catalog";
import { contactFromCheckout } from "@/modules/customers";
import { isChargeable, paymentProvider, quote } from "@/modules/payments";
import { CheckoutError, OrderLineSchema, priceCart, vatFor, type CartItem, type OrderLine } from "./schema";
import { canSettleStatus } from "./settleable";

type OrderRow = Database["public"]["Tables"]["orders"]["Row"];

export type Order = Omit<OrderRow, "items"> & { items: OrderLine[] };

function toOrder(row: OrderRow): Order {
  return { ...row, items: OrderLineSchema.array().parse(row.items) };
}

type NewOrder = {
  storeId: string;
  slug: string;
  items: CartItem[];
  channel: "web" | "telegram" | "whatsapp" | "instagram";
  customerRef?: string;
  deliveryNote?: string;
};

/** PayPal charges the owner's currency when it can. Otherwise the settlement currency, at a rate locked on the order. */
async function chargeFor(totalMinor: number, currency: string, settlementCurrency: string) {
  if (isChargeable(currency)) return { minor: totalMinor, currency, rate: null, source: null };
  if (!isChargeable(settlementCurrency)) throw new CheckoutError("currency_not_supported");
  const { chargeMinor, rate, source } = await quote(totalMinor, currency, settlementCurrency);
  if (chargeMinor <= 0) throw new CheckoutError("empty_total");
  return { minor: chargeMinor, currency: settlementCurrency, rate, source };
}

/** Prices the cart from the database, saves the order, then opens its PayPal checkout. */
export async function createOrder({ storeId, slug, items, channel, customerRef, deliveryNote }: NewOrder) {
  const db = serviceRoleClient();
  const { data: store, error: storeError } = await db
    .from("stores")
    .select("brand_kit, settlement_currency, country, vat_registered, vat_rate_bp, prices_include_tax")
    .eq("id", storeId)
    .single();
  if (storeError) throw new Error(`Store read failed: ${storeError.code}`);

  const { lines, totalMinor: subtotal, currency } = priceCart(await listProducts(storeId), items);
  // VAT is worked out here, never by the model, and stored on the order (spec v2). Delivery stays in the seller's country.
  const vat = vatFor(subtotal, {
    vatRegistered: store.vat_registered,
    vatRateBp: store.vat_rate_bp,
    pricesIncludeTax: store.prices_include_tax,
  });
  const totalMinor = vat.grossMinor;
  const charge = await chargeFor(totalMinor, currency, store.settlement_currency);

  const { data: row, error } = await db
    .from("orders")
    .insert({
      store_id: storeId,
      items: lines as unknown as Json,
      total_minor: totalMinor,
      currency,
      charge_total_minor: charge.minor,
      charge_currency: charge.currency,
      fx_rate: charge.rate,
      fx_source: charge.source,
      channel,
      customer_ref: customerRef ?? null,
      delivery_note: deliveryNote || null,
      tax_minor: vat.taxMinor,
      tax_rate_bp: vat.rateBp,
      tax_inclusive: vat.inclusive,
      delivery_country: store.country,
    })
    .select("*")
    .single();
  if (error) throw new Error(`Order create failed: ${error.code}`);

  const kit = BrandKitSchema.safeParse(store.brand_kit);
  const brandName = kit.success ? kit.data.name : slug;
  const appUrl = env().NEXT_PUBLIC_APP_URL;
  const session = await paymentProvider().createCheckout({
    orderId: row.id,
    amountMinor: row.charge_total_minor,
    currency: row.charge_currency,
    description: `${brandName}: ${lines.map((l) => `${l.quantity} x ${l.name}`).join(", ")}`,
    brandName,
    returnUrl: `${appUrl}/s/${slug}/order/${row.id}`,
    cancelUrl: `${appUrl}/s/${slug}`,
  });

  const { error: linkError } = await db
    .from("orders")
    .update({ paypal_order_id: session.providerOrderId })
    .eq("id", row.id)
    .eq("store_id", storeId);
  if (linkError) throw new Error(`Order update failed: ${linkError.code}`);

  return { order: toOrder({ ...row, paypal_order_id: session.providerOrderId }), approveUrl: session.approveUrl };
}

/** Starts a web checkout. Only a live store can sell. */
export async function startWebCheckout(slug: string, items: CartItem[], deliveryNote?: string) {
  const { data: store, error } = await serviceRoleClient()
    .from("stores")
    .select("id")
    .eq("slug", slug)
    .eq("status", "live")
    .maybeSingle();
  if (error) throw new Error(`Store read failed: ${error.code}`);
  if (!store) throw new CheckoutError("store_not_found");
  return createOrder({ storeId: store.id, slug, items, channel: "web", deliveryNote });
}

export async function getOrder(storeId: string, orderId: string): Promise<Order | null> {
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return null;
  const { data, error } = await serviceRoleClient()
    .from("orders")
    .select("*")
    .eq("id", orderId)
    .eq("store_id", storeId)
    .maybeSingle();
  if (error) throw new Error(`Order read failed: ${error.code}`);
  return data && toOrder(data);
}

/**
 * Orders the seller should act on, newest first. Takes the signed-in seller's client, so row-level security applies.
 * Pending orders are left out: most are carts the buyer never paid for.
 */
export async function listSellerOrders(supabase: SupabaseClient<Database>, storeId: string): Promise<Order[]> {
  const { data, error } = await supabase
    .from("orders")
    .select("*")
    .eq("store_id", storeId)
    .in("status", ["paid", "approved", "failed"])
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(`Order list failed: ${error.code}`);
  return data.map(toOrder);
}

export const ORDER_LIST_STATUSES = [
  "paid",
  "approved",
  "failed",
  "needs_review",
  "refunded",
  "partially_refunded",
] as const;
export const ORDERS_PAGE_SIZE = 25;

/**
 * One page of the seller's orders, newest first, with the total count for paging. RLS applies (seller's client).
 * `q` matches a product name, the customer, the delivery note, the channel, or the start of the order id.
 * Test orders stay hidden.
 */
export async function listOrdersPage(
  supabase: SupabaseClient<Database>,
  storeId: string,
  { page = 1, q = "", status }: { page?: number; q?: string; status?: (typeof ORDER_LIST_STATUSES)[number] } = {},
): Promise<{ orders: Order[]; total: number; page: number; pages: number }> {
  let query = supabase
    .from("orders")
    .select("*", { count: "exact" })
    .eq("store_id", storeId)
    .neq("source", "test")
    .in("status", status ? [status] : [...ORDER_LIST_STATUSES]);

  const term = q.trim().slice(0, 80);
  if (term) {
    // PostgREST filter syntax: drop characters that would end or split the expression.
    const safe = term.replace(/[^\p{L}\p{N} @._'-]/gu, " ").trim();
    const ors: string[] = [];
    if (safe) ors.push(`customer_ref.ilike.*${safe}*`, `delivery_note.ilike.*${safe}*`, `channel.ilike.*${safe}*`);
    const hex = term.replace(/^#/, "").toLowerCase();
    if (/^[0-9a-f]{4,8}$/.test(hex)) ors.push(`and(id.gte.${hex.padEnd(8, "0")}-0000-0000-0000-000000000000,id.lte.${hex.padEnd(8, "f")}-ffff-ffff-ffff-ffffffffffff)`);
    if (safe) {
      const { data: products } = await supabase.from("products").select("id").eq("store_id", storeId).ilike("name", `%${safe}%`).limit(20);
      for (const p of products ?? []) ors.push(`items.cs.${JSON.stringify(JSON.stringify([{ productId: p.id }]))}`);
    }
    if (ors.length === 0) return { orders: [], total: 0, page: 1, pages: 1 };
    query = query.or(ors.join(","));
  }

  const pageNo = Math.max(1, Math.floor(page));
  const from = (pageNo - 1) * ORDERS_PAGE_SIZE;
  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + ORDERS_PAGE_SIZE - 1);
  // Asking past the last page returns 416 from PostgREST; treat as empty.
  if (error && error.code !== "PGRST103") throw new Error(`Order list failed: ${error.code}`);
  const total = count ?? 0;
  return { orders: (data ?? []).map(toOrder), total, page: pageNo, pages: Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE)) };
}

/** For a provider's webhook, where the store comes from our own order row. An order we don't know is ignored. */
export async function settleByProviderOrder(providerOrderId: string): Promise<Order | null> {
  const { data, error } = await serviceRoleClient()
    .from("orders")
    .select("*")
    .eq("paypal_order_id", providerOrderId)
    .maybeSingle();
  if (error) throw new Error(`Order read failed: ${error.code}`);
  return data && settleOrder(toOrder(data));
}

/** Only the first call for an order changes anything, so stock moves once however often this runs. */
type Captured = { captureId: string; payerEmail?: string; payerCountry?: string; feeMinor?: number; netMinor?: number };

/**
 * A chat buyer gets a receipt in the same chat the moment the order first turns paid (markPaid only gets here once,
 * whether the return page or the webhook captured). Telegram only: the WhatsApp window may be closed. Never blocks the sale.
 */
async function notifyPaidInChat(row: OrderRow): Promise<void> {
  if (row.channel !== "telegram" || !row.customer_ref) return;
  try {
    const { data: store } = await serviceRoleClient().from("stores").select("slug, brand_kit").eq("id", row.store_id).maybeSingle();
    const kit = BrandKitSchema.safeParse(store?.brand_kit);
    const name = kit.success ? kit.data.name : (store?.slug ?? "The shop");
    const charged = row.charge_currency !== row.currency ? t.chat.paidCharged.replace("{amount}", formatMinor(row.charge_total_minor, row.charge_currency)) : "";
    const text = t.chat.paid
      .replace("{order}", row.id.slice(0, 8).toUpperCase())
      .replace("{total}", formatMinor(row.total_minor, row.currency))
      .replace("{charged}", charged)
      .replace("{store}", name);
    await getChannel("telegram").send(row.customer_ref, { text });
  } catch (e) {
    console.error(`Paid notice failed on order ${row.id}: ${(e as Error).message}`);
  }
}

async function markPaid(order: Order, { captureId, payerEmail, payerCountry, feeMinor, netMinor }: Captured): Promise<Order> {
  const paidAt = new Date().toISOString();
  const customerRef = order.customer_ref ?? payerEmail ?? null;
  const buyerCountry = payerCountry && /^[A-Z]{2}$/.test(payerCountry) ? payerCountry : null;

  // Atomic paid + stock (audit F4). Refuses non-settleable statuses (audit F1).
  const { data, error } = await serviceRoleClient().rpc("settle_order", {
    p_order_id: order.id,
    p_store_id: order.store_id,
    p_capture_id: captureId,
    p_paid_at: paidAt,
    p_customer_ref: customerRef,
    p_fee_minor: feeMinor ?? null,
    p_net_minor: netMinor ?? null,
    p_buyer_country: buyerCountry,
  });
  if (error) {
    if (error.message?.includes("order_not_settleable") || error.code === "P0001") {
      return (await getOrder(order.store_id, order.id)) ?? order;
    }
    throw new Error(`Mark paid failed: ${error.code ?? error.message}`);
  }
  const payload = data as { order: OrderRow; newly_paid: boolean } | null;
  if (!payload?.order) return (await getOrder(order.store_id, order.id)) ?? order;
  const updated = payload.order;
  // Stock already moved inside settle_order. Side effects only on the first successful settle.
  if (payload.newly_paid) {
    await notifyPaidInChat(updated);
    try {
      const contactId = await contactFromCheckout(order.store_id, { orderId: order.id, email: payerEmail, country: payerCountry });
      if (contactId) updated.contact_id = contactId;
    } catch (e) {
      console.error(`Contact from checkout failed on order ${order.id}: ${(e as Error).message}`);
    }
  }
  return toOrder(updated);
}

const SETTLEABLE_FOR_UPDATE = ["pending", "approved", "failed"] as const;

async function setStatus(
  order: Order,
  status: "approved" | "failed" | "needs_review",
  captureId?: string,
): Promise<Order> {
  const { data, error } = await serviceRoleClient()
    .from("orders")
    .update({ status, ...(captureId && { paypal_capture_id: captureId }) })
    .eq("id", order.id)
    .eq("store_id", order.store_id)
    .in("status", [...SETTLEABLE_FOR_UPDATE])
    .select("*");
  if (error) throw new Error(`Order update failed: ${error.code}`);
  return data[0] ? toOrder(data[0]) : order;
}

/** Captures if the buyer has approved, and records the outcome. Safe to run any number of times. */
export async function settleOrder(order: Order): Promise<Order> {
  if (!order.paypal_order_id) return order;
  // Refunded / cancelled / needs_review / already paid must never capture again (audit F1).
  if (!canSettleStatus(order.status)) return order;

  const result = await paymentProvider().capture(order.paypal_order_id);
  if (result.status === "pending") return setStatus(order, "approved", result.captureId);
  if (result.status === "declined") return setStatus(order, "failed");
  if (result.status === "not_approved") return order;

  // Money taken but amount wrong: review, not a silent "failed" (audit F5).
  if (result.amountMinor !== order.charge_total_minor || result.currency !== order.charge_currency) {
    console.error(`Capture amount mismatch on order ${order.id}`);
    return setStatus(order, "needs_review", result.captureId);
  }
  return markPaid(order, result);
}

/** Paid orders not yet fulfilled, excluding test orders. A count only: the top bar and Home show it. */
export async function countToFulfil(storeId: string): Promise<number> {
  const { count, error } = await serviceRoleClient()
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("store_id", storeId)
    .eq("status", "paid")
    .is("fulfilled_at", null)
    .neq("source", "test");
  if (error) throw new Error(`Order count failed: ${error.code}`);
  return count ?? 0;
}
