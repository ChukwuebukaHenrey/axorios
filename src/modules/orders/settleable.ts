/** Statuses from which capture/settlement may still run (audit F1). */
export const SETTLEABLE_STATUSES = ["pending", "approved", "failed"] as const;

export type SettleableStatus = (typeof SETTLEABLE_STATUSES)[number];

export function canSettleStatus(status: string): status is SettleableStatus {
  return (SETTLEABLE_STATUSES as readonly string[]).includes(status);
}
