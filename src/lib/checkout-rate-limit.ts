import "server-only";
import { serviceRoleClient } from "@/lib/supabase/service-role";

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 10;

type Bucket = { times: number[] };
const memory = globalThis as typeof globalThis & { __axoriosCheckoutLimit?: Map<string, Bucket> };

function mem(): Map<string, Bucket> {
  if (!memory.__axoriosCheckoutLimit) memory.__axoriosCheckoutLimit = new Map();
  return memory.__axoriosCheckoutLimit;
}

/** Best-effort per-instance limit, then a durable count in checkout_attempts (audit F9). */
export async function allowCheckoutAttempt(key: string): Promise<boolean> {
  const now = Date.now();
  const bucket = mem().get(key) ?? { times: [] };
  bucket.times = bucket.times.filter((t) => now - t < WINDOW_MS);
  if (bucket.times.length >= MAX_PER_WINDOW) {
    mem().set(key, bucket);
    return false;
  }
  bucket.times.push(now);
  mem().set(key, bucket);

  try {
    const db = serviceRoleClient();
    const since = new Date(now - WINDOW_MS).toISOString();
    const { count, error: countError } = await db
      .from("checkout_attempts")
      .select("id", { count: "exact", head: true })
      .eq("attempt_key", key)
      .gte("created_at", since);
    if (countError) return true; // table missing or not pushed yet: memory limit still applies
    if ((count ?? 0) >= MAX_PER_WINDOW) return false;
    await db.from("checkout_attempts").insert({ attempt_key: key });
  } catch {
    // Memory limit already recorded this attempt.
  }
  return true;
}

export function checkoutClientKey(req: Request, slug: string): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = fwd || req.headers.get("x-real-ip") || "unknown";
  return `${ip}:${slug}`;
}
