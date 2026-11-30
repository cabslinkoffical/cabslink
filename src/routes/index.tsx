import { normalizeHead } from "@/lib/seo/page-head";
import { vehicleAlt } from "@/lib/vehicle-alt";
import { createFileRoute, Link } from "@tanstack/react-router";
import { FACT_TEXT } from "@/lib/site-facts";
import { BOOKING_STEPS as steps } from "@/lib/booking-steps";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLooped } from "@/hooks/use-looped";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";

import {
  ArrowRight, Plane, ShieldCheck, CalendarCheck, Phone,
  Briefcase, Users, Award, BadgePoundSterling, Headset, Car, Building2, Gem,
  Route as RouteIcon, CheckCircle2, Sparkles, MessageSquare, CreditCard, Quote,
  Clock, Compass, Wallet, Timer, Mail, BadgeCheck, PlaneTakeoff
} from "lucide-react";

import { SiteLayout } from "@/components/site/SiteLayout";
import { FaqAccordion } from "@/components/site/FaqAccordion";
import { BookingWidget } from "@/components/site/BookingWidget";
import { DraggableMarquee } from "@/components/site/DraggableMarquee";
import { GoogleReviewsSection } from "@/components/site/GoogleReviewsSection";
import { googleReviewsQuery } from "@/lib/google-reviews-query";
import { DrivingCarBadge } from "@/components/site/DrivingCarBadge";
import { locationsDirectoryQuery } from "@/components/site/LocationsDirectory";


import { Button } from "@/components/ui/button";
import { SITE } from "@/lib/site";
import { listPublishedTours } from "@/lib/tours.functions";
import { TourCard } from "@/components/site/TourCard";
import { listPublicVehicleClasses } from "@/lib/vehicle-classes.functions";

const publishedToursQuery = queryOptions({
  queryKey: ["published-tours"],
  queryFn: () => listPublishedTours(),
  staleTime: 60_000,
});

import { fleetImageFor } from "@/assets/fleet";

import sclassAsset from "@/assets/fleet/sclass.png.asset.json";
import eclassAsset from "@/assets/fleet/eclass.png.asset.json";
import vclassAsset from "@/assets/fleet/vclass.png.asset.json";
import rangeroverAsset from "@/assets/fleet/rangerover.png.asset.json";
import rollsAsset from "@/assets/fleet/rolls.png.asset.json";
import { fleetThumbnailUrl, asFleetAsset } from "@/lib/fleet-image";
import { HOME_FLEET_IMAGES, HOME_SERVICE_IMAGES, HOME_SERVICE_PORTRAITS, type ResponsiveImage } from "@/lib/home-image-variants";

type HeroVehicle = {
  key: string;
  name: string;
  tag: string;
  img: string;
  srcSet?: string;
  thumbnail?: string;
  seats?: number;
};

const fallbackHeroVehicles: HeroVehicle[] = [
  { key: "vclass", name: "Mercedes V-Class", tag: "First-class", img: vclassAsset.url, srcSet: asFleetAsset(vclassAsset).srcSet, thumbnail: fleetThumbnailUrl(vclassAsset) },
  { key: "sclass", name: "Mercedes S-Class", tag: "Flagship saloon", img: sclassAsset.url, srcSet: asFleetAsset(sclassAsset).srcSet, thumbnail: fleetThumbnailUrl(sclassAsset) },
  { key: "eclass", name: "Mercedes E-Class", tag: "Executive", img: eclassAsset.url, srcSet: asFleetAsset(eclassAsset).srcSet, thumbnail: fleetThumbnailUrl(eclassAsset) },
  { key: "rangerover", name: "Range Rover", tag: "Luxury SUV", img: rangeroverAsset.url, srcSet: asFleetAsset(rangeroverAsset).srcSet, thumbnail: fleetThumbnailUrl(rangeroverAsset) },
  { key: "rolls", name: "Rolls-Royce Bentley", tag: "Ultra-luxury", img: rollsAsset.url, srcSet: asFleetAsset(rollsAsset).srcSet, thumbnail: fleetThumbnailUrl(rollsAsset) },
];

const HERO_VEHICLE_SIZES = "(max-width: 1024px) 92vw, 960px";

export const Route = createFileRoute("/")({
  head: () => normalizeHead({
    meta: [
      { title: "UK Airport Transfers, Chauffeurs & Private Tours | Cabslink" },
      { name: "description", content: "Fixed-price airport transfers, chauffeur cars and private tours across the UK, from our base in Edinburgh. Flight tracking, meet & greet and 24/7 dispatch." },
      { property: "og:title", content: "UK Airport Transfers, Chauffeurs & Private Tours | Cabslink" },
      { property: "og:description", content: "Fixed-price airport transfers, chauffeur cars and private tours across the UK, from our base in Edinburgh. Flight tracking, meet & greet and 24/7 dispatch." },
      { property: "og:url", content: "https://cabslink.com/" },
      { name: "twitter:title", content: "UK Airport Transfers, Chauffeurs & Private Tours | Cabslink" },
      { name: "twitter:description", content: "Fixed-price airport transfers, chauffeur cars and private tours across the UK, from our base in Edinburgh. Flight tracking, meet & greet and 24/7 dispatch." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:image", content: "https://cabslink.com/og-image.jpg" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:locale", content: "en_GB" },
      { name: "twitter:image", content: "https://cabslink.com/og-image.jpg" },
    ],
    links: [
      { rel: "canonical", href: "https://cabslink.com/" },
      {
        rel: "preload",
        as: "image",
        href: vclassAsset.url,
        imageSrcSet: asFleetAsset(vclassAsset).srcSet,
        imageSizes: HERO_VEHICLE_SIZES,
        fetchPriority: "high",
      },
    ],
    // The business entity and WebSite nodes are declared ONCE in
    // business-graph.ts and emitted site-wide from __root.tsx — never
    // redeclared here. Deliberately no Review/AggregateRating markup — the
    // Trustpilot score is third-party and must not be emitted as our own
    // review data.
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqItems.map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        }),
      },
    ],

  }),
  // Prefetch on the server so the vehicle-class cards are present in the very
  // first render instead of popping in after hydration.
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData({
        queryKey: ["public-vehicle-classes"],
        queryFn: () => listPublicVehicleClasses(),
        staleTime: 5 * 60_000,
      }),
      context.queryClient.ensureQueryData(locationsDirectoryQuery),
      context.queryClient.ensureQueryData(publishedToursQuery),
      context.queryClient.ensureQueryData(googleReviewsQuery),
    ]);
  },
  component: HomePage,
});


const trustStats = [
  { icon: ShieldCheck, k: "Licensed & insured", v: "Fully vetted UK drivers" },
  { icon: Clock, k: "24/7 availability", v: "Day, night and holidays" },
  { icon: BadgeCheck, k: "Fixed pricing", v: "Fixed price shown before you book. No surge pricing." },
  { icon: PlaneTakeoff, k: "Flight tracking", v: FACT_TEXT.airportWaitShort },
];





const serviceTiles = [
  { name: "Airport Transfers", kicker: "Most booked", desc: "Flight-tracked pickups at every UK airport, with optional meet & greet.", image: HOME_SERVICE_IMAGES.airport, portrait: HOME_SERVICE_PORTRAITS.airport, alt: "Airport transfer pickup with Cabslink", to: "/airport-transfers", icon: Plane },
  { name: "Private Tours", kicker: "Signature", desc: "Driver-led days across Scotland, entirely at your pace.", image: HOME_SERVICE_IMAGES.tours, portrait: HOME_SERVICE_PORTRAITS.tours, alt: "Private day tour of Scotland with Cabslink", to: "/tours", icon: Gem },
  { name: "Cruise Ports", kicker: "Embarkation", desc: "Timed port transfers with room for every case and trunk.", image: HOME_SERVICE_IMAGES.cruise, portrait: HOME_SERVICE_PORTRAITS.cruise, alt: "Cruise port transfer", to: "/cruise-transfers", icon: Compass },
  { name: "Rail Stations", kicker: "City to city", desc: "Kerbside pickups at UK terminals, timed to your train.", image: HOME_SERVICE_IMAGES.station, portrait: HOME_SERVICE_PORTRAITS.station, alt: "Train station transfer", to: "/stations", icon: RouteIcon },
  { name: "Corporate Travel", kicker: "Business", desc: "Account-managed journeys with invoicing and priority support.", image: HOME_SERVICE_IMAGES.corporate, portrait: HOME_SERVICE_PORTRAITS.corporate, alt: "Corporate chauffeur travel", to: "/corporate-travel", icon: Building2 },
  { name: "Group Travel", kicker: "Groups", desc: "MPVs and eight-seater vans planned as a single job.", image: HOME_SERVICE_IMAGES.group, portrait: HOME_SERVICE_PORTRAITS.group, alt: "Group minibus transfer", to: "/group-transfers", icon: Users },
];






const features = [
  { icon: BadgePoundSterling, title: "Fixed Pricing", desc: "Fixed price shown before you book. No surge pricing." },
  { icon: Plane, title: "Flight Tracking", desc: "Add your flight number when you book and our team will track your flight and adjust your pickup if it lands early or late." },
  { icon: Users, title: "Meet & Greet", desc: "Optional, small extra charge: your driver waits inside the terminal with a name board." },
  { icon: ShieldCheck, title: "Licensed Drivers", desc: "Fully vetted, insured and professionally trained." },
  { icon: Gem, title: "Executive Fleet", desc: "Immaculate Mercedes and luxury SUV vehicles." },
  { icon: Headset, title: "24/7 Support", desc: "Live dispatch every day of the year." },
  { icon: CreditCard, title: "Secure Booking", desc: "Fixed price shown before you book. Pay securely by card, or by cash or bank transfer." },
  { icon: Award, title: "Professional Service", desc: "A calm, consistent standard on every single journey." },
];






function HomePage() {
  const [active, setActive] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [paused, setPaused] = useState(false);
  const { data: publishedTours = [] } = useSuspenseQuery(publishedToursQuery);
  const toursLooped = useLooped();
  const popularTours = useMemo(() => {
    const featured = publishedTours.filter((t) => t.featured);
    return (featured.length >= 10 ? featured : publishedTours).slice(0, 12);
  }, [publishedTours]);


  // Same key the route loader primes → hero renders the real classes on the
  // first paint instead of flashing the static fallback vehicles.
  const { data: vehicleClasses = [] } = useSuspenseQuery({
    queryKey: ["public-vehicle-classes"],
    queryFn: () => listPublicVehicleClasses(),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });

  const heroVehicles = useMemo<HeroVehicle[]>(() => {
    const mapped = vehicleClasses
      .filter((c) => c.slug !== "unclassified")
      // Featured classes lead the carousel, then display order.
      .slice()
      .sort((a, b) =>
        (b.featured ? 1 : 0) - (a.featured ? 1 : 0) ||
        (a.display_order ?? 0) - (b.display_order ?? 0),
      )
      .map((c) => {
        const fb = fallbackHeroVehicles.find((f) => f.key === c.slug);
        const img = fleetImageFor(c.slug, c.hero_image) || fb?.img;
        if (!img) return null;
        const useFb = img === fb?.img;
        return {
          key: c.id,
          name: c.name,
          tag: `${c.badge ?? "Vehicle class"} · ${c.passengers ?? 0} seats`,
          img,
          srcSet: useFb ? fb?.srcSet : undefined,
          seats: c.passengers ?? 0,
        } as HeroVehicle;
      })
      .filter(Boolean)
      // Keep the rotation (and the dot row) readable.
      .slice(0, 8) as HeroVehicle[];
    return mapped.length > 0 ? mapped : fallbackHeroVehicles;
  }, [vehicleClasses]);


  useEffect(() => {
    if (paused || heroVehicles.length < 2) return;
    const id = setInterval(() => {
      setDir(1);
      setActive((i) => (i + 1) % heroVehicles.length);
    }, 5000);
    return () => clearInterval(id);
  }, [paused, heroVehicles.length]);

  useEffect(() => {
    setActive((i) => (i >= heroVehicles.length ? 0 : i));
  }, [heroVehicles.length]);


  const current = heroVehicles[Math.min(active, heroVehicles.length - 1)];

  // Vehicle PNG swap: when the carousel changes vehicle the outgoing image
  // glides out to the right while the incoming one glides in from the left.
  // The image itself never loops or drives on its own.
  const [leaving, setLeaving] = useState<HeroVehicle | null>(null);
  const lastVehicleKeyRef = useRef<string | null>(current?.key ?? null);
  useEffect(() => {
    const key = current?.key ?? null;
    if (key === lastVehicleKeyRef.current) return;
    const previous = heroVehicles.find((v) => v.key === lastVehicleKeyRef.current) ?? null;
    lastVehicleKeyRef.current = key;
    if (!previous) return;
    setLeaving(previous);
    const t = window.setTimeout(() => setLeaving(null), 900);
    return () => window.clearTimeout(t);
  }, [current?.key, heroVehicles]);


  return (
    <SiteLayout>
      {/* One shared booking form beneath the centred introduction. */}
      <section className="home-hero relative z-20 bg-navy text-navy-foreground">
        <div className="container-x home-hero-grid">
          <div className="home-hero-copy min-w-0">
            <h1 className="home-hero-title font-display text-navy-foreground">
              Airport Transfers{" "}
              <span className="text-gold">&amp; UK Private Hire.</span>
            </h1>
            <p className="home-hero-description text-navy-foreground/75">
              Fixed-price private transfers, private tours and executive travel across the UK. Flight tracked, optional meet &amp; greet, 24/7 dispatch — the calm way to travel.
            </p>
          </div>

          <div id="booking" className="home-hero-booking relative z-50 min-w-0 scroll-mt-24">
            <BookingWidget tone="dark" />
          </div>

          <div
            className="home-hero-vehicle min-w-0"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocusCapture={() => setPaused(true)}
            onBlurCapture={() => setPaused(false)}
          >
            {current && (
              <>
                <div className="home-hero-vehicle-stage">
                  <span className="home-hero-wordmark font-display" aria-hidden="true">CABSLINK</span>
                  <div className="home-hero-vehicle-track">
                    {leaving && (
                      <img
                        key={`out-${leaving.key}`}
                        src={leaving.img}
                        srcSet={leaving.srcSet}
                        sizes={HERO_VEHICLE_SIZES}
                        alt=""
                        width={1200}
                        height={750}
                        decoding="async"
                        aria-hidden="true"
                        className="home-hero-vehicle-image home-hero-vehicle-leave"
                      />
                    )}
                    <img
                      key={current.key}
                      src={current.img}
                      srcSet={current.srcSet}
                      sizes={HERO_VEHICLE_SIZES}
                      alt={`${current.name} — luxury travel vehicle`}
                      width={1200}
                      height={750}
                      decoding="async"
                      fetchPriority={active === 0 ? "high" : "auto"}
                      data-direction={dir}
                      className="home-hero-vehicle-image home-hero-vehicle-enter"
                    />
                  </div>
                </div>
              </>
            )}
          </div>

        </div>
      </section>

      {/* TRUST STRIP */}
      <section className="bg-[var(--navy)] border-y border-white/10">
        <div className="container-x py-5 sm:py-8 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-x-6 sm:gap-y-6">
          {trustStats.map((s) => (
            <div
              key={s.k}
              className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-center sm:flex-row sm:items-center sm:gap-3 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:text-left min-w-0"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full border border-[var(--gold)]/40 text-[var(--gold)] sm:size-10">
                <s.icon className="size-4 sm:size-[18px]" />
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold leading-tight text-white sm:text-sm sm:truncate">{s.k}</span>
                <span className="block text-[11px] leading-tight text-white/60 sm:text-xs sm:truncate">{s.v}</span>
              </span>
            </div>
          ))}
        </div>
      </section>



      {/* SERVICES */}
      <ServicesShowcase />

      <HomeAirportLinks />

      {/* VEHICLE CLASSES */}
      <FleetClassesSection />

      {/* HOW IT WORKS */}
      <section className="section-y bg-[var(--surface-2)]">
        <div className="container-x">
          <div className="text-center">
            <div className="flex items-center justify-center gap-3">
              <span aria-hidden className="h-px w-8 bg-[var(--gold)]" />
              <p className="eyebrow-gold text-[11px]">How It Works</p>
              <span aria-hidden className="h-px w-8 bg-[var(--gold)]" />
            </div>
            <h2 className="mt-4 font-display text-4xl md:text-5xl font-bold text-[var(--navy)] leading-[1.05]">
              Three steps to a <span className="text-[var(--gold-ink)]">premium journey.</span>
            </h2>
          </div>

          <div className="mt-16 md:mt-20 relative">
            <div
              aria-hidden
              className="hidden md:block absolute top-12 left-0 right-0 mx-auto h-[2px] w-[80%] bg-gradient-to-r from-[var(--navy)]/10 via-[var(--gold)] to-[var(--navy)]/10"
            />
            <div className="relative grid gap-12 md:grid-cols-3">
              {steps.map((s, i) => (
                <div key={s.title} className="group flex flex-col items-center text-center">
                  <div className="relative mb-8 md:mb-10">
                    <div
                      className={`grid size-24 place-items-center rounded-2xl bg-[var(--navy)] text-[var(--gold)] shadow-dark-raised transition-transform duration-500 group-hover:rotate-0 ${
                        i === 1 ? "-rotate-3" : "rotate-3"
                      }`}
                    >
                      <s.icon className="size-10" strokeWidth={1.5} />
                    </div>
                    <span className="absolute -top-3 -right-3 grid size-10 place-items-center rounded-full bg-[var(--gold)] text-[var(--gold-foreground)] font-display text-lg font-bold border-4 border-[var(--surface-2)] shadow-lg">
                      {i + 1}
                    </span>
                  </div>
                  <div className="px-4">
                    <h3 className="font-display text-xl font-bold text-[var(--navy)] transition-colors group-hover:text-[var(--gold-ink)]">
                      {s.title}
                    </h3>
                    <p className="mt-3 max-w-[260px] mx-auto text-sm leading-relaxed text-[var(--navy)]/70">
                      {s.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>


      {/* POPULAR TOURS */}
      {popularTours.length > 0 && (
      <section className="section-y bg-white">

        <div className="container-x">
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6 mb-12">
            <div className="max-w-2xl">
              <p className="eyebrow-gold text-[11px]">— Popular Tours</p>
              <h2 className="mt-4 font-display text-4xl md:text-5xl font-bold text-[var(--navy)] leading-[1.05] tracking-[-0.02em]">
                Curated journeys, <span className="text-[var(--gold-ink)]">crafted your way.</span>
              </h2>
            </div>
            <Button asChild variant="outline" className="rounded-full border-[var(--navy)]/20 text-[var(--navy)] hover:border-[var(--gold)] hover:text-[var(--gold-ink)] self-start md:self-auto">
              <Link to="/tours">Explore all tours <ArrowRight className="size-4" /></Link>
            </Button>
          </div>
        </div>

        {/* Smooth infinite marquee of featured tours */}
        <DraggableMarquee label="Popular tours" className="tour-marquee [mask-image:linear-gradient(to_right,transparent,black_5%,black_95%,transparent)]">
          <div className="tour-marquee-track flex w-max items-stretch gap-6 py-6">
            {(toursLooped ? [...popularTours, ...popularTours] : popularTours).map((t, i) => (
              <div
                key={`${t.slug}-${i}`}
                className={`flex w-[300px] shrink-0 sm:w-[330px] ${i >= popularTours.length ? "marquee-copy" : ""}`}
                aria-hidden={i >= popularTours.length || undefined}
                {...(i >= popularTours.length ? { inert: true } : {})}
              >
                <TourCard tour={t} decorative={i >= popularTours.length} />
              </div>
            ))}
          </div>
        </DraggableMarquee>


      </section>
      )}

      {/* WHY CHOOSE */}
      <section className="section-y bg-[var(--surface-2)]">
        <div className="container-x">
          {/* Header */}
          <div className="max-w-3xl mx-auto text-center mb-12 md:mb-16">
            <p className="eyebrow-gold text-[11px]">— Why Cabslink</p>
            <h2 className="mt-4 font-display text-4xl md:text-5xl font-bold text-[var(--navy)] leading-[1.05]">
              The details that <span className="text-[var(--gold-ink)]">make the difference.</span>
            </h2>
            <p className="mt-5 text-[var(--navy)]/65 leading-relaxed">
              Every journey is handled by vetted drivers, tracked flights and fixed
              pricing — so the only thing you think about is where you're going.
            </p>
          </div>

          {/* Bento feature grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
            {/* Trust card — spans 2 rows on large screens */}
            <div className="sm:col-span-2 lg:row-span-2 rounded-[28px] bg-[var(--navy)] text-white p-7 md:p-8 shadow-dark-raised flex flex-col justify-between relative overflow-hidden group">
              <div aria-hidden className="absolute -right-10 -top-10 w-48 h-48 rounded-full bg-[var(--gold)]/10 blur-3xl group-hover:bg-[var(--gold)]/15 transition-colors duration-700" />
              <div className="relative">
                <div className="flex items-center gap-2 text-[var(--gold)]">
                  <ShieldCheck className="size-5" />
                  <span className="text-xs font-semibold uppercase tracking-[0.18em]">Licensed &amp; insured</span>
                </div>
                <p className="mt-5 font-display text-3xl md:text-4xl font-semibold leading-tight">Fixed quotes, vetted UK drivers</p>
                <p className="mt-3 text-sm leading-relaxed text-white/70 max-w-sm">
                  Every journey is quoted up front, driven by a licensed private-hire driver, and on airport pickups our team tracks your flight.
                </p>

              </div>
              <div className="relative mt-8">
                <Button asChild variant="gold" className="rounded-lg">
                  <Link to="/book">Get an instant quote <ArrowRight className="size-4" /></Link>
                </Button>
              </div>
            </div>

            {features.map((f, i) => (
              <div
                key={f.title}
                className="group rounded-[24px] bg-white border border-[var(--navy)]/8 p-6 md:p-7 shadow-raised transition-all duration-300 hover:-translate-y-1 hover:shadow-raised-hover hover:border-[var(--gold)]/30"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="shrink-0 grid size-12 place-items-center rounded-2xl bg-[var(--gold)] text-[var(--gold-foreground)] transition-transform duration-300 group-hover:scale-110">
                    <f.icon className="size-5" />
                  </div>
                  <span className="font-display text-[13px] font-bold text-[var(--navy)]/15 tabular-nums">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                </div>
                <h3 className="mt-5 font-display text-lg font-semibold text-[var(--navy)]">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--navy)]/60">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Google reviews are the primary public review proof. */}
      <GoogleReviewsSection />


      {/* Coverage + airports are merged into one section above */}


      {/* CORPORATE TRAVEL */}
      <section className="section-y bg-[var(--surface-2)]">
        <div className="container-x grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 order-2 lg:order-1">
            <p className="eyebrow-gold text-[11px]">— Corporate Travel</p>
            <h2 className="mt-4 font-display text-4xl md:text-5xl font-bold text-[var(--navy)] leading-[1.05]">
              Business travel, <span className="text-[var(--gold-ink)]">handled.</span>
            </h2>
            <p className="mt-5 text-[var(--navy)]/65 leading-relaxed">
              Dedicated account management, monthly consolidated invoicing and priority
              dispatch — one executive travel programme for the whole company.
            </p>

            <ul className="mt-8 grid gap-4 sm:grid-cols-2">
              {[
                { i: Wallet, t: "Monthly invoicing" },
                { i: Users, t: "Dedicated account" },
                { i: Briefcase, t: "Business travel" },
                { i: Sparkles, t: "Priority service" },
              ].map((b) => (
                <li key={b.t} className="flex items-center gap-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-[var(--gold)]/10 border border-[var(--gold)]/30 text-[var(--navy)]">
                    <b.i className="size-4" />
                  </span>
                  <span className="text-sm font-semibold text-[var(--navy)]">{b.t}</span>
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild variant="gold" className="rounded-full">
                <Link to="/corporate-booking">Open Corporate Account <ArrowRight className="size-4" /></Link>
              </Button>
              <Button asChild variant="outline" className="rounded-full border-[var(--navy)]/20 text-[var(--navy)]">
                <Link to="/corporate-travel">How corporate accounts work</Link>
              </Button>
            </div>
          </div>

          <div className="lg:col-span-6 order-1 lg:order-2">
            <div className="relative rounded-[28px] navy-scene overflow-hidden p-10 md:p-12 min-h-[380px] flex flex-col justify-between">
              <div className="flex items-center gap-3">
                <Building2 className="size-6 text-[var(--gold)]" />
                <span className="text-[11px] uppercase tracking-[0.24em] text-white/70 font-semibold">Enterprise Ready</span>
              </div>
              <div>
                <div className="font-display text-4xl md:text-5xl font-bold text-[var(--gold)] leading-tight tracking-[-0.02em]">
                  One account.<br />Every journey.
                </div>
                <p className="mt-4 text-white/75 max-w-sm">
                  Open a Cabslink corporate account and book on invoice — single executive
                  transfers, airport runs and client visits, all on one monthly statement.
                </p>
              </div>

              <div className="flex items-center gap-4 pt-6 border-t border-white/10">
                <div className="flex items-center gap-2 text-white/80 text-xs">
                  <Mail className="size-3.5 text-[var(--gold)]" /> {SITE.email}
                </div>
                <div className="h-4 w-px bg-white/15" />
                <div className="flex items-center gap-2 text-white/80 text-xs">
                  <Phone className="size-3.5 text-[var(--gold)]" /> {SITE.phoneUK}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* DRIVE WITH US — driver / fleet partner recruitment */}
      <section className="section-y bg-white">
        <div className="container-x">
          <div className="relative overflow-hidden rounded-[28px] navy-scene p-8 md:p-12">
            <div aria-hidden className="absolute -right-16 -top-16 size-64 rounded-full bg-[var(--gold)]/10 blur-3xl" />
            <div className="relative grid lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-7">
                <p className="text-[11px] uppercase tracking-[0.24em] font-semibold text-[var(--gold)]">— Drive With Cabslink</p>
                <h2 className="mt-4 font-display text-4xl md:text-5xl font-bold text-white leading-[1.05]">
                  Are you a driver or <span className="text-[var(--gold)]">fleet partner?</span>
                </h2>
                <p className="mt-5 text-white/75 leading-relaxed max-w-xl">
                  Join our UK network and get steady premium work from a respected brand —
                  pre-booked journeys, corporate accounts and real 24/7 dispatch support.
                  Apply in two minutes and our team will be in touch within 24 hours.
                </p>
                <ul className="mt-8 grid gap-4 sm:grid-cols-2 max-w-xl">
                  {[
                    { i: Car, t: "Steady premium work" },
                    { i: Users, t: "Pre-booked passengers" },
                    { i: Briefcase, t: "Corporate & event jobs" },
                    { i: Headset, t: "24/7 driver support" },
                  ].map((b) => (
                    <li key={b.t} className="flex items-center gap-3">
                      <span className="grid size-10 place-items-center rounded-xl bg-[var(--gold)]/15 border border-[var(--gold)]/30 text-[var(--gold)]">
                        <b.i className="size-4" />
                      </span>
                      <span className="text-sm font-semibold text-white">{b.t}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-5">
                <div className="rounded-[24px] bg-white/[0.06] border border-white/10 p-7 md:p-8 backdrop-blur-sm">
                  <div className="flex items-center gap-2 text-[var(--gold)]">
                    <BadgeCheck className="size-5" />
                    <span className="text-xs font-semibold uppercase tracking-[0.18em]">Now onboarding</span>
                  </div>
                  <p className="mt-4 font-display text-2xl font-semibold text-white leading-tight">
                    Apply to join as a driver or licensed operator
                  </p>
                  <ul className="mt-5 space-y-2 text-sm text-white/70">
                    {["Valid UK PCO / private hire licence", "Modern, clean vehicle", "Right to work in the UK"].map((r) => (
                      <li key={r} className="flex gap-2"><CheckCircle2 className="size-4 shrink-0 text-[var(--gold)]" /> {r}</li>
                    ))}
                  </ul>
                  <Button asChild variant="gold" className="mt-7 w-full rounded-full">
                    <Link to="/drive-with-us">Apply to drive with us <ArrowRight className="size-4" /></Link>
                  </Button>
                  <p className="mt-3 text-center text-[11px] text-white/50">Takes ~2 minutes · Reply within 24 hours</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>


      {/* FAQ */}
      <section className="section-y bg-white">
        <div className="container-x grid lg:grid-cols-12 gap-12">
          <div className="lg:col-span-4">
            <p className="eyebrow-gold text-[11px]">— FAQ</p>
            <h2 className="mt-4 font-display text-4xl md:text-5xl font-bold text-[var(--navy)] leading-[1.05]">
              Answers, <br /><span className="text-[var(--gold-ink)]">upfront.</span>
            </h2>
            <p className="mt-5 text-[var(--navy)]/65 leading-relaxed">
              Everything you need to know before you book. Can't find your answer?
              Our dispatch team is available 24/7.
            </p>
            <a
              href={`tel:${SITE.phoneUK.replace(/\s/g, "")}`}
              className="mt-6 inline-flex items-center gap-3 text-[var(--navy)] group"
            >
              <span className="grid place-items-center size-11 rounded-full bg-[var(--gold)] text-[var(--gold-foreground)] group-hover:brightness-110 transition">
                <Phone className="size-4" />
              </span>
              <span className="text-sm">
                <span className="block text-[10px] uppercase tracking-[0.24em] text-[var(--navy)]/60">Call 24/7</span>
                <span className="font-semibold">{SITE.phoneUK}</span>
              </span>
            </a>
          </div>
          <div className="lg:col-span-8">
            <Faq />
          </div>
        </div>
      </section>

      {/* Closing CTA is rendered by SiteLayout (FinalCta) */}







    </SiteLayout>
  );
}

const faqItems = [
  { q: "Who offers airport pickups with clear fares and easy online booking?", a: "Cabslink offers fixed-price airport pickups across the UK, from our base in Edinburgh. Enter your pickup airport, destination, date and time, confirm your passengers and luggage, then choose a suitable vehicle and see the fare before booking. Getting a quote is free; the airport transfer itself is a paid service." },
  { q: "How far in advance should I book?", a: "You can book anytime — even minutes ahead — but we recommend booking at least 2 hours ahead for airport pickups." },
  { q: "Do you track my flight?", a: "Yes. Add your flight number when you book and our team will track your flight and adjust your pickup if it lands early or late." },
  { q: "Is there a meet & greet at arrivals?", a: `Yes. ${FACT_TEXT.meetGreet} ${FACT_TEXT.airportWait}` },
  { q: "What if I need to cancel?", a: `${FACT_TEXT.transferCancellation} ${FACT_TEXT.tourCancellation} See our booking & cancellation policy.` },
  { q: "How do I pay?", a: `${FACT_TEXT.payment} ${FACT_TEXT.confirmationRule}` },
  { q: "Can I pay by cash or bank transfer?", a: FACT_TEXT.payCashOrTransfer },

  { q: "Do you cover the whole UK?", a: "Yes — Edinburgh, London (Heathrow, Gatwick, Stansted, Luton, City), Manchester, Glasgow, Birmingham and 120+ UK destinations." },
];

function Faq() {
  return <FaqAccordion items={faqItems} />;
}

function FleetClassesSection() {
  // Suspense read: the route loader primes this key, so SSR and the client
  // render the same cards (no hydration mismatch, no skeleton flash).
  const { data: classes = [] } = useSuspenseQuery({
    queryKey: ["public-vehicle-classes"],
    queryFn: () => listPublicVehicleClasses(),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });

  const visible = classes.filter((c) => c.slug !== "unclassified");
  // Duplicate the list so the marquee track loops seamlessly left → right.
  const looped = useLooped();
  const track = visible.length > 0 && looped ? [...visible, ...visible] : visible;

  return (
    <section className="section-y navy-scene">
      <div className="container-x">
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div className="max-w-2xl">
            <p className="text-[11px] uppercase tracking-[0.28em] font-semibold text-[var(--gold)]">— Vehicle Classes</p>
            <h2 className="mt-4 font-display text-4xl md:text-5xl font-bold text-white leading-[1.05]">
              Book by class,<br />
              <span className="text-[var(--gold)]">travel the standard.</span>
            </h2>
            <p className="mt-4 text-white/70 text-sm max-w-xl">
              You pick a vehicle class — Executive, Luxury, Premium MPV or more. Our dispatch team allocates the exact model on the day, always from your booked class or a complimentary upgrade.
            </p>
          </div>
          <Button asChild variant="outline" className="rounded-full bg-transparent border-[var(--gold)] text-[var(--gold)] hover:bg-[var(--gold)] hover:text-[var(--gold-foreground)] hover:border-[var(--gold)] self-start md:self-auto">
            <Link to="/fleet">View all classes <ArrowRight className="size-4" /></Link>
          </Button>
        </div>

      </div>

      {/* Smooth infinite marquee of white vehicle-class cards */}
      {visible.length === 0 ? (
        <div className="container-x mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-2xl bg-white/10 animate-pulse h-[420px]" />
          ))}
        </div>
      ) : (
        <DraggableMarquee label="Vehicle classes" className="class-marquee mt-12 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]">
          <div className="class-marquee-track flex w-max items-stretch gap-5">
            {track.map((k, i) => (
              <article
                key={`${k.id}-${i}`}
                aria-hidden={i >= visible.length || undefined}
                {...(i >= visible.length ? { inert: true } : {})}
                className="group flex h-[540px] w-[280px] shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground transition-colors duration-300 hover:border-gold sm:w-[300px]"
              >


                {/* Image stage */}
                <div className="relative flex aspect-[4/3] shrink-0 items-center justify-center overflow-hidden bg-[var(--surface-2)]">
                  {(() => {
                    const img = fleetImageFor(k.slug, k.hero_image);
                    const responsiveImage: ResponsiveImage | undefined = HOME_FLEET_IMAGES[k.slug];
                    return img ? (
                      <img
                        src={responsiveImage?.src ?? img}
                        srcSet={responsiveImage?.srcSet}
                        sizes="(max-width: 639px) 235px, 251px"
                        alt={vehicleAlt(k.name, k.models)}
                        width={responsiveImage?.width ?? 520}
                        height={responsiveImage?.height ?? 312}
                        loading="lazy"
                        decoding="async"
                        className="relative z-10 max-h-[78%] max-w-[84%] w-auto h-auto object-contain transition-transform duration-500 group-hover:scale-[1.05] motion-reduce:transition-none"
                      />
                    ) : (
                      <span className="text-xs text-[var(--navy)]/70">Image coming soon</span>
                    );
                  })()}

                  <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                    {k.badge ? (
                      <span className="rounded-full bg-[var(--gold)] text-[var(--gold-foreground)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest shadow-sm">
                        {k.badge}
                      </span>
                    ) : k.featured ? (
                      <span className="rounded-full bg-[var(--gold)] text-[var(--gold-foreground)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest shadow-sm">
                        Featured
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Body */}
                <div className="flex flex-1 min-h-0 flex-col gap-3 p-5">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[var(--gold-ink)]">Vehicle Class</p>
                    {i >= visible.length ? (
                      <p className="mt-1 line-clamp-1 font-display text-xl font-semibold leading-tight text-[var(--navy)]">{k.name}</p>
                    ) : (
                      <h3 className="mt-1 line-clamp-1 font-display text-xl font-semibold leading-tight text-[var(--navy)]">{k.name}</h3>
                    )}
                    <p className="mt-2 h-10 text-sm leading-relaxed text-[var(--navy)]/70 line-clamp-2">
                      {k.short_description || k.long_description}
                    </p>
                  </div>

                  {/* Capacity */}
                  <div className="flex items-center gap-3 text-[var(--navy)]/80">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                      <Users className="size-3.5 text-[var(--gold-ink)]" /> {k.passengers} pax
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                      <Briefcase className="size-3.5 text-[var(--gold-ink)]" /> {k.large_luggage} bags
                    </span>
                  </div>

                  {/* Models */}
                  <div className="flex min-h-7 flex-wrap items-center gap-1.5" title={FACT_TEXT.modelsTypical}>
                    {k.models.length > 0 && <span className="shrink-0 text-xs text-[var(--navy)]/70">Such as</span>}
                    {k.models.slice(0, 2).map((m) => (
                      <span
                        key={m.id}
                        className="rounded-md border border-[var(--navy)]/10 bg-[var(--navy)]/5 px-2 py-1 text-xs font-medium text-[var(--navy)]/80"
                      >
                        {m.name}
                      </span>
                    ))}
                  </div>


                  {/* Footer */}
                  <div className="mt-auto flex items-center justify-between gap-3 pt-2 border-t border-[var(--navy)]/10">
                    {i >= visible.length ? (
                      <span className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--navy)]/80">View class</span>
                    ) : <Link
                      to="/fleet"
                      className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--navy)]/80 hover:text-[var(--gold-ink)] transition-colors"
                    >
                      View class
                    </Link>}
                    <Button asChild size="sm" variant="gold" className="rounded-full px-5">
                      {i >= visible.length ? <span>
                        {k.quote_on_request ? "Request quote" : "Get quote"} <ArrowRight className="size-3.5" />
                      </span> : <Link to="/book">
                        {k.quote_on_request ? "Request quote" : "Get quote"} <ArrowRight className="size-3.5" />
                      </Link>}
                    </Button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </DraggableMarquee>
      )}
    </section>

  );
}





function ServicesShowcase() {
  const [active, setActive] = useState(0);
  const current = serviceTiles[active] ?? serviceTiles[0];
  return (
    <section aria-labelledby="home-services-title" className="section-y bg-background">
      <div className="container-x">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <p className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-normal text-gold-ink">
              <span aria-hidden="true" className="h-px w-8 bg-gold" /> Our services
            </p>
            <h2 id="home-services-title" className="mt-3 font-display text-4xl font-semibold leading-tight tracking-normal text-foreground md:text-5xl">
              Where we can take you
            </h2>
          </div>
          <Button asChild variant="outline" className="shrink-0 gap-2 rounded-full border-border shadow-none">
            <Link to="/services">All services <ArrowRight className="size-4" /></Link>
          </Button>
        </div>

        <div className="mt-10 grid gap-10 lg:grid-cols-12 lg:gap-12">
          <ul className="border-t border-border lg:col-span-7">
            {serviceTiles.map((t, i) => {
              const on = i === active;
              return (
                <li key={t.name} className="border-b border-border">
                  <Link
                    to={t.to}
                    onMouseEnter={() => setActive(i)}
                    onFocus={() => setActive(i)}
                    className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 py-5 outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:gap-6"
                  >
                    <span className={`grid size-11 shrink-0 place-items-center rounded-full transition-colors duration-200 motion-reduce:transition-none ${on ? "bg-navy text-gold" : "bg-surface-2 text-gold-ink"}`}>
                      <t.icon className="size-[18px]" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h3 className={`font-display text-xl font-semibold tracking-normal transition-colors sm:text-2xl ${on ? "text-gold-ink" : "text-foreground"}`}>{t.name}</h3>
                        <span className="text-[11px] font-medium text-muted-foreground">{t.kicker}</span>
                      </div>
                      <span className="mt-1 block text-sm leading-6 text-muted-foreground">{t.desc}</span>
                    </div>
                    <ArrowRight className={`size-4 shrink-0 transition-all duration-200 motion-reduce:transition-none ${on ? "translate-x-0 text-gold-ink opacity-100" : "-translate-x-1 text-muted-foreground opacity-40"}`} aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>

          <div className="hidden lg:col-span-5 lg:block">
            <div className="sticky top-28 overflow-hidden rounded-2xl bg-muted">
              <div className="relative aspect-[4/5]">
                {serviceTiles.map((t, i) => (
                  <img
                    key={t.name}
                    src={t.portrait.src}
                    srcSet={t.portrait.srcSet}
                    sizes="(min-width: 1024px) 480px, 0px"
                    alt={t.alt}
                    aria-hidden={i !== active}
                    width={t.portrait.width}
                    height={t.portrait.height}
                    loading="lazy"
                    decoding="async"
                    className={`absolute inset-0 size-full object-cover transition-opacity duration-500 motion-reduce:transition-none ${i === active ? "opacity-100" : "opacity-0"}`}
                  />
                ))}
                <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1/3 bg-linear-to-t from-navy/85 to-transparent" />
                <p className="absolute bottom-5 left-6 right-6 font-display text-xl font-semibold text-navy-foreground">{current.name}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Edinburgh first (home base), then Scotland, then England and Wales. */
const HOME_AIRPORTS: { slug: string; name: string }[] = [
  { slug: "edinburgh-airport", name: "Edinburgh Airport" },
  { slug: "glasgow-airport", name: "Glasgow" },
  { slug: "aberdeen-airport", name: "Aberdeen" },
  { slug: "inverness-airport", name: "Inverness" },
  { slug: "heathrow-airport", name: "Heathrow" },
  { slug: "gatwick-airport", name: "Gatwick" },
  { slug: "manchester-airport", name: "Manchester" },
  { slug: "birmingham-airport", name: "Birmingham" },
  { slug: "bristol-airport", name: "Bristol" },
  { slug: "london-city-airport", name: "London City" },
  { slug: "luton-airport", name: "Luton" },
  { slug: "stansted-airport", name: "Stansted" },
  { slug: "southampton-airport", name: "Southampton" },
  { slug: "leeds-bradford-airport", name: "Leeds Bradford" },
  { slug: "newcastle-airport", name: "Newcastle" },
  { slug: "cardiff-airport", name: "Cardiff" },
];

function HomeAirportLinks() {
  return (
    <div role="region" aria-labelledby="home-airports-title" className="bg-background pb-14 md:pb-20">
      <div className="container-x">
        <div className="border-t border-border pt-10">
          <p className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-normal text-gold-ink">
            <span aria-hidden="true" className="h-px w-8 bg-gold" /> Airports we serve
          </p>
          <h2 id="home-airports-title" className="mt-3 font-display text-2xl font-semibold tracking-normal text-foreground md:text-3xl">
            Airport transfers across the UK
          </h2>
          <ul className="mt-6 flex flex-wrap gap-2.5">
            {HOME_AIRPORTS.map((a) => (
              <li key={a.slug}>
                <Link
                  to="/airports/$iata"
                  params={{ iata: a.slug }}
                  className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-gold hover:text-gold-ink"
                >
                  <Plane className="size-3.5 text-gold-ink" aria-hidden="true" />
                  {a.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
