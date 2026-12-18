import "server-only";
import { serviceRoleClient } from "@/lib/supabase/service-role";

export const MAX_TOOL_STEPS = 8;
/** Per bucket, per store, per UTC day. Chat can no longer exhaust the seller assistant. */
export const DAILY_REQUEST_CAP = 300;

export type QuotaBucket = "seller" | "chat" | "creative";

/** Counts one request in `bucket`. Returns false once that bucket's cap is reached. */
export async function consumeDailyRequest(storeId: string, bucket: QuotaBucket = "seller"): Promise<boolean> {
  const { data, error } = await serviceRoleClient().rpc("consume_quota", {
    p_store_id: storeId,
    p_bucket: bucket,
    p_cap: DAILY_REQUEST_CAP,
  });
  if (error) throw new Error(`Usage update failed: ${error.code ?? error.message}`);
  return data === true;
}
