import { scenicBookingProblem } from "@/lib/booking-readiness";
import { journeyFare, returnScheduleProblem } from "@/lib/return-journey";
import { normalizeHead } from "@/lib/seo/page-head";
import { ukDate } from "@/lib/uk-time";
import { isAirportPickup } from "@/lib/flight-number";
import { FACT_TEXT } from "@/lib/site-facts";
import { cloneElement, isValidElement, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { saveDraft, loadDraft, clearDraft } from "@/lib/booking-draft";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "sonner";
import {
  CheckCircle2, ArrowUpRight, ArrowRight, ArrowLeft, MapPin, CalendarDays, Edit3, Star,
  Users, Briefcase, Luggage, BadgeCheck, Clock, DoorOpen, UserCheck, Award,
  ShieldCheck, CreditCard, User, Mail, Phone, MessageSquare, RefreshCw,
  Shield, Package, CalendarClock, Landmark, Sparkles, Plus, Repeat, X, AlertCircle, Info, MessageCircle,
} from "lucide-react";
import { PayAnotherWay } from "@/components/site/PayAnotherWay";
import { OFFLINE_PAYMENT_LABEL } from "@/lib/whatsapp";

import { SiteLayout } from "@/components/site/SiteLayout";
import { googleReviewsQuery } from "@/lib/google-reviews-query";
import { GOOGLE_PROFILE_URL } from "@/lib/google-reviews.functions";
import { GoogleReviewStars } from "@/components/site/GoogleReviewStars";
import { PassengerConfirmation } from "@/components/site/PassengerConfirmation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { PlaceAutocomplete, type SelectedPlace } from "@/components/site/PlaceAutocomplete";
import { PhoneInput } from "@/components/site/PhoneInput";

import { calculateQuotes, createBooking, type QuoteCard } from "@/lib/pricing.functions";
import { useMarketingOptIn } from "@/components/site/MarketingOptIn";
import { useCaptcha } from "@/components/site/Captcha";
import { track } from "@/lib/tracking";
import { rememberCheckout, trackEvent } from "@/lib/analytics-ga";
import { listPoisForRoute, type PoiSuggestion, type RouteTemplateSummary } from "@/lib/pois.functions";
import { calculateMultiStopQuote, type MultiStopQuoteResult } from "@/lib/scenic-quote.functions";
import { mergeTripStops } from "@/lib/trip-stops";
import { resolveTourTemplate } from "@/lib/tours.functions";
import { listPublicVehicleClasses, type PublicVehicleClass } from "@/lib/vehicle-classes.functions";
import { listPublicExtras, type PublicExtra } from "@/lib/extras-public.functions";
import { VehicleAllocationNotice } from "@/components/site/VehicleAllocationNotice";
import { JourneyMap } from "@/components/site/JourneyMap";
import { BookingCardPayment } from "@/components/site/BookingCardPayment";
import { BookingSummaryDisclosure } from "@/components/site/BookingSummaryDisclosure";
import { useBookingStepScroll } from "@/components/site/useBookingStepScroll";
import { fleetImageFor } from "@/assets/fleet";
import { onlineCardPaymentsEnabled } from "@/lib/payment-mode";

export const Route = createFileRoute("/book/")({
  // Return `q` only when it is actually present. Defaulting it to "" made the
  // router rewrite bare `/book` to `/book?q=`, so every crawl of the linked and
  // sitemapped `/book` URL answered 307 instead of 200.
  validateSearch: (search: Record<string, unknown>): { q?: string } =>
    typeof search.q === "string" && search.q.length > 0 ? { q: search.q } : {},
  head: () => normalizeHead({
    meta: [
      { title: "Book Now — Cabslink UK Airport Transfer & Driver" },
      { name: "description", content: "Choose a vehicle and book a premium UK airport transfer with Cabslink. Instant quote, transparent pricing, 24/7 confirmation." },
      { property: "og:title", content: "Book your ride — Cabslink" },
      { property: "og:description", content: "Choose a vehicle and book a premium UK airport transfer with Cabslink. Instant quote, transparent pricing, 24/7 confirmation." },
      { property: "og:url", content: "https://cabslink.com/book" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, follow" },
    ],
    links: [{ rel: "canonical", href: "https://cabslink.com/book" }],
  }),
  component: BookPage,
});

// Extras with their own dedicated control (meet & greet toggle, return
// journey) — excluded from the catalogue list so they are never charged twice.
const ONBOARD_EXTRA_KEYS = new Set([
  "meet_greet",
  "return_journey",
]);

// -------------------------------------------------------------------
// Prefill parsing — Place-IDs are required for a real quote.
// stops encoding: `placeId::label` OR `placeId::label::minutes` (optional).
// -------------------------------------------------------------------
type PrefillStop = SelectedPlace & { minutes?: number };
type Prefill = {
  pickup: SelectedPlace | null;
  dropoff: SelectedPlace | null;
  stops: PrefillStop[];
  date: string;
  time: string;
  passengers: number;
  luggage: number;
  handLuggage: number;
  ret: boolean;
  rdate: string;
  rtime: string;
  mode: "quote" | "hourly";
  templateSlug: string;
  /** Advertised text from a landing page — seeds the input, not a selection. */
  pickupText: string;
  dropoffText: string;
};

function decodeStops(raw: string): PrefillStop[] {
  if (!raw) return [];
  return raw.split("|").flatMap((chunk) => {
    const parts = chunk.split("::");
    const id = parts[0];
    const label = parts[1];
    const minsRaw = parts[2];
    if (!id || !label) return [];
    try {
      const stop: PrefillStop = { placeId: id, label: decodeURIComponent(label) };
      if (minsRaw !== undefined) {
        const n = Number(minsRaw);
        if (Number.isFinite(n) && n >= 0 && n <= 240) stop.minutes = Math.round(n);
      }
      return [stop];
    } catch {
      return [];
    }
  });
}

function readPrefill(q: string): Prefill {
  const p = new URLSearchParams(q);
  const pickupId = p.get("pickupPlaceId") ?? "";
  const pickupLabel = p.get("pickupLabel") ?? "";
  const dropoffId = p.get("dropoffPlaceId") ?? "";
  const dropoffLabel = p.get("dropoffLabel") ?? "";
  return {
    pickup: pickupId && pickupLabel ? { placeId: pickupId, label: pickupLabel } : null,
    dropoff: dropoffId && dropoffLabel ? { placeId: dropoffId, label: dropoffLabel } : null,
    stops: decodeStops(p.get("stops") ?? ""),
    // Never invent a date/time: a silent default meant the quote could be
    // priced for a different day than the customer chose.
    date: p.get("date") ?? "",
    time: p.get("time") ?? "",
    passengers: Number.isInteger(Number(p.get("passengers"))) && Number(p.get("passengers")) >= 1 && Number(p.get("passengers")) <= 60 ? Number(p.get("passengers")) : 0,
    luggage: Math.max(0, Number(p.get("luggage")) || 0),
    handLuggage: Math.max(0, Number(p.get("handLuggage")) || 0),
    ret: p.get("ret") === "1",
    rdate: p.get("rdate") ?? "",
    rtime: p.get("rtime") ?? "",
    mode: (p.get("mode") as "quote" | "hourly") ?? "quote",
    templateSlug: p.get("templateSlug") ?? "",
    pickupText: p.get("pickupText") ?? pickupLabel,
    dropoffText: p.get("dropoffText") ?? dropoffLabel,
  };
}

function encodePrefill(pre: Prefill): string {
  const p = new URLSearchParams();
  if (pre.pickup) { p.set("pickupPlaceId", pre.pickup.placeId); p.set("pickupLabel", pre.pickup.label); }
  if (pre.dropoff) { p.set("dropoffPlaceId", pre.dropoff.placeId); p.set("dropoffLabel", pre.dropoff.label); }
  p.set("date", pre.date); p.set("time", pre.time);
  if (pre.passengers > 0) p.set("passengers", String(pre.passengers));
  p.set("luggage", String(pre.luggage));
  p.set("handLuggage", String(pre.handLuggage));
  p.set("mode", pre.mode);
  if (pre.stops.length) {
    p.set("stops", pre.stops.map((s) => {
      const base = `${s.placeId}::${encodeURIComponent(s.label)}`;
      return s.minutes !== undefined ? `${base}::${s.minutes}` : base;
    }).join("|"));
  }
  if (pre.ret) {
    p.set("ret", "1");
    if (pre.rdate) p.set("rdate", pre.rdate);
    if (pre.rtime) p.set("rtime", pre.rtime);
  }
  if (pre.templateSlug) p.set("templateSlug", pre.templateSlug);
  if (!pre.pickup && pre.pickupText) p.set("pickupText", pre.pickupText);
  if (!pre.dropoff && pre.dropoffText) p.set("dropoffText", pre.dropoffText);
  return p.toString();
}


type Step = "vehicle" | "details" | "extras" | "payment" | "pay" | "review";
type Policy = "non_refundable" | "standard" | "flexible";


type Contact = {
  customer_name: string;
  email: string;
  phone: string;
  whatsapp: string;
  flight_number: string;
  notes: string;
};

const emptyContact: Contact = {
  customer_name: "", email: "", phone: "", whatsapp: "", flight_number: "", notes: "",
};

/** Field-level messages so the passenger step can show what is actually wrong. */
function contactErrors(c: Contact, pickupLabel?: string | null): Partial<Record<keyof Contact, string>> {
  const e: Partial<Record<keyof Contact, string>> = {};
  const name = c.customer_name.trim();
  if (!name) e.customer_name = "Enter the lead passenger's full name.";
  else if (name.length < 2) e.customer_name = "Name must be at least 2 characters.";
  const email = c.email.trim();
  if (!email) e.email = "Enter an email address so we can send your confirmation.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) e.email = "Enter a valid email address.";
  const phone = c.phone.replace(/\s/g, "");
  if (!phone) e.phone = "Enter a contact phone number.";
  else if (phone.replace(/\D/g, "").length < 6) e.phone = "Enter a valid phone number.";
  return e;
}

const contactSchema = z.object({
  customer_name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().min(6).max(30),
  whatsapp: z.string().trim().max(30).optional().or(z.literal("")),
  flight_number: z.string().trim().max(20).optional().or(z.literal("")),
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
});

function BookPage() {
  const { q } = Route.useSearch();
  const pre = readPrefill(q ?? "");
  const navigate = useNavigate({ from: "/book" });
  const [step, setStep] = useState<Step>("vehicle");
  useBookingStepScroll(`${step}:${q ?? ""}`);
  const [chosen, setChosen] = useState<QuoteCard | null>(null);
  const [qty, setQty] = useState<number>(1);
  const [policy, setPolicy] = useState<Policy>("standard");
  const [payMethod, setPayMethod] = useState<"card" | "other">(() => (onlineCardPaymentsEnabled() ? "card" : "other"));
  const [editOpen, setEditOpen] = useState(false);
  const [editReturnIntent, setEditReturnIntent] = useState(false);
  // Extras (all consolidated on step 3)
  const [selectedStops, setSelectedStops] = useState<Record<string, number>>(() => {
    const seed: Record<string, number> = {};
    for (const s of pre.stops) if (s.minutes !== undefined) seed[s.placeId] = s.minutes;
    return seed;
  });
  const [routeMode, setRouteMode] = useState<"direct" | "scenic" | "optimised">("scenic");
  const [tourAckAt, setTourAckAt] = useState<string | null>(null);
  const [meetGreet, setMeetGreet] = useState(false);
  const [childSeatCount, setChildSeatCount] = useState(0);
  // Catalogue extras (admin Extras section) → key/quantity chosen by the customer.
  const [extraQty, setExtraQty] = useState<Record<string, number>>({});
  const [returnJourney, setReturnJourney] = useState(pre.ret);
  // Contact + payment (card only)
  const [contact, setContact] = useState<Contact>(emptyContact);
  const [contactAttempted, setContactAttempted] = useState(false);
  const [payFor, setPayFor] = useState<{ ref: string; token: string; amountPence: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const inflight = useRef(false);
  const idempotencyKey = useRef<string>(crypto.randomUUID());
  const didHydrateRef = useRef(false);

  // Date and time are part of a valid journey: without them the quote step is
  // not shown, so nothing is ever priced against a guessed date.
  const hasValidRoute = !!pre.pickup?.placeId && !!pre.dropoff?.placeId
    && pre.pickup.placeId !== pre.dropoff.placeId
    && !!pre.date && !!pre.time;

  // A saved draft is *offered*, never auto-applied: silently rewriting the URL
  // meant a saved quote could replace the journey the customer just entered.
  const [resumable, setResumable] = useState<Prefill | null>(null);
  useEffect(() => {
    if (didHydrateRef.current) return;
    didHydrateRef.current = true;
    if (q) return; // Fresh URL data beats older draft.
    const d = loadDraft();
    if (!d) return;
    // Reject drafts with identical pickup/dropoff (sanitize).
    if (d.pickupPlaceId && d.dropoffPlaceId && d.pickupPlaceId === d.dropoffPlaceId) return;
    const next: Prefill = {
      pickup: d.pickupPlaceId && d.pickupLabel ? { placeId: d.pickupPlaceId, label: d.pickupLabel } : null,
      dropoff: d.dropoffPlaceId && d.dropoffLabel ? { placeId: d.dropoffPlaceId, label: d.dropoffLabel } : null,
      stops: (d.stops ?? []).flatMap((s) => (s.placeId && s.label ? [{ placeId: s.placeId, label: s.label }] : [])),
      date: d.date ?? "",
      time: d.time ?? "",
      passengers: d.passengers ?? 0,
      luggage: d.luggage ?? 0,
      handLuggage: 0,
      ret: d.returnJourney?.enabled ?? false,
      rdate: d.returnJourney?.date ?? "",
      rtime: d.returnJourney?.time ?? "",
      mode: "quote",
      templateSlug: "",
      pickupText: d.pickupLabel ?? "",
      dropoffText: d.dropoffLabel ?? "",
    };
    // Drop drafts whose travel date has already passed.
    if (next.date && next.date < ukDate()) { clearDraft(); return; }
    if (next.pickup && next.dropoff) setResumable(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist draft (input fields only — never PII/notes/tokens/prices).
  useEffect(() => {
    saveDraft({
      pickupPlaceId: pre.pickup?.placeId,
      pickupLabel: pre.pickup?.label,
      dropoffPlaceId: pre.dropoff?.placeId,
      dropoffLabel: pre.dropoff?.label,
      stops: pre.stops.map((s) => ({ placeId: s.placeId, label: s.label })),
      date: pre.date,
      time: pre.time,
      passengers: pre.passengers || undefined,
      luggage: pre.luggage,
      vehicleSlug: chosen?.vehicleId,
      step,
      selectedStops,
      meetGreet,
      childSeatCount,
      routeMode,
      returnJourney: { enabled: returnJourney, date: pre.rdate, time: pre.rtime },
    });
  }, [q, chosen?.vehicleId, step, selectedStops, meetGreet, childSeatCount, routeMode, returnJourney, pre.date, pre.time, pre.passengers, pre.luggage, pre.pickup?.placeId, pre.dropoff?.placeId, pre.rdate, pre.rtime, pre.pickup?.label, pre.dropoff?.label, pre.stops]);

  const startAgain = () => {
    clearDraft();
    setChosen(null);
    setStep("vehicle");
    setSelectedStops({});
    setMeetGreet(false);
    setChildSeatCount(0);
    setRouteMode("scenic");
    setReturnJourney(false);
    setContact(emptyContact);
    setExtraQty({});
    setPolicy("standard");
    setPayMethod("card");
    setTourAckAt(null);
    setQty(1);
    setContactAttempted(false);
    setPayFor(null);
    setResumable(null);
    setEditReturnIntent(false);
    navigate({ search: { q: "" }, replace: true });
  };

  const applyEdit = (next: Prefill) => {
    setChosen(null);
    setTourAckAt(null);
    setQty(1);
    setEditReturnIntent(false);
    if (next.passengers !== pre.passengers) {
      setChildSeatCount(0);
      const seatKeys = new Set((extrasQuery.data ?? []).filter((e) => e.category === "child_seat" || e.key === "child_seat").map((e) => e.key));
      setExtraQty((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !seatKeys.has(key))));
    }
    if (next.pickup?.placeId !== pre.pickup?.placeId || next.dropoff?.placeId !== pre.dropoff?.placeId
      || JSON.stringify(next.stops) !== JSON.stringify(pre.stops)) {
      setSelectedStops(Object.fromEntries(next.stops.filter((stop) => stop.minutes !== undefined).map((stop) => [stop.placeId, stop.minutes ?? 0])));
    }
    setReturnJourney(next.ret);
    setStep("vehicle");
    navigate({ search: { q: encodePrefill(next) }, replace: true });
    setEditOpen(false);
  };



  const quoteFn = useServerFn(calculateQuotes);
  const quoteQuery = useQuery({
    enabled: hasValidRoute && pre.passengers > 0,
    queryKey: [
      "quotes",
      pre.pickup?.placeId, pre.dropoff?.placeId,
      pre.passengers, pre.luggage, pre.date, pre.time, returnJourney, pre.rdate, pre.rtime,
      pre.stops.map((s) => s.placeId).join(","),
    ],
    queryFn: () =>
      quoteFn({
        data: {
          pickupPlaceId: pre.pickup!.placeId,
          pickupLabel: pre.pickup!.label,
          destinationPlaceId: pre.dropoff!.placeId,
          destinationLabel: pre.dropoff!.label,
          stops: pre.stops,
          pickupDate: pre.date,
          pickupTime: pre.time,
          passengers: pre.passengers,
          luggage: pre.luggage,
          return_journey: returnJourney,
          returnDate: pre.rdate || null,
          returnTime: pre.rtime || null,
        },
      }),
  });

  // GA4: one view_quote per priced journey (lowest priced vehicle shown).
  const serviceType = pre.mode === "hourly" ? "hourly" : "transfer";
  const quoteSeen = useRef<string | null>(null);
  useEffect(() => {
    const cards = quoteQuery.data?.quotes?.filter((c) => !c.quoteOnRequest && c.finalPrice > 0) ?? [];
    if (!cards.length) return;
    const key = quoteQuery.dataUpdatedAt.toString();
    if (quoteSeen.current === key) return;
    quoteSeen.current = key;
    const cheapest = cards.reduce((a, b) => (b.finalPrice < a.finalPrice ? b : a));
    trackEvent("view_quote", { service_type: serviceType, vehicle_class: cheapest.name, value: cheapest.finalPrice, currency: "GBP" });
  }, [quoteQuery.data, quoteQuery.dataUpdatedAt, serviceType]);

  const poisFn = useServerFn(listPoisForRoute);
  const poisQuery = useQuery({
    enabled: hasValidRoute && !!quoteQuery.data,
    queryKey: ["pois", pre.pickup?.placeId, pre.dropoff?.placeId],
    staleTime: 10 * 60 * 1000,
    queryFn: () =>
      poisFn({
        data: {
          pickup_place_id: pre.pickup!.placeId,
          destination_place_id: pre.dropoff!.placeId,
        },
      }),
  });

  const resolveTemplateFn = useServerFn(resolveTourTemplate);
  const templateQuery = useQuery({
    enabled: !!pre.templateSlug,
    queryKey: ["tour-template", pre.templateSlug],
    staleTime: 5 * 60 * 1000,
    queryFn: () => resolveTemplateFn({ data: { slug: pre.templateSlug } }),
  });
  const tourTemplate = templateQuery.data ?? null;
  const templateMismatch = !!pre.templateSlug && !!tourTemplate && hasValidRoute && (
    tourTemplate.pickup.place_id !== pre.pickup?.placeId
    || tourTemplate.dropoff.place_id !== pre.dropoff?.placeId
  );
  const templateMissing = !!pre.templateSlug && templateQuery.isFetched && !tourTemplate;

  const orderedSelected = (poisQuery.data?.pois ?? [])
    .filter((p) => selectedStops[p.place_id] !== undefined)
    .map((p) => ({
      place_id: p.place_id,
      label: p.name,
      minutes: selectedStops[p.place_id],
      category: p.category,
    }));
  // Typed stops stay on the trip when sightseeing stops are added.
  const tripStops = mergeTripStops(pre.stops, orderedSelected);

  const multiStopFn = useServerFn(calculateMultiStopQuote);
  const multiStopQuery = useQuery({
    enabled: hasValidRoute && orderedSelected.length > 0,
    queryKey: [
      "multi-stop-quote",
      pre.pickup?.placeId, pre.dropoff?.placeId, routeMode, pre.date, pre.time, returnJourney, pre.rdate, pre.rtime,
      tripStops.map((s) => `${s.place_id}:${s.minutes}`).join("|"),
    ],
    queryFn: () =>
      multiStopFn({
        data: {
          pickup_place_id: pre.pickup!.placeId,
          pickup_label: pre.pickup!.label,
          destination_place_id: pre.dropoff!.placeId,
          destination_label: pre.dropoff!.label,
          pickup_time: pre.time,
          pickup_date: /^\d{4}-\d{2}-\d{2}$/.test(pre.date) ? pre.date : undefined,
          stops: tripStops,
          route_mode: routeMode,
          return_journey: returnJourney,
          returnDate: pre.rdate || null,
          returnTime: pre.rtime || null,
        },
      }),
  });

  const toggleStop = (poi: PoiSuggestion) => {
    setSelectedStops((prev) => {
      const next = { ...prev };
      if (next[poi.place_id] !== undefined) delete next[poi.place_id];
      else next[poi.place_id] = poi.recommended_visit_minutes;
      return next;
    });
    setTourAckAt(null);
  };
  const setStopMinutes = (placeId: string, minutes: number) => {
    setSelectedStops((prev) => ({ ...prev, [placeId]: minutes }));
    setTourAckAt(null);
  };
  const changeRouteMode = (mode: "direct" | "scenic" | "optimised") => {
    setRouteMode(mode);
    setTourAckAt(null);
  };

  const mq = orderedSelected.length > 0 ? multiStopQuery.data ?? null : null;
  const isConverted = !!mq && mq.service_type !== mq.original_service_type;
  const needsAck = isConverted && !tourAckAt;
  const scenicProblem = scenicBookingProblem({
    active: orderedSelected.length > 0,
    fetching: multiStopQuery.isFetching,
    failed: multiStopQuery.isError,
    quoted: !!mq,
    vehicleAvailable: !!mq?.vehicles.some((v) => v.vehicle_id === chosen?.vehicleId),
    needsAcknowledgement: needsAck,
  });

  // Catalogue extras offered for the chosen class (admin Extras section is the
  // single source of truth; class overrides already resolved server-side).
  const extrasQuery = useQuery({
    queryKey: ["public-extras", chosen?.classId ?? null],
    queryFn: () => listPublicExtras({ data: { classId: chosen?.classId ?? null } }),
    enabled: !!chosen,
    staleTime: 5 * 60_000,
  });
  // The Onboard extras card owns these keys, so they must never be repeated in
  // the Add-ons catalogue (that used to charge the same thing twice).
  const catalogueExtras: PublicExtra[] = (extrasQuery.data ?? []).filter(
    (e) => !ONBOARD_EXTRA_KEYS.has(e.key),
  );


  // ---- Pricing math (single source used by extras/payment/review) ----
  // Extras prices come from the canonical Extras catalogue, resolved for the
  // chosen vehicle class (class-specific overrides included). The flat values
  // are only a fallback for classes without a resolved entry.
  const classExtras = chosen ? quoteQuery.data?.extrasByClass?.[chosen.classId] : undefined;
  const childSeatFeePence = classExtras?.childSeatPence ?? quoteQuery.data?.childSeatFeePence ?? 0;
  const meetGreetFeePence = classExtras?.meetGreetPence ?? quoteQuery.data?.meetGreetFeePence ?? 0;
  const policyCfg = quoteQuery.data?.policy ?? {
    nonRefundablePercent: 5, nonRefundableMinPence: 200,
    flexiblePercent: 12, flexibleMinPence: 400,
  };
  // Extras are grossed up with the same site tax rule the server applies, so
  // the displayed total always matches the charged total.
  const taxCfg = quoteQuery.data?.tax ?? { rate: 0, mode: "exclusive" as const, label: "VAT" };
  const grossUp = (net: number) =>
    taxCfg.mode === "inclusive" ? net : Math.round(net * (1 + (taxCfg.rate || 0)) * 100) / 100;
  const seatFee = grossUp((childSeatFeePence / 100) * childSeatCount);
  const addonLines = catalogueExtras
    .filter((e) => (extraQty[e.key] ?? 0) > 0)
    .map((e) => {
      const n = Math.min(extraQty[e.key] ?? 0, e.max_quantity);
      const units = e.price_basis === "per_booking" ? 1 : n;
      return { key: e.key, name: e.name, quantity: n, amount: grossUp((e.price_pence / 100) * units) };
    });
  const addonsFee = Number(addonLines.reduce((t, l) => t + l.amount, 0).toFixed(2));
  const meetGreetFee = grossUp(meetGreet ? meetGreetFeePence / 100 : 0);
  const perVehiclePrice = chosen
    ? (mq?.vehicles.find((v) => v.vehicle_id === chosen.vehicleId)?.per_vehicle_total ?? chosen.finalPrice)
    : 0;
  const rideTotal = perVehiclePrice * qty;
  // A return journey is the same trip priced again — not a flat add-on fee.
  const returnFee = returnJourney ? rideTotal : 0;
  const extrasBase = rideTotal + seatFee + meetGreetFee + returnFee + addonsFee;

  const policyDelta =
    policy === "non_refundable"
      ? -Math.max(policyCfg.nonRefundableMinPence / 100, Math.round(extrasBase * (policyCfg.nonRefundablePercent / 100) * 100) / 100)
      : policy === "flexible"
      ? Math.max(policyCfg.flexibleMinPence / 100, Math.round(extrasBase * (policyCfg.flexiblePercent / 100) * 100) / 100)
      : 0;
  const grandTotal = Math.max(0, extrasBase + policyDelta);

  const bookFn = useServerFn(createBooking);
  const captcha = useCaptcha("booking");
  const offers = useMarketingOptIn("booking");
  const submitBooking = async () => {
    if (inflight.current || !chosen) return;
    if (scenicProblem) { toast.error(scenicProblem); setStep("details"); return; }
    if (!pre.pickup || !pre.dropoff) { toast.error("Journey is missing pickup or destination."); return; }
    const parsed = contactSchema.safeParse(contact);
    if (!parsed.success) { toast.error("Missing contact details."); setStep("details"); return; }
    if (!captcha.ready) { toast.error("Please complete the security check before submitting."); return; }
    inflight.current = true;
    setSubmitting(true);
    try {
      const mergedStops = orderedSelected.length > 0
        ? tripStops.map((s) => ({ placeId: s.place_id, label: s.label, minutes: s.minutes, category: s.category ?? null }))
        : pre.stops.map((s) => ({ placeId: s.placeId, label: s.label, minutes: 0 }));
      const effectivePayMethod = onlineCardPaymentsEnabled() ? payMethod : "other";
      const paymentLabel = effectivePayMethod === "other" ? OFFLINE_PAYMENT_LABEL : "Card payment (online)";

      const res = await bookFn({
        data: {
          idempotencyKey: idempotencyKey.current,
          vehicleId: chosen.vehicleId,
          vehicleCount: qty,
          pickupPlaceId: pre.pickup.placeId,
          pickupLabel: pre.pickup.label,
          destinationPlaceId: pre.dropoff.placeId,
          destinationLabel: pre.dropoff.label,
          stops: mergedStops,
          routeMode: orderedSelected.length > 0 ? routeMode : undefined,
          stopsFingerprint: mq?.stops_fingerprint ?? undefined,
          tourConversionAckAt: tourAckAt ?? undefined,
          pickupDate: pre.date,
          pickupTime: pre.time,
          passengers: pre.passengers,
          luggage: pre.luggage,
          handLuggage: pre.handLuggage,
          customer_name: parsed.data.customer_name,
          email: parsed.data.email,
          phone: parsed.data.phone,
          flight_number: parsed.data.flight_number || null,
          notes: (() => {
            const parts: string[] = [];
            parts.push(`Payment method: ${paymentLabel}`);
            if (parsed.data.whatsapp) parts.push(`WhatsApp: ${parsed.data.whatsapp}`);
            if (childSeatCount > 0) parts.push(`Child seats requested: ${childSeatCount}`);
            for (const l of addonLines) parts.push(`Extra: ${l.name} × ${l.quantity}`);
            if (parsed.data.notes) parts.push(parsed.data.notes);
            return parts.join("\n");
          })(),
          child_seat: childSeatCount > 0,
          child_seat_count: childSeatCount,
          meet_greet: meetGreet,
          return_journey: returnJourney,
          returnDate: returnJourney ? pre.rdate || null : null,
          returnTime: returnJourney ? pre.rtime || null : null,
          cancellation_policy: policy,
          extras: addonLines.map((l) => ({ key: l.key, quantity: l.quantity })),
          templateSlug: pre.templateSlug || null,
          captchaToken: captcha.token,
        },
      });
      offers.record({ email: parsed.data.email, name: parsed.data.customer_name, phone: parsed.data.phone });
      track("booking_submitted", {
        vehicle: chosen.vehicleId,
        vehicle_count: qty,
        value: grandTotal / 100,
        currency: "GBP",
        stops: mergedStops.length,
        payment_method: effectivePayMethod === "other" ? "offline" : "card",
        cancellation_policy: policy,
      });
      toast.success(effectivePayMethod === "other"
        ? "We've received your booking request — message us on WhatsApp to confirm it."
        : "Booking saved — complete your card payment to confirm.");
      idempotencyKey.current = crypto.randomUUID();
      captcha.reset();
      clearDraft();
      const token = (res as any)?.token ?? null;
      const ref = (res as any)?.ref ?? null;
      const serverPrice = Number((res as any)?.price);
      const amountPence = Math.round(
        (Number.isFinite(serverPrice) && serverPrice > 0 ? serverPrice : grandTotal) * 100,
      );
      if (effectivePayMethod === "other" && token) {
        navigate({ to: "/booking/$token", params: { token } });
      } else if (token && ref) {
        setPayFor({ ref, token, amountPence });
        setStep("pay");
      } else if (token) navigate({ to: "/booking/$token", params: { token } });
      else setStep("review");

    } catch (err) {
      captcha.reset();
      toast.error(err instanceof Error ? err.message : "Couldn't save booking. Try again or call us.");
    } finally {
      setSubmitting(false);
      inflight.current = false;
    }
  };

  const goToExtras = useCallback(() => {
    if (scenicProblem) { toast.error(scenicProblem); return; }
    const parsed = contactSchema.safeParse(contact);
    if (!parsed.success) {
      setContactAttempted(true);
      toast.error("Check the highlighted passenger details.");
      const focusInvalid = () => {
        const first = document.querySelector<HTMLElement>('[data-invalid="true"] input, [data-invalid="true"] textarea, [data-invalid="true"] select');
        if (first) {
          first.focus();
          first.scrollIntoView({ block: "center", behavior: "smooth" });
        } else {
          document.querySelector<HTMLElement>('[id="step-02"], [id="contact-section"]')?.scrollIntoView({ block: "start", behavior: "smooth" });
        }
      };
      requestAnimationFrame(() => setTimeout(focusInvalid, 0));
      return;
    }
    setContactAttempted(false);
    track("booking_step", { step: "payment" });
    setStep("payment");
  }, [contact, pre.pickup?.label, scenicProblem]);

  const mobileContinue = useCallback(() => {
    if (step === "details") goToExtras();
    else if (step === "payment") submitBooking();
  }, [step, goToExtras, submitBooking]);

  return (
    <SiteLayout hideCta>
      {/* overflow-clip, not overflow-hidden: an overflow:hidden ancestor turns this
          section into a scroll container and silently stops the left rail sticking. */}
      <section className="relative bg-[var(--surface)] py-10 md:py-14 min-h-[80vh] overflow-clip">

        <div className="container-x relative">
          {!hasValidRoute ? (
            <>
              {resumable && (
                <div className="max-w-2xl mx-auto mb-4 rounded-2xl border border-[var(--gold)]/40 bg-[var(--gold)]/10 p-4 flex flex-wrap items-center gap-3">
                  <p className="text-sm text-foreground basis-full sm:basis-auto flex-1 min-w-0 break-words">
                    Continue your saved trip — <span className="font-semibold">{resumable.pickup?.label}</span> to{" "}
                    <span className="font-semibold">{resumable.dropoff?.label}</span>?
                  </p>
                  <Button
                    type="button"
                    variant="gold"
                    size="sm"
                    onClick={() => { setResumable(null); navigate({ search: { q: encodePrefill(resumable) }, replace: true }); }}
                  >
                    Resume
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => { setResumable(null); clearDraft(); }}>
                    Start fresh
                  </Button>
                </div>
              )}
              <JourneyForm initial={pre} onSubmit={applyEdit} />
            </>


          ) : (
            <>
              {pre.templateSlug && (
                <TourBanner
                  slug={pre.templateSlug}
                  name={tourTemplate?.name ?? null}
                  loading={templateQuery.isLoading}
                  missing={templateMissing}
                  mismatch={templateMismatch}
                  onStartAgain={startAgain}
                />
              )}
              <Stepper
                step={step}
                onPrev={step === "details" ? () => setStep("vehicle") : step === "payment" ? () => setStep("details") : undefined}
                onNext={step === "vehicle" && chosen ? () => setStep("details") : step === "details" && chosen && !scenicProblem ? goToExtras : undefined}
              />
              <div className="mt-8 grid min-w-0 grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] gap-6 items-start pb-24 lg:pb-0">
                <Sidebar
                  pre={pre}
                  onEdit={() => setEditOpen(true)}
                  onStartAgain={startAgain}
                  extraStops={orderedSelected.map((s) => ({ label: s.label, minutes: s.minutes }))}
                  extraStopPlaceIds={orderedSelected.map((s) => s.place_id)}
                  returnEnabled={returnJourney}
                  route={quoteQuery.data ? { miles: quoteQuery.data.distanceMiles, minutes: quoteQuery.data.durationMinutes } : null}
                  price={chosen ? { vehicleName: chosen.name, perVehicle: perVehiclePrice, qty, rideTotal, seatFee, seatCount: childSeatCount, meetGreetFee, returnFee, addonsFee, addonLines, policy, policyDelta, grandTotal } : null}
                />

                <div className="min-w-0 space-y-6">
                  {step === "vehicle" && pre.passengers === 0 && (
                    <PassengerConfirmation onConfirm={(passengers) => applyEdit({ ...pre, passengers })} />
                  )}
                  {step === "vehicle" && pre.passengers > 0 && (
                    <VehicleStep
                      pre={pre}
                      data={quoteQuery.data}
                      isLoading={quoteQuery.isLoading}
                      error={quoteQuery.error as Error | null}
                      onRetry={() => quoteQuery.refetch()}
                      onSelect={(card, quantity) => { setChosen(card); setQty(quantity); track("booking_step", { step: "details", vehicle: card.vehicleId, vehicle_count: quantity }); rememberCheckout({ service_type: serviceType, vehicle_class: card.name }); trackEvent("begin_checkout", { service_type: serviceType, vehicle_class: card.name, value: card.finalPrice * quantity, currency: "GBP" }); setStep("details"); }}
                    />
                  )}

                  {step === "details" && chosen && (
                    <>
                      <ContactStep
                        contact={contact}
                        onChange={setContact}
                        attempted={contactAttempted}
                        pickupLabel={pre.pickup?.label}
                        onBack={() => setStep("vehicle")}
                      />
                      <ExtrasStep
                        pois={poisQuery.data?.pois ?? []}
                        template={poisQuery.data?.template ?? null}
                        poisLoading={poisQuery.isLoading}
                        selectedStops={selectedStops}
                        onToggleStop={toggleStop}
                        onStopMinutes={setStopMinutes}
                        routeMode={routeMode}
                        onRouteModeChange={changeRouteMode}
                        multiQuote={mq}
                        multiLoading={multiStopQuery.isFetching}
                        multiError={multiStopQuery.error as Error | null}
                        converted={isConverted}
                        needsAck={needsAck}
                        bookingProblem={scenicProblem}
                        onAck={() => setTourAckAt(new Date().toISOString())}
                        childSeatFeePence={childSeatFeePence}
                        childSeatCount={childSeatCount}
                        onChildSeatCount={setChildSeatCount}
                        passengers={pre.passengers}
                        meetGreet={meetGreet}
                        onMeetGreet={setMeetGreet}
                        returnJourney={returnJourney}
                        onReturnJourney={(enabled) => {
                          if (enabled) { setEditReturnIntent(true); setEditOpen(true); }
                          else applyEdit({ ...pre, ret: false, rdate: "", rtime: "" });
                        }}
                        policy={policy}
                        onPolicy={setPolicy}
                        baseRideTotal={rideTotal}
                        seatFee={seatFee}
                        meetGreetFee={meetGreetFee}
                        returnFee={returnFee}
                        meetGreetFeePence={meetGreetFeePence}
                        catalogueExtras={catalogueExtras}
                        extraQty={extraQty}
                        onExtraQty={(k, n) => setExtraQty((prev) => ({ ...prev, [k]: n }))}
                        addonsFee={addonsFee}
                        policyCfg={policyCfg}
                        onBack={() => setStep("vehicle")}
                        onNext={goToExtras}
                      />
                    </>
                  )}

                  {step === "payment" && chosen && (
                    <PaymentStep
                      grandTotal={grandTotal}
                      onBack={() => setStep("details")}
                      onSubmit={submitBooking}
                      submitting={submitting}
                      payMethod={payMethod}
                      onPayMethodChange={setPayMethod}
                      captchaWidget={<>{offers.element}{captcha.widget}</>}
                      captchaReady={captcha.ready}
                    />
                  )}

                  {step === "pay" && payFor && (
                    <PayNowStep
                      bookingRef={payFor.ref}
                      token={payFor.token}
                      amountPence={payFor.amountPence}
                      email={contact.email.trim() || undefined}
                    />
                  )}


                  {step === "review" && chosen && (
                    <AlreadySubmittedStep card={chosen} qty={qty} onBack={() => setStep("payment")} />
                  )}
                </div>
              </div>
              <BookingTrustBand />
            </>
          )}
        </div>
      </section>
      {chosen && (step === "details" || step === "payment") && (
        <MobilePriceBar onContinue={scenicProblem ? undefined : mobileContinue} price={{ vehicleName: chosen.name, perVehicle: perVehiclePrice, qty, rideTotal, seatFee, seatCount: childSeatCount, meetGreetFee, returnFee, addonsFee, addonLines, policy, policyDelta, grandTotal }} />
      )}
      <EditTripDialog open={editOpen} onOpenChange={(open) => { setEditOpen(open); if (!open) setEditReturnIntent(false); }} initial={{ ...pre, ret: editReturnIntent || returnJourney }} onSave={applyEdit} />
    </SiteLayout>
  );
}


function JourneyForm({ initial, onSubmit }: { initial: Prefill; onSubmit: (next: Prefill) => void }) {
  const [form, setForm] = useState<Prefill>(initial);
  const [touched, setTouched] = useState(false);
  const set = <K extends keyof Prefill>(k: K, v: Prefill[K]) => setForm((f) => ({ ...f, [k]: v }));
  const today = ukDate();

  const sameSpot = !!form.pickup?.placeId && form.pickup.placeId === form.dropoff?.placeId;
  const emptyStop = form.stops.some((s) => !s?.placeId);
  const returnIncomplete = returnScheduleProblem({ return_journey: form.ret, pickupDate: form.date, pickupTime: form.time, returnDate: form.rdate, returnTime: form.rtime });
  const canSubmit =
    !!form.pickup?.placeId && !!form.dropoff?.placeId && !sameSpot && !!form.date && !!form.time
    && !emptyStop && !returnIncomplete;

  const setStops = (next: PrefillStop[]) => set("stops", next);

  const errors = {
    pickup: !form.pickup?.placeId ? "Select a pickup address from the list, or use the address you typed." : "",
    dropoff: !form.dropoff?.placeId
      ? "Select a drop-off address from the list, or use the address you typed."
      : sameSpot
        ? "Pickup and destination cannot be the same location."
        : "",
    date: !form.date ? "Pick a date." : "",
    time: !form.time ? "Pick a time." : "",
    rdate: form.ret && !form.rdate ? "Pick a return date." : "",
    rtime: returnIncomplete ?? "",
    stops: emptyStop ? "Complete or remove empty stops." : "",
  };
  const show = (k: keyof typeof errors) => (touched ? errors[k] : "");
  const requiredRemaining = Object.values(errors).filter(Boolean).length;

  return (
    <form
      data-testid="book-journey-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (canSubmit) onSubmit(form);
      }}
      className="max-w-2xl mx-auto mt-6 md:mt-10 rounded-3xl border border-border bg-card p-6 md:p-8 shadow-raised space-y-6"
    >
      <div className="flex items-center gap-3">
        <span className="grid place-items-center size-10 rounded-full bg-[var(--gold)]/15 text-[var(--gold-ink)]">
          <MapPin className="size-5" />
        </span>
        <div>
          <h1 className="font-display text-xl md:text-2xl font-bold leading-tight">Your journey details</h1>
          <p className="text-sm text-muted-foreground">Fill this in and we'll show your instant quote.</p>
        </div>
      </div>

      {touched && requiredRemaining > 0 && (
        <div className="flex items-center gap-2 rounded-lg bg-destructive px-3 py-2.5 text-xs font-bold text-navy-foreground" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Please fill the required data to continue ({requiredRemaining} remaining)</span>
        </div>
      )}

      <div className="grid gap-4">
        <Field label="Pickup" icon={<MapPin className="size-4" />} error={show("pickup")}>
          <PlaceAutocomplete value={form.pickup} onChange={(v) => set("pickup", v)}
            initialText={initial.pickupText} placeholder="Enter UK airport, postcode or address" iconClassName="left-3" inputClassName="pl-9" required />
        </Field>

        {/* Extra stops along the way */}
        {form.stops.length > 0 && (
          <div className="grid gap-3 rounded-2xl border border-[var(--gold)]/30 bg-[var(--gold)]/5 p-3">
            {form.stops.map((s, i) => (
              <Field key={i} label={`Stop ${i + 1}`} icon={<MapPin className="size-4" />} error={show("stops")}>
                <div className="flex items-center gap-2">
                  <PlaceAutocomplete
                    value={s.placeId ? { placeId: s.placeId, label: s.label } : null}
                    onChange={(v) => {
                      const next = [...form.stops];
                      next[i] = v ? { placeId: v.placeId, label: v.label } : { placeId: "", label: "" };
                      setStops(next);
                    }}
                    placeholder="Add a stop along the way"
                    iconClassName="left-3"
                    inputClassName="pl-9"
                  />
                  <button
                    type="button"
                    onClick={() => setStops(form.stops.filter((_, idx) => idx !== i))}
                    aria-label={`Remove stop ${i + 1}`}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground shrink-0"
                  >
                    <X className="size-3.5" /> Remove
                  </button>
                </div>
              </Field>
            ))}
          </div>
        )}

        <Field label="Destination" icon={<MapPin className="size-4" />} error={show("dropoff")}>
          <PlaceAutocomplete value={form.dropoff} onChange={(v) => set("dropoff", v)}
            initialText={initial.dropoffText} placeholder="Enter UK destination" iconClassName="left-3" inputClassName="pl-9" required />
        </Field>

        {/* Add stop / add return pills */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStops([...form.stops, { placeId: "", label: "" }])}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3.5 py-2 text-xs font-semibold hover:border-[var(--gold)]/60"
          >
            <Plus className="size-3.5" strokeWidth={3} /> Add stop
          </button>
          {!form.ret && (
            <button
              type="button"
              onClick={() => setForm((f) => ({ ...f, ret: true, rdate: f.rdate || f.date, rtime: f.rtime || f.time }))}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3.5 py-2 text-xs font-semibold hover:border-[var(--gold)]/60"
            >
              <Repeat className="size-3.5" strokeWidth={3} /> Add return
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Date" icon={<CalendarDays className="size-4" />} error={show("date")}>
            <Input type="date" min={today} value={form.date} onChange={(e) => set("date", e.target.value)} />
          </Field>
          <Field label="Time" icon={<Clock className="size-4" />} error={show("time")}>
            <Input type="time" value={form.time} onChange={(e) => set("time", e.target.value)} />
          </Field>
        </div>

        {/* Return journey */}
        {form.ret && (
          <div className="rounded-2xl border border-[var(--gold)]/40 bg-[var(--gold)]/5 p-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--gold-ink)]">Return journey</p>
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, ret: false, rdate: "", rtime: "" }))}
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" /> Remove
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-4">
              <Field label="Return date" icon={<CalendarDays className="size-4" />} error={show("rdate")}>
                <Input type="date" min={form.date || today} value={form.rdate} onChange={(e) => set("rdate", e.target.value)} />
              </Field>
              <Field label="Return time" icon={<Clock className="size-4" />} error={show("rtime")}>
                <Input type="time" value={form.rtime} onChange={(e) => set("rtime", e.target.value)} />
              </Field>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              The return leg is priced as a second journey and added to your total.
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="jf-pax">Passengers</Label>
            <Input id="jf-pax" type="number" min={1} max={60} placeholder="Confirm later" value={form.passengers || ""}
              onChange={(e) => set("passengers", e.target.value === "" ? 0 : Math.max(1, Math.min(60, Number(e.target.value) || 1)))} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="jf-lug">Luggage</Label>
            <Input id="jf-lug" type="number" min={0} max={60} value={form.luggage}
              onChange={(e) => set("luggage", Math.max(0, Number(e.target.value) || 0))} />
            <p className="text-[11px] text-muted-foreground">Large cases — 0 is fine</p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="jf-hand">Hand luggage</Label>
            <Input id="jf-hand" type="number" min={0} max={60} value={form.handLuggage}
              onChange={(e) => set("handLuggage", Math.max(0, Number(e.target.value) || 0))} />
            <p className="text-[11px] text-muted-foreground">Cabin / small bags — 0 is fine</p>
          </div>
        </div>
      </div>

      <Button type="submit" variant="gold" className="w-full rounded-full h-12 text-base">
        Continue to vehicles
      </Button>
    </form>
  );
}



function EditTripDialog({
  open, onOpenChange, initial, onSave,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initial: Prefill;
  onSave: (next: Prefill) => void;
}) {
  const [form, setForm] = useState<Prefill>(initial);
  // `initial` is rebuilt on every parent render, so keying this on the object
  // identity used to schedule a render-phase setState on every render — an
  // infinite loop that tore the dialog down as soon as it opened. Re-seed the
  // form only on the open transition.
  const initialRef = useRef(initial);
  initialRef.current = initial;
  useEffect(() => {
    if (open) setForm(initialRef.current);
  }, [open]);
  const set = <K extends keyof Prefill>(k: K, v: Prefill[K]) => setForm((f) => ({ ...f, [k]: v }));

  const returnProblem = returnScheduleProblem({ return_journey: form.ret, pickupDate: form.date, pickupTime: form.time, returnDate: form.rdate, returnTime: form.rtime });
  const canSave =
    !!form.pickup?.placeId && !!form.dropoff?.placeId
    && form.pickup.placeId !== form.dropoff.placeId
    && !!form.date && !!form.time
    && form.stops.every((s) => !!s.placeId)
    && !returnProblem;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit your trip</DialogTitle>
          <DialogDescription>Update pickup, dropoff, date, time or passengers and we'll refresh your quote.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-1.5">
            <Label htmlFor="edit-pickup">Pickup</Label>
            <PlaceAutocomplete id="edit-pickup" value={form.pickup} onChange={(v) => set("pickup", v)}
              placeholder="Enter UK airport, postcode or address" iconClassName="left-3" inputClassName="pl-9" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="edit-dropoff">Dropoff</Label>
            <PlaceAutocomplete id="edit-dropoff" value={form.dropoff} onChange={(v) => set("dropoff", v)}
              placeholder="Enter UK destination" iconClassName="left-3" inputClassName="pl-9" />
          </div>

          {/* Stops along the way */}
          {form.stops.map((s, i) => (
            <div key={i} className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor={`edit-stop-${i}`}>Stop {i + 1}</Label>
                <button type="button" className="text-xs text-muted-foreground hover:text-destructive"
                  onClick={() => set("stops", form.stops.filter((_, idx) => idx !== i))}>
                  Remove
                </button>
              </div>
              <PlaceAutocomplete id={`edit-stop-${i}`} value={s.placeId ? { placeId: s.placeId, label: s.label } : null}
                onChange={(v) => {
                  const next = [...form.stops];
                  next[i] = v ? { ...next[i], placeId: v.placeId, label: v.label } : { placeId: "", label: "" };
                  set("stops", next);
                }}
                placeholder="Add a stop on the way" iconClassName="left-3" inputClassName="pl-9" />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button"
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gold)]/40 px-3 py-1.5 text-xs font-semibold text-[var(--gold-ink)] hover:bg-[var(--gold)]/10 transition"
              onClick={() => set("stops", [...form.stops, { placeId: "", label: "" }])}>
              <Plus className="size-3.5" /> Add stop
            </button>
            {!form.ret ? (
              <button type="button"
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gold)]/40 px-3 py-1.5 text-xs font-semibold text-[var(--gold-ink)] hover:bg-[var(--gold)]/10 transition"
                onClick={() => setForm((f) => ({ ...f, ret: true, rdate: f.rdate || f.date, rtime: f.rtime || f.time }))}>
                <Repeat className="size-3.5" /> Add return
              </button>
            ) : (
              <button type="button"
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-destructive transition"
                onClick={() => setForm((f) => ({ ...f, ret: false, rdate: "", rtime: "" }))}>
                <X className="size-3.5" /> Remove return
              </button>
            )}
          </div>
          {form.ret && (
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--gold)]/30 bg-[var(--gold)]/5 p-3">
              <div className="grid gap-1.5">
                <Label htmlFor="edit-rdate">Return date</Label>
                <Input id="edit-rdate" type="date" min={form.date} value={form.rdate} onChange={(e) => set("rdate", e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="edit-rtime">Return time</Label>
                <Input id="edit-rtime" type="time" value={form.rtime} onChange={(e) => set("rtime", e.target.value)} />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="edit-date">Date</Label>
              <Input id="edit-date" type="date" value={form.date} onChange={(e) => set("date", e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="edit-time">Time</Label>
              <Input id="edit-time" type="time" value={form.time} onChange={(e) => set("time", e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="edit-pax">Passengers</Label>
              <Input id="edit-pax" type="number" min={1} max={60} placeholder="Confirm later" value={form.passengers || ""}
                onChange={(e) => set("passengers", e.target.value === "" ? 0 : Math.max(1, Math.min(60, Number(e.target.value) || 1)))} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="edit-lug">Luggage</Label>
              <Input id="edit-lug" type="number" min={0} max={60} value={form.luggage}
                onChange={(e) => set("luggage", Math.max(0, Number(e.target.value) || 0))} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="edit-hand">Hand luggage</Label>
              <Input id="edit-hand" type="number" min={0} max={60} value={form.handLuggage}
                onChange={(e) => set("handLuggage", Math.max(0, Number(e.target.value) || 0))} />
            </div>
          </div>
          {returnProblem && <p role="alert" className="text-xs text-destructive">{returnProblem}</p>}
          {form.pickup && form.dropoff && form.pickup.placeId === form.dropoff.placeId && (
            <p className="text-xs text-destructive">Pickup and destination cannot be the same location.</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => onSave(form)} disabled={!canSave}>Update quote</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Stepper({ step, onPrev, onNext }: { step: Step; onPrev?: () => void; onNext?: () => void }) {
  const items: { id: Step; label: string }[] = [
    { id: "vehicle", label: "Vehicle" },
    { id: "details", label: "Trip details" },
    { id: "payment", label: "Payment" },
  ];

  const normalised: Step = step === "pay" || step === "review" ? "payment" : step;
  const idx = items.findIndex((x) => x.id === normalised);
  const current = items[Math.max(0, idx)];
  return (
    <>
      {/* Mobile: compact current-step + dots */}
      <div className="md:hidden flex items-center justify-between gap-2 rounded-full bg-card border border-border px-2 py-1.5 shadow-sm">
        <button
          type="button"
          onClick={onPrev}
          disabled={!onPrev}
          aria-label="Previous step"
          className="grid size-8 shrink-0 place-items-center rounded-full text-foreground disabled:opacity-30 enabled:hover:bg-muted"
        >
          <ArrowLeft className="size-4" />
        </button>
        <div className="min-w-0 flex flex-1 items-baseline gap-2">
          <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-[var(--gold-ink)]">
            Step 0{Math.max(1, idx + 1)}/3
          </span>
          <span className="text-sm font-bold text-foreground truncate">{current?.label}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0" aria-hidden>
          {items.map((it, i) => (
            <span
              key={it.id}
              className={`h-1.5 rounded-full transition-all ${
                i === idx ? "w-5 bg-[var(--gold)]" : i < idx ? "w-1.5 bg-[var(--navy)]" : "w-1.5 bg-border"
              }`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={onNext}
          disabled={!onNext}
          aria-label="Next step"
          className="grid size-8 shrink-0 place-items-center rounded-full text-foreground disabled:opacity-30 enabled:hover:bg-muted"
        >
          <ArrowRight className="size-4" />
        </button>
      </div>
      {/* md+: full pill stepper */}
      <div className="hidden md:flex items-center justify-center gap-3 md:gap-4 flex-wrap">
        {items.map((it, i) => {
          const active = i === idx;
          const done = i < idx;
          return (
            <div key={it.id} className="flex items-center gap-3">
              <div className={`px-5 py-2.5 rounded-lg text-sm font-bold uppercase tracking-wider transition ${
                active ? "bg-[var(--gold)] text-[var(--gold-foreground)] shadow-[var(--shadow-glow)]"
                : done ? "bg-[var(--navy)] text-[var(--gold)]"
                : "bg-card text-foreground/70 border border-border"
              }`}>{`0${i + 1}`} · {it.label}</div>
              {i < items.length - 1 && <div className="w-6 h-px bg-border" />}
            </div>
          );
        })}
      </div>
    </>
  );
}

type PriceSummary = {
  vehicleName: string;
  perVehicle: number;
  qty: number;
  rideTotal: number;
  seatFee: number;
  seatCount: number;
  meetGreetFee: number;
  returnFee: number;
  addonsFee: number;
  addonLines: { key: string; name: string; quantity: number; amount: number }[];
  policy: Policy;
  policyDelta: number;
  grandTotal: number;
};

function fmtGBP(n: number) {
  return `£${n.toFixed(2)}`;
}

function PriceBreakdown({ price }: { price: PriceSummary }) {
  const policyLabel = price.policy === "non_refundable" ? "Non-refundable" : price.policy === "flexible" ? "Flexible" : "Standard";
  const parts = [
    `Ride ${fmtGBP(price.rideTotal)}`,
    ...(price.seatCount > 0 ? [`Child seats ${fmtGBP(price.seatFee)}`] : []),
    ...(price.meetGreetFee > 0 ? [`Meet & greet ${fmtGBP(price.meetGreetFee)}`] : []),
    ...(price.returnFee > 0 ? [`Return ${fmtGBP(price.returnFee)}`] : []),
    ...price.addonLines.map((l) => `${l.name}${l.quantity > 1 ? ` ×${l.quantity}` : ""} ${fmtGBP(l.amount)}`),
    `Cancellation cover: ${policyLabel}`,
  ];
  return (
    <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
      <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[var(--gold-ink)] mb-3">Running Total</p>
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground leading-snug">
          {parts.map((part, i) => (
            <span key={i}>
              {part}
              {i < parts.length - 1 && <span className="mx-1.5 text-border">·</span>}
            </span>
          ))}
        </p>
        <span className="shrink-0 font-display text-3xl font-bold text-[var(--gold-ink)] tabular-nums leading-none">
          {fmtGBP(price.grandTotal)}
        </span>
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-foreground">
        <BadgeCheck className="size-4 shrink-0 text-[var(--gold-ink)]" aria-hidden />
        {FACT_TEXT.feesIncludedShort} · fare incl. VAT
      </p>
    </div>
  );
}

function MobilePriceBar({ price, onContinue }: { price: PriceSummary; onContinue?: () => void }) {
  return (
    <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border bg-card/95 backdrop-blur px-4 py-3 shadow-[0_-8px_24px_-12px_rgba(14,24,44,0.25)]">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Total incl. VAT, tolls &amp; airport fees</p>
          <p className="font-display text-xl font-bold text-foreground tabular-nums leading-tight">{fmtGBP(price.grandTotal)}</p>
        </div>
        <button
          type="button"
          onClick={onContinue}
          disabled={!onContinue}
          className="inline-flex items-center gap-2 rounded-full bg-[var(--gold)] text-[var(--gold-foreground)] px-5 py-2.5 text-sm font-bold shadow-[var(--shadow-glow)] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Continue <ArrowRight className="size-4" />
        </button>
      </div>
    </div>
  );
}

function TourBanner({ slug, name, loading, missing, mismatch, onStartAgain }: {
  slug: string;
  name: string | null;
  loading: boolean;
  missing: boolean;
  mismatch: boolean;
  onStartAgain: () => void;
}) {
  const tone = missing || mismatch
    ? "border-warning/60 bg-warning/12 text-warning"
    : "border-[var(--gold)]/40 bg-[var(--gold)]/8 text-foreground";
  return (
    <div className={`rounded-2xl border ${tone} px-4 py-3 flex items-start gap-3`}>
      <Sparkles className="size-4 mt-0.5 text-[var(--gold-ink)] shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 text-sm">
        {loading ? (
          <p className="text-muted-foreground">Loading tour details…</p>
        ) : missing ? (
          <p><strong>This tour is no longer available.</strong> Start again to pick another tour or book a direct transfer.</p>
        ) : mismatch ? (
          <p><strong>Pickup or drop-off no longer matches the "{name}" tour.</strong> Return to the tour page to keep tour pricing.</p>
        ) : (
          <p>
            You're customising the <strong>{name ?? "selected"}</strong> tour.{" "}
            <Link to="/tours/$slug" params={{ slug }} className="underline underline-offset-2 hover:text-[var(--gold-ink)]">View tour details</Link>.
          </p>
        )}
      </div>
      {(missing || mismatch) && (
        <button onClick={onStartAgain} className="text-xs font-semibold px-3 py-1.5 rounded-full border border-current hover:bg-navy-foreground/40 transition shrink-0">
          Start again
        </button>
      )}
    </div>
  );
}


function Sidebar({ pre, onEdit, onStartAgain, route, price, extraStops = [], extraStopPlaceIds = [], returnEnabled }: {
  pre: Prefill; onEdit: () => void; onStartAgain?: () => void;
  route: { miles: number; minutes: number } | null;
  price: PriceSummary | null;
  extraStops?: { label: string; minutes?: number }[];
  extraStopPlaceIds?: string[];
  returnEnabled?: boolean;
}) {
  const isReturn = returnEnabled ?? pre.ret;
  const allStops = [
    ...pre.stops.map((s) => ({ label: s.label, minutes: s.minutes })),
    ...extraStops,
  ].filter((s) => !!s.label);
  return (
    <aside className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:self-start">
      <BookingSummaryDisclosure onEdit={onEdit}>
        <div className="p-5 pt-0 lg:pt-5">
          <div className="absolute -top-16 -right-16 size-40 rounded-full bg-[var(--gold)]/10 blur-2xl pointer-events-none" aria-hidden />
          <div className="relative hidden lg:flex items-center justify-between mb-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[var(--gold-ink)]">Your Journey</p>
              <h3 className="font-display font-bold text-lg text-foreground mt-0.5">Trip Summary</h3>
            </div>
            <div className="flex items-center gap-2">
              {onStartAgain && (
                <button onClick={onStartAgain} className="text-[11px] px-2.5 py-1 rounded-full border border-border text-muted-foreground hover:text-[var(--gold-ink)] hover:border-[var(--gold)]/40 transition" title="Clear saved draft and start over">
                  Start again
                </button>
              )}
              <Button type="button" variant="outline" size="icon" onClick={onEdit} className="size-8 rounded-full" aria-label="Edit trip" title="Edit trip">
                <Edit3 className="size-3.5" />
              </Button>
            </div>
          </div>

          <div className="relative pl-6">
            <div className="absolute left-[9px] top-3 bottom-3 border-l-2 border-dashed border-[var(--gold)]/40" />
            <div className="relative">
              <div className="absolute -left-6 top-1.5 size-4 rounded-full bg-[var(--gold)] ring-4 ring-[var(--gold)]/20" />
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Pickup</p>
              <p className="text-sm font-semibold text-foreground leading-snug mt-0.5">{pre.pickup?.label || "—"}</p>
            </div>
            {allStops.map((s, i) => (
              <div key={`${s.label}-${i}`} className="relative mt-4">
                <div className="absolute -left-6 top-1.5 size-4 rounded-full border-2 border-[var(--gold)]/60 bg-[var(--gold)]/20 flex items-center justify-center">
                  <span className="text-[8px] font-bold text-[var(--gold-ink)] leading-none">{i + 1}</span>
                </div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
                  Stop {i + 1}{s.minutes ? ` · ${s.minutes} min` : ""}
                </p>
                <p className="text-sm font-semibold text-foreground leading-snug mt-0.5">{s.label}</p>
              </div>
            ))}
            <div className="relative mt-4">
              <div className="absolute -left-6 top-1.5 size-4 rounded-full border-2 border-[var(--gold)] bg-card" />
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Dropoff</p>
              <p className="text-sm font-semibold text-foreground leading-snug mt-0.5">{pre.dropoff?.label || "—"}</p>
            </div>
            {isReturn && (
              <div className="relative mt-4">
                <div className="absolute -left-6 top-1.5 size-4 rounded-full bg-[var(--gold)]/70 ring-4 ring-[var(--gold)]/15" />
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Return</p>
                <p className="text-sm font-semibold text-foreground leading-snug mt-0.5">
                  {pre.dropoff?.label || "—"} → {pre.pickup?.label || "—"}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {pre.rdate || pre.rtime
                    ? `${formatTripDate(pre.rdate || pre.date)} · ${formatTripTime(pre.rtime || pre.time)}`
                    : "Return time to confirm"}
                </p>
              </div>
            )}
          </div>


          <JourneyMap
            compact
            className="relative mt-4"
            pickupPlaceId={pre.pickup?.placeId}
            dropoffPlaceId={pre.dropoff?.placeId}
            stopPlaceIds={[
              ...pre.stops.map((s) => s.placeId),
              ...extraStopPlaceIds,
            ].filter(Boolean)}
          />

          <div className="relative mt-4 grid grid-cols-2 gap-x-3 gap-y-3 border-t border-border pt-4">
            {[
              ...(route ? [
                { icon: MapPin, label: "Distance", value: `${route.miles.toFixed(1)} mi` },
                { icon: Clock, label: "Duration", value: `${route.minutes} min` },
              ] : []),
              { icon: CalendarDays, label: "Date", value: formatTripDate(pre.date) },
              { icon: Clock, label: "Time", value: formatTripTime(pre.time) },
            ].map(({ icon: Icon, label, value }) => (
              <div key={label} className="min-w-0">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
                  <Icon className="size-3 shrink-0 text-[var(--gold-ink)]" /> {label}
                </p>
                <p className="mt-0.5 truncate text-sm font-semibold tabular-nums text-foreground">{value}</p>
              </div>
            ))}
          </div>
        </div>
      </BookingSummaryDisclosure>


      {price && <div className="hidden lg:block"><PriceBreakdown price={price} /></div>}
    </aside>
  );
}

/** Reassurance kept out of the sticky rail so the rail holds only trip data. */
function BookingTrustBand() {
  const { data } = useQuery(googleReviewsQuery);
  const hasRating = !!data && data.reviewCount > 0;
  return (
    <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="h-full rounded-2xl border border-border bg-card p-6 shadow-sm">
        <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.3em] text-[var(--gold-ink)]">Why Cabslink</p>
        <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {[
            // No passenger-volume claim here — we have no verified figure to cite.
            "Licensed and insured UK operator",
            "Team confirms availability quickly",
            "All-inclusive fixed pricing",
            onlineCardPaymentsEnabled()
              ? "Pay by card, or arrange cash or bank transfer with our team"
              : "Pay by cash, bank transfer or another method agreed with our team",
          ].map((t) => (
            <li key={t} className="flex items-start gap-2.5 text-sm leading-snug">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--gold-ink)]" />
              <span className="text-foreground/80">{t}</span>
            </li>
          ))}
        </ul>
      </div>
      <aside aria-label="Cabslink reviews on Google" className="flex h-full flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-6 shadow-sm">
        <div>
          <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.3em] text-[var(--gold-ink)]">Google reviews</p>
          {hasRating ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-display text-3xl font-bold text-foreground">{data.rating.toFixed(1)}</span>
              <div>
                <GoogleReviewStars rating={data.rating} />
                <p className="mt-1 text-xs text-muted-foreground">Based on {data.reviewCount} Google reviews</p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-foreground/80">See what customers say about us on Google.</p>
          )}
        </div>
        <a href={data?.profileUrl ?? GOOGLE_PROFILE_URL} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-6 items-center gap-1 self-start text-sm font-semibold text-foreground underline decoration-primary underline-offset-4">
          Read reviews <ArrowUpRight className="size-3.5" />
        </a>
      </aside>
    </div>
  );
}


function formatTripDate(iso?: string) {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function formatTripTime(hhmm?: string) {
  if (!hhmm) return "—";
  const [h, m] = hhmm.split(":");
  const hour = Number(h);
  if (!Number.isFinite(hour)) return hhmm;
  const suffix = hour < 12 ? "am" : "pm";
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display}:${(m ?? "00").padStart(2, "0")} ${suffix}`;
}

function TourConversionBanner({ from, to, reason, acked, onAck }: {
  from: string; to: string; reason: string; acked: boolean; onAck: () => void;
}) {
  const pretty = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return (
    <div className={`rounded-2xl border p-5 md:p-6 ${acked ? "border-success/40 bg-success/5" : "border-[var(--gold)]/60 bg-[var(--gold)]/10"}`}>
      <div className="flex items-start gap-3">
        <BadgeCheck className={`size-5 shrink-0 mt-0.5 ${acked ? "text-success" : "text-[var(--gold-ink)]"}`} />
        <div className="flex-1 min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-[var(--gold-ink)]">Service change</p>
          <h4 className="font-display font-bold text-base md:text-lg mt-1">
            Your journey now qualifies as a <span className="underline decoration-[var(--gold)]">{pretty(to)}</span>
          </h4>
          <p className="text-sm text-muted-foreground mt-1">
            Originally quoted as {pretty(from)}. {reason}
          </p>
          <div className="mt-4">
            {acked ? (
              <p className="text-xs text-success font-semibold">✓ Change acknowledged — you can now continue.</p>
            ) : (
              <Button size="sm" variant="gold" className="rounded-full" onClick={onAck}>
                I understand — continue
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function VehicleStep({ pre, data, isLoading, error, onRetry, onSelect }: {
  pre: Prefill;
  data: Awaited<ReturnType<typeof calculateQuotes>> | undefined;
  isLoading: boolean;
  error: Error | null;
  onRetry: () => void;
  onSelect: (card: QuoteCard, qty: number) => void;
}) {
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});

  const minQtyFor = (v: { passengers: number; luggage: number; handLuggage?: number }) => {
    const paxNeed = Math.max(1, pre.passengers);
    const lugNeed = Math.max(0, pre.luggage);
    const handNeed = Math.max(0, pre.handLuggage);
    const paxQty = v.passengers > 0 ? Math.ceil(paxNeed / v.passengers) : 1;
    const lugQty = v.luggage > 0 ? Math.ceil(lugNeed / v.luggage) : (lugNeed > 0 ? 99 : 1);
    const handCap = v.handLuggage ?? 0;
    const handQty = handCap > 0 ? Math.ceil(handNeed / handCap) : (handNeed > 0 ? 1 : 1);
    return Math.max(1, paxQty, lugQty, handQty);
  };

  const { data: vehicleClasses = [], isLoading: vehicleClassesLoading } = useQuery({
    queryKey: ["public-vehicle-classes"],
    queryFn: () => listPublicVehicleClasses(),
    staleTime: 60_000,
  });
  const classByVehicleId = useMemo(() => {
    const m = new Map<string, PublicVehicleClass>();
    for (const c of vehicleClasses) if (c.pricing_vehicle_id) m.set(c.pricing_vehicle_id, c);
    return m;
  }, [vehicleClasses]);

  // Classes priced only on request never lead the list: they sit after every
  // priced class, whatever their display order or placeholder price.
  const isQuoteOnly = (q: QuoteCard) => {
    const klass = q.classId
      ? vehicleClasses.find((c) => c.id === q.classId)
      : classByVehicleId.get(q.vehicleId);
    return klass?.quote_on_request ?? q.quoteOnRequest ?? isQuoteOnRequest(q.name);
  };

  const orderedQuotes = useMemo(() => {
    if (!data?.quotes) return [];
    return [...data.quotes].sort((a, b) => {
      const aReq = isQuoteOnly(a) ? 1 : 0;
      const bReq = isQuoteOnly(b) ? 1 : 0;
      if (aReq !== bReq) return aReq - bReq;
      const aFits = minQtyFor(a) <= 1 ? 0 : 1;
      const bFits = minQtyFor(b) <= 1 ? 0 : 1;
      if (aFits !== bFits) return aFits - bFits;
      return a.finalPrice - b.finalPrice;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.quotes, pre.passengers, pre.luggage, vehicleClasses]);

  const visibleQuotes = vehicleClassesLoading
    ? []
    : orderedQuotes.filter((q) => q.classId ? vehicleClasses.some((c) => c.id === q.classId) : classByVehicleId.has(q.vehicleId));


  return (
    <div>
      <div className="mb-6 flex items-end justify-between flex-wrap gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[var(--gold-ink)]">Step 01 — Choose Your Class</p>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-foreground mt-1">
            Select a vehicle class · {pre.ret ? "Return" : "One Way"}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Pick a class below — tap the info icon on any ticket for what&apos;s included.
          </p>
        </div>
        {data && (
          <div className="inline-flex items-center gap-2 bg-[var(--navy)] text-[var(--navy-foreground)] rounded-full px-4 py-2 text-xs font-bold uppercase tracking-widest">
            <BadgeCheck className="size-3.5 text-[var(--gold-ink)]" />
             {visibleQuotes.length} classes available
          </div>
        )}
      </div>

      <div className="space-y-6">
        {(isLoading || vehicleClassesLoading) && (
          <div className="bg-card rounded-2xl border border-border p-10 text-center text-muted-foreground text-sm">Calculating quotes…</div>
        )}
        {error && (
          <div className="bg-card rounded-2xl border border-border p-10 text-center text-sm space-y-3">
            <p className="text-destructive">{(error as Error).message}</p>
            <Button variant="outline" onClick={onRetry}>
              <RefreshCw className="size-4 mr-1.5" /> Retry
            </Button>
          </div>
        )}
        {data && !vehicleClassesLoading && visibleQuotes.length === 0 && (
          <div className="bg-card rounded-2xl border border-border p-10 text-center text-sm text-muted-foreground">
            No vehicle classes are currently available.
          </div>
        )}
        {visibleQuotes.map((q, i) => {
          const minQty = minQtyFor(q);
          const qty = qtyMap[q.vehicleId] ?? minQty;
          const capacityShort = qty < minQty;
          const reason = capacityShort
            ? `This class seats ${q.passengers} passengers and ${q.luggage} luggage. Select at least ${minQty} vehicles to fit ${pre.passengers} passenger${pre.passengers === 1 ? "" : "s"}${pre.luggage ? ` and ${pre.luggage} bag${pre.luggage === 1 ? "" : "s"}` : ""}.`
            : null;
          const klass = classByVehicleId.get(q.vehicleId);
          return (
            <div key={q.vehicleId}>
              <VehicleCard
                card={q} klass={klass} trip={pre} best={i === 0 && minQtyFor(q) <= 1} qty={qty}
                minQty={minQty}
                disabled={capacityShort}
                disabledReason={reason}
                onQtyChange={(n) => setQtyMap((m) => ({ ...m, [q.vehicleId]: n }))}
                onSelect={() => { if (!capacityShort) onSelect(klass ? { ...q, name: klass.name } : q, qty); }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}



function isQuoteOnRequest(name: string): boolean {
  return /coaster|coach\s*bus|24-?seater|55-?seater/i.test(name);
}

function VehicleCard({ card, klass, trip, best, qty, minQty, disabled, disabledReason, onQtyChange, onSelect }: {
  card: QuoteCard; klass?: PublicVehicleClass; trip: Prefill; best: boolean; qty: number; minQty: number;
  disabled?: boolean; disabledReason?: string | null;
  onQtyChange: (n: number) => void; onSelect: () => void;
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  const perVehicleFare = journeyFare(card.finalPrice, 1, trip.ret);
  const total = journeyFare(card.finalPrice, qty, trip.ret);
  const serial = card.vehicleId.slice(0, 8).toUpperCase();
  const quoteOnly = klass?.quote_on_request ?? card.quoteOnRequest ?? isQuoteOnRequest(card.name);
  const displayName = klass?.name ?? card.name;
  const displayImage = (klass ? fleetImageFor(klass.slug, klass.hero_image) : undefined) ?? card.imageUrl;
  const shortPlace = (label?: string) => (label ? label.split(",")[0]!.trim() : "—");
  const dateLabel = trip.date ? new Date(`${trip.date}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) : "—";

  return (
    <article
      className={`relative flex flex-col ticket-paper rounded-[14px] overflow-hidden shadow-[0_14px_40px_-24px_rgba(14,24,44,0.45)] border transition-all duration-300 hover:shadow-[0_22px_60px_-24px_rgba(223,175,38,0.35)] ${best ? "border-[var(--gold)]" : minQty > 1 ? "border-warning/60" : "border-[var(--navy)]/15"}`}
    >
      {/* ---- full-width printed header bar ---- */}
      <div className="relative flex items-center justify-between gap-3 bg-[var(--navy)] px-4 md:px-6 py-3">
        <div className="min-w-0 flex items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-[var(--gold)]">Cabslink</span>
          <span className="h-3 w-px bg-navy-foreground/20" />
          <span className="hidden sm:inline text-[9.5px] font-bold uppercase tracking-[0.32em] text-navy-foreground/60">
            Passenger ticket
          </span>
          <span className="hidden sm:inline h-3 w-px bg-navy-foreground/20" />
          <span className="truncate text-[10px] font-semibold uppercase tracking-[0.22em] text-navy-foreground/70">
            {trip.ret ? "Return journey" : "One way"} · {dateLabel} {trip.time || ""}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {best && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--gold)] px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.18em] text-[var(--gold-foreground)]">
              <Award className="size-3" /> Best value
            </span>
          )}
          {!best && minQty > 1 && (
            <span className="inline-flex items-center rounded-full bg-warning px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.18em] text-warning-foreground">
              Needs {minQty}
            </span>
          )}
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            aria-label={`What's included with ${displayName}`}
            className="grid size-7 place-items-center rounded-full border border-navy-foreground/25 text-navy-foreground/80 transition hover:border-[var(--gold)] hover:text-[var(--gold)]"
          >
            <Info className="size-3.5" />
          </button>
        </div>
        <span className="absolute inset-x-0 bottom-0 h-px bg-[var(--gold)]/50" aria-hidden />
      </div>

      <div className="flex flex-col md:flex-row bg-card/0">
      {/* ---- ticket body ---- */}
      <div className="flex-1 min-w-0">
        <div className="p-4 md:p-6 flex flex-col sm:flex-row gap-4 md:gap-6">
          <div className="w-full sm:w-40 lg:w-44 shrink-0 flex items-center justify-center rounded-md border border-dashed border-[var(--navy)]/15 bg-navy-foreground/70 p-3">
            <img src={displayImage} alt={displayName} className="w-full aspect-[3/2] object-contain" loading="lazy" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--gold-ink)]">
                <BadgeCheck className="size-3" /> Class
              </span>
              <span className="font-mono text-[9.5px] uppercase tracking-[0.28em] text-muted-foreground">
                Seat class {serial.slice(0, 4)}
              </span>
            </div>
            <h3 className="mt-1 font-display text-lg md:text-xl font-bold uppercase tracking-tight leading-tight break-words">
              {displayName}
            </h3>

            {/* route line — origin → destination, as printed on a ticket */}
            <div className="mt-3 border-y border-dashed border-[var(--navy)]/20 py-2.5">
              <div className="flex items-center gap-2 text-[12.5px] font-semibold text-foreground/85">
                <span className="truncate">{shortPlace(trip.pickup?.label)}</span>
                <span className="flex-1 border-t border-dotted border-[var(--navy)]/35 min-w-4" aria-hidden />
                <ArrowRight className="size-3.5 text-[var(--gold-ink)] shrink-0" aria-hidden />
                <span className="truncate text-right">{shortPlace(trip.dropoff?.label)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[9px] font-bold uppercase tracking-[0.28em] text-muted-foreground">
                <span>From</span>
                <span>To</span>
              </div>
            </div>

            {/* what the passenger actually booked, with the class allowance beside it */}
            <dl className="mt-3 grid grid-cols-3 divide-x divide-dashed divide-[var(--navy)]/15 rounded-md border border-dashed border-[var(--navy)]/15">
              {[
                { icon: <Users className="size-3.5" />, label: "Passengers", value: trip.passengers, cap: card.passengers * qty },
                { icon: <Briefcase className="size-3.5" />, label: "Suitcases", value: trip.luggage, cap: card.luggage * qty },
                { icon: <Luggage className="size-3.5" />, label: "Hand bags", value: trip.handLuggage, cap: card.handLuggage * qty },
              ].map((f) => (
                <div key={f.label} className="px-2 py-2 text-center">
                  <span className="inline-flex items-center gap-1 text-[var(--gold-ink)]">
                    {f.icon}
                    <span className="text-[14px] font-bold tabular-nums text-foreground">{f.value}</span>
                    <span className="text-[10px] font-semibold tabular-nums text-muted-foreground">/ {f.cap}</span>
                  </span>
                  <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-muted-foreground">{f.label}</p>
                </div>
              ))}
            </dl>
            <p className="mt-1 text-center text-[8.5px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
              Your booking / capacity of this class
            </p>


            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setInfoOpen(true)}
                className="inline-flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-[0.16em] text-[var(--gold-ink)] underline-offset-4 hover:underline"
              >
                <Info className="size-3.5" /> What&apos;s included
              </button>
              <p className="font-mono text-[9.5px] uppercase tracking-[0.3em] text-muted-foreground">
                No. {serial}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ---- perforation: punched tear line with cut-out notches ---- */}
      <div className="relative hidden md:flex w-6 shrink-0 items-stretch justify-center">
        <div className="absolute -top-3 left-1/2 -translate-x-1/2 size-5 rounded-full bg-[var(--surface)] border border-[var(--navy)]/15" />
        <div className="ticket-punch-y my-4 w-2" aria-hidden />
        <div className="absolute -bottom-3 left-1/2 -translate-x-1/2 size-5 rounded-full bg-[var(--surface)] border border-[var(--navy)]/15" />
      </div>
      <div className="relative md:hidden h-6 flex items-center justify-center">
        <div className="absolute -left-3 top-1/2 -translate-y-1/2 size-5 rounded-full bg-[var(--surface)] border border-[var(--navy)]/15" />
        <div className="ticket-punch-x mx-4 h-2 w-full" aria-hidden />
        <div className="absolute -right-3 top-1/2 -translate-y-1/2 size-5 rounded-full bg-[var(--surface)] border border-[var(--navy)]/15" />
      </div>

      {/* ---- price stub ---- */}
      <div className="w-full md:w-56 lg:w-60 shrink-0 bg-[color-mix(in_oklab,var(--gold)_10%,var(--card))] p-4 md:p-5 flex flex-col justify-between gap-4 text-center">
        {quoteOnly ? (
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-muted-foreground">Price on request</p>
            <p className="mt-2 font-display text-xl font-bold leading-tight text-[var(--gold-ink)]">Quote on request</p>
          </div>
        ) : (
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-muted-foreground">{trip.ret ? "Return fare incl. VAT" : "Fare incl. VAT"}</p>
            <div className="mt-1.5 flex items-baseline justify-center gap-0.5">
              <span className="font-display text-lg font-bold text-[var(--gold-ink)]">£</span>
              <span className="font-display text-3xl md:text-4xl font-bold tabular-nums tracking-tight">{total.toFixed(2)}</span>
            </div>
            {qty > 1 && <p className="mt-1 text-[11px] text-muted-foreground">{qty} × £{perVehicleFare.toFixed(2)}</p>}
            <div className="ticket-barcode mx-auto mt-3 h-8 w-32 text-[var(--navy)]/75" aria-hidden />
            <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.35em] text-muted-foreground">{serial}</p>
          </div>
        )}

        <div className="w-full space-y-2.5">
          {!quoteOnly && (
            <Select value={String(qty)} onValueChange={(v) => onQtyChange(Number(v))}>
              <SelectTrigger className={`h-10 bg-card rounded-sm ${qty < minQty ? "border-warning" : "border-[var(--navy)]/25"}`} aria-label="Number of vehicles">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n} × Vehicle{n < minQty ? " — not enough" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {quoteOnly ? (
            <Button asChild variant="navy" className="w-full h-12 rounded-sm uppercase tracking-[0.2em] text-[11px] shadow-md">
              <a href={`/contact?subject=${encodeURIComponent(`Group quote — ${displayName}`)}`}>
                Request quote <ArrowRight className="size-3.5 ml-1" />
              </a>
            </Button>
          ) : (
            <Button onClick={onSelect} disabled={!!disabled} variant="navy" className="w-full h-12 rounded-sm uppercase tracking-[0.2em] text-[11px] shadow-md disabled:opacity-50 disabled:cursor-not-allowed">
              Board this class <ArrowRight className="size-3.5 ml-1" />
            </Button>
          )}
          {!quoteOnly && disabled && disabledReason && (
            <p className="text-[11px] text-muted-foreground leading-snug">{disabledReason}</p>
          )}
        </div>
      </div>
      </div>




      {/* ---- everything else lives behind the info icon ---- */}
      <Dialog open={infoOpen} onOpenChange={setInfoOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display uppercase tracking-tight">{displayName}</DialogTitle>
            <DialogDescription>
              {klass?.short_description ?? "Everything included with this vehicle class."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 text-sm">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-[var(--gold-ink)]">Included as standard</p>
              <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
                <Feature icon={<BadgeCheck className="size-3.5" />}>Tolls &amp; airport fees</Feature>
                <Feature icon={<Clock className="size-3.5" />}>Free waiting time</Feature>
                <Feature icon={<DoorOpen className="size-3.5" />}>Door to door</Feature>
                <Feature icon={<UserCheck className="size-3.5" />}>Professional driver</Feature>
                <Feature icon={<ShieldCheck className="size-3.5" />}>No hidden cost</Feature>
                <Feature icon={<Star className="size-3.5" />}>5-star rated service</Feature>
              </ul>
            </div>

            {klass && klass.models.length > 0 && (
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-[var(--gold-ink)]">Typical models</p>
                <p className="mt-0.5 text-[11.5px] text-[var(--navy)]/70">{FACT_TEXT.modelsTypical}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {klass.models.map((m) => (
                    <span key={m.id} className="rounded-full bg-[var(--navy)]/5 px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--navy)]/80">
                      {m.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-[var(--gold-ink)]">Capacity per vehicle</p>
              <p className="mt-2 text-muted-foreground">
                {card.passengers} passenger{card.passengers === 1 ? "" : "s"} · {card.luggage} suitcase{card.luggage === 1 ? "" : "s"} · {card.handLuggage} hand bag{card.handLuggage === 1 ? "" : "s"}
              </p>
              {minQty > 1 && (
                <p className="mt-2 rounded-lg border border-warning/50 bg-warning/12 px-3 py-2 text-[12px] leading-snug text-warning">
                  Your party needs <span className="font-bold">{minQty} vehicles</span> of this class.
                </p>
              )}
            </div>

            <VehicleAllocationNotice compact />

            <p className="text-[10px] font-mono uppercase tracking-[0.3em] text-muted-foreground">Ticket no. {serial}</p>
          </div>
        </DialogContent>
      </Dialog>
    </article>
  );
}

function Feature({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2 text-foreground/75 text-[13px]">
      <span className="text-[var(--gold-ink)] shrink-0">{icon}</span>
      <span className="truncate">{children}</span>
    </li>
  );
}

// ---------------------------------------------------------------
// Step 02 — Passenger contact details (no extras, no submit)
// ---------------------------------------------------------------
function ContactStep({ contact, onChange, onBack, attempted, pickupLabel }: {
  contact: Contact; onChange: (c: Contact) => void;
  onBack: () => void; attempted: boolean; pickupLabel?: string | null;
}) {
  const set = <K extends keyof Contact>(k: K, v: Contact[K]) => onChange({ ...contact, [k]: v });
  const errors = contactErrors(contact, pickupLabel);
  const airportPickup = isAirportPickup(pickupLabel);
  const show = (k: keyof Contact) => (attempted ? errors[k] ?? "" : "");
  const requiredRemaining = Object.values(errors).filter(Boolean).length;
  return (
    <div className="bg-card rounded-2xl border border-border shadow-sm p-6 md:p-8 space-y-6">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[var(--gold-ink)]">Step 02 — Trip details</p>
        <h2 className="mt-1 font-display text-2xl md:text-3xl font-bold">Who is travelling?</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          We'll use these details to confirm your booking and keep you updated.
        </p>
      </div>

      {attempted && requiredRemaining > 0 && (
        <div className="flex items-center gap-2 rounded-lg bg-destructive px-3 py-2.5 text-xs font-bold text-navy-foreground" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Please fill the required data to continue ({requiredRemaining} remaining)</span>
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-4">

        <Field label="Full name" icon={<User className="size-4" />} error={show("customer_name")}>
          <Input value={contact.customer_name} onChange={(e) => set("customer_name", e.target.value)} required maxLength={100} />
        </Field>
        <Field label="Phone" icon={<Phone className="size-4" />} error={show("phone")}>
          <PhoneInput value={contact.phone} onChange={(v) => set("phone", v)} required />
        </Field>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Email" icon={<Mail className="size-4" />} error={show("email")}>
          <Input type="email" value={contact.email} onChange={(e) => set("email", e.target.value)} required maxLength={255} />
        </Field>
        <Field label="WhatsApp number (optional)" icon={<MessageSquare className="size-4" />}>
          <PhoneInput value={contact.whatsapp} onChange={(v) => set("whatsapp", v)} placeholder="7700 900123" />
        </Field>
      </div>
      <div className="pb-2">
      <Field label="Flight number (optional)" error={show("flight_number")}>
        <Input value={contact.flight_number} onChange={(e) => set("flight_number", e.target.value)} maxLength={20} placeholder="e.g. BA1234" />
        {airportPickup && <p className="mt-1.5 text-xs text-muted-foreground">{FACT_TEXT.flightTracking}</p>}
      </Field>
      </div>
      <Field label="Notes (optional)" icon={<MessageSquare className="size-4" />}>
        <Textarea value={contact.notes} onChange={(e) => set("notes", e.target.value)} rows={4} maxLength={1000} placeholder="Anything our driver should know" />
      </Field>

      <div className="hidden lg:flex pt-2">
        <Button type="button" variant="outline" onClick={onBack} className="gap-2">
          <ArrowLeft className="size-4" /> Change vehicle
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------
// Step 02b — Extras (stops + child seats + meet & greet + return + policy)
// ---------------------------------------------------------------
type ScenicStop = { place_id: string; label: string; minutes: number; category?: string | null };

function ExtrasStep(props: {
  pois: PoiSuggestion[];
  template: RouteTemplateSummary | null;
  poisLoading: boolean;
  selectedStops: Record<string, number>;
  onToggleStop: (poi: PoiSuggestion) => void;
  onStopMinutes: (placeId: string, minutes: number) => void;
  routeMode: "direct" | "scenic" | "optimised";
  onRouteModeChange: (m: "direct" | "scenic" | "optimised") => void;
  multiQuote: MultiStopQuoteResult | null;
  multiLoading: boolean;
  multiError: Error | null;
  converted: boolean;
  needsAck: boolean;
  bookingProblem: string | null;
  onAck: () => void;
  childSeatFeePence: number;
  childSeatCount: number;
  onChildSeatCount: (n: number) => void;
  /** Confirmed passengers — child seats can't exceed this. */
  passengers: number;
  meetGreet: boolean;
  onMeetGreet: (v: boolean) => void;
  returnJourney: boolean;
  onReturnJourney: (v: boolean) => void;
  policy: Policy;
  onPolicy: (p: Policy) => void;
  baseRideTotal: number;
  seatFee: number;
  meetGreetFee: number;
  returnFee: number;
  meetGreetFeePence: number;
  catalogueExtras: PublicExtra[];
  extraQty: Record<string, number>;
  onExtraQty: (key: string, n: number) => void;
  addonsFee: number;
  policyCfg: { nonRefundablePercent: number; nonRefundableMinPence: number; flexiblePercent: number; flexibleMinPence: number };
  onBack: () => void;
  onNext: () => void;
}) {
  const {
    pois, template, poisLoading, selectedStops, onToggleStop, onStopMinutes,
    routeMode, onRouteModeChange, multiQuote, multiLoading, multiError,
    converted, needsAck, bookingProblem, onAck,
    childSeatFeePence, childSeatCount, onChildSeatCount, passengers,
    meetGreet, onMeetGreet, returnJourney, onReturnJourney,
    policy, onPolicy, baseRideTotal, seatFee, meetGreetFee, returnFee,
    meetGreetFeePence, policyCfg, onBack, onNext,
    catalogueExtras, extraQty, onExtraQty, addonsFee,
  } = props;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[var(--gold-ink)]">Step 02 — Extras &amp; options</p>
        <h2 className="mt-1 font-display text-2xl md:text-3xl font-bold">Personalise your journey</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Add scenic stops, child seats, meet &amp; greet, a return trip and pick your cancellation cover — all in one place.
        </p>
      </div>

      {/* --- Famous stops along the route --- */}
      <ExtrasCard
        icon={<Landmark className="size-4" />}
        eyebrow="Famous points along the way"
        title="Add scenic stops"
        subtitle="Break up your transfer with iconic viewpoints, castles and villages between your pickup and dropoff. Each stop has its own visit time and stay charge."
      >
        <ScenicPoiPanel
          template={template}
          pois={pois}
          isLoading={poisLoading}
          selectedStops={selectedStops}
          onToggle={onToggleStop}
          onDurationChange={onStopMinutes}
          routeMode={routeMode}
          onRouteModeChange={onRouteModeChange}
          multiQuote={multiQuote}
          multiLoading={multiLoading}
          multiError={multiError}
        />
      </ExtrasCard>

      {converted && multiQuote && (
        <TourConversionBanner
          from={multiQuote.original_service_type}
          to={multiQuote.service_type}
          reason={multiQuote.classification_reason}
          acked={!needsAck}
          onAck={onAck}
        />
      )}

      {/* --- All extras in one card, grouped under headings --- */}
      <ExtrasCard
        icon={<Sparkles className="size-4" />}
        eyebrow="Comfort & assistance"
        title="Extras"
        subtitle="Prices shown are for this vehicle class. Anything you add is included in your total."
      >
        <div className="space-y-6">
          {(
            [
              { key: "child_seat", label: "Child seats" },
              { key: "waiting", label: "Waiting time" },
              { key: "other", label: "Other extras" },
            ] as const
          ).map((group) => {
            const items = catalogueExtras.filter((e) => (e.category ?? "other") === group.key || (group.key === "other" && e.category === "meet_greet"));
            if (!items.length) return null;
            const isSeats = group.key === "child_seat";
            const seatsChosen = isSeats ? items.reduce((t, e) => t + (extraQty[e.key] ?? 0), 0) : 0;
            return (
              <div key={group.key}>
                <h3 className="mb-1 text-sm font-semibold">{group.label}</h3>
                {isSeats ? (
                  <p className="mb-3 text-xs text-muted-foreground">
                    Priced per seat. Choose how many of each type you need{passengers > 0 ? ` (up to ${passengers}, one per passenger)` : ""}.
                    {seatsChosen > 0 && <span className="ml-1 font-semibold text-foreground">{seatsChosen} seat{seatsChosen === 1 ? "" : "s"} chosen.</span>}
                  </p>
                ) : <div className="mb-2" />}
                <div className="grid gap-3 sm:grid-cols-2">
                  {items.map((e) => {
                    const n = Math.min(extraQty[e.key] ?? 0, e.max_quantity);
                    const unit = e.price_basis === "per_hour" ? " per hour" : e.price_basis === "per_minute" ? " per minute" : e.price_basis === "per_booking" ? "" : isSeats ? " per seat" : " each";
                    const priceLabel = `£${(e.price_pence / 100).toFixed(2)}${unit}`;
                    const single = e.price_basis === "per_booking" || e.max_quantity <= 1;
                    // Minutes are offered in 15-minute steps up to the admin limit.
                    // Child seats: never more seats in total than passengers.
                    const seatRoom = isSeats && passengers > 0 ? Math.max(0, passengers - (seatsChosen - n)) : Infinity;
                    const options = e.price_basis === "per_minute"
                      ? [0, ...Array.from({ length: Math.floor(e.max_quantity / 15) }, (_, i) => (i + 1) * 15)]
                      : Array.from({ length: Math.min(e.max_quantity, seatRoom) + 1 }, (_, i) => i);
                    const optLabel = (i: number) =>
                      i === 0 ? "None" : e.price_basis === "per_minute" ? `${i} min` : e.price_basis === "per_hour" ? `${i} h` : String(i);
                    return (
                      <div key={e.id} className="rounded-xl border border-border p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold">{e.name}</p>
                            {e.description && <p className="mt-0.5 text-xs text-muted-foreground">{e.description}</p>}
                            <p className="mt-1 text-xs font-semibold text-[var(--gold-ink)]">+{priceLabel}</p>
                          </div>
                          {single ? (
                            <Switch checked={n > 0} onCheckedChange={(v) => onExtraQty(e.key, v ? 1 : 0)} aria-label={`Add ${e.name}`} />
                          ) : (
                            <Select value={String(n)} onValueChange={(v) => onExtraQty(e.key, Number(v))}>
                              <SelectTrigger className="w-24 shrink-0" aria-label={`${e.name} quantity`}><SelectValue /></SelectTrigger>
                              <SelectContent>
                                {options.map((i) => <SelectItem key={i} value={String(i)}>{optLabel(i)}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div>
            <h3 className="mb-3 text-sm font-semibold">Meet &amp; greet and return</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Toggle
                label={meetGreetFeePence > 0 ? `Meet & greet at arrivals (+£${(meetGreetFeePence / 100).toFixed(2)})` : "Meet & greet at arrivals (small extra charge)"}
                checked={meetGreet} onChange={onMeetGreet}
              />
              <Toggle
                label={baseRideTotal > 0
                  ? `Add return journey (+£${baseRideTotal.toFixed(2)} — same fare again)`
                  : "Add return journey"}
                checked={returnJourney} onChange={onReturnJourney}
              />
            </div>
          </div>
        </div>
      </ExtrasCard>

      {/* --- Cancellation policy tiers --- */}
      <ExtrasCard
        icon={<Shield className="size-4" />}
        eyebrow="Cancellation cover"
        title="Choose how flexible you want to be"
      >
        <PolicyTiers value={policy} onChange={onPolicy} base={baseRideTotal + seatFee + meetGreetFee + returnFee + addonsFee} cfg={policyCfg} />
      </ExtrasCard>

      {/* --- Running total (desktop only; mobile shows sticky bar) --- */}
      <div className="hidden lg:flex rounded-2xl border border-border bg-card p-5 flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-muted-foreground">Running total</p>
          <p className="text-xs text-muted-foreground mt-1">
            Ride £{baseRideTotal.toFixed(2)}
            {seatFee > 0 && <> · Child seats £{seatFee.toFixed(2)}</>}
            {meetGreetFee > 0 && <> · Meet &amp; greet £{meetGreetFee.toFixed(2)}</>}
            {returnFee > 0 && <> · Return £{returnFee.toFixed(2)}</>}
            {addonsFee > 0 && <> · Extras £{addonsFee.toFixed(2)}</>}
            {" · "}Cancellation cover: <span className="font-semibold text-foreground/80">{policy === "non_refundable" ? "Non-refundable" : policy === "flexible" ? "Flexible" : "Standard"}</span>
          </p>
        </div>
        <div className="text-right">
          <p className="font-display text-3xl font-bold text-[var(--gold-ink)] tabular-nums">
            £{(() => {
              const base = baseRideTotal + seatFee + meetGreetFee + returnFee + addonsFee;
              const delta = policy === "non_refundable"
                ? -Math.max(policyCfg.nonRefundableMinPence / 100, Math.round(base * (policyCfg.nonRefundablePercent / 100) * 100) / 100)
                : policy === "flexible"
                ? Math.max(policyCfg.flexibleMinPence / 100, Math.round(base * (policyCfg.flexiblePercent / 100) * 100) / 100)
                : 0;
              return (base + delta).toFixed(2);
            })()}
          </p>
        </div>
      </div>

      {bookingProblem && <p role="alert" className="text-sm text-destructive">{bookingProblem}</p>}
      <div id="step-actions" className="hidden lg:flex flex-wrap gap-3 pt-2 scroll-mt-24">
        <Button type="button" variant="outline" onClick={onBack} className="gap-2">
          <ArrowLeft className="size-4" /> Back
        </Button>
        <Button
          type="button"
          onClick={onNext}
          disabled={!!bookingProblem}
          variant="gold" className="ml-auto tracking-wider px-8 gap-2"
        >
          Continue to payment <ArrowRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function ExtrasCard({ icon, eyebrow, title, subtitle, children }: {
  icon: React.ReactNode; eyebrow: string; title: string; subtitle?: string; children: React.ReactNode;
}) {
  return (
    <section className="bg-card rounded-2xl border border-border shadow-sm p-5 md:p-6">
      <div className="flex items-start gap-3 mb-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--gold)]/15 text-[var(--gold-ink)]">{icon}</span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-[var(--gold-ink)]">{eyebrow}</p>
          <h3 className="font-display font-bold text-lg mt-0.5">{title}</h3>
          {subtitle && <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function PolicyTiers({ value, onChange, base, cfg }: {
  value: Policy; onChange: (p: Policy) => void; base: number;
  cfg: { nonRefundablePercent: number; nonRefundableMinPence: number; flexiblePercent: number; flexibleMinPence: number };
}) {
  const nonRefDelta = -Math.max(cfg.nonRefundableMinPence / 100, Math.round(base * (cfg.nonRefundablePercent / 100) * 100) / 100);
  const flexDelta = Math.max(cfg.flexibleMinPence / 100, Math.round(base * (cfg.flexiblePercent / 100) * 100) / 100);
  const tiers: Array<{
    id: Policy; title: string; icon: React.ReactNode; badge?: string; badgeClass?: string;
    headline: string; body: string; delta: number;
  }> = [
    {
      id: "non_refundable", title: "Non-refundable", icon: <Package className="size-5" />,
      badge: "Lowest price", badgeClass: "bg-foreground/10 text-foreground",
      headline: "Best price, no refund.",
      body: "You save the most, with no refund if you cancel after confirmation.",
      delta: nonRefDelta,
    },
    {
      id: "standard", title: "Standard", icon: <CalendarClock className="size-5" />,
      badge: "Most popular", badgeClass: "bg-[var(--gold)] text-[var(--gold-foreground)]",
      headline: "Cancel up to a day before.",
      body: "Full refund if you cancel up to 24 hours before pickup.",
      delta: 0,
    },
    {
      id: "flexible", title: "Flexible", icon: <Shield className="size-5" />,
      badge: "Safest choice", badgeClass: "bg-success/15 text-success",
      headline: "Refundable up to the last hour.",
      body: "The most freedom — full refund if you cancel up to 1 hour before pickup.",
      delta: flexDelta,
    },
  ];
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {tiers.map((t) => {
        const selected = value === t.id;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            className={`text-left rounded-xl border-2 p-4 transition-all ${
              selected
                ? "border-[var(--gold)] bg-[var(--gold)]/5 shadow-[0_10px_30px_-15px_rgba(223,175,38,0.4)]"
                : "border-border bg-background hover:border-[var(--gold)]/40"
            }`}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`size-8 rounded-lg grid place-items-center shrink-0 ${
                selected ? "bg-[var(--gold)] text-[var(--gold-foreground)]" : "bg-[var(--surface)] text-foreground/70"
              }`}>{t.icon}</span>
              <span className="font-display font-bold">{t.title}</span>
            </div>
            {t.badge && (
              <span className={`inline-block mt-2 text-[10px] font-bold uppercase tracking-widest rounded-full px-2 py-0.5 ${t.badgeClass}`}>
                {t.badge}
              </span>
            )}
            <p className="mt-3 text-sm font-semibold">{t.headline}</p>
            <p className="text-xs text-muted-foreground mt-1">{t.body}</p>
            <p className={`mt-3 text-sm font-bold ${t.delta < 0 ? "text-success" : t.delta > 0 ? "text-foreground" : "text-[var(--gold-ink)]"}`}>
              {t.delta === 0 ? "Included" : t.delta < 0 ? `Save £${Math.abs(t.delta).toFixed(2)}` : `+ £${t.delta.toFixed(2)}`}
            </p>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------
// Step 03 — Payment choice: card online, or another agreed method
// ---------------------------------------------------------------
function PaymentStep({ grandTotal, onBack, onSubmit, submitting, captchaWidget, captchaReady, payMethod, onPayMethodChange }: {
  grandTotal: number; onBack: () => void; onSubmit: () => void; submitting: boolean;
  captchaWidget?: React.ReactNode; captchaReady?: boolean;
  payMethod: "card" | "other"; onPayMethodChange: (m: "card" | "other") => void;
}) {
  const cardAvailable = onlineCardPaymentsEnabled();
  const activeMethod: "card" | "other" = cardAvailable ? payMethod : "other";
  const option = (value: "card" | "other", icon: React.ReactNode, title: string, body: React.ReactNode) => {
    const selected = activeMethod === value;
    return (
      <label
        className={`flex cursor-pointer items-start gap-4 rounded-2xl border-2 p-5 transition ${selected ? "border-[var(--gold)] bg-[var(--gold)]/5" : "border-border hover:border-[var(--gold)]/50"}`}
      >
        <input
          type="radio"
          name="payment-method"
          value={value}
          checked={selected}
          onChange={() => onPayMethodChange(value)}
          className="mt-1 size-4 accent-[var(--navy)]"
        />
        <span aria-hidden="true" className={`size-10 rounded-xl grid place-items-center shrink-0 ${selected ? "bg-[var(--gold)] text-[var(--gold-foreground)]" : "bg-[var(--surface)] text-[var(--navy)]"}`}>
          {icon}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-display font-bold">{title}</span>
          <span className="mt-1 block text-sm text-muted-foreground">{body}</span>
        </span>
      </label>
    );
  };
  return (
    <div className="bg-card rounded-2xl border border-border shadow-sm p-6 md:p-8 space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[var(--gold-ink)]">Step 03 — Payment</p>
          <h2 className="mt-1 font-display text-2xl md:text-3xl font-bold">
            {cardAvailable ? "How would you like to pay?" : "Cash, bank transfer or WhatsApp"}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {cardAvailable
              ? "Pay online by card, or book now and arrange cash, bank transfer or another method with our team."
              : "Book now with nothing charged online, then arrange cash, bank transfer or another method with our team."}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-muted-foreground">Total</p>
          <p className="font-display text-3xl font-bold text-[var(--gold-ink)] tabular-nums">£{grandTotal.toFixed(2)}</p>
        </div>
      </div>

      {cardAvailable ? (
        <fieldset className="space-y-3">
          <legend className="sr-only">Payment method</legend>
          {option("card", <CreditCard className="size-5" />, "Pay now by card", <>
            Visa, Mastercard and American Express on a secure Stripe page — we never see or store your
            card details. Your booking is confirmed once the payment succeeds.
          </>)}
          {option("other", <MessageCircle className="size-5" />, "Pay another way (cash, bank transfer or other)", <>
            Message us on WhatsApp with your booking reference and we'll confirm your booking and arrange payment.
          </>)}
        </fieldset>
      ) : (
        <div className="flex items-start gap-4 rounded-2xl border-2 border-[var(--gold)] bg-[var(--gold)]/5 p-5">
          <span aria-hidden="true" className="size-10 rounded-xl grid place-items-center shrink-0 bg-[var(--gold)] text-[var(--gold-foreground)]">
            <MessageCircle className="size-5" />
          </span>
          <div className="flex-1 min-w-0">
            <p className="font-display font-bold">Cash, bank transfer or WhatsApp</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Submit your booking request to get your reference, then message us on WhatsApp and we'll confirm your booking and arrange payment.
            </p>
          </div>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        {activeMethod === "card"
          ? "Continuing saves your journey and opens the secure card form. Nothing is charged until you confirm the payment."
          : "Continuing saves your booking request and shows your booking reference with a WhatsApp button. Nothing is charged online."}
      </p>

      {captchaWidget}

      <div id="step-actions" className="hidden lg:flex flex-wrap gap-3 scroll-mt-24">
        <Button type="button" variant="outline" onClick={onBack} className="gap-2">
          <ArrowLeft className="size-4" /> Back
        </Button>
        <Button type="button" onClick={onSubmit} disabled={submitting || captchaReady === false}
          variant="gold" className="ml-auto tracking-wider px-8 gap-2">
          {submitting ? "Preparing…" : activeMethod === "card"
            ? <>Continue to card payment <ArrowRight className="size-4" /></>
            : <>Send booking request <ArrowRight className="size-4" /></>}
        </Button>
      </div>
    </div>
  );
}

/** Step 03b — inline card checkout for the saved booking. */
function PayNowStep({ bookingRef, token, amountPence, email }: {
  bookingRef: string; token: string; amountPence: number; email?: string;
}) {
  const returnUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/booking/${token}?session_id={CHECKOUT_SESSION_ID}`
      : `https://cabslink.com/booking/${token}?session_id={CHECKOUT_SESSION_ID}`;

  return (
    <div className="bg-card rounded-2xl border border-border shadow-sm p-6 md:p-8 space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[var(--gold-ink)]">Step 03 — Card payment</p>
          <h2 className="mt-1 font-display text-2xl md:text-3xl font-bold">Complete your payment</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Booking <span className="font-semibold text-foreground">{bookingRef}</span> is saved.
            Pay by card below to confirm it.
          </p>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-muted-foreground">Amount</p>
          <p className="font-display text-3xl font-bold text-[var(--gold-ink)] tabular-nums">£{(amountPence / 100).toFixed(2)}</p>
        </div>
      </div>

      <BookingCardPayment
        amountPence={amountPence}
        bookingRef={bookingRef}
        email={email}
        returnUrl={returnUrl}
      />

      <p className="text-xs text-muted-foreground">
        Your booking is only confirmed once the card payment succeeds. If you close this page,
        you can pay later from Track booking using reference{" "}
        <span className="font-semibold text-foreground">{bookingRef}</span>.
      </p>

      <div className="rounded-2xl border border-border bg-[var(--surface)] p-5">
        <p className="font-display font-bold">Prefer to pay another way (cash, bank transfer or other)?</p>
        <PayAnotherWay bookingRef={bookingRef} className="mt-1" />
      </div>

    </div>
  );
}


function Field({ label, icon, children, error }: { label: string; icon?: React.ReactNode; children: React.ReactNode; error?: string }) {
  // Associate the visible label with its control so screen readers announce it.
  const autoId = useId();
  const errId = `${autoId}-error`;
  const control = isValidElement<{ id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }>(children)
    ? cloneElement(children, {
        id: children.props.id ?? autoId,
        ...(error ? { "aria-invalid": true, "aria-describedby": errId } : {}),
      })
    : children;
  return (
    <div data-invalid={error ? "true" : undefined} className={error ? "rounded-lg border border-destructive bg-destructive/5 p-3 -m-3" : undefined}>
      <Label htmlFor={autoId} className={`text-xs font-bold flex items-center gap-1.5 mb-1.5 ${error ? "text-destructive" : "text-muted-foreground"}`}>
        {icon}{label}{error && <AlertCircle className="ml-auto w-3.5 h-3.5 text-destructive" aria-hidden="true" />}
      </Label>
      {control}
      {error && <p id={errId} role="alert" className="mt-1.5 text-xs font-semibold text-destructive">{error}</p>}
    </div>
  );
}


function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-4 py-3 cursor-pointer hover:border-[var(--gold)]/50 transition">
      <span className="text-sm font-medium">{label}</span>
      <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

/** Fallback shown only when the confirmation token could not be issued. */
function AlreadySubmittedStep({ card, qty, onBack }: { card: QuoteCard; qty: number; onBack: () => void }) {
  const total = card.finalPrice * qty;
  return (
    <div className="bg-card rounded-2xl border border-border shadow-sm p-8 text-center">
      <CheckCircle2 className="size-12 text-[var(--gold-ink)] mx-auto" />
      <h2 className="mt-3 font-display text-2xl font-bold">Booking request received</h2>
      <p className="mt-2 text-muted-foreground max-w-md mx-auto">
        Please save your booking reference. Our team will contact you to confirm the booking and
        payment arrangements.
      </p>
      <div className="mt-6 inline-block bg-[var(--surface)] rounded-xl border border-border px-6 py-4">
        <p className="text-xs uppercase tracking-widest text-muted-foreground font-bold">
          Estimated fare {qty > 1 ? `(${qty} × ${card.name})` : ""}
        </p>
        <p className="font-display text-3xl font-bold mt-1">£{total.toFixed(2)}</p>
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button variant="outline" onClick={onBack} className="gap-2">
          <ArrowLeft className="size-4" /> Back
        </Button>
        <Button asChild className="bg-[var(--navy)] text-[var(--gold)] hover:bg-[var(--navy)]! hover:text-[var(--gold)]! gap-2">
          <Link to="/">Done</Link>
        </Button>
      </div>
    </div>
  );
}

const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120];

function fmtHm(totalSeconds: number): string {
  const m = Math.round(totalSeconds / 60);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (h === 0) return `${mm} min`;
  if (mm === 0) return `${h} h`;
  return `${h} h ${mm} min`;
}

function ScenicPoiPanel({
  template, pois, isLoading, selectedStops, onToggle, onDurationChange,
  routeMode, onRouteModeChange, multiQuote, multiLoading, multiError,
}: {
  template: RouteTemplateSummary | null;
  pois: PoiSuggestion[];
  isLoading: boolean;
  selectedStops: Record<string, number>;
  onToggle: (poi: PoiSuggestion) => void;
  onDurationChange: (placeId: string, minutes: number) => void;
  routeMode: "direct" | "scenic" | "optimised";
  onRouteModeChange: (m: "direct" | "scenic" | "optimised") => void;
  multiQuote: MultiStopQuoteResult | null;
  multiLoading: boolean;
  multiError: Error | null;
}) {
  if (isLoading) {
    return <div className="rounded-xl border border-border bg-background p-4 text-sm text-muted-foreground">Checking for scenic stops on this route…</div>;
  }
  if (!template || pois.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-background p-4 text-sm text-muted-foreground">
        No curated famous stops are available for this route yet — you can continue with a direct transfer.
      </div>
    );
  }

  const orderLocked = template.default_order_locked;
  const modes: Array<{ id: "scenic" | "optimised" | "direct"; label: string }> = orderLocked
    ? [{ id: "scenic", label: "Scenic order" }, { id: "direct", label: "Direct" }]
    : [
        { id: "scenic", label: "Recommended scenic" },
        { id: "optimised", label: "Fastest" },
        { id: "direct", label: "Direct" },
      ];

  const anySelected = Object.keys(selectedStops).length > 0;
  const svc = multiQuote?.service_type;
  const svcLabel =
    svc === "private_tour" ? "Private Tour"
    : svc === "sightseeing_transfer" ? "Sightseeing Transfer"
    : svc === "transfer_with_stop" ? "Transfer with stop"
    : svc === "direct_transfer" ? "Direct transfer"
    : null;

  return (
    <div className="space-y-4">
      <div>
        <h4 className="font-semibold text-sm">{template.name}</h4>
        {template.description && (
          <p className="mt-1 text-xs text-muted-foreground">{template.description}</p>
        )}
      </div>

      <ul className="grid gap-2">
        {pois.map((p) => {
          const active = selectedStops[p.place_id] !== undefined;
          const minutes = selectedStops[p.place_id] ?? p.recommended_visit_minutes;
          return (
            <li key={p.id}
              className={`rounded-xl border p-3 transition ${active ? "border-[var(--gold)] bg-[var(--gold)]/5" : "border-border bg-background"}`}>
              <label className="flex items-start gap-3 cursor-pointer">
                <input type="checkbox" className="mt-1 size-4 accent-[var(--gold)]"
                  checked={active} onChange={() => onToggle(p)} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="font-semibold text-sm truncate">{p.name}</div>
                    <div className="text-[11px] text-foreground/60 whitespace-nowrap">~{p.recommended_visit_minutes} min</div>
                  </div>
                  <div className="text-xs text-muted-foreground capitalize">{p.category.replace(/_/g, " ")}</div>
                  {p.short_description && (
                    <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{p.short_description}</p>
                  )}
                </div>
              </label>
              {active && (
                <div className="mt-3 flex flex-wrap gap-1.5 pl-7">
                  {DURATION_OPTIONS.filter((m) => m >= p.minimum_visit_minutes && m <= p.maximum_visit_minutes).map((m) => (
                    <button key={m} type="button" onClick={() => onDurationChange(p.place_id, m)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                        minutes === m ? "bg-[var(--navy)] text-[var(--gold)] border-[var(--navy)]" : "border-border text-foreground/70 hover:border-[var(--gold)]"
                      }`}>{m} min</button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {anySelected && (
        <div className="rounded-xl border border-border bg-background p-4 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {modes.map((m) => (
              <button key={m.id} type="button" onClick={() => onRouteModeChange(m.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                  routeMode === m.id ? "bg-[var(--navy)] text-[var(--gold)] border-[var(--navy)]" : "border-border text-foreground/70 hover:border-[var(--gold)]"
                }`}>{m.label}</button>
            ))}
          </div>

          {multiLoading && <div className="text-xs text-muted-foreground">Recalculating your journey…</div>}
          {multiError && <div className="text-xs text-destructive">{multiError.message}</div>}
          {multiQuote && !multiLoading && (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-2 text-xs">
                <ItineraryRow label="Driving" value={fmtHm(multiQuote.driving_duration_seconds)} />
                <ItineraryRow label="Planned visits" value={fmtHm(multiQuote.planned_stop_duration_seconds)} />
                <ItineraryRow label="Total" value={fmtHm(multiQuote.total_journey_seconds)} bold />
              </div>
              <div className="text-[11px] text-muted-foreground">
                +{multiQuote.detour_miles.toFixed(1)} mi / +{fmtHm(multiQuote.detour_seconds)} vs direct
                {svcLabel && <> · Classified as <span className="font-semibold text-foreground/80">{svcLabel}</span></>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ItineraryRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="rounded-lg bg-[var(--surface)] px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-foreground/70">{label}</div>
      <div className={`text-sm ${bold ? "font-bold" : "font-semibold"} text-foreground`}>{value}</div>
    </div>
  );
}
