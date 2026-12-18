/**
 * Phase B: an owner cannot write protected store columns, and anon cannot read stores.
 * Creates two throwaway users on the env it is pointed at, then deletes them.
 * Run only against axorios-dev:
 *   npx tsx --env-file=.env.development.local scripts/e2e-rls-owner-writes.mts
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

if (!url?.includes("rketcsbgxpcxkftierom")) {
  throw new Error("Refusing to run: NEXT_PUBLIC_SUPABASE_URL is not axorios-dev");
}

const stamp = Date.now();
const password = `Rls-${stamp}-probe!`;

async function makeUser(label: string) {
  const email = `rls-${label}-${stamp}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(`create ${label}: ${error?.message}`);
  return { id: data.user.id, email };
}

const a = await makeUser("a");
const b = await makeUser("b");
let failures = 0;

try {
  const storeA = (
    await admin
      .from("stores")
      .insert({ owner_id: a.id, slug: `rlsa${stamp}`.slice(0, 20), status: "live", currency: "NGN", settlement_currency: "USD" })
      .select("id, slug, status, is_demo, agent_requests_today")
      .single()
  ).data!;
  await admin.from("stores").insert({ owner_id: b.id, slug: `rlsb${stamp}`.slice(0, 20), status: "draft" });

  const seller = createClient(url, anonKey, { auth: { persistSession: false } });
  const { error: signInError } = await seller.auth.signInWithPassword({ email: a.email, password });
  if (signInError) throw new Error(signInError.message);

  const probes: [string, Record<string, unknown>][] = [
    ["agent_requests_today", { agent_requests_today: 0 }],
    ["status", { status: "draft" }],
    ["slug", { slug: `hack${stamp}`.slice(0, 20) }],
    ["is_demo", { is_demo: true }],
  ];
  for (const [column, patch] of probes) {
    const { data, error } = await seller.from("stores").update(patch).eq("id", storeA.id).select("id");
    const wrote = !error && (data?.length ?? 0) > 0;
    console.log(`${wrote ? "FAIL" : "ok  "} owner cannot update ${column}`);
    if (wrote) failures++;
  }

  const { data: after } = await admin.from("stores").select("slug, status, is_demo").eq("id", storeA.id).single();
  const unchanged = after?.slug === storeA.slug && after?.status === "live" && after?.is_demo === false;
  console.log(`${unchanged ? "ok  " : "FAIL"} protected columns unchanged`);
  if (!unchanged) failures++;

  const { data: other } = await seller.from("stores").select("id").eq("owner_id", b.id);
  const leaked = (other ?? []).length;
  console.log(`${leaked === 0 ? "ok  " : "FAIL"} A sees ${leaked} of B's stores`);
  if (leaked > 0) failures++;

  const anon = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: anonStores } = await anon.from("stores").select("id, owner_id").eq("id", storeA.id);
  const anonLeak = (anonStores ?? []).length;
  console.log(`${anonLeak === 0 ? "ok  " : "FAIL"} anon sees ${anonLeak} rows on stores`);
  if (anonLeak > 0) failures++;

  const { data: pub, error: pubError } = await anon.from("live_stores").select("id, slug, brand_kit").eq("id", storeA.id).maybeSingle();
  console.log(`${!pubError && pub?.slug === storeA.slug ? "ok  " : "FAIL"} anon can read live_stores${pubError ? ` (${pubError.message})` : ""}`);
  if (pubError || pub?.slug !== storeA.slug) failures++;

  const { error: ownerCol } = await anon.from("live_stores").select("owner_id").eq("id", storeA.id);
  console.log(`${ownerCol ? "ok  " : "FAIL"} live_stores rejects owner_id`);
  if (!ownerCol) failures++;

  const { data: quota1 } = await admin.rpc("consume_quota", { p_store_id: storeA.id, p_bucket: "seller", p_cap: 2 });
  const { data: quota2 } = await admin.rpc("consume_quota", { p_store_id: storeA.id, p_bucket: "chat", p_cap: 2 });
  const { data: quota3 } = await admin.rpc("consume_quota", { p_store_id: storeA.id, p_bucket: "seller", p_cap: 2 });
  const { data: quota4 } = await admin.rpc("consume_quota", { p_store_id: storeA.id, p_bucket: "seller", p_cap: 2 });
  const quotaOk = quota1 === true && quota2 === true && quota3 === true && quota4 === false;
  console.log(`${quotaOk ? "ok  " : "FAIL"} consume_quota is atomic and per bucket (${quota1},${quota2},${quota3},${quota4})`);
  if (!quotaOk) failures++;
} finally {
  await admin.from("stores").delete().eq("owner_id", a.id);
  await admin.from("stores").delete().eq("owner_id", b.id);
  await admin.auth.admin.deleteUser(a.id);
  await admin.auth.admin.deleteUser(b.id);
}

console.log(failures === 0 ? "\nPASS: Phase B isolation" : `\nFAIL: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
