import { describe, expect, it } from "vitest";
import { canSettleStatus } from "./settleable";

describe("canSettleStatus", () => {
  it("allows only pending, approved, and failed", () => {
    expect(canSettleStatus("pending")).toBe(true);
    expect(canSettleStatus("approved")).toBe(true);
    expect(canSettleStatus("failed")).toBe(true);
  });

  it("blocks paid, refunded, and review states so receipt reloads cannot revive them", () => {
    expect(canSettleStatus("paid")).toBe(false);
    expect(canSettleStatus("refunded")).toBe(false);
    expect(canSettleStatus("partially_refunded")).toBe(false);
    expect(canSettleStatus("needs_review")).toBe(false);
    expect(canSettleStatus("cancelled")).toBe(false);
  });
});
