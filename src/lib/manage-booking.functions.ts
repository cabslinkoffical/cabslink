import { getClientIp } from "@/lib/client-ip.server";
// Public "Manage booking" server functions: verified lookup (track) and
// customer-initiated cancellation requests.
//
// Verification rule: the last name used on the booking is ALWAYS required, plus
// at least one of booking reference or email. That means a guessed reference
// alone reveals nothing, so a verified lookup can safely return the customer's
// own full journey details (unlike the masked reference-only tracker).

import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader, setResponseStatus } from "@tanstack/react-start/server";
import { z } from "zod";
import { enforceRateLimit, LIMITS } from "@/lib/db-rate-limit.server";
import { SITE } from "@/lib/site";
import { ukLocalToMs } from "@/lib/uk-time";
import { coverLabel, coverPromise, parseCover } from "@/lib/cancellation-cover";
import { buildBookingDetails, type BookingDetails } from "@/lib/booking-details";
import type { CustomerRefund } from "@/lib/customer-refund";
import { amendmentMoney, type AmendmentOutcome } from "@/lib/amendment-money";

/**
 * One generic message for EVERY lookup failure (bad format, unknown
 * reference, wrong email, wrong name, rate limited) so responses never reveal
 * whether a reference exists.
 */
export const GENERIC_NOT_FOUND =
  "We couldn't match those details to a booking. Check your booking reference, the email address used and the last name on the booking.";

/** Lookup needs BOTH the reference and a valid email (last name, if sent, must match too). */
const identitySchema = z.object({
  bookingRef: z.string().max(200).optional().nullable(),
  email: z.string().max(400).optional().nullable(),
  lastName: z.string().max(200).optional().nullable(),
}).passthrough();

type Identity = { bookingRef?: string | null; email?: string | null; lastName?: string | null };

const REF_FORMAT = /^[A-Z0-9-]{3,40}$/;
const EMAIL_FORMAT = z.string().email().max(255);

/** Normalised identity, or null when the format is invalid. */
export function normaliseIdentity(id: Identity): { ref: string; email: string; lastName: string } | null {
  const ref = (id.bookingRef ?? "").trim().toUpperCase();
  const email = (id.email ?? "").trim().toLowerCase();
  const lastName = (id.lastName ?? "").trim();
  if (!REF_FORMAT.test(ref)) return null;
  if (!EMAIL_FORMAT.safeParse(email).success) return null;
  if (/[%_*\\]/.test(email)) return null;
  return { ref, email, lastName };
}

function genericFail(): never {
  throw new Error(GENERIC_NOT_FOUND);
}

const SELECT =
  "id, booking_ref, status, payment_status, customer_name, email, phone, pickup_address, dropoff_address, pickup_place_id, dropoff_place_id, pickup_date, pickup_time, passengers, luggage, hand_luggage, vehicle_type, vehicle_id, vehicle_class_name_snapshot, vehicle_capacity_snapshot, flight_number, meet_greet, child_seat, child_seat_count, return_journey, return_date, return_time, booked_hours, hourly_hours, tour_vehicles, child_seat_types, pricing_snapshot, cancellation_cover, cancellation_cover_amount, notes, selected_pois, price, quoted_total, distance_miles, created_at, cancellation_reason, service_type, admin_notes, tour_slug, tour_name, tour_stops";

function noStore() {
  try {
    setResponseHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    setResponseHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
    setResponseHeader("Referrer-Policy", "no-referrer");
  } catch { /* not available in every context */ }
}

async function ipOf(): Promise<string> {
  try { return (await getClientIp()) ?? "unknown"; } catch { return "unknown"; }
}

/** Last-name match: the supplied value must equal one of the name's words. */
function surnameMatches(fullName: string | null, supplied: string): boolean {
  if (!fullName) return false;
  const want = supplied.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  if (!want) return false;
  const words = fullName.toLowerCase().split(/[\s'-]+/).map((w) => w.replace(/[^\p{L}\p{N}]+/gu, "")).filter(Boolean);
  return words.includes(want);
}

export type RefundTier = "unpaid" | "full" | "partial" | "no_refund" | "none";

export type ManagedBooking = {
  bookingRef: string;
  status: string;
  paymentStatus: string;
  customerName: string;
  email: string;
  phone: string | null;
  pickupAddress: string;
  dropoffAddress: string;
  pickupDate: string;
  pickupTime: string;
  passengers: number;
  luggage: number;
  handLuggage: number;
  vehicleType: string | null;
  flightNumber: string | null;
  meetGreet: boolean;
  childSeat: boolean;
  childSeatCount: number;
  returnJourney: boolean;
  details?: BookingDetails;
  refund?: CustomerRefund | null;
  notes: string | null;
  price: number | null;
  /** Fare the customer built themselves online, held server-side until paid. */
  quotedTotal: number | null;
  amountDuePence?: number | null;
  distanceMiles: number | null;
  createdAt: string;
  cancellationReason: string | null;
  /** e.g. "Flexible (+£4.20)"; null when not recorded on the booking. */
  cancellationCoverText: string | null;
  /** The refund promise of the chosen cover, as shown at checkout. */
  cancellationCoverPromise: string | null;
  serviceType: string | null;
  /** Tour details, present only on tour enquiries. */
  tourName: string | null;
  tourSlug: string | null;
  tourStops: string[];
  /** Cancellation window facts, computed server-side (never trust the clock in the browser). */
  cancellation: {
    /** Whether a cancellation request can still be submitted. */
    allowed: boolean;
    /** Why not, when `allowed` is false. */
    blockedReason: string | null;
    tier: RefundTier;
    hoursUntilPickup: number | null;
    withinBookingGrace: boolean;
    policyLabel: string;
    policyDetail: string;
    /** A cancellation request from the customer is already open. */
    requested: boolean;
    requestedAt: string | null;
  };

  /** Amendment window facts (what the customer may change themselves). */
  amendment: {
    allowed: boolean;
    blockedReason: string | null;
  };
};


/** Pickup date + "HH:MM" (UK local time, GMT or BST) as an instant for cut-off maths. */
export function pickupTimestamp(date: string | null, time: string | null): number | null {
  const t = /^\d{1,2}:\d{2}$/.test(time ?? "") ? (time as string) : "00:00";
  return ukLocalToMs(date, t);
}

const TERMINAL = new Set(["cancelled", "rejected", "completed"]);

/**
 * Refund entitlement, honouring the cover chosen at checkout:
 * non-refundable → no refund once paid; flexible → full refund up to 1 hour
 * before pickup; standard (or not recorded) → full refund within 24 hours of
 * booking or 24+ hours before pickup, otherwise a partial claim.
 */
export function refundTierFor(i: {
  allowed: boolean;
  paymentStatus: string;
  cover: "standard" | "non_refundable" | "flexible" | null;
  hoursUntilPickup: number | null;
  withinBookingGrace: boolean;
}): RefundTier {
  if (!i.allowed) return "none";
  if (i.paymentStatus === "unpaid" || i.paymentStatus === "failed") return "unpaid";
  if (i.cover === "non_refundable") return "no_refund";
  const hours = i.hoursUntilPickup;
  if (i.cover === "flexible") return hours == null || hours >= 1 ? "full" : "partial";
  return i.withinBookingGrace || hours == null || hours >= 24 ? "full" : "partial";
}

function cancellationFacts(row: any, now = Date.now()): ManagedBooking["cancellation"] {
  const createdMs = Date.parse(row.created_at ?? "");
  const withinBookingGrace = Number.isFinite(createdMs) && now - createdMs <= 24 * 3_600_000;
  const pickupMs = pickupTimestamp(row.pickup_date, row.pickup_time);
  const hoursUntilPickup = pickupMs == null ? null : Math.round(((pickupMs - now) / 3_600_000) * 10) / 10;

  const status = String(row.status ?? "");
  let allowed = true;
  let blockedReason: string | null = null;
  if (TERMINAL.has(status)) {
    allowed = false;
    blockedReason =
      status === "cancelled"
        ? "This booking is already cancelled."
        : status === "completed"
        ? "This journey has already been completed, so it can no longer be cancelled."
        : "This booking is no longer active. Please contact us if you need help.";
  } else if (hoursUntilPickup != null && hoursUntilPickup < 0) {
    allowed = false;
    blockedReason = `The pickup time has already passed. Please call us on ${SITE.phoneUK} so we can help.`;
  }

  const tier = refundTierFor({
    allowed,
    paymentStatus: String(row.payment_status ?? "unpaid"),
    cover: parseCover(row.cancellation_cover),
    hoursUntilPickup,
    withinBookingGrace,
  });

  const policyLabel =
    tier === "no_refund"
      ? "Non-refundable booking — no refund due"
      : tier === "unpaid"
      ? "No payment taken — nothing to refund"
      : tier === "full"
      ? "Eligible for a full refund"
      : tier === "partial"
      ? "Eligible for a partial refund claim"
      : "Refund review required";
  const policyDetail =
    tier === "no_refund"
      ? "You chose non-refundable cover when you booked, in return for a lower fare, so cancelling does not qualify for a refund. You can still cancel and we'll release the vehicle and confirm by email."
      : tier === "unpaid"
      ? "We have not charged you for this booking yet, so cancelling costs you nothing and there is no refund to process. We'll release the vehicle and confirm by email."
      : tier === "full"
      ? parseCover(row.cancellation_cover) === "flexible"
        ? "You chose flexible cover, so cancelling up to 1 hour before pickup qualifies for a full refund of anything you have paid."
        : withinBookingGrace
        ? "You booked less than 24 hours ago, so cancelling now qualifies for a full refund of anything you have paid."
        : "Your pickup is more than 24 hours away, so cancelling now qualifies for a full refund of anything you have paid."
      : tier === "partial"
      ? "Your pickup is less than 24 hours away. Cancelling now is treated as a partial-refund claim — our team reviews driver and allocation costs already committed and confirms the amount by email."
      : "Our team will review this booking manually and reply by email.";

  return { allowed, blockedReason, tier, hoursUntilPickup, withinBookingGrace, policyLabel, policyDetail, requested: false, requestedAt: null };
}

/**
 * An open (pending / in-review) cancellation request from the customer. While
 * one exists the tracker only reports progress — no pay or cancel actions.
 */
async function openCancellationRequest(bookingRef: string) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const res: any = await supabaseAdmin
      .from("cancellation_requests")
      .select("status, created_at")
      .eq("booking_ref", bookingRef)
      .in("status", ["pending", "in_review"])
      .order("created_at", { ascending: false })
      .limit(1);
    return res.data?.[0] ?? null;
  } catch {
    return null;
  }
}

/** Fold an open request into the projection so the UI hides extra actions. */
function withOpenRequest(b: ManagedBooking, req: { created_at?: string } | null): ManagedBooking {
  if (!req) return b;
  return {
    ...b,
    cancellation: {
      ...b.cancellation,
      allowed: false,
      requested: true,
      requestedAt: req.created_at ?? null,
      blockedReason:
        "You have already requested cancellation of this booking. Our team is reviewing it and will confirm by email.",
    },
    amendment: {
      allowed: false,
      blockedReason: "A cancellation request is being reviewed for this booking, so it can't be changed right now.",
    },
  };
}


export type BookingQueryClient = { from: (t: string) => any };

/**
 * Exact match on reference AND lower-cased email (eq, never ilike, so
 * wildcards in the email can never widen the match). Returns null on any
 * failure — callers turn that into GENERIC_NOT_FOUND.
 */
export async function findBooking(id: Identity, client?: BookingQueryClient) {
  const norm = normaliseIdentity(id);
  if (!norm) return null;
  const db = client ?? (await import("@/integrations/supabase/client.server")).supabaseAdmin;
  const res: any = await db
    .from("bookings")
    .select(SELECT)
    .is("deleted_at", null)
    .eq("booking_ref", norm.ref)
    .eq("email", norm.email)
    .limit(1);
  if (res.error) return null;
  const row = (res.data ?? [])[0] ?? null;
  if (!row) return null;
  if (norm.lastName && !surnameMatches(row.customer_name, norm.lastName)) return null;
  return row;
}

function project(row: any): ManagedBooking {
  const cover = parseCover(row.cancellation_cover);
  return {
    details: buildBookingDetails(row),
    bookingRef: row.booking_ref,
    status: row.status,
    paymentStatus: (row.payment_status ?? "unpaid") as string,
    customerName: row.customer_name,
    email: row.email,
    phone: row.phone ?? null,
    pickupAddress: row.pickup_address,
    dropoffAddress: row.dropoff_address,
    pickupDate: row.pickup_date,
    pickupTime: row.pickup_time,
    passengers: row.passengers ?? 1,
    luggage: row.luggage ?? 0,
    handLuggage: row.hand_luggage ?? 0,
    vehicleType: row.vehicle_class_name_snapshot ?? row.vehicle_type ?? null,
    flightNumber: row.flight_number ?? null,
    meetGreet: !!row.meet_greet,
    childSeat: !!row.child_seat,
    childSeatCount: row.child_seat_count ?? (row.child_seat ? 1 : 0),
    returnJourney: !!row.return_journey,
    notes: row.notes ?? null,
    price: row.price == null ? null : Number(row.price),
    quotedTotal: row.quoted_total == null ? null : Number(row.quoted_total),
    distanceMiles: row.distance_miles == null ? null : Number(row.distance_miles),
    createdAt: row.created_at,
    cancellationReason: row.cancellation_reason ?? null,
    cancellationCoverText: coverLabel(row.cancellation_cover, row.cancellation_cover_amount),
    cancellationCoverPromise: cover ? coverPromise(cover) : null,
    serviceType: row.service_type ?? null,
    tourName: row.tour_name ?? null,
    tourSlug: row.tour_slug ?? null,
    tourStops: Array.isArray(row.tour_stops)
      ? (row.tour_stops as unknown[]).map((s) => String(s)).filter(Boolean)
      : [],
    cancellation: cancellationFacts(row),
    amendment: amendmentFacts(row),
  };
}

/**
 * What the customer may change themselves. Self-service amendments are
 * limited to straightforward point-to-point bookings that are still a safe
 * distance from pickup — anything else routes to the team by phone.
 */
const AMEND_MIN_HOURS = 6;

function amendmentFacts(row: any, now = Date.now()): ManagedBooking["amendment"] {
  const status = String(row.status ?? "");
  if (TERMINAL.has(status)) {
    return {
      allowed: false,
      blockedReason:
        status === "cancelled"
          ? "This booking is cancelled, so it can no longer be changed."
          : status === "completed"
          ? "This journey has already been completed."
          : "This booking is no longer active. Please contact us if you need help.",
    };
  }
  const pois = Array.isArray(row.selected_pois) ? row.selected_pois : [];
  if (pois.length > 0 || (row.service_type && row.service_type !== "direct_transfer")) {
    return {
      allowed: false,
      blockedReason: `Tours and journeys with stops are re-priced by our team. Please call ${SITE.phoneUK} and we'll make the change for you.`,
    };
  }
  if (!row.pickup_place_id || !row.dropoff_place_id || !row.vehicle_id) {
    return {
      allowed: false,
      blockedReason: `We can't re-price this booking automatically. Please call ${SITE.phoneUK} and we'll change it for you.`,
    };
  }
  const pickupMs = pickupTimestamp(row.pickup_date, row.pickup_time);
  const hours = pickupMs == null ? null : (pickupMs - now) / 3_600_000;
  if (hours != null && hours < AMEND_MIN_HOURS) {
    return {
      allowed: false,
      blockedReason:
        hours < 0
          ? `The pickup time has already passed. Please call us on ${SITE.phoneUK}.`
          : `Your pickup is less than ${AMEND_MIN_HOURS} hours away, so changes are handled by our team. Please call ${SITE.phoneUK}.`,
    };
  }
  return { allowed: true, blockedReason: null };
}


// ---------------- Verified lookup ----------------
export const findMyBooking = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => identitySchema.parse(input))
  .handler(async ({ data }) => {
    noStore();
    const ip = await ipOf();
    await enforceRateLimit(LIMITS.bookingLookup, ip, GENERIC_NOT_FOUND);
    const row = await findBooking(data);
    if (!row) genericFail();
    const { payableBookingPence } = await import("@/lib/stripe-payments.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const amountDuePence = await payableBookingPence(supabaseAdmin, row);
    const { loadCustomerRefund } = await import("@/lib/customer-refund.server");
    const refund = await loadCustomerRefund(supabaseAdmin, row.id, row.booking_ref);
    return withOpenRequest({ ...project(row), amountDuePence, refund }, await openCancellationRequest(row.booking_ref));
  });

// ---------------- Cancellation request ----------------
const CANCEL_REASONS = [
  "Travel plans changed",
  "Flight cancelled or rescheduled",
  "Booked by mistake / duplicate booking",
  "Found an alternative arrangement",
  "Illness or emergency",
  "Other",
] as const;

export const CANCELLATION_REASONS = CANCEL_REASONS;

const cancelInput = z.object({
  bookingRef: z.string().trim().max(50).optional().or(z.literal("")),
  email: z.string().trim().max(255).optional().or(z.literal("")),
  lastName: z.string().trim().min(2).max(80),
  reason: z.enum(CANCEL_REASONS),
  details: z.string().trim().max(600).optional().or(z.literal("")),
  callbackPhone: z.string().trim().max(30).optional().or(z.literal("")),
});

export const requestBookingCancellation = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => cancelInput.parse(input))
  .handler(async ({ data }) => {
    noStore();
    const ip = await ipOf();
    await enforceRateLimit(LIMITS.cancel, ip, GENERIC_NOT_FOUND);

    const row = await findBooking({ bookingRef: data.bookingRef, email: data.email, lastName: data.lastName });
    if (!row) genericFail();

    const facts = cancellationFacts(row);
    if (!facts.allowed) throw new Error(facts.blockedReason ?? "This booking can no longer be cancelled online.");

    if (await openCancellationRequest(row.booking_ref)) {
      throw new Error("You have already requested cancellation of this booking. Our team is reviewing it and will confirm by email.");
    }


    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Nothing was paid, so there is nothing to refund or review: cancel the
    // booking straight away and send a friendly "see you next time" email.
    if (facts.tier === "unpaid") {
      const auto = await autoCancelUnpaid(supabaseAdmin, row, data);
      if (auto) return { ok: true as const, bookingRef: row.booking_ref as string, tier: facts.tier, phone: SITE.phoneUK, autoCancelled: true as const };
      // If the automatic cancel failed, fall through and log it for staff as before.
    }

    const message = [
      `Cancellation request for booking ${row.booking_ref}.`,
      `Refund tier assessed: ${facts.tier === "unpaid" ? "NO PAYMENT TAKEN — nothing to refund" : facts.tier === "full" ? "FULL REFUND" : facts.tier === "no_refund" ? "NON-REFUNDABLE — no refund due" : "PARTIAL REFUND CLAIM"}.`,
      row.cancellation_cover ? `Cancellation cover: ${coverLabel(row.cancellation_cover, row.cancellation_cover_amount)}.` : "",
      facts.hoursUntilPickup != null ? `Hours until pickup at request time: ${facts.hoursUntilPickup}.` : "",
      `Booked at: ${row.created_at}.`,
      `Journey: ${row.pickup_address} → ${row.dropoff_address} on ${row.pickup_date} ${row.pickup_time}.`,
      `Fare on file: ${row.price == null ? "—" : `£${Number(row.price).toFixed(2)}`} (${row.payment_status}).`,
      "",
      `Reason: ${data.reason}`,
      data.details ? `Customer notes: ${data.details}` : "",
      data.callbackPhone ? `Call-back number: ${data.callbackPhone}` : `Call-back number: ${row.phone ?? "—"}`,
    ]
      .filter(Boolean)
      .join("\n");

    const { error } = await supabaseAdmin.from("cancellation_requests").insert({
      booking_id: row.id ?? null,
      booking_ref: row.booking_ref,
      customer_name: row.customer_name,
      email: row.email,
      phone: row.phone ?? null,
      reason: data.reason,
      details: data.details || null,
      callback_phone: data.callbackPhone || null,
      refund_tier: facts.tier,
      hours_until_pickup: facts.hoursUntilPickup,
      price_at_request: row.price ?? null,
      payment_status_at_request: row.payment_status ?? null,
      pickup_date: row.pickup_date ?? null,
      pickup_time: row.pickup_time ?? null,
      pickup_address: row.pickup_address ?? null,
      dropoff_address: row.dropoff_address ?? null,
      status: "pending",
    });
    if (error) {
      console.error("cancellation request insert failed", error);
      throw new Error("We couldn't record that request. Please call us so we can cancel it for you.");
    }

    // Flag it on the booking itself so the operations panel sees the intent
    // even before anyone opens the inbox. The status change stays with an
    // admin, because refunds are money movements.
    try {
      await supabaseAdmin
        .from("bookings")
        .update({
          admin_notes: `${row.admin_notes ? `${row.admin_notes}\n\n` : ""}[${new Date().toISOString()}] Customer cancellation request (${facts.tier}): ${data.reason}${data.details ? ` — ${data.details}` : ""}`,
        })
        .eq("booking_ref", row.booking_ref);
    } catch (err) {
      console.error("cancellation admin_notes update failed", err);
    }

    try {
      const { notifyEnquiry } = await import("@/lib/notifications.server");
      await notifyEnquiry({
        kind: "contact",
        name: row.customer_name,
        email: row.email,
        phone: data.callbackPhone || row.phone || null,
        subject: `Cancellation request: ${row.booking_ref}`,
        message,
        extra: [
          { label: "Booking reference", value: row.booking_ref },
          { label: "Refund tier", value: facts.tier === "full" ? "Full refund" : facts.tier === "no_refund" ? "Non-refundable — no refund due" : facts.tier === "unpaid" ? "No payment taken" : "Partial refund claim" },
          { label: "Pickup", value: `${row.pickup_date} ${row.pickup_time}` },
          { label: "Reason", value: data.reason },
        ],
      });
    } catch (err) {
      console.error("cancellation notify failed", err);
    }

    return {
      ok: true as const,
      bookingRef: row.booking_ref as string,
      tier: facts.tier,
      phone: SITE.phoneUK,
    };
  });

/** Cancel an unpaid booking at the customer's request and record it as an already-closed request. */
async function autoCancelUnpaid(db: any, row: any, data: z.infer<typeof cancelInput>): Promise<boolean> {
  const rpc: any = await db.rpc("set_booking_status", {
    _booking_id: row.id,
    _new_status: "cancelled",
    _actor_id: null,
    _reason: `Customer cancellation (unpaid): ${data.reason}`,
    _override: true,
  });
  if (rpc.error) { console.error("unpaid auto-cancel failed", rpc.error); return false; }
  const r = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
  const transitionId: string | null = r?.changed ? r.transition_id : null;
  const now = new Date().toISOString();
  const facts = cancellationFacts(row);
  const ins = await db.from("cancellation_requests").insert({
    booking_id: row.id ?? null,
    booking_ref: row.booking_ref,
    customer_name: row.customer_name,
    email: row.email,
    phone: row.phone ?? null,
    reason: data.reason,
    details: data.details || null,
    callback_phone: data.callbackPhone || null,
    refund_tier: "unpaid",
    hours_until_pickup: facts.hoursUntilPickup,
    price_at_request: row.price ?? null,
    payment_status_at_request: row.payment_status ?? null,
    pickup_date: row.pickup_date ?? null,
    pickup_time: row.pickup_time ?? null,
    pickup_address: row.pickup_address ?? null,
    dropoff_address: row.dropoff_address ?? null,
    status: "completed",
    refund_amount: 0,
    admin_notes: "Cancelled automatically: no payment had been taken, customer emailed.",
    handled_at: now,
  });
  if (ins.error) console.error("unpaid auto-cancel request log failed", ins.error);
  if (row.email) {
    try {
      const { notifyUnpaidCancellation } = await import("@/lib/notifications.server");
      await notifyUnpaidCancellation({
        bookingRef: row.booking_ref, status: "cancelled", paymentMode: "manual",
        customerName: row.customer_name, customerEmail: row.email, customerPhone: row.phone,
        pickupAddress: row.pickup_address, dropoffAddress: row.dropoff_address,
        pickupDate: row.pickup_date, pickupTime: row.pickup_time, vehicleType: row.vehicle_type,
        passengers: row.passengers, luggage: row.luggage, flightNumber: row.flight_number,
        meetGreet: !!row.meet_greet, childSeat: !!row.child_seat,
        returnJourney: !!row.return_journey, distanceMiles: row.distance_miles, price: row.price,
        notes: row.notes, cancellationReason: data.reason,
      } as any, row.id, transitionId);
    } catch (e) { console.error("unpaid cancellation email failed", e); }
  }
  return true;
}

// ---------------- Amendment (customer-initiated change) ----------------
// The customer may change a limited, safe set of details on a straightforward
// point-to-point booking. The new fare is ALWAYS recomputed server-side by the
// same engine that priced the original booking, so the customer can never
// influence the price — only the journey inputs.

const amendChanges = z.object({
  pickupDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a pickup date"),
  pickupTime: z.string().trim().regex(/^\d{1,2}:\d{2}$/, "Choose a pickup time"),
  passengers: z.number().int().min(1, "At least one passenger").max(60),
  luggage: z.number().int().min(0).max(60),
  handLuggage: z.number().int().min(0).max(60),
  flightNumber: z.string().trim().max(20).optional().or(z.literal("")),
  meetGreet: z.boolean(),
  childSeatCount: z.number().int().min(0).max(6),
  returnJourney: z.boolean(),
  notes: z.string().trim().max(600).optional().or(z.literal("")),
});

export type AmendChanges = z.infer<typeof amendChanges>;

const amendInput = z
  .object({
    bookingRef: z.string().trim().max(50).optional().or(z.literal("")),
    email: z.string().trim().max(255).optional().or(z.literal("")),
    lastName: z.string().trim().min(2).max(80),
    changes: amendChanges,
  })
  .refine((v) => !!(v.bookingRef && v.bookingRef.trim()) || !!(v.email && v.email.trim()), {
    message: "Enter your booking reference or the email address used to book.",
    path: ["bookingRef"],
  });

export type AmendmentQuote = {
  bookingRef: string;
  currentPrice: number;
  newPrice: number;
  /** Positive = more to pay, negative = refund due, 0 = no change. */
  delta: number;
  distanceMiles: number;
  vehicleName: string;
  paymentStatus: string;
  /** Human-readable list of what will change. */
  changedLines: string[];
  outcome: AmendmentOutcome;
  amountDue: number;
  refundDue: number;
};

export type { AmendmentOutcome } from "@/lib/amendment-money";

const money = (n: number) => `£${n.toFixed(2)}`;

function describeChanges(row: any, c: AmendChanges): string[] {
  const lines: string[] = [];
  if (row.pickup_date !== c.pickupDate) lines.push(`Date: ${row.pickup_date} → ${c.pickupDate}`);
  if (String(row.pickup_time) !== c.pickupTime) lines.push(`Time: ${row.pickup_time} → ${c.pickupTime}`);
  if ((row.passengers ?? 1) !== c.passengers) lines.push(`Passengers: ${row.passengers} → ${c.passengers}`);
  if ((row.luggage ?? 0) !== c.luggage) lines.push(`Suitcases: ${row.luggage ?? 0} → ${c.luggage}`);
  if ((row.hand_luggage ?? 0) !== c.handLuggage) lines.push(`Hand bags: ${row.hand_luggage ?? 0} → ${c.handLuggage}`);
  if ((row.flight_number ?? "") !== (c.flightNumber ?? "")) lines.push(`Flight number: ${row.flight_number || "—"} → ${c.flightNumber || "—"}`);
  if (!!row.meet_greet !== c.meetGreet) lines.push(`Meet & greet: ${row.meet_greet ? "yes" : "no"} → ${c.meetGreet ? "yes" : "no"}`);
  if ((row.child_seat_count ?? 0) !== c.childSeatCount) lines.push(`Child seats: ${row.child_seat_count ?? 0} → ${c.childSeatCount}`);
  if (!!row.return_journey !== c.returnJourney) lines.push(`Return journey: ${row.return_journey ? "yes" : "no"} → ${c.returnJourney ? "yes" : "no"}`);
  if ((row.notes ?? "") !== (c.notes ?? "")) lines.push("Notes updated");
  return lines;
}

/** New fare minus net money kept (pence), or null when the booking has no recorded payments. */
async function ledgerBalancePence(row: any, newPrice: number, paymentStatus: string): Promise<number | null> {
  if (paymentStatus !== "paid" && paymentStatus !== "partial") return null;
  if (!row.id) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { paidPayments } = await import("@/lib/stripe-payments.server");
  const { netCollectedPence } = await import("@/lib/payment-ledger");
  const rows = await paidPayments(supabaseAdmin, row.id);
  if (!rows.length) return null;
  return Math.round(newPrice * 100) - netCollectedPence(rows);
}

/** Shared: verify identity, gate the amendment window, re-price. */
async function amendmentContext(data: z.infer<typeof amendInput>) {
  const row = await findBooking({ bookingRef: data.bookingRef, email: data.email, lastName: data.lastName });
  if (!row) genericFail();

  const facts = amendmentFacts(row);
  if (!facts.allowed) throw new Error(facts.blockedReason ?? "This booking can't be changed online.");

  const c = data.changes;
  const newPickupMs = pickupTimestamp(c.pickupDate, c.pickupTime);
  if (newPickupMs == null) throw new Error("That pickup date and time isn't valid.");
  if (newPickupMs - Date.now() < AMEND_MIN_HOURS * 3_600_000) {
    throw new Error(`Please choose a pickup at least ${AMEND_MIN_HOURS} hours from now, or call us on ${SITE.phoneUK}.`);
  }

  const { repriceExistingBooking } = await import("@/lib/pricing.functions");
  const priced = await repriceExistingBooking({
    pickupPlaceId: row.pickup_place_id,
    pickupLabel: row.pickup_address,
    destinationPlaceId: row.dropoff_place_id,
    destinationLabel: row.dropoff_address,
    pickupDate: c.pickupDate,
    pickupTime: c.pickupTime,
    passengers: c.passengers,
    luggage: c.luggage,
    handLuggage: c.handLuggage,
    vehicleId: row.vehicle_id,
    vehicleCount: Number((row.vehicle_capacity_snapshot as any)?.vehicle_count ?? 1) || 1,
    meetGreet: c.meetGreet,
    childSeatCount: c.childSeatCount,
    returnJourney: c.returnJourney,
    cancellationCover: parseCover(row.cancellation_cover),
  });

  const currentPrice = row.price == null ? 0 : Number(row.price);
  const newPrice = priced.price;
  const delta = Number((newPrice - currentPrice).toFixed(2));
  const paymentStatus = String(row.payment_status ?? "unpaid");
  const balancePence = await ledgerBalancePence(row, newPrice, paymentStatus);
  const money = amendmentMoney({ paymentStatus, delta, newPrice, balancePence });

  const quote: AmendmentQuote = {
    bookingRef: row.booking_ref,
    currentPrice,
    newPrice,
    delta,
    distanceMiles: priced.distanceMiles,
    vehicleName: priced.vehicleName,
    paymentStatus,
    changedLines: describeChanges(row, c),
    ...money,
  };
  return { row, quote, changes: c, coverAmount: priced.cancellationCoverAmount, ledgerBased: balancePence != null };
}

/** Price-only preview — nothing is saved. */
export const quoteBookingAmendment = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => amendInput.parse(input))
  .handler(async ({ data }): Promise<AmendmentQuote> => {
    noStore();
    const ip = await ipOf();
    await enforceRateLimit(LIMITS.amendQuote, ip);
    const { quote } = await amendmentContext(data);
    return quote;
  });

export type AmendmentResult = AmendmentQuote & { amendmentId: string };

/** Applies the amendment to the booking and records what happens with money. */
export const submitBookingAmendment = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => amendInput.parse(input))
  .handler(async ({ data }): Promise<AmendmentResult> => {
    noStore();
    const ip = await ipOf();
    await enforceRateLimit(LIMITS.amendSubmit, ip);

    const { row, quote, changes: c, coverAmount, ledgerBased } = await amendmentContext(data);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const previous = {
      pickup_date: row.pickup_date,
      pickup_time: row.pickup_time,
      passengers: row.passengers,
      luggage: row.luggage,
      hand_luggage: row.hand_luggage,
      flight_number: row.flight_number,
      meet_greet: row.meet_greet,
      child_seat_count: row.child_seat_count,
      return_journey: row.return_journey,
      notes: row.notes,
      price: row.price,
      cancellation_cover_amount: row.cancellation_cover_amount ?? null,
    };

    const update: Record<string, unknown> = {
      pickup_date: c.pickupDate,
      pickup_time: c.pickupTime,
      passengers: c.passengers,
      luggage: c.luggage,
      hand_luggage: c.handLuggage,
      flight_number: c.flightNumber || null,
      meet_greet: c.meetGreet,
      child_seat: c.childSeatCount > 0,
      child_seat_count: c.childSeatCount,
      return_journey: c.returnJourney,
      notes: c.notes || null,
      price: quote.newPrice,
      distance_miles: quote.distanceMiles,
    };
    if (parseCover(row.cancellation_cover)) update["cancellation_cover_amount"] = coverAmount;
    // A paid booking whose fare went up is only part paid until the customer
    // settles the difference. A fare that went down stays "paid" — the refund
    // is a money movement an admin performs.
    if (quote.outcome === "topup") update["payment_status"] = "partial";

    const amendmentStatus =
      quote.outcome === "topup" ? "pending_payment" : quote.outcome === "refund" ? "awaiting_refund" : "applied";

    const ins: any = await supabaseAdmin
      .from("booking_amendments")
      .insert({
        booking_id: row.id ?? null,
        booking_ref: row.booking_ref,
        customer_name: row.customer_name,
        email: row.email,
        phone: row.phone ?? null,
        status: amendmentStatus,
        old_price: quote.currentPrice,
        new_price: quote.newPrice,
        delta: quote.delta,
        top_up_due: quote.outcome === "topup" ? quote.amountDue : 0,
        payment_status_at_request: quote.paymentStatus,
        changes: c as unknown as Record<string, unknown>,
        previous,
        customer_note: quote.changedLines.join("\n") || null,
        refund_amount: quote.refundDue > 0 ? quote.refundDue : null,
      } as any)
      .select("id")
      .maybeSingle();
    if (ins.error || !ins.data) {
      console.error("amendment insert failed", ins.error);
      throw new Error("We couldn't save that change. Please call us so we can update the booking for you.");
    }

    const upd: any = await supabaseAdmin.from("bookings").update(update as any).eq("id", row.id);
    if (upd.error) {
      console.error("amendment booking update failed", upd.error);
      await supabaseAdmin.from("booking_amendments").update({ status: "declined", admin_notes: "Booking update failed" } as any).eq("id", ins.data.id);
      throw new Error("We couldn't apply that change. Please call us so we can update the booking for you.");
    }

    if (ledgerBased) {
      // This change's amount already allows for everything paid or refunded so
      // far, so earlier open top-ups/refunds would count the same money twice.
      const sup: any = await supabaseAdmin
        .from("booking_amendments")
        .update({ status: "applied", admin_notes: `Replaced by a later change on ${new Date().toISOString().slice(0, 10)}; see the newest change for the amount now owed.` } as any)
        .eq("booking_id", row.id)
        .in("status", ["pending_payment", "awaiting_refund"])
        .neq("id", ins.data.id);
      if (sup?.error) console.error("amendment supersede failed", sup.error);
      try {
        const { reconcileBookingPaymentStatus } = await import("@/lib/stripe-payments.server");
        await reconcileBookingPaymentStatus(supabaseAdmin, row.id);
      } catch (err) {
        console.error("amendment payment status reconcile failed", err);
      }
    }

    const summary = [
      `Customer amended booking ${row.booking_ref}.`,
      ...quote.changedLines,
      `Fare: ${money(quote.currentPrice)} → ${money(quote.newPrice)} (${quote.delta >= 0 ? "+" : "−"}${money(Math.abs(quote.delta))}).`,
      quote.outcome === "topup"
        ? `Awaiting card top-up of ${money(quote.amountDue)}.`
        : quote.outcome === "refund"
        ? `REFUND DUE: ${money(quote.refundDue)} — review and process.`
        : quote.outcome === "pay_full"
        ? `Booking still unpaid — new amount payable ${money(quote.newPrice)}.`
        : "No price change.",
    ].join("\n");

    try {
      await supabaseAdmin
        .from("bookings")
        .update({
          admin_notes: `${row.admin_notes ? `${row.admin_notes}\n\n` : ""}[${new Date().toISOString()}] ${summary}`,
        } as any)
        .eq("id", row.id);
    } catch (err) {
      console.error("amendment admin_notes update failed", err);
    }

    try {
      const { notifyEnquiry } = await import("@/lib/notifications.server");
      await notifyEnquiry({
        kind: "contact",
        name: row.customer_name,
        email: row.email,
        phone: row.phone ?? null,
        subject: `Booking amended: ${row.booking_ref}`,
        message: summary,
        extra: [
          { label: "Booking reference", value: row.booking_ref },
          { label: "New fare", value: money(quote.newPrice) },
          { label: "Difference", value: `${quote.delta >= 0 ? "+" : "−"}${money(Math.abs(quote.delta))}` },
          { label: "Action", value: amendmentStatus },
        ],
      });
    } catch (err) {
      console.error("amendment notify failed", err);
    }

    return { ...quote, amendmentId: ins.data.id as string };
  });
