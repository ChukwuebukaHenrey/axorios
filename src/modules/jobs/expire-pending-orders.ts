import "server-only";
import { serviceRoleClient } from "@/lib/supabase/service-role";
import { inngest } from "./client";

const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Cancels abandoned checkouts so they cannot be captured later (audit F9). */
export const expirePendingOrders = inngest.createFunction(
  { id: "expire-pending-orders", retries: 2, triggers: [{ cron: "15 * * * *" }] },
  async ({ step }) =>
    step.run("cancel-stale-pending", async () => {
      const cutoff = new Date(Date.now() - PENDING_MAX_AGE_MS).toISOString();
      const { data, error } = await serviceRoleClient()
        .from("orders")
        .update({ status: "cancelled" })
        .eq("status", "pending")
        .lt("created_at", cutoff)
        .select("id");
      if (error) throw new Error(`Expire pending failed: ${error.code}`);
      return { cancelled: data?.length ?? 0 };
    }),
);
