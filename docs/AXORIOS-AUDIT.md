# AxoriOS: product, architecture and scalability audit

Audit date: 15 Nov 2026. Baseline audited: `origin/main` at commit `46679a3` (538 files, about 38,000 lines of TypeScript and SQL).
Status: audit and plan only. No code, database, infrastructure or deployment was changed. One local branch was created (section 0.3).

Every claim is tagged:

- **[V] Verified finding**: read directly in the code, git history or a tool result.
- **[I] Evidence-backed inference**: follows from verified facts but was not executed or measured.
- **[U] Unverified risk**: plausible, needs a check named in the text.
- **[R] Recommendation.**

## Coverage: what was and was not inspected

| Inspected                                                                                                  | How                                                                                            |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Git history, branches, production deployments                                                              | `git`, Vercel deployment list                                                                  |
| All database migrations except three one-line ones                                                         | Read in full (`20261104000000_init.sql`, `20261109000000_v2.sql`, bindings, settings, exports) |
| Money path: `payments/*`, `orders/service.ts`, `orders/refunds.ts`, checkout route, PayPal webhook and job | Read in full                                                                                   |
| AI path: `api/agent/route.ts`, `agent/sales.ts`, approvals, registry, limits, model, voice                 | Read in full; `agent/seller.ts` (333 lines) by targeted search only                            |
| Messaging: Telegram and Kapso webhooks, `jobs/chat-reply.ts`, bindings                                     | Read in full                                                                                   |
| `src/lib/*`, `proxy.ts`, `next.config.ts`, `package.json`, auth callback, media upload route               | Read in full                                                                                   |
| Storefront entry page and `getLiveStorefront`                                                              | Read                                                                                           |
| Frontend                                                                                                   | Static counts only (client components, boundaries, assets, motion, ARIA)                       |

**Not inspected:** the storefront renderer and templates (about 2,400 lines), most dashboard pages and components (about 21,000 lines), the `creative`, `platforms` (Shopify), `connections` (Zapier), `customers`, `imports`, `media` and `publishers` module internals, all scripts, the test bodies, `docs/spec*.md` and `video/`.

**Not measured:** no build, no Lighthouse or Core Web Vitals run, no bundle analysis, no load test, no query plans. The Supabase connector in this session does not include the AxoriOS project, so the live database, its advisors and its real row counts were not seen. The official rules page (paypalaihackathon.devpost.com) and developer.paypal.com are blocked from this environment; rules text comes from a third-party copy and search snippets.

---

## 0. Hackathon submission: baseline and constraints

### 0.1 Established facts

- **[V]** Submission deadline: Thursday 12 Nov 2026, 12:00 pm Pacific (20:00 UTC, 21:00 Lagos). Judging: 1 Dec 2:00 pm to 15 Dec 8:00 am Pacific. Source: search snippet of the official rules and schedule pages, and a third-party copy [S1][S2].
- **[V]** `origin/main` head is `46679a3`, committed 12 Nov 2026 19:40:27 UTC, 20 minutes before the deadline. Nothing has been pushed to `main` since.
- **[V]** The production deployment of `46679a3` (`dpl_6edFeMBrHUTMUT5U51Jict6Yg8jT`) was created 12 Nov 19:40:30 UTC and is still the latest production deployment. So the judged site is `46679a3`.
- **[I]** `46679a3` is the submitted commit. This assumes the Devpost form points at the repo's default branch; the Devpost entry itself was not visible to me.
- **[V]** Your local `main` is at `06d5c0e`, two commits behind `origin/main`. It is not the baseline.

### 0.2 What the rules say (as far as could be read)

| Point                                                                | Text found                                                                                                                                                                                                           | Status                                                          |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Changes after the deadline                                           | "Once the submission period ends, you may not alter the submission." You may keep updating the project in your Devpost portfolio; organisers may allow narrow changes to remove infringing or personal material [S2] | Explicit, from a third-party copy. Confirm on the official page |
| Availability                                                         | The project must "remain available free of charge and without restriction" to sponsor and judges "until judging ends on December 15, 2026" [S2]                                                                      | Explicit, third-party copy                                      |
| Repository                                                           | Public, with a licence file visible at the top of the repo [S2]                                                                                                                                                      | Explicit, third-party copy. The repo has `LICENSE` **[V]**      |
| Whether repo commits or redeploys count as "altering the submission" | Not stated in anything I could read                                                                                                                                                                                  | **Uncertain**                                                   |
| Eligibility of Nigeria                                               | Not named among excluded places in the copy [S2]                                                                                                                                                                     | Uncertain; you were able to submit                              |

### 0.3 Consequences and what I did

- **[R] Treat `main` and the production deployment as frozen until 15 Dec 8:00 am Pacific.** This is a cautious reading: the rule says "the submission" may not be altered, and the judged demo is deployed from `main`. Vercel deploys production on every push to `main` **[V]**, so a push would change what judges see.
- **[V]** I created the local branch `planning/axorios-scale-100k` at `46679a3` without checking it out. It is not pushed. Creating it does not by itself make anything compliant.
- **[R]** Before any implementation work, do the four things in Phase 0 (section 10). The most important one: the app has a single Supabase project **[I]** (one set of env keys, e2e scripts that "run the real flows against a deployment"). A migration or a branch preview pointed at that database changes the judged app even if `main` is untouched. Development needs its own Supabase project.
- **[U]** Pushing new branches to the public repo before 15 Dec is probably harmless but is not covered by any text I could read. The cautious option is a private mirror until judging ends.

### 0.4 Risks to the demo during judging (no code change needed)

| Risk                                           | Evidence                                                                                                      | Action                                                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Supabase Free project pauses after 7 idle days | `jobs/keep-alive.ts` comment and daily cron **[V]**                                                           | The cron depends on Inngest reaching the app. Add an external uptime check on `/s/demo` as a second line |
| Gemini quota exhausted while judges test       | README: the image model "returned 429s without paid access" **[V]**; text-tier billing status unknown **[U]** | Check the key's quota tier before 1 Dec                                                                  |
| Demo data drifts as judges place orders        | `scripts/reset-demo.mts` exists **[V]**                                                                       | Run it before 1 Dec, as `docs/demo-video-script.md` already says                                         |

---

## 1. Executive assessment

**Maturity.** AxoriOS is a well-structured hackathon build, not yet a product. The engineering inside the demo path is better than most hackathon code: money in integer minor units, totals computed on the server, webhooks verified then queued, idempotent refunds, tools that close over the store so the model can never choose a tenant, approval gates as a generic policy, 217 unit tests. The first migration is dated 4 Nov and the submission 12 Nov, so the whole system is about eight days old **[V]**.

**Strengths (keep these).**

1. Modular monolith with vendor adapters behind interfaces. This is the right shape for one developer.
2. The money rules (`lib/money.ts`, `orders/schema.ts`, `payments/convert.ts`): no floats in stored amounts, exact decimal conversion, rate stored with the order.
3. Webhook pattern: verify, record once (`webhook_events` unique key), enqueue with a dedupe id, return.
4. Agent safety model: store and customer closed over in code (`agent/sales.ts:45`), payment text written by code not the model (`sales.ts:23-39`), approval policy applied to every tool (`approvals.ts:44-47`).
5. Data access goes over HTTP (PostgREST), so serverless functions cannot exhaust Postgres connections.

**Most serious weaknesses.**

1. **It is multi-tenant in its data model but single-tenant in its integrations.** Every store's PayPal order is created with the platform's one PayPal app and no payee (`payments/adapters/paypal.ts:86-118`), so all buyers' money would land in one account. Shopify, the Telegram channel and Zapier work only for the store whose slug is `demo` (`platforms/service.ts:61`, `publishers/index.ts:34`, `connections/service.ts:67`). A second real seller cannot be paid.
2. **A refunded order returns to "paid" when the buyer reloads the receipt page** (finding F1). This is a real financial-integrity bug on the submitted code path.
3. **Row-level security lets a seller write columns they should not** (finding S1), including the counter that caps their AI usage.
4. **No rate limiting, no error tracking, no CI, no staging, no backups you control.** The stack runs on free tiers; one of them (Vercel Hobby) does not allow commercial use [S6].
5. **Provider eligibility is unresolved.** PayPal's own onboarding table lists Nigeria as send-only for platform sellers, while 2026 reporting describes receiving through a Paga wallet link [S3][S4][S5]. The core demo story depends on which is true for an API integration.

**What the current architecture can support.** **[I]** With the Phase 1 fixes and paid tiers, the present design (Next.js on Vercel, Supabase, Inngest) is adequate for hundreds to low thousands of sellers. Nothing in the code requires a rewrite. **Unknown:** real latency, bundle weight on low-end Android, database behaviour beyond the seeded demo store, and every provider limit under load. **The 100,000-user goal is premature as an engineering target.** The binding constraints today are payment eligibility and whether ten sellers will pay, not throughput.

---

## 2. Current architecture map

```mermaid
flowchart LR
  subgraph People
    Seller[Seller browser / phone]
    Buyer[Buyer browser]
    TG[Buyer in Telegram]
  end
  subgraph Vercel[Vercel: one Next.js 16 app, region fra1]
    Dash["/dashboard/* (SSR, session via proxy.ts)"]
    Store["/s/[slug] storefront (dynamic SSR, uncached)"]
    AgentAPI["/api/agent (stream, 60 s)"]
    Checkout["/api/checkout (public)"]
    Hooks["/api/webhooks/{paypal,telegram,kapso,twilio}"]
    InngestRoute["/api/inngest (300 s)"]
  end
  subgraph Supabase[Supabase: one project, Free plan]
    PG[(Postgres + RLS, 30 tables)]
    Auth[Auth: magic link, password]
    Bucket[Storage: public bucket store-assets]
  end
  Inngest[Inngest cloud: 6 functions]
  Gemini[Gemini Flash-tier / Groq by env flag]
  PayPal[PayPal sandbox: ONE platform app]
  TGAPI[Telegram Bot API: ONE shared bot]
  Others[Shopify, Zapier MCP, Cloudflare FLUX, open.er-api.com]

  Seller --> Dash --> PG
  Seller --> AgentAPI --> Gemini
  AgentAPI --> PG
  Buyer --> Store --> PG
  Buyer --> Checkout --> PayPal
  PayPal --> Hooks
  TG --> TGAPI --> Hooks
  Hooks --> PG
  Hooks --> Inngest --> InngestRoute
  InngestRoute --> Gemini
  InngestRoute --> PayPal
  InngestRoute --> TGAPI
  InngestRoute --> PG
  Dash --> Others
```

**Payment flow as built.**

```mermaid
sequenceDiagram
  participant B as Buyer
  participant A as AxoriOS
  participant P as PayPal (platform account)
  B->>A: POST /api/checkout {slug, items}
  A->>A: priceCart from DB, VAT, FX quote (open.er-api.com)
  A->>A: insert orders row (pending)
  A->>P: create order (no payee)
  B->>P: approve
  par return page
    B->>A: GET /s/slug/order/id  -> settleOrder -> capture
  and webhook
    P->>A: CHECKOUT.ORDER.APPROVED -> verify -> Inngest -> settleOrder
  end
  A->>A: update status=paid where status<>paid, then decrement stock, then contact
```

**Facts about the build [V].**

| Area            | Fact                                                                                                                                          | Evidence                                          |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Code size       | app 12.4k lines, modules 13.4k, components 9.2k, scripts 5.9k, SQL 0.7k                                                                       | line counts                                       |
| Database        | 30 tables, 1 view, 2 SQL functions (`set_updated_at`, `owns_store`), RLS on every table                                                       | migrations                                        |
| Data access     | 26 module files use the service-role client, which bypasses RLS                                                                               | `grep` of `serviceRoleClient`                     |
| Background jobs | chat-reply, paypal-event, creative-generate, post-publish, platform-sync, keep-alive                                                          | `modules/jobs/*`                                  |
| AI              | Two agents: seller (streamed, approvals) and sales (Telegram, 3 tools). Max 8 steps, 3 retries, 300 requests per store per day shared by both | `agent/limits.ts`, `sales.ts`, `chat-reply.ts:65` |
| Hosting         | Vercel `fra1`; Supabase Free (keep-alive comment); no `.github` directory                                                                     | `vercel.json`, `keep-alive.ts`                    |
| Quality gates   | 27 unit test files (217 tests), 29 e2e scripts that run against a deployment, 4 lint errors on `main` in `components/smoothui`                | counts; lint run earlier this session             |
| Observability   | No error tracker, 12 `console.*` calls, 0 `error.tsx` boundaries                                                                              | counts                                            |
| Protection      | 0 references to rate limiting or captcha; no security headers                                                                                 | counts, `next.config.ts`                          |

**Working, simulated, or not built [V unless marked].**

| Capability                                            | State                                                                                                                                                                      |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Brand kit, storefront build and publish, voice input  | Working in the demo                                                                                                                                                        |
| PayPal checkout, capture, refunds, webhooks           | Working in **sandbox only**; base URL hard-coded (`paypal.ts:7`, `:127`), `PAYPAL_ENV` must equal `sandbox` (`env.ts`)                                                     |
| Telegram selling                                      | Working, one shared bot; a customer chat can be bound to one store at a time (`channel_bindings` primary key)                                                              |
| WhatsApp                                              | Kapso adapter written, never phone-tested (README); Twilio adapter dormant                                                                                                 |
| Shopify sync, Telegram channel posting, Zapier export | Demo store only                                                                                                                                                            |
| Meta, TikTok, Google                                  | Demo adapters; they post nowhere (README)                                                                                                                                  |
| Store visits, link clicks, conversion rate            | **No code writes `store_visits` or `link_clicks`**; they are only read (`analytics/data.ts:158`, `:503`). Real stores would show zero; the demo's 11,204 visits are seeded |
| PayPal balance and transaction views                  | Read the platform account, not the seller's (`money/page.tsx:108-116`, `analytics/page.tsx:37-48`)                                                                         |
| Paga withdrawals                                      | A manual ledger table; no API (README)                                                                                                                                     |
| Subscriptions and billing for AxoriOS itself          | Not built; pricing page says free during beta                                                                                                                              |

---

## 3. Technical debt and risk register

Severity: Critical = blocks taking real money or leaks across tenants; High = wrong money or data, or an outage; Medium; Low. Effort is for one developer.

### 3.1 Financial integrity

| ID  | Finding                                                                                                                                                                                                                                                                                                                                                        | Evidence                                                                          | Sev.                                 | Business impact                                                                                                                             | Action (alternative)                                                                                                                                                             | Effort         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| F1  | **[V]** A refunded or partly refunded order flips back to `paid`. `settleOrder` returns early only when status is `paid`; for any other status it asks PayPal, gets the completed capture, and `markPaid` updates where status is not `paid`. The receipt page calls `settleOrder` on every visit. Stock is decremented again and the Telegram receipt re-sent | `orders/service.ts:277-291`, `:232-262`; `app/s/[slug]/order/[id]/page.tsx:36-42` | High                                 | Refunds vanish from order status; stock and sales counts wrong. Triggered by a buyer reloading a link                                       | Allow settlement only from `pending`, `approved` or `failed`; enforce in one SQL function (alt: a guard in TypeScript only, weaker under races)                                  | 0.5 day + test |
| F2  | **[V]** One PayPal app for all stores, no `payee`; sandbox hard-coded                                                                                                                                                                                                                                                                                          | `paypal.ts:7,86-118,127`; `env.ts`                                                | Critical for launch                  | AxoriOS would hold every seller's money: regulatory, tax and fraud liability, and against PayPal's rules for unapproved aggregation **[I]** | Per-store payment accounts (section 4.2)                                                                                                                                         | 1.5-2 weeks    |
| F3  | **[V]** Platform PayPal balance and 31 days of platform transactions are shown to whichever seller is signed in. Whether the transaction grid filters to the store's own orders was not confirmed **[U]**                                                                                                                                                      | `money/page.tsx:108-116`; `analytics/page.tsx:37-48`; `refunds.ts:30-37`          | Critical once two real sellers exist | Cross-tenant financial exposure                                                                                                             | Scope by the store's own payment account; until then hide for non-demo stores                                                                                                    | Part of F2     |
| F4  | **[V]** Stock decrement is read-then-write per line, outside any transaction, after the paid update. Two simultaneous orders lose an update; a crash between steps leaves a paid order with stock untouched                                                                                                                                                    | `catalog/service.ts:67-85`; `orders/service.ts:249-252`                           | High                                 | Overselling; silent drift                                                                                                                   | One SQL function `settle_order` that changes status and decrements stock atomically (alt: `update ... set stock = greatest(0, stock - n)`, fixes the race but not the crash gap) | 1 day          |
| F5  | **[V]** Captured amount differs from the order: status becomes `failed` although money was taken; only a `console.error`                                                                                                                                                                                                                                       | `orders/service.ts:286-289`                                                       | Medium                               | A paid buyer sees "failed"; nobody is told                                                                                                  | Distinct status `needs_review` plus an alert                                                                                                                                     | 0.5 day        |
| F6  | **[V]** FX rate is the mid-market rate from a free API, no margin, no expiry; locked when the order row is made, payable later                                                                                                                                                                                                                                 | `payments/quote.ts`; `orders/service.ts:33-39`                                    | Medium                               | Seller carries rate movement plus PayPal's and Paga's conversion spread **[I]**; NGN official and street rates can diverge                  | Quote expiry (for example 30 min, then reprice) and a seller-set buffer (alt: price NGN stores in USD for foreign buyers)                                                        | 1-2 days       |
| F7  | **[V]** A refund that PayPal reports as `pending` is added to the order's refunded totals at once; a later failure is not reversed                                                                                                                                                                                                                             | `refunds.ts:119`, `:160-168`                                                      | Medium                               | Order shows refunded when it was not                                                                                                        | Apply totals on completion; handle the failure event                                                                                                                             | 1 day          |
| F8  | **[V]** Reconciliation is a screen, not a job: nothing scheduled compares orders with PayPal or alerts                                                                                                                                                                                                                                                         | `analytics/page.tsx`; `modules/jobs/index.ts`                                     | Medium                               | Mismatches found only if someone looks                                                                                                      | Nightly Inngest job writing mismatches to a table                                                                                                                                | 2 days         |
| F9  | **[V]** `/api/checkout` is public and unthrottled; each call makes a PayPal order and a database row. Pending orders are never cleaned up                                                                                                                                                                                                                      | `api/checkout/route.ts`                                                           | Medium                               | Cheap abuse; risk to the PayPal app's standing                                                                                              | Rate limit by IP and store; expire pending orders                                                                                                                                | 1 day          |

### 3.2 Security and tenant isolation

| ID  | Finding                                                                                                                                                                                                                                                                                                                                                                                                                         | Evidence                                                             | Sev.          | Business impact                                                                                                                           | Action (alternative)                                                                                                                                                                        | Effort             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| S1  | **[V]** `stores_owner_all` is a `for all` policy with no column limits. With the public anon key and their own session, a seller can PATCH their store row directly: reset `agent_requests_today` (removing the AI cap), set `status`, `slug`, `is_demo`, `settlement_currency`, VAT fields. The same shape exists on `products`, `messages` (forge an "agent" message), `media` (any URL), `site_versions`, `account_settings` | `20261104000000_init.sql` policies; `20261109000000_v2.sql` policies | High          | Unbounded AI cost per account; impersonation slugs; rules enforced in the app are bypassable. Not executed; read from policy text         | Owner policies become `select` only; all writes go through server code (alt: column grants or a `before update` trigger)                                                                    | 2 days + RLS tests |
| S2  | **[V]** `stores_public_read_live` lets anyone read every column of a live store: `owner_id`, `business_profile`, `contact_channels`, VAT settings, usage counters                                                                                                                                                                                                                                                               | same file                                                            | Medium-High   | Personal and business data exposed to the internet                                                                                        | Public view with named columns; drop anon access to the table                                                                                                                               | 0.5 day            |
| S3  | **[V]** 26 modules use the service role, so RLS is not the working control; isolation rests on each query's `.eq("store_id", …)`                                                                                                                                                                                                                                                                                                | `grep`; `lib/supabase/service-role.ts`                               | High (latent) | One missed filter leaks another tenant's data, and nothing tests for it                                                                   | A `storeDb(storeId)` wrapper that always applies the filter, plus a test that fails on any raw service-role table call outside it (alt: use the seller's session client on seller requests) | 3-4 days           |
| S4  | **[V]** No rate limiting anywhere. The 300-a-day AI cap is read-then-write (`limits.ts`), shared between the seller's assistant and customer chats (`chat-reply.ts:65`), and removable through S1                                                                                                                                                                                                                               | counts; `agent/limits.ts`                                            | High          | Cost abuse; a chatty customer can lock the seller out of their own assistant                                                              | Atomic counter in SQL, separate budgets, per-customer throttle, edge rate limits                                                                                                            | 2 days             |
| S5  | **[V]** Uploads go to a public bucket; `expenses.receipt_media_id` points into it, so receipts are public to anyone with the URL                                                                                                                                                                                                                                                                                                | `init.sql` bucket; `media/service.ts:89-92`; `v2.sql` expenses       | Medium        | Financial documents publicly reachable                                                                                                    | Private bucket with signed URLs for anything that is not storefront art                                                                                                                     | 1 day              |
| S6  | **[V]** Seller approvals travel in the client's message history; the server does not hold a pending-approval record                                                                                                                                                                                                                                                                                                             | `api/agent/route.ts:21-22,44`                                        | Medium        | The approver is the same signed-in seller, so the harm is to themselves, but any script injection in the dashboard could approve a refund | Server-side approval records for money-moving tools                                                                                                                                         | 2 days             |
| S7  | **[V]** No security headers or content security policy                                                                                                                                                                                                                                                                                                                                                                          | `next.config.ts`                                                     | Medium        | Weaker defence against injected script                                                                                                    | Add headers; CSP in report-only first                                                                                                                                                       | 1 day              |
| S8  | **[V]** `webhook_events` keeps full chat payloads forever                                                                                                                                                                                                                                                                                                                                                                       | `lib/webhook-events.ts`; schema                                      | Medium        | Storage growth; personal data kept without limit (NDPA storage limitation **[I]**)                                                        | Prune processed rows after 30-90 days                                                                                                                                                       | 0.5 day            |
| S9  | **[V]** One static encryption key, no key id or rotation path                                                                                                                                                                                                                                                                                                                                                                   | `lib/crypto.ts`                                                      | Low           | Rotating means re-encrypting blind                                                                                                        | Prefix ciphertext with a key version                                                                                                                                                        | 0.5 day            |
| S10 | **[V]** No CI, no dependency or secret scanning, no branch protection in the repo                                                                                                                                                                                                                                                                                                                                               | no `.github`                                                         | Medium        | Regressions and leaked keys reach production unseen                                                                                       | GitHub Actions: typecheck, lint, tests; Dependabot; secret scanning                                                                                                                         | 1 day              |

### 3.3 Availability, operations and scale

| ID  | Finding                                                                                                                                                                                          | Evidence                                               | Sev.                | Business impact                                                                              | Action (alternative)                                                                                         | Effort                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ | ------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------ |
| O1  | **[V]** Free-tier stack. Supabase Free pauses when idle; Vercel Hobby is non-commercial only [S6]; Inngest free allows about 5 concurrent steps [S8]; backups are not under your control **[U]** | `keep-alive.ts`; sources                               | Critical for launch | Suspension or data loss with paying users                                                    | Vercel Pro and Supabase Pro before the first paying seller                                                   | 0.5 day, about $45/month |
| O2  | **[V]** Nothing reports errors; no error boundaries                                                                                                                                              | counts                                                 | High                | Failures are invisible                                                                       | Sentry (free tier), `error.tsx`, uptime check                                                                | 1 day                    |
| O3  | **[V]** The storefront page reads `searchParams` and sets no caching, so every view is a server render plus at least three database reads                                                        | `app/s/[slug]/page.tsx`; `storefront/service.ts:39-60` | High at scale       | Buyer traffic, the largest and spikiest load, hits functions and the database directly       | Split draft preview into its own route; cache live stores and revalidate on publish (alt: CDN cache headers) | 2-3 days                 |
| O4  | **[V]** A sales-agent turn took 112 s on 10 Nov (commit `4867970` message). With 5 concurrent steps that is under 3 replies a minute platform-wide **[I]**                                       | commit message; [S8]                                   | High for chat       | Chats queue behind each other                                                                | Timeouts, a faster model for chat, fewer steps, paid Inngest tier when volume needs it                       | 2 days                   |
| O5  | **[V]** Model fallback is a manual env flag; no timeout or abort on model calls                                                                                                                  | `agent/model.ts`; `sales.ts:122-129`                   | Medium              | A provider outage is an AxoriOS outage; a hung call holds a function for up to 300 s         | Timeouts and automatic fallback to the second provider                                                       | 1 day                    |
| O6  | **[V]** The e2e scripts run against the deployed app and its database; there is no staging                                                                                                       | README; `scripts/e2e-*`                                | High                | Tests mutate production data                                                                 | Second Supabase project and a preview environment                                                            | 1-2 days                 |
| O7  | **[V]** Analytics loads every paid order of a store into memory on each request and sends rows to the browser grid                                                                               | `analytics/data.ts:29-62`                              | Medium (later)      | Slow pages and big payloads once a store has tens of thousands of orders                     | Leave it now; add date windows, then SQL aggregates                                                          | 2-4 days later           |
| O8  | **[V]** Whole conversation JSON is rewritten on each turn (`ai_threads.messages`, `agent_sessions.messages`); no size limit                                                                      | schema; `agent/threads.ts`                             | Medium (later)      | Write amplification and storage growth                                                       | Cap thread length; move to one row per message when needed                                                   | 2 days later             |
| O9  | **[V]** One shared Telegram bot for all stores                                                                                                                                                   | `channels/adapters/telegram.ts`; bindings table        | Medium              | Shared rate limit (about 30 messages/s [S9]), shared reputation, one store per customer chat | Let each seller connect their own bot token                                                                  | 3 days                   |
| O10 | **[V]** `twilio` dependency and adapter are dormant; demo adapters show networks that post nowhere                                                                                               | `package.json`; README                                 | Low                 | Dead weight; misleading UI for paying users                                                  | Remove                                                                                                       | 0.5 day                  |
| O11 | **[U]** AG Studio runs with a blank licence key ("blank shows the watermark")                                                                                                                    | `.env.example:57`                                      | Medium              | Licence terms and cost for commercial use not checked                                        | Check the licence, or fall back to the built-in basic dashboard (`AG_STUDIO_ENABLED=false`)                  | decision                 |

---

## 4. Proposed target architecture

### 4.1 Principle

Keep the modular monolith. The module and adapter boundaries already allow every change below without new services. Do not add microservices, Kubernetes, a Redis cluster, read replicas, a vector database or multi-region hosting; nothing measured or modelled here needs them.

```mermaid
flowchart LR
  CDN[CDN cache: storefronts and images] --> App
  subgraph App[Next.js monolith on Vercel Pro]
    Pub[Public storefront: cached, revalidated on publish]
    Dash[Dashboard]
    API[Agent, checkout, webhooks]
  end
  App --> DB[(Supabase Pro: Postgres, RLS read-only for owners, SQL functions for money transitions)]
  App --> Q[Inngest: per-store fairness keys]
  Q --> App
  App --> Reg{Provider registry, per store}
  Reg --> PP[PayPal: seller's own account]
  Reg --> PS[Paystack: seller's subaccount]
  Reg --> TGs[Telegram: seller's own bot]
  Reg --> WA[WhatsApp via BSP, seller's own number]
  App --> AI[Model router: timeouts, fallback, usage ledger]
  App --> Obs[Sentry, uptime, cost and SLO dashboards]
```

### 4.2 Keep, refactor, replace, defer

| Decision     | Item                                                                                                                                                                                                                  | Why                                                                                                                                                                                                                                                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep         | Next.js + Vercel, Supabase, Inngest, Vercel AI SDK, Zod, the adapter interfaces, the money library, the webhook pattern, the approval policy                                                                          | Sound; already paid for in effort                                                                                                                                                                                                                                                                                           |
| Refactor     | **Payments become per store.** New table `payment_accounts(store_id, provider, mode, encrypted credentials or merchant id, webhook id, status)`. `paymentProvider()` takes a store. PayPal base URL comes from `mode` | Fixes F2 and F3. Three ways to get there, cheapest first: (a) seller pastes their own PayPal app credentials, no partner approval needed, poor UX; (b) PayPal multiparty onboarding with `payee`, needs PayPal's approval and its country support [S5]; (c) Paystack subaccounts with split settlement for Nigerian sellers |
| Refactor     | Money state changes move into SQL functions (`settle_order`, `apply_refund`, `consume_quota`) called by RPC                                                                                                           | PostgREST cannot run a multi-statement transaction from the client; functions can. Fixes F1, F4, S4                                                                                                                                                                                                                         |
| Refactor     | RLS: owners read through policies, write through the server; public reads go through views                                                                                                                            | Fixes S1, S2                                                                                                                                                                                                                                                                                                                |
| Refactor     | Storefront rendering: cached live pages, separate draft route, tracked images                                                                                                                                         | Fixes O3                                                                                                                                                                                                                                                                                                                    |
| Refactor     | AI: usage ledger (tokens and cost per store per day), per-plan budgets, context trimming, timeouts, automatic provider fallback, a small evaluation set run in CI                                                     | Cost control and reliability; see section 7                                                                                                                                                                                                                                                                                 |
| Replace      | Shared Telegram bot → per-seller bot tokens. Demo adapters → removed. Public bucket for private files → private bucket                                                                                                | O9, O10, S5                                                                                                                                                                                                                                                                                                                 |
| Defer        | Normalised `order_items` table, analytics aggregates, partitioning, queue alternatives, read replicas, media on a zero-egress store                                                                                   | Only when measurements in section 7 say so                                                                                                                                                                                                                                                                                  |
| Do not build | Custodial balances or payouts, card storage, own auth, native mobile apps (ship a PWA), multi-agent orchestration, RAG                                                                                                | Regulatory weight or complexity without evidence of need                                                                                                                                                                                                                                                                    |

### 4.3 Self-challenge

- _Is per-store payments over-engineering for launch?_ No. Without it a second seller cannot be paid, so it is the minimum, not a scale feature.
- _Is Paystack necessary if the hackathon is about PayPal?_ For Nigerian sellers selling to Nigerian buyers, card, transfer and USSD are the normal rails and PayPal is not. PayPal stays for foreign buyers. If you decide the product is only for cross-border sales, drop Paystack and accept a smaller market.
- _Could the storefront stay dynamic?_ Yes, until traffic shows it matters. It is listed in Phase 2 rather than Phase 1 for that reason.
- _Could Inngest be replaced by a Postgres queue to save money?_ Later, perhaps. Today Inngest gives retries, sleeps and dedupe that would take weeks to rebuild.

---

## 5. Frontend improvement plan

This section rests on static inspection only. Every performance item begins with a measurement, because none has been taken.

### 5.1 System-wide

| Topic         | Observation                                                                                                                                                  | Plan                                                                                                                                                                                                 | Verify by                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Baseline      | No measurements exist                                                                                                                                        | Lighthouse mobile and WebPageTest on a throttled mid-range Android profile for `/`, `/s/demo`, a product page, `/dashboard`, `/dashboard/ai`, `/dashboard/analytics`. Record LCP, INP, CLS, JS bytes | Saved report per page                                         |
| Assets        | **[V]** `public/` is 30 MB; hero backgrounds are 2.0-2.3 MB PNGs; story images 1.7-1.8 MB                                                                    | Convert to AVIF/WebP at real display sizes; confirm each is served through `next/image` and not as a CSS background                                                                                  | LCP image under 150 KB on mobile                              |
| JavaScript    | **[V]** 77 client components; `app-shell.tsx` is 677 lines of client code; both `gsap` and `motion` are imported (22 files); a 490-line pointer-hover effect | Bundle analysis; pick one animation library; turn the hover effect off on touch and low-power devices                                                                                                | Dashboard first-load JS budget, for example under 200 KB gzip |
| Errors        | **[V]** 13 `loading.tsx`, 0 `error.tsx`                                                                                                                      | `error.tsx` per route group and a global one, wired to the error tracker                                                                                                                             | Forced error shows a recoverable screen                       |
| Lint          | **[V]** 4 React-compiler errors on `main` (`use-fluid-hover.ts:180,285`, `sidebar/index.tsx:336`, `use-active-tab-indicator.ts:70`)                          | Fix; make lint blocking in CI                                                                                                                                                                        | `npm run lint` clean                                          |
| Accessibility | **[V]** 474 ARIA or role attributes and 25 files that honour reduced motion, which is a good base. Not audited by hand                                       | axe on each page; keyboard pass of the chat, approval cards, cart and checkout                                                                                                                       | Zero serious axe issues                                       |
| Languages     | **[V]** One locale file (`messages/en.json`); the agent replies in the user's language but the UI is English only                                            | Keep English for launch; add French or Pidgin only when sellers ask                                                                                                                                  | n/a                                                           |
| Connectivity  | Not designed for offline or flaky networks **[U]**                                                                                                           | PWA manifest and installability; retry and "saved as draft" on chat send; never lose a typed or spoken message                                                                                       | Airplane-mode test on the chat                                |
| Data fetching | Server components and server actions with `revalidatePath`; no client cache library                                                                          | Good enough; keep                                                                                                                                                                                    | n/a                                                           |

### 5.2 Page by page

| Page                                                              | Issue or risk                                                                                                                           | Type                                  | Plan                                                                                                         |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Landing, features, use-case, pricing                              | Heavy imagery; marketing claims include networks that are demo-only                                                                     | Performance; honesty                  | Compress; remove or label demo-only integrations; pricing page must match what is sold                       |
| Sign-in, sign-up                                                  | 1.7 MB auth photo; magic link needs email delivery that works in Nigeria **[U]**                                                        | Performance; delivery                 | Compress; set up a proper email sender domain; keep password as a fallback                                   |
| `/dashboard/ai` (the product)                                     | Core workflow. Voice notes up to about 1.5 MB base64 per message (`voice.ts`); the whole history is posted each turn                    | Performance on slow uplinks           | Show upload progress; send only the thread id plus the new message once threads are server-side; cap history |
| `/dashboard` home                                                 | Shows visits and conversion, which nothing records (see section 2)                                                                      | Functional defect                     | Record visits or remove the tiles                                                                            |
| `/dashboard/analytics`                                            | AG Studio workspace; loads all orders; licence unchecked                                                                                | Performance; cost; complexity         | Default to the built-in basic dashboard; keep Studio behind a flag until the licence and need are clear      |
| `/dashboard/money`                                                | Shows the platform's PayPal balance (F3); FX gain and Paga ledger are manual                                                            | Functional defect; complexity         | Hide balance until per-store accounts exist; reduce to "money in, fees, refunds" for launch                  |
| `/dashboard/orders`, order detail                                 | Paging is server-side (25 a page), which is right. Search builds a PostgREST `or` filter with a sanitiser (`orders/service.ts:168-181`) | Fine                                  | Add an index if search is slow                                                                               |
| `/dashboard/inbox`                                                | Seller takeover exists. Realtime behaviour not inspected **[U]**                                                                        | Unknown                               | Verify updates arrive without reload on mobile                                                               |
| `/dashboard/campaigns`, design, customers, integrations, settings | Not inspected in depth                                                                                                                  | Unknown                               | Review after the core loop is solid; integrations page should list only working connections                  |
| `/s/[slug]`, product page                                         | Uncached dynamic render (O3); SEO metadata and canonical are set **[V]**; feed at `/s/[slug]/feed.json`                                 | Performance                           | Cache; add product structured data; test on 3G profile                                                       |
| Cart and checkout                                                 | PayPal buttons load lazily **[V]**; no guest-friendly local method for Nigerian buyers                                                  | Product gap                           | Add the local rail (section 6.3)                                                                             |
| `/s/[slug]/order/[id]`                                            | Captures on every load (part of F1); shows order details to anyone holding the unguessable link                                         | Functional defect; acceptable privacy | Fix F1; keep the link model                                                                                  |

---

## 6. Backend and integration improvement plan

### 6.1 Database

- **[R]** Apply the register fixes (S1, S2, F1, F4, S4) as one migration set on a development project first, with the existing `scripts/e2e-rls-v2.mts` extended to assert that an owner **cannot** update `agent_requests_today`, `status`, `slug` or another store's rows.
- **[R]** Run Supabase's security and performance advisors once access exists; they were not available in this session.
- **[R]** Indexes to add when query plans show need: `orders(store_id, status, created_at desc)`, `orders(store_id, fulfilled_at) where status = 'paid'`, `messages(store_id, created_at)`. Do not add them blind.
- **[R]** Backups: Supabase Pro daily backups, plus a weekly `pg_dump` to separate storage and one restore rehearsal before launch.
- Connection management is already sound (HTTP data access). Keep it; avoid adding a direct Postgres client in serverless code.

### 6.2 AI agents

| Topic              | Current                                                                                                                                                                           | Plan                                                                                                                                                        | Success check                                                   |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Cost control       | Count of requests only; no token tracking                                                                                                                                         | Record `usage` from every model call into a ledger; budgets per plan; atomic check                                                                          | Daily cost per store visible; a capped store is refused cleanly |
| Context            | Seller history up to 200 messages from the client; sales agent sends the last 20 messages; `search_products` returns the whole catalogue when nothing matches (`sales.ts:89-105`) | Server-held threads; summarise old turns; cap catalogue results (for example 20)                                                                            | Median input tokens per turn tracked and bounded                |
| Reliability        | 3 retries, no timeout, manual provider switch                                                                                                                                     | 30-45 s timeout for chat, automatic fallback, user-visible "still working"                                                                                  | Induced provider failure still yields a reply                   |
| Sync vs background | Seller chat streams in the request (right). Customer chat, images, publishing, Shopify sync and refunds run in Inngest (right)                                                    | Keep. Move long seller actions (imports, multi-store templates) to jobs with a progress card                                                                | No seller request exceeds 60 s                                  |
| Duplicate actions  | `create_order` inside a retried step can create a second pending order (`chat-reply.ts:93`, `retries: 2`)                                                                         | Idempotency key per customer message on order creation                                                                                                      | Replay of a message creates one order                           |
| Untrusted content  | Customer text enters only as user turns; tools are narrow; store data labelled "data, not instructions"                                                                           | Keep; add adversarial cases to the evaluation set                                                                                                           | Injection suite passes in CI                                    |
| Evaluation         | Unit tests with mock models for approvals only                                                                                                                                    | 30-50 recorded conversations (English, Pidgin, French; price questions; injection attempts; refunds) scored automatically before any model or prompt change | Score reported per change                                       |
| Autonomy           | Two agents                                                                                                                                                                        | Do not add more. The value is the approval-gated assistant, not autonomy                                                                                    | n/a                                                             |

### 6.3 Payments and regional reality

| Question                                                                            | What the evidence says                                                                                                                                                          | Tag                                                     |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Can a Nigeria-registered PayPal account receive money?                              | Since 27 Jan 2026, through a link to a Paga wallet: view balance, convert, withdraw in naira. Requires a verified Paga account and a Nigeria-registered PayPal account [S3][S4] | Verified by news reporting, not by PayPal's own pages   |
| Can a Nigerian seller be onboarded to a platform (multiparty, `payee`)?             | PayPal's developer onboarding table lists Nigeria as send-only; the page is about two years old. A third-party integrator lists Nigeria as an onboarding country [S5]           | **Conflict. Unresolved**                                |
| Do REST checkout and webhooks work for a Paga-linked Nigerian account in live mode? | Nothing found either way                                                                                                                                                        | **Unverified. Ask PayPal**                              |
| Fees on the Paga route                                                              | One guide's example: $3 plus 3% on a withdrawal; not an official schedule [S3]                                                                                                  | Unverified                                              |
| Sandbox vs live                                                                     | Sandbox accounts can be created for any country and do not prove live eligibility                                                                                               | Verified by how sandbox works; the code is sandbox-only |

**[R] Actions, in order.**

1. Use the hackathon's access to PayPal's developer relations to ask three specific questions: is a Nigeria-registered business account eligible for live Orders v2 checkout; can it be a multiparty seller; can a Nigeria-registered platform be a multiparty partner. Get the answer in writing.
2. Build per-store payment accounts with the "seller's own PayPal app credentials" route first. It needs no approval and works for any seller whose country can receive.
3. Add Paystack (or Flutterwave) behind the same `PaymentProvider` interface for naira payments. Reported fees: local about 1.5% capped at ₦2,000; international cards about 3.8-4.8% plus ₦100; USD settlement is a pilot needing a specific domiciliary account [S7]. Requirements for unregistered versus CAC-registered businesses were **not** confirmed by my search; check the provider's own pages.
4. Never route sellers' money through an AxoriOS-owned account. Holding and paying out funds is regulated payment activity in Nigeria **[U: confirm with a lawyer]** and breaks processor rules.
5. AxoriOS's own subscription billing: a Nigerian processor for naira plans; for foreign customers a merchant-of-record service, whose support for Nigerian sellers is unclear from my search [S10]. Decide after the first ten sellers tell you which currency they would pay in.

**Data protection (Nigeria).** The Nigeria Data Protection Act 2023 and the 2025 implementation directive (in force 19 Sep 2025) apply. Reported obligations: every controller and processor appoints a data protection officer (may be external); registration and annual audit returns apply only to controllers "of major importance", with thresholds in Schedule 7 [S11]. I could not confirm the thresholds, fees or cross-border transfer rules. **[R]** Before launch: privacy notice, a record of processors (Supabase, Vercel, Google, PayPal, Telegram), data export and deletion for sellers and their customers, retention limits (S8), and one consultation with a Nigerian data-protection practitioner.

### 6.4 Messaging and the Meta restriction

| Option                                                                                  | Available now?                             | Notes                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Telegram (built)                                                                        | **Yes**                                    | Free. Limits: about 30 messages/s per bot, 1/s per chat; paid broadcasts raise it [S9]. Move to per-seller bots (O9)                                                                                                                                                            |
| Web chat on the storefront                                                              | Yes, after building it                     | Listed as not built in the README. No third-party approval. Highest-value fallback: it works for every buyer                                                                                                                                                                    |
| "Chat on WhatsApp" link to the seller's own number (`wa.me`)                            | **Yes**                                    | No API, no Meta business assets. The seller answers by hand; AxoriOS can draft replies for them to paste. Honest label: not automated                                                                                                                                           |
| Email and SMS order notices                                                             | Yes                                        | For receipts and order updates, not conversation                                                                                                                                                                                                                                |
| WhatsApp Business Platform through a provider (Kapso adapter exists)                    | **Needs a Meta business in good standing** | Every provider still attaches a WhatsApp Business Account to a Meta business portfolio. Per-message pricing since July 2025; Nigeria marketing about $0.05-0.06, utility about $0.007-0.010, with rate changes reported for Oct-Nov 2026 [S12]. Verify on Meta's live rate card |
| Each seller connects their own WhatsApp number through the provider's hosted onboarding | Needs confirmation with the provider       | The business asset is then the seller's, not yours. Ask Kapso whether your own Meta standing matters in that model **[U]**                                                                                                                                                      |

**On the restriction itself.** The legitimate route is the review request in Meta's Business Support Home; vendors report that business verification is not always required and that Meta's decision is final [S13]. **[R]** File the appeal now, keep the reference. A caution about "getting another account": if the restriction is on you as a person, opening a new account to get around it can itself breach Meta's terms and put any business assets attached to it at risk. A registered company with its own verified business portfolio, where you are honestly listed, is a different and legitimate thing; ask Meta support or the provider which case applies before acting. Nothing in this plan depends on WhatsApp: the channel interface already degrades cleanly (`ChannelPausedError`, per-channel registry).

### 6.5 Security, monitoring, recovery

- Rate limits at the edge for `/api/checkout`, `/api/agent`, sign-in and webhooks (by IP, store and user). Vercel's firewall rules or a small hosted counter both work; pick the one already on the plan.
- Sentry for server and browser; structured logs with a request id, store id and job id; alerts on failed captures, webhook verification failures, job failure rate, model error rate, and daily AI spend.
- Runbooks (one page each): PayPal outage, model outage, database restore, leaked key rotation.

---

## 7. Scalability and performance plan

### 7.1 What "100,000 users" means here

Two populations: **sellers** (accounts) and **buyers** (anonymous visitors and chat customers). Buyers generate most requests; sellers generate most AI cost. All figures below are **assumptions for planning**, not measurements.

| Assumption             | Value                                                                                                                        | Basis                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Registered sellers     | 100,000                                                                                                                      | scenario                                            |
| Daily active sellers   | 10,000                                                                                                                       | scenario (10%)                                      |
| Live stores            | 25,000                                                                                                                       | assumed 25% publish                                 |
| Seller dashboard views | 8 per active seller per day                                                                                                  | assumed                                             |
| Seller agent turns     | 6 per active seller per day; about 15,000 input and 1,000 output tokens per turn (2-3 model steps, tools and context resent) | assumed from the prompt and tool sizes; **measure** |
| Storefront views       | 30 per live store per day on average, long-tailed                                                                            | assumed                                             |
| Customer chat turns    | 40,000 a day (5,000 stores × 8); about 8,000 input and 600 output tokens each                                                | assumed                                             |
| Orders                 | 2% of storefront views                                                                                                       | assumed                                             |
| Peak factor            | 5× the daily average                                                                                                         | assumed                                             |

### 7.2 Derived load

| Workload            | Per day                                    | Average | Peak                                        | Today's path                                             |
| ------------------- | ------------------------------------------ | ------- | ------------------------------------------- | -------------------------------------------------------- |
| Storefront views    | 750,000                                    | 8.7/s   | about 45/s; one viral store could add 200/s | Uncached render + 3 reads each (O3)                      |
| Dashboard views     | 80,000                                     | 0.9/s   | about 5/s                                   | Render + 3-8 reads                                       |
| Seller agent turns  | 60,000                                     | 0.7/s   | about 4/s concurrent streams lasting 5-30 s | Function per stream                                      |
| Customer chat turns | 40,000                                     | 0.5/s   | about 2.5/s                                 | Inngest; **5 concurrent steps on the free plan** [S8]    |
| Orders              | 15,000                                     | 0.17/s  | about 1-2/s                                 | 2 PayPal calls + 1-2 webhooks each                       |
| Inngest step runs   | about 300,000 (chat 5 steps, payments 3)   |         |                                             | about 9 million a month, far above a 1 million plan [S8] |
| AI tokens           | about 1.2 billion input, 84 million output |         |                                             | Dominant cost                                            |

**Simultaneous users.** 1,000 simultaneous users is roughly the peak of the 10,000-daily-active scenario; 5,000 is a stress case. The first limits reached are, in order **[I]**: Inngest concurrency for chat (O4), the model provider's rate limit and latency, then uncached storefront renders against a small database instance. The web tier itself scales horizontally on Vercel.

**Storage growth at that scale [I].** Orders about 8 GB a year; messages about 12 GB a year; `webhook_events` about 36 GB a year unless pruned (S8); conversation JSON potentially tens of GB (O8); seller media of the order of hundreds of GB. Image bytes are the hidden cost: 750,000 views a day at about 300 KB of optimised images is roughly 6-7 TB a month of transfer.

**External limits to confirm.** Telegram about 30 messages/s per bot [S9]; PayPal API limits are not published (ask); Gemini limits depend on the billing tier (read them in the console); Inngest concurrency by plan [S8].

### 7.3 Targets by stage (proposed service-level objectives)

| Stage                       | Availability | Storefront LCP (mobile, 4G) | Checkout API p95 | Chat first reply p95 | Payment correctness                   |
| --------------------------- | ------------ | --------------------------- | ---------------- | -------------------- | ------------------------------------- |
| Private beta (≤100 sellers) | 99.0%        | ≤ 4.0 s                     | ≤ 3 s            | ≤ 30 s               | 0 unreconciled orders older than 24 h |
| Paid launch (≤5,000)        | 99.5%        | ≤ 3.0 s                     | ≤ 2 s            | ≤ 20 s               | same, checked nightly                 |
| Scale (100,000)             | 99.9%        | ≤ 2.5 s                     | ≤ 1.5 s          | ≤ 15 s               | same, alerting within 1 h             |

### 7.4 How to test, safely

- **Never against production, and nothing before 15 Dec that touches the judged deployment.** Use a staging deployment with its own Supabase project, PayPal sandbox app and Telegram test bot.
- Tool: k6 (free). Scenarios: storefront browse (cold and cached); checkout create with a stub payment adapter selected by flag, so PayPal's sandbox is not flooded; webhook bursts replayed from signed fixtures; agent turns with a mock model to measure platform overhead separately from model latency; a chat soak to find Inngest queue delay.
- Seed staging with synthetic data at 10× the expected size (the seed script already generates history with a fixed seed).
- For each run record: requests/s, p50/p95/p99, error rate, database CPU and slow queries, function duration, queue delay, tokens per turn. Replace the assumptions in 7.1 with these numbers.
- Bottleneck procedure: one change at a time, re-run the same scenario, keep the result.

---

## 8. Infrastructure and financial projections

Prices are from searches on 15 Nov 2026, mostly third-party summaries, and several conflict; treat every figure as ±50% until checked on the vendor's page. Model prices used: Flash-Lite class $0.10-0.30 per million input tokens and $0.40-2.50 output; Flash class $0.30-1.50 input and $2.50-9.00 output [S14].

| Item                          | Now (judging) | Early launch: ≤100 sellers, 20 active a day | Moderate: 5,000 sellers, 500 active | 100,000 sellers, 10,000 active                                            |
| ----------------------------- | ------------- | ------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| Vercel [S6]                   | $0 Hobby      | $20 Pro                                     | $20 + $20-60 usage                  | $20 + $300-1,500 (much less with cached storefronts and offloaded images) |
| Supabase [S15]                | $0 Free       | $25 Pro                                     | $40-60 (Pro + small compute)        | $200-500 (larger compute, storage, egress)                                |
| Inngest [S8]                  | $0            | $0                                          | $50-99 (concurrency)                | $500-1,500 **very uncertain**, or near $0 with a Postgres queue           |
| AI: seller assistant          | free tier     | $5-30                                       | $250-900 (Lite class)               | $3,400-12,600 (Lite class); $12,600-57,000 (Flash class)                  |
| AI: customer chat             | free tier     | under $10                                   | included above                      | $1,300-4,700 (Lite class)                                                 |
| Error tracking, uptime, email | $0            | $0-20                                       | $50-80                              | $100-300                                                                  |
| Domain                        |               | about $15 a year                            | same                                | same                                                                      |
| **Fixed**                     | **$0**        | **about $50**                               | **about $130-240**                  | **about $350-900**                                                        |
| **Usage-dependent**           | **$0**        | **about $5-40**                             | **about $300-1,000**                | **about $5,500-19,000 (Lite class)**                                      |
| **Total per month**           | **$0**        | **about $55-90**                            | **about $450-1,200**                | **about $6,000-20,000**                                                   |

Not included: WhatsApp message fees (passed through, [S12]), payment processing fees (paid by sellers), AG Studio licence (O11), legal and company costs, your time.

**Reading the table.** AI is 75-85% of cost at scale and is driven by active sellers, not registered ones. At Lite-class prices one active seller costs about $0.50-1.70 a month. The present cap of 300 requests a day per store would let one free account cost $15-45 a month **[I]**; a free tier of 20-30 turns a day is nearer the mark. Prompt caching and shorter histories could cut input cost by roughly half **[U: measure]**.

---

## 9. Product viability review

**The valuable core.** One loop: describe the business → get a branded store → share one link → take an order by web or chat → get paid → be told → fulfil. Voice and "in your language" are the differentiators for non-technical sellers. Everything else is secondary.

**Where it is over-built.** Sixteen modules in eight days. A seller with no first order does not need a pivot-table analytics studio, FX gain reports, VAT statements, Shopify sync, Zapier, a campaign scheduler with tracked links, or a media library. Each is a support and correctness burden; VAT and FX statements in particular create liability if wrong.

**Retention risk.** Sellers stay if orders arrive. AxoriOS builds the shop but does not bring buyers; Telegram is not where most Nigerian buyers are, and WhatsApp is blocked for now. The honest near-term distribution is: the seller shares the store link on their own WhatsApp status and Instagram, and the store has a web chat. The marketing module should serve that (make shareable posts), not scheduled posting to a Telegram channel.

**Onboarding friction.** Magic-link email on unreliable inboxes; PayPal account creation and Paga linking for a non-technical seller; pasting API credentials (if that route is used). Each lost step loses sellers. Measure the funnel from sign-up to first published store to first order from day one.

**Commercial dependencies.** PayPal eligibility in Nigeria (unresolved), Meta's goodwill, one model vendor's pricing, free tiers. Two of these are currently blocking or unknown.

**Monetisation constraints.** A percentage of sales requires being in the flow of funds, which is the regulated path to avoid; processors' split-payment features are the only clean way and need the processor's approval. A subscription is simpler: realistic naira pricing for micro-sellers is low (a few thousand naira a month **[U: test it]**), so cost per active seller must stay well under a dollar, which the table in section 8 says is achievable only with a Lite-class model and tight free limits.

**Verdict.** Viable as a narrow product ("a shop from a voice note, with payment and chat, for sellers who cannot build one") if payments work for a Nigerian seller in live mode. Not viable as the wide "business operating system" on one developer's time. Decide the market first: Nigerian sellers with local buyers (needs local rails), or sellers with diaspora and foreign buyers (PayPal fits, smaller market).

---

## 10. Phased roadmap

Effort is one developer, full days. "Before first paying customer" items are marked ●; "wait for usage" items are marked ○.

### Phase 0: preserve the submission, set the baseline, resolve unknowns (now to 15 Dec; 2-3 days of work, mostly not code)

| Step                      | Detail                                                                                                                                                                            |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.1 Freeze                | No pushes to `main`, no production redeploys, no migrations on the current Supabase project, no env changes, until judging ends. Optionally tag `46679a3` locally                 |
| 0.2 Confirm the rules     | Read the official "may not alter the submission" clause yourself; if repo or deployment changes are not addressed, ask the organisers in writing                                  |
| 0.3 Protect the demo      | External uptime check; confirm the model key's quota; run `reset-demo` before 1 Dec                                                                                               |
| 0.4 Separate environments | New Supabase project for development; a Vercel preview environment with its own keys, PayPal sandbox app and Telegram bot. Nothing on the planning branch may point at production |
| 0.5 Resolve blockers      | PayPal questions (6.3), Meta appeal (6.4), Paystack or Flutterwave requirements, AG Studio licence, whether to register a company                                                 |
| 0.6 Decide                | The questions in section 11                                                                                                                                                       |

Exit: written answers from PayPal; a dev environment that cannot touch production; your decisions recorded.

### Phase 1: critical bugs, security, data integrity (1.5-2 weeks, on the planning branch and dev environment only) ●

F1, F4, F5, F7 (SQL functions and status guard); S1, S2 (RLS and public view); S4 (atomic, separate budgets); F9 and basic edge rate limits; S5 (private bucket); O2 (Sentry, error boundaries); S10 (CI: typecheck, lint, unit tests, RLS tests); lint errors fixed.
Acceptance: a test proves a refunded order stays refunded after a page reload and a webhook replay; a test proves an owner cannot write protected columns; concurrent-order test shows no lost stock update; CI green.
Exit: all Critical and High items in 3.1 and 3.2 closed except F2 and F3. Nothing merges to `main` before 15 Dec.

### Phase 2: stabilise payments, frontend, backend, AI (3-4 weeks) ●

Per-store payment accounts and live mode (F2, F3) with the first provider route PayPal confirms; second provider adapter if the market decision needs it; storefront caching (O3); AI ledger, timeouts, fallback, context limits, evaluation set (6.2); idempotent chat order creation; record visits or remove the metrics; remove demo adapters and dead code (O10); staging and safe e2e (O6); frontend baseline measurements and the asset pass (5.1).
Acceptance: two test sellers each receive money in their own sandbox accounts and see only their own balance; storefront served from cache with publish invalidation; a forced model outage still produces replies; mobile LCP target for the beta stage met on `/s/demo`.

### Phase 3: ready for first paying sellers (3-4 weeks) ●

Vercel Pro and Supabase Pro with backups and a restore rehearsal; subscription billing; terms, privacy notice, data export and deletion, retention; per-seller Telegram bots; storefront web chat; onboarding funnel with analytics; support channel; security headers; runbooks; a live-mode payment with a real small transaction.
Acceptance: ten real sellers onboarded by invitation; one real paid order end to end; restore tested; SLOs for the beta stage tracked.

### Phase 4: observability, capacity testing, scaling improvements (ongoing; start when there are about 100 active sellers) ○

Dashboards for SLOs and cost per seller; k6 scenarios on staging (7.4); Inngest plan and step tuning from measured queue delay; indexes from real query plans; analytics date windows; nightly reconciliation job (F8); server-side approval records (S6).
Move on when: assumptions in 7.1 are replaced by measurements and the paid-launch SLOs hold for a month.

### Phase 5: validate and optimise for 100,000+ (only when measurements demand it) ○

Image delivery off the metered path; database compute sizing, pruning and partitioning of `webhook_events` and messages; normalised order items and aggregates; conversation rows instead of JSON blobs; queue cost review; model routing by task; a 5,000-simultaneous stress run on staging.
Acceptance: scale-stage SLOs met in a stress test at twice the forecast peak; cost per active seller within the pricing model.

---

## 11. Outstanding questions for you

1. Which market first: Nigerian sellers with local buyers, or sellers with foreign and diaspora buyers? It decides the payment rail.
2. Do you have, or will you register, a company (CAC)? Several providers and a clean Meta business portfolio depend on it.
3. Monthly budget ceiling once judging ends? The minimum for a commercial launch is about $55-90.
4. Is the Gemini key on a paid tier today? What plan is Vercel on?
5. Can you give this workspace read access to the AxoriOS Supabase project so advisors and real query plans can be checked?
6. Is the Meta restriction on your personal account, on a business portfolio, or both? Has an appeal been filed?
7. May the repo receive branches before 15 Dec, or do you prefer a private mirror until then?
8. Which features are you willing to cut (section 9)?
9. Target date for the first paying seller?

---

## Sources

- [S1] Devpost, PayPal AI Hackathon rules and dates (via search snippet; site blocked here): https://paypalaihackathon.devpost.com/rules , https://paypalaihackathon.devpost.com/details/dates
- [S2] Third-party copy of the rules: https://github.com/aaravbodla/PAYPAL-AI-HACKATHON
- [S3] PayPal in Nigeria guides: https://daya.co/blog/how-to-get-paid-from-paypal-nigeria , https://www.mypryme.com/blog/does-paypal-work-in-nigeria , https://techafricanews.com/2026/01/30/so-paypal-is-back-in-nigeria-but-what-actually-changed/
- [S4] PayPal-Paga partnership, 27 Jan 2026: https://techcabal.com/2026/01/27/paypal-returns-to-nigeria-after-two-decades-this-time-through-paga/ , https://nairametrics.com/2026/01/27/paypal-returns-to-nigeria-through-paga-13-years-after-partnership-request/
- [S5] PayPal multiparty seller onboarding: https://developer.paypal.com/docs/multiparty/seller-onboarding/ ; integrator country list: https://docs.shuttleglobal.com/payment-providers/paypal-commerce/
- [S6] Vercel Hobby plan terms: https://vercel.com/docs/plans/hobby ; pricing summaries: https://schematichq.com/blog/vercel-pricing
- [S7] Paystack and Flutterwave fees and settlement: https://dodopayments.com/blogs/paystack-alternatives , https://dodopayments.com/blogs/flutterwave-alternatives , https://kolonell.com/en/blog/paystack-flutterwave-fees-compared-2026
- [S8] Inngest pricing: https://www.inngest.com/pricing , https://www.activepieces.com/blog/inngest-pricing-2026-plans-limits-and-overage-costs
- [S9] Telegram bot limits: https://core.telegram.org/bots/faq , https://grammy.dev/advanced/flood
- [S10] Merchant-of-record options from Nigeria: https://dodopayments.com/blogs/sell-software-from-nigeria , https://www.globalsolo.global/data/payment-availability-index
- [S11] Nigeria data protection: https://www.mondaq.com/nigeria/privacy-protection/1606106/ , https://assets.kpmg.com/content/dam/kpmg/ng/pdf/2025/05/Review%20of%20the%20NDPA%20General%20Application%20and%20Implementation%20Directive%20GAID%202025.pdf
- [S12] WhatsApp pricing: https://developers.facebook.com/docs/whatsapp/pricing , https://chatmaxima.com/whatsapp-api-pricing/nigeria/ , https://yournotify.com/blog/whatsapp-pricing-update-2026/
- [S13] Meta restriction appeals: https://bird.com/docs/knowledge-base/whatsapp/account-restrictions-and-appeals , https://help.superchat.com/en/articles/20417-how-to-request-a-meta-review-appeal
- [S14] Gemini API pricing: https://cloud.google.com/vertex-ai/generative-ai/pricing , https://www.morphllm.com/gemini-api-pricing , https://devtk.ai/en/blog/gemini-api-pricing-guide-2026/
- [S15] Supabase pricing: https://www.jetadmin.io/blog/supabase-pricing-2026-guide-to-plans-limits-and-real-world-costs/ , https://schematichq.com/blog/supabase-pricing
