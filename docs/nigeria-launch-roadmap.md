# Nigeria-ready AxoriOS execution plan

Source: research session 18 Dec 2026. Companion to [AXORIOS-AUDIT.md](./AXORIOS-AUDIT.md) and [audit-product-review.md](./audit-product-review.md).

Verified against current `main` (audit findings still open). Direction is locked: **Paystack for local NGN**, **PayPal for diaspora/cross-border**, **seller’s own merchant credentials** (no AxoriOS custody), **Market family redesign only**, **money bugs before live NG checkout**.

```mermaid
flowchart TD
  A[PhaseA MoneyIntegrity] --> B[PhaseB TenantSecurity]
  B --> C[PhaseC PaystackAndAccounts]
  C --> D[PhaseD MarketStorefront]
  D --> E[PhaseE OpsAndHonesty]
  C --> F[ChatAndDistribution]
  D --> F
```

---

## Locked product rules

- AxoriOS never holds seller funds. Buyers pay the seller’s Paystack or PayPal account.
- NGN checkout charges NGN on Paystack. Foreign / PayPal chat links keep today’s FX quote into `settlement_currency` (usually USD) on PayPal.
- Paga stays link-out + ledger for PayPal→naira withdrawals ([docs/spec-v2.md](docs/spec-v2.md) Money section).
- Studio/Kiosk remain cut. Web chat bubble is restored as Core for Nigeria.
- Dev work uses a **separate Supabase project + Vercel preview**. Do not point migrations or e2e at the judged production DB blindly.

---

## Phase A — Money integrity (gate for any live payment)

**Why:** A refunded order can become `paid` again; stock and refunds are wrong under races.

### A1. Settlement status guard (audit F1)

**Verified:** [`src/modules/orders/service.ts`](src/modules/orders/service.ts) `settleOrder` returns early only when `status === "paid"`. `markPaid` updates `.neq("status", "paid")`, so `refunded` / `partially_refunded` flip back. Receipt page [`src/app/s/[slug]/order/[id]/page.tsx`](src/app/s/[slug]/order/[id]/page.tsx) calls `settleOrder` every visit.

**Requirements:**
- Allow capture/settlement only from `pending`, `approved`, or `failed`.
- Never settle from `refunded`, `partially_refunded`, `cancelled`, or `paid`.
- Receipt copy must treat refunded statuses as settled-out, not unpaid (`statusCopy` today maps unknown → unpaid).
- Test: refund order → reload receipt → webhook replay → status stays refunded; stock unchanged.

### A2. Atomic paid + stock (audit F4)

**Verified:** `markPaid` updates order then `decrementStock` in [`src/modules/catalog/service.ts`](src/modules/catalog/service.ts) (read-then-write per line, no transaction).

**Requirements:**
- Add SQL RPC `settle_order(order_id, store_id, capture fields…)` that: (1) updates order to `paid` only if status is settleable, (2) decrements stock for line items in the same function, (3) is idempotent if already `paid`.
- Call RPC from `markPaid` via service role.
- Concurrent-order test: two paid orders cannot lose a stock update.

### A3. Capture mismatch → needs_review (audit F5)

**Verified:** amount/currency mismatch → `console.error` + `failed` while money was taken.

**Requirements:**
- Migration: add order status `needs_review` (or reuse a dedicated flag if status enum expansion is constrained — prefer new status + dashboard label).
- On mismatch: set `needs_review`, keep capture id, alert (structured log now; Sentry in Phase E).
- Buyer receipt: clear “payment received, under review” copy — not “failed”.

### A4. Refund pending totals (audit F7)

**Verified:** [`src/modules/orders/refunds.ts`](src/modules/orders/refunds.ts) line ~119 applies totals when provider status is not `failed`, including `pending`. No reverse on later failure.

**Requirements:**
- Apply `refunded_*` + order status only when provider status is `completed`.
- On webhook `COMPLETED` for a known pending row: apply once.
- On later failure: mark refund row `failed` without having inflated totals.
- Test pending → completed and pending → failed paths.

### A5. Checkout abuse floor (audit F9)

**Verified:** [`src/app/api/checkout/route.ts`](src/app/api/checkout/route.ts) is public, unthrottled; pending orders never expire.

**Requirements:**
- Rate limit by IP + slug (edge middleware or simple store+IP counter).
- Expire or cancel `pending` older than a fixed window (e.g. 24h) via Inngest cron.
- Keep server-side pricing (`priceCart`); never trust client totals.

**Phase A exit:** unit + e2e prove refund reload safety, atomic stock, mismatch status, pending-refund correctness.

---

## Phase B — Tenant isolation and quotas

### B1. RLS write lockdown (audit S1, S2)

**Verified:** [`supabase/migrations/20261104000000_init.sql`](supabase/migrations/20261104000000_init.sql) `stores_owner_all` is `FOR ALL` with no column limits; `stores_public_read_live` exposes every column of live stores. Unchanged by later migrations.

**Requirements:**
- Owners: `SELECT` only on `stores` (and similarly tighten write-heavy tables listed in audit: products, messages, media, site_versions, account_settings where app already writes via service role).
- All mutations go through module functions using service role + `storeId` from session.
- Public: view or column-limited policy for live storefront fields only (name, slug, currency, kit-facing columns) — not `owner_id`, usage counters, VAT internals if not needed publicly.
- Extend [`scripts/e2e-rls-v2.mts`](scripts/e2e-rls-v2.mts) to assert owner **cannot** PATCH `agent_requests_today`, `status`, `slug`, `is_demo`.

### B2. Atomic AI quota (audit S4)

**Verified:** [`src/modules/agent/limits.ts`](src/modules/agent/limits.ts) read-then-write; shared 300/day for seller agent + chat-reply + creative.

**Requirements:**
- SQL `consume_quota(store_id)` atomic increment with daily reset.
- Separate budgets: seller assistant vs customer chat (creative can share seller or have its own small cap).
- Keep max 8 tool steps; refuse cleanly when capped.

### B3. Private receipts bucket (audit S5)

**Verified:** `store-assets` bucket is `public=true`; media uses `getPublicUrl`; expenses point at media.

**Requirements:**
- Private bucket (or path) for receipts/non-storefront files; signed URLs for seller Money/Expenses.
- Storefront art can remain public.

---

## Phase C — Nigerian rails (Paystack + per-store accounts)

**Verified baseline:**
- [`paymentProvider()`](src/modules/payments/index.ts) always returns PayPal; no `payment_accounts` table.
- NGN is **not** PayPal-chargeable ([`currency.ts`](src/modules/payments/currency.ts)); stores FX-quote into `settlement_currency`.
- Checkout UI is PayPal-only ([`cart.tsx`](src/modules/storefront/components/cart.tsx), [`paypal-checkout.tsx`](src/modules/storefront/components/paypal-checkout.tsx), API returns `paypalOrderId`).
- Money page shows whole-account PayPal balance ([`money/page.tsx`](src/app/(dashboard)/dashboard/money/page.tsx)).

### C1. Schema: `payment_accounts` + generic provider columns

**Requirements:**
- Table `payment_accounts`: `id`, `store_id`, `provider` (`paypal` | `paystack`), `mode` (`sandbox` | `live`), encrypted credentials (reuse [`src/lib/crypto.ts`](src/lib/crypto.ts)), `webhook_id` nullable, `status`, timestamps. Unique `(store_id, provider)`.
- Orders: add `payment_provider`, `provider_order_id`, `provider_capture_id` (keep `paypal_*` columns populated for PayPal for back-compat, or migrate reads to generic fields in one PR — prefer additive columns + dual-write first).
- `refunds`: generic `provider_refund_id` alongside `paypal_refund_id`.
- `webhook_events` check constraint: add `paystack`.
- Env: `PAYSTACK_SECRET_KEY` / `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` for platform test; per-store keys in `payment_accounts` for real sellers. Extend [`src/lib/env.ts`](src/lib/env.ts) + [`.env.example`](.env.example).

### C2. Registry: `paymentProviderFor(storeId)`

**Requirements:**
- Replace global `paymentProvider()` with store-scoped lookup.
- PayPal adapter: stop hardcoding sandbox host; use account `mode` (and allow `PAYPAL_ENV` live when account is live).
- New [`src/modules/payments/adapters/paystack.ts`](src/modules/payments/adapters/paystack.ts) implementing [`PaymentProvider`](src/modules/payments/types.ts): initialize transaction, checkout URL, verify on return/webhook (map to `capture` semantics), refund, balances/transactions best-effort or stub with honest UI if API-limited.
- `isChargeable` becomes provider-aware: NGN chargeable on Paystack; PayPal set unchanged.

### C3. Checkout routing

**Requirements:**
- `POST /api/checkout` accepts optional `provider` or chooses: if store has active Paystack and currency is NGN → Paystack; else PayPal with existing `quote()` path.
- Response: `{ provider, providerOrderId, approveUrl }` (stop requiring `paypalOrderId` alone).
- Cart UI: show Paystack button for NGN stores with connected Paystack; keep PayPal for diaspora / when PayPal account connected.
- Chat `send_payment_link`: prefer Paystack for NGN local links; PayPal when seller/tool requests cross-border or only PayPal is connected.
- Webhooks: [`src/app/api/webhooks/paystack/route.ts`](src/app/api/webhooks/paystack/route.ts) — verify signature, record event, Inngest job, 200. Reuse settle/refund confirm paths with provider id.

### C4. Seller Connections / Money honesty

**Requirements:**
- Settings → Payments: connect Paystack (paste secret/public keys encrypted) and/or PayPal app credentials; approval card before save.
- Money overview: balance only from **that store’s** connected account; hide platform whole-account balance for non-demo (closes F3).
- Paga withdrawals unchanged (link-out).
- Demo store may keep shared sandbox credentials behind `is_demo`.

**Phase C exit:** two test stores; NGN Paystack sandbox payment marks order paid; USD/GBP PayPal path still works; Money shows only that store’s rail.

---

## Phase D — Market storefront redesign + Nigeria buyer UX

**Verified:** Only Market presets exist ([`presets.ts`](src/modules/storefront/presets.ts)); Studio/Kiosk are schema-only. Default first draft is `market/warm-bakery`. No visit writes. No web chat bubble. Delivery zones only on seller Context tab. Storefront uncached.

### D1. Redesign Market presets (design + tokens)

**Requirements:**
- Redesign the four Market presets for phone-first Nigerian retail (cake, fashion, gadgets as reference niches).
- Brand-first hero (full-bleed when photo-led), real product imagery, expressive fonts from brand kit, no generic purple/cream AI look.
- Fix bakery/`playful.tsx` so section **variants actually change layout** (today playful ignores `section.variant`).
- Compress bakery PNGs under [`public/images/stores/bakery/`](public/images/stores/bakery/); serve via `next/image`.
- Agent first draft: niche → preset mapping in [`seller.ts`](src/modules/agent/seller.ts) (`choose_template` / `create_brand_kit`); fill story/FAQ defaults without inventing fake testimonials (keep `edit_site` rules).
- Acceptance: Lighthouse mobile performance ≥ 85 on `/s/demo` after cache work (D4); visual review at 360px.

### D2. Visit tracking

**Requirements:**
- Service-role insert into `store_visits` on live storefront views (hook from [`app/s/[slug]/page.tsx`](src/app/s/[slug]/page.tsx) or lightweight `/api/visit`); no cookies/PII.
- Optional: tracked link redirect writer for `link_clicks` when Marketing needs it; otherwise remove or label Home conversion tiles until clicks exist.
- Home/Store metrics then reflect real traffic for non-demo stores.

### D3. Web chat bubble + WhatsApp link

**Requirements:**
- Ship cut step 3.3: in-page web chat bubble on storefront → sales agent (same tools as Telegram), channel `"web"` for messaging (not only checkout).
- Always show `wa.me` when `contact_channels.whatsapp` is set; seller Settings/Context must write WhatsApp number (today almost nothing writes `contact_channels`).
- Telegram deep link remains.

### D4. Delivery zones on buyer path

**Requirements:**
- Load `business_profile.deliveryZones` in [`storefront/service.ts`](src/modules/storefront/service.ts).
- Show zones on storefront; cart delivery note: zone select + name/phone/address (or pickup).
- Seller/agent tool to set zones (Zod-validated string list).

### D5. Cache live storefront (audit O3)

**Requirements:**
- Split draft preview from live route if needed; cache live HTML/data and revalidate on publish.
- Keep draft `noindex` + signed token behavior.

---

## Phase E — Ops, honesty, launch readiness

**Verified still open:** no `error.tsx`, no CI, no rate limits beyond AI cap, Twilio dormant, demo adapters post nowhere, e2e hits production URL.

### E1. Observability
- Sentry (or equivalent) + `error.tsx` / `global-error.tsx` per route group.
- External uptime on `/api/health` and `/s/demo`.

### E2. CI
- GitHub Actions: typecheck, lint, unit tests, RLS script against **dev** project.
- Fix existing React-compiler lint errors in smoothui if still present.

### E3. Staging
- Second Supabase project; Vercel preview env with own PayPal sandbox, Paystack test keys, Telegram test bot.
- Point e2e scripts at staging URL via env, not hardcoded `axorios.vercel.app`.

### E4. Product honesty
- Label or hide demo-only Meta/TikTok/Google for non-demo stores (entry gates exist; publish job must re-check demo slug — today [`post-publish.ts`](src/modules/jobs/post-publish.ts) does not).
- Remove or clearly dormant-flag Twilio from seller-facing UI.
- Pricing/marketing pages must not claim live WhatsApp automation until tested.

### E5. Paid tiers before first stranger paying
- Vercel Pro + Supabase Pro when first real seller is invited (Hobby non-commercial; Free DB pause risk).

---

## Requirements traceability

| Product need | Plan item | Spec / audit |
|---|---|---|
| Nigerian local pay | C1–C3 Paystack | User goal; N9 extensibility |
| Diaspora pay | Keep PayPal + quote | F4.1–F4.3, demo script |
| Never hold funds | Per-store accounts | Spec v2 Money |
| Refund correctness | A1, A4 | Spec v2 refunds; F1/F7 |
| Store isolation | B1 | N4, N5; S1/S2 |
| Usable store design | D1 | F3.1–F3.5; user goal |
| Chat where buyers are | D3 web + wa.me | F3.7, F5.1; cut 3.3 restored |
| Real visits | D2 | Spec Home/Store |
| Judge/prod safety → now launch safety | E | N7; O1/O2/O6 |

---

## Out of scope (this roadmap)

- Flutterwave (Paystack only for v1 local rail)
- Platform split / AxoriOS % of sales (needs processor partner approval later)
- Studio/Kiosk families, Meta live posting, Jumia/Konga
- 100k-user scale work, microservices, replacing Inngest
- Custodial wallets

---

## Suggested build order in repo

1. Migration + tests for A1–A4 on a planning branch.
2. B1–B2 migration + extend `e2e-rls-v2`.
3. C1–C3 Paystack adapter + checkout UI dual rail.
4. D1 Market visual pass in parallel with C once A is green.
5. D2–D4 then E before inviting non-demo sellers.

