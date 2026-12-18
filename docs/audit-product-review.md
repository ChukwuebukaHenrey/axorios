# Audit vs product review

Date: 18 Dec 2026. Reviewed [`AXORIOS-AUDIT.md`](./AXORIOS-AUDIT.md) (15 Nov 2026, baseline `46679a3`) against `REQUIREMENTS.md`, `docs/spec-v2.md`, and the current tree. Findings re-verified in code before the Nigeria roadmap.

## Verdict

The audit is **valid on the money and security path it read**. It is **incomplete as a product audit**, and it slightly aimed at a commercial multi-tenant SaaS instead of the hackathon prototype plus intentional v2 workspace.

Trust it for financial integrity, RLS shape, and ops risk. Do not let the 100k scale/cost sections set priority.

## What holds up (still true in tree)

| Finding | Evidence |
| --- | --- |
| **F1** Refunded order can become `paid` again | `settleOrder` early-returns only for `paid`; `markPaid` updates any other status; receipt page calls settle on every visit |
| **F4** Stock decrement not atomic with paid | Read-then-write in `catalog/service.ts` after paid update |
| **F5** Capture amount mismatch → `failed` after money taken | `console.error` + `setStatus(..., "failed")` |
| **F7** Pending refunds inflate `refunded_*` immediately | `refunds.ts` applies when status is not `failed` |
| **S1 / S2** Owner `FOR ALL` RLS; public live store exposes all columns | Unchanged since `20261104000000_init.sql` |
| **S4** AI cap read-then-write; no HTTP rate limits | `agent/limits.ts`; no middleware limiter |
| **Visits / clicks never written** | `store_visits` / `link_clicks` only seeded and read |
| **One PayPal app, no payee** | `paymentProvider()` always returns sandbox PayPal; no `payment_accounts` |

## Where the audit framed the wrong product

- Spec v2 **intentionally** added Money, AG Studio, VAT, Shopify, Zapier, and demo adapters for the judged demo. Calling them “over-built” fights the product.
- Paystack / local rails are right for a **Nigerian commercial** market, not for hackathon acceptance (sandbox PayPal).
- Web chat: `REQUIREMENTS.md` F3.7 / F5.1 require it; build plan cut step 3.3. Audit followed README and missed the requirements/plan split.
- Nigeria PayPal receiving eligibility is a fair **live-product** unknown, not a hole in the sandbox submission.

## What the audit left unread

Storefront renderer (~2.4k lines), most dashboard UI (~21k), creative / Shopify / Zapier / publishers internals, test bodies, and the product specs themselves. Agent prompt quality and approval regressions were not exercised.

## Core problems in priority order (post-judging)

1. Refund / settlement correctness (F1, F4, F5, F7)
2. Per-store payments before any real money (Paystack local + PayPal cross-border)
3. Stop treating seeded visits as measured traffic; fix storefront quality for NG buyers
4. Decide market: Nigerian local buyers (Paystack) and diaspora (PayPal) — both, with seller-owned accounts
5. Not 100k users / microservices

## Companion docs

- Full execution plan: [`nigeria-launch-roadmap.md`](./nigeria-launch-roadmap.md)
- Original audit: [`AXORIOS-AUDIT.md`](./AXORIOS-AUDIT.md)
