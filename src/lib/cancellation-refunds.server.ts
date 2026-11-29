/**
 * Server-only cancellation refunds. A refund is spread across every card
 * charge on the booking (newest first) by what each still holds; anything the
 * cards cannot cover (cash, or beyond card funds) is reported for staff to pay
 * back manually. Each card refund is logged against the cancellation request,
 * so a retry after a partial failure only refunds what is still owed.
 */
import { allocateCardRefund } from "@/lib/payment-ledger";
import { paidPayments, reconcileBookingPaymentStatus } from "@/lib/stripe-payments.server";

type StripeLike = {
  refunds: { create: (args: any, opts?: any) => Promise<{ id: string }> };
  paymentIntents?: { retrieve: (id: string, args: any) => Promise<{ latest_charge?: string | { amount_refunded: number } | null }> };
};

export async function issueCancellationRefund(opts: {
  db: any;
  requestId: string;
  bookingId: string;
  refundPence: number;
  actorId: string | null;
  stripeFor: (env: "sandbox" | "live") => StripeLike;
  stripeErrorMessage?: (e: unknown) => string;
}): Promise<{ note: string; refundedToCardPence: number; manualPence: number }> {
  const { db } = opts;
  const target = Math.max(0, Math.round(opts.refundPence));

  // Card refunds already issued for this request (from an earlier attempt).
  const prior = await db.from("activity_logs")
    .select("diff")
    .eq("action", "cancellation_refund_issued")
    .eq("entity_id", opts.bookingId);
  if (prior.error) throw new Error(`Refund history could not be checked: ${prior.error.message}`);
  const alreadyPence = (prior.data ?? [])
    .filter((r: any) => r.diff?.request_id === opts.requestId)
    .reduce((s: number, r: any) => s + Number(r.diff?.pence ?? 0), 0);

  let rows = await paidPayments(db, opts.bookingId);
  // Repair old audit-first refunds from the previous sender. Consult the
  // processor's cumulative refund, not a guessed total that misses other refunds.
  for (const row of rows) {
    const logs = (prior.data ?? []).filter((r: any) => r.diff?.payment_id === row.id);
    if (!logs.length) continue;
    const floor = Math.max(...logs.map((r: any) => Number(r.diff?.refunded_total_pence ?? 0)));
    const legacy = logs.some((r: any) => r.diff?.refunded_total_pence == null);
    if (!legacy && Math.round(Number(row.refunded_amount ?? 0) * 100) >= floor) continue;
    const stripe = opts.stripeFor(row.environment === "sandbox" ? "sandbox" : "live");
    if (!stripe.paymentIntents || !row.payment_intent_id) throw new Error("Earlier refund could not be verified. Please check the payment before retrying.");
    const intent = await stripe.paymentIntents.retrieve(row.payment_intent_id, { expand: ["latest_charge"] });
    const charge = intent.latest_charge;
    if (!charge || typeof charge === "string" || !Number.isInteger(charge.amount_refunded) || charge.amount_refunded < floor) throw new Error("Earlier refund could not be verified. Please retry later.");
    const total = Math.max(Number(row.refunded_amount ?? 0), charge.amount_refunded / 100);
    if (total > Number(row.amount)) throw new Error("Refund exceeds the recorded payment. Please check the payment.");
    const patch = db.from("payments").update({ refunded_amount: total, status: total >= Number(row.amount) ? "refunded" : "partial", processor_status: total >= Number(row.amount) ? "refunded" : "partially_refunded" }).eq("id", row.id);
    const guarded = row.refunded_amount == null ? patch.is("refunded_amount", null) : patch.eq("refunded_amount", row.refunded_amount);
    const repaired = await guarded.select("id").maybeSingle();
    if (repaired.error || !repaired.data) throw new Error("Earlier refund payment record could not be repaired. Please retry.");
  }
  rows = await paidPayments(db, opts.bookingId);
  const { allocations, manualPence } = allocateCardRefund(rows, Math.max(0, target - alreadyPence));

  const issued: string[] = [];
  let refundedNow = 0;
  for (const a of allocations) {
    const env = a.row.environment === "sandbox" ? "sandbox" : "live";
    let refundId: string;
    try {
      const refund = await opts.stripeFor(env).refunds.create(
        { payment_intent: a.row.payment_intent_id, amount: a.pence },
        { idempotencyKey: `cancel-${opts.requestId}-${a.row.id}-${alreadyPence + refundedNow}-${a.pence}` },
      );
      refundId = refund.id;
    } catch (e) {
      const done = issued.length ? ` Already refunded in this attempt: ${issued.join("; ")}.` : "";
      throw new Error(`Stripe refund failed: ${opts.stripeErrorMessage ? opts.stripeErrorMessage(e) : String(e)}.${done} Retrying will refund only the remainder.`);
    }
    refundedNow += a.pence;
    issued.push(`${refundId} £${(a.pence / 100).toFixed(2)}`);
    const recorded = await db.rpc("record_cancellation_refund", {
      _booking_id: opts.bookingId,
      _request_id: opts.requestId,
      _payment_id: a.row.id,
      _refund_id: refundId,
      _pence: a.pence,
      _refunded_total_pence: Math.round(Number(a.row.refunded_amount ?? 0) * 100) + a.pence,
      _actor_id: opts.actorId,
    });
    // Ledger and audit commit together. On failure neither changes, so retry
    // uses the same provider idempotency key rather than sending more money.
    if (recorded?.error) throw new Error(`Stripe refund ${refundId} succeeded, but its payment record could not be saved. Retry to finish recording it: ${recorded.error.message}`);
  }

  await reconcileBookingPaymentStatus(db, opts.bookingId);

  const parts: string[] = [];
  if (issued.length) parts.push(`Stripe refund${issued.length > 1 ? "s" : ""} ${issued.join(", ")}`);
  if (alreadyPence > 0) parts.push(`£${(alreadyPence / 100).toFixed(2)} already refunded earlier for this request`);
  if (manualPence > 0) parts.push(`£${(manualPence / 100).toFixed(2)} to pay back manually (not held on a card)`);
  return {
    note: parts.join(" · ") || "No refund was due",
    refundedToCardPence: refundedNow,
    manualPence,
  };
}
