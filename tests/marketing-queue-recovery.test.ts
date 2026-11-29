import { afterEach, expect, it, vi } from "vitest";
import { processQueue, sendCampaignImmediately } from "@/lib/marketing.server";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
function fixture(failure?: "campaign" | "rule" | "contact" | "coupon", history: any[] = []) {
  const rows = [{ id: "q1", contact_id: "m1", campaign_id: "c1", email: "one@example.com", attempts: 1 }, { id: "q2", contact_id: "m2", campaign_id: "c2", email: "two@example.com", attempts: 1 }];
  if (failure === "rule") Object.assign(rows[0] ?? {}, { campaign_id: null, rule_id: "r1" });
  const updates: Array<{ table: string; values: any; id: string | null }> = [];
  const rpc = vi.fn(async (_name: string, args: any) => ({ data: rows.filter(r => args._campaign_id === null || r.campaign_id === args._campaign_id), error: null }));
  const from = (table: string) => {
    let values: any = null;
    let id: string | null = null;
    const chain: any = {
      select: () => chain, order: () => chain, range: () => chain, is: () => chain, gte: () => chain, in: () => chain, or: () => chain,
      eq: (field: string, value: string) => { if (field === "id") id = value; return chain; },
      maybeSingle: () => chain,
      update: (value: any) => { values = value; return chain; },
      upsert: () => chain,
      then: (resolve: (r: any) => unknown) => {
        if (values) { updates.push({ table, values, id }); return Promise.resolve(resolve({ data: null, error: null })); }
        const data = table === "marketing_settings" ? { paused: false, daily_cap: 50, quiet_days: 7 }
          : table === "contacts" ? rows.map(r => ({ email: r.email, name: "Test", marketing_consent: true }))
          : table === "marketing_contacts" ? rows.map((r, i) => ({ id: r.contact_id, email: r.email, opted_in: true, unsubscribe_token: `token-${i}`, last_marketing_at: null }))
          : table === "bookings" ? rows.map(r => ({ id: r.id, email: r.email, customer_name: "Test", created_at: "2026-11-01", status: "completed", pickup_date: "2026-11-01" }))
          : table === "email_campaigns" || table === "automation_rules" ? { id, subject: "Test offer", body: "Hello {{name}}, an offer.", status: "active", active: true, coupon_id: failure === "coupon" ? "coupon-1" : null }
          : table === "email_queue" ? history : [];
        const unavailable = (table === "email_campaigns" && failure === "campaign") || (table === "automation_rules" && failure === "rule") || (table === "contacts" && failure === "contact") || (table === "coupons" && failure === "coupon");
        return Promise.resolve(resolve({ data: unavailable ? null : data, error: unavailable ? { message: "Temporary failure" } : null, count: 0 }));
      },
    };
    return chain;
  };
  vi.stubEnv("LOVABLE_API_KEY", "test-only"); vi.stubEnv("RESEND_API_KEY", "test-only"); vi.stubEnv("MARKETING_FROM_ADDRESS", "test@example.com");
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: "provider-1" }, { id: "provider-2" }] }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  return { db: { from, rpc }, rows, updates, fetchMock };
}
it("an immediate send processes only the selected campaign and reports its results", async () => {
  const f = fixture();
  const result = await sendCampaignImmediately(f.db, { id: "c1", frequency: "once", audience: "all", next_run_at: null });
  expect(f.db.rpc).toHaveBeenCalledWith("claim_email_queue_scoped", expect.objectContaining({ _campaign_id: "c1", _limit: 50, _cap: 50 }));
  expect(result.sent).toBe(1);
  expect(f.updates.filter(u => u.table === "email_queue").map(u => u.id)).toEqual(["q1"]);
  const body = JSON.parse(f.fetchMock.mock.calls[0]?.[1]?.body ?? "[]");
  expect(body.map((m: any) => m.to)).toEqual([["one@example.com"]]);
});
it.each(["campaign", "rule", "contact", "coupon"] as const)("a temporary %s load failure retries instead of permanently skipping", async failure => {
  const f = fixture(failure);
  const result = await processQueue(f.db, { maxBatches: 1 });
  const first = f.updates.find(u => u.table === "email_queue" && u.id === "q1");
  expect(first?.values.status).toBe("pending");
  expect(first?.values.locked_at).toBeNull();
  expect(first?.values.next_attempt_at).toBeTruthy();
  expect(result.skipped).toBe(0);
  expect(result.retrying).toBeGreaterThan(0);
});
it("exhausted source-load retries fail visibly after the third attempt", async () => {
  const f = fixture("campaign");
  const row = f.rows[0];
  if (row) row.attempts = 3;
  await processQueue(f.db, { maxBatches: 1 });
  expect(f.updates.find(u => u.id === "q1")?.values.status).toBe("failed");
});
it.each(["sent", "failed"])("a recent %s outcome enforces quiet days even if the contact date is missing", async status => {
  const now = new Date().toISOString();
  const f = fixture(undefined, [{ id: "previous-send", email: "one@example.com", status, sent_at: status === "sent" ? now : null, updated_at: now }]);
  const result = await processQueue(f.db, { maxBatches: 1, onlyCampaignId: "c1" });
  expect(f.updates.find(u => u.id === "q1")?.values).toMatchObject({ status: "skipped", skip_reason: "quiet_days" });
  expect(result.sent).toBe(0);
  expect(f.fetchMock).not.toHaveBeenCalled();
});