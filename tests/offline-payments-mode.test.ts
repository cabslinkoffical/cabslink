import { describe, expect, it } from "vitest";
import { ONLINE_CARD_PAYMENTS_ENABLED, onlineCardPaymentsEnabled } from "@/lib/payment-mode";
import { paymentNextStepMessage } from "@/lib/booking-lifecycle";
import { STEP_LABELS } from "@/lib/tour-itinerary";

describe("cash & bank transfer only mode", () => {
  it("disables online card checkout across booking flows", () => {
    expect(ONLINE_CARD_PAYMENTS_ENABLED).toBe(false);
    expect(onlineCardPaymentsEnabled()).toBe(false);
  });

  it("guides new unpaid bookings to WhatsApp, cash or bank transfer instead of card payment", () => {
    const msg = paymentNextStepMessage("manual", "new");
    expect(msg).toMatch(/WhatsApp/i);
    expect(msg).toMatch(/cash or bank transfer/i);
    expect(msg.toLowerCase()).not.toContain("pay by card");
  });

  it("uses a non-payment label for the final tour details step", () => {
    expect(STEP_LABELS.details).toBe("Your details");
  });
});