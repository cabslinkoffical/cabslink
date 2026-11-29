import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({ booking: {} as any, payments: [] as any[], transitions: [] as string[], fail: false }));
vi.mock("@tanstack/react-start", () => {
  const chain = (validator?: any) => ({ middleware: () => chain(validator), inputValidator: (v: any) => chain(v), handler: (h: any) => (args: any) => h({ ...args, data: validator(args.data) }) });
  return { createServerFn: () => chain() };
});
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from: (table: string) => {
    let patch: any;
    const result = () => {
      if (patch) Object.assign(state.booking, patch);
      return { data: table === "bookings" ? state.booking : state.payments, error: table === "payments" && state.fail ? { message: "read failed" } : null };
    };
    const q: any = { select: () => q, eq: () => q, in: () => q, order: () => q, range: () => Promise.resolve(result()), maybeSingle: () => Promise.resolve(result()), update: (p: any) => { patch = p; return q; }, then: (resolve: any) => Promise.resolve(result()).then(resolve) };
    return q;
  },
  rpc: async (_name: string, args: any) => { state.transitions.push(args._new_status); state.booking.status = args._new_status; return { data: [state.booking], error: null }; },
} }));
import { setTourEnquiryPrice } from "@/lib/tour-admin.functions";

const context = { userId: "admin", supabase: { rpc: async () => ({ data: true, error: null }), from: () => ({ insert: async () => ({ error: null }) }) } };
const save = (price: number) => (setTourEnquiryPrice as any)({ context, data: { id: "11111111-1111-4111-8111-111111111111", price, notifyCustomer: false } });
beforeEach(() => {
  state.booking = { id: "11111111-1111-4111-8111-111111111111", status: "confirmed", payment_status: "paid", price: 100, service_type: "private_tour" };
  state.payments = [{ id: "p", amount: 100, refunded_amount: 0, status: "paid" }]; state.transitions = []; state.fail = false;
});
describe("admin tour repricing", () => {
  it("£100 collected against a £150 fare becomes partial without reversing confirmed status", async () => {
    await save(150);
    expect(state.booking.payment_status).toBe("partial");
    expect(state.booking.status).toBe("confirmed");
    expect(state.transitions).toEqual([]);
  });
  it("£100 collected against a reduced £100 fare becomes paid", async () => {
    state.booking.payment_status = "partial"; state.booking.price = 150;
    await save(100);
    expect(state.booking.payment_status).toBe("paid");
  });
  it("a failed ledger read throws instead of reporting a successful price save", async () => {
    state.fail = true;
    await expect(save(150)).rejects.toThrow(/balance/);
    expect(state.transitions).toEqual([]);
  });
});