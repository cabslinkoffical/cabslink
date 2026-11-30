import { RelatedLinks } from "@/components/site/RelatedLinks";
import { FACT_TEXT } from "@/lib/site-facts";
import { normalizeHead } from "@/lib/seo/page-head";
import { EdinburghAirportGuideLinks } from "@/components/site/EdinburghAirportLinks";
import { createFileRoute, Link, notFound, redirect } from "@tanstack/react-router";
import { safeJsonLd } from "@/lib/safe-json-ld";
import { Plane, MapPin, Clock, ShieldCheck, ArrowRight, Check } from "lucide-react";
import { SiteLayout } from "@/components/site/SiteLayout";
import { LocalPageHero } from "@/components/site/LocalPageHero";
import { AirportMapSection } from "@/components/site/AirportMapSection";
import { defaultLocalImage } from "@/lib/local-page";
import { getPublicSeoPageByPath } from "@/lib/seo-public.functions";
import { getRelatedSeoLinks } from "@/lib/seo-related.functions";
import { SeoPageRenderer } from "@/components/seo/SeoPageRenderer";
import { buildSeoHead } from "@/components/seo/SeoPageRenderer.head";
import { listDestinationsByType, type Destination } from "@/lib/destinations.functions";
import { DirectAnswer } from "@/components/seo/DirectAnswer";
import { guideFor } from "@/content/place-guides";
import { SectionHeader } from "@/components/site/PageHero";
import { FaqBand } from "@/components/site/PageBand";
import { PlaceGuideBlock } from "@/components/seo/PlaceGuideBlock";
import { getRouteFares } from "@/lib/seo/route-fares.functions";
import { airportFaqFor } from "@/content/airport-faqs";
import { faqSchema } from "@/components/seo/schema";
import { regionSlug } from "@/lib/seo/region-content";

const ORIGIN = "https://cabslink.com";

export const Route = createFileRoute("/airports/$iata")({
  loader: async ({ params }) => {
    const key = params.iata.toLowerCase();

    // 1) Try CMS SEO page first (published rich page).
    // The guide's fare tables are code-defined, so start them alongside the
    // page lookup rather than after it.
    const guide = guideFor(`/airports/${key}`);
    const faresP = guide?.routeSlugs?.length
      ? Promise.all(
          guide.routeSlugs.map(async (slug) => ({
            slug,
            table: await getRouteFares({ data: { slug } }).catch(() => null),
          })),
        )
      : Promise.resolve([]);
    faresP.catch(() => null);
    const page = await getPublicSeoPageByPath({ data: { path: `/airports/${key}` } }).catch(() => null);
    if (page) {
      const [related, guideFares] = await Promise.all([
        getRelatedSeoLinks({
          data: { entityType: page.primary_entity_type as any, entityId: page.primary_entity_id },
        }).catch(() => null),
        faresP,
      ]);
      return { mode: "cms" as const, page, related, guideFares };
    }

    // 2) Resolve destination row: match by slug OR by meta.iata (case-insensitive).
    const airports: Destination[] = await listDestinationsByType({ data: { type: "airport", tiers: [1, 2, 3] } }).catch(() => [] as Destination[]);
    const matched =
      airports.find((a: Destination) => a.slug === key) ??
      airports.find((a: Destination) => ((a.meta?.iata as string | undefined) ?? "").toLowerCase() === key) ??
      null;

    if (!matched) throw notFound();
    // IATA-code URLs (e.g. /airports/edi) duplicated the canonical slug page.
    // Send a single-hop 301 so only one URL per airport returns HTTP 200.
    if (matched.slug !== key) {
      throw redirect({ to: "/airports/$iata", params: { iata: matched.slug }, statusCode: 301, throw: true });
    }
    return { mode: "detail" as const, airport: matched, airports };
  },
  head: ({ loaderData }) => {
    if (loaderData?.mode === "cms") {
      const head = buildSeoHead(loaderData.page, ORIGIN, loaderData.related);
      const faqs = airportFaqFor(loaderData.page.path);
      const hasCmsFaq = loaderData.page.sections.some((s) => s.section_type === "faqs");
      if (!faqs.length || hasCmsFaq) return head;
      return {
        ...head,
        scripts: [...(head.scripts ?? []), { type: "application/ld+json", children: safeJsonLd(faqSchema(faqs)) }],
      };
    }
    if (loaderData?.mode === "detail") {
      const a = loaderData.airport;
      const iata = (a.meta?.iata as string | undefined) ?? "";
      const name = a.display_name ?? a.name;
      const title = `${name}${iata && !name.includes(iata) ? ` (${iata})` : ""} Transfers — Fixed-Fare Airport Taxi | Cabslink`;

      const desc = `Private transfers to and from ${name}. Fixed prices, meet & greet, flight tracking, 24/7 dispatch across the UK.`;
      const canonical = `${ORIGIN}/airports/${a.slug}`;
      const image = (a as { hero_image_url?: string | null }).hero_image_url || null;
      return normalizeHead({
        meta: [
          { title },
          { name: "description", content: desc },
          { property: "og:title", content: title },
          { property: "og:description", content: desc },
          { property: "og:url", content: canonical },
          { property: "og:type", content: "website" },
          { name: "twitter:card", content: image ? "summary_large_image" : "summary" },
          { name: "twitter:title", content: title },
          { name: "twitter:description", content: desc },
          ...(image
            ? [
                { property: "og:image", content: image },
                { name: "twitter:image", content: image },
              ]
            : []),
        ],
        links: [{ rel: "canonical", href: canonical }],
      });
    }

    return normalizeHead({ meta: [{ title: "Airport not found" }, { name: "robots", content: "noindex" }] });
  },
  component: AirportPage,
  notFoundComponent: () => (
    <SiteLayout>
      <section className="container-x py-24 text-center">
        <h1 className="text-3xl font-bold text-[var(--navy)]">Page not found</h1>
        <p className="mt-3 text-[var(--navy)]/70">We could not find this airport page. Browse all UK airports or get a fixed-price quote in seconds.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link to="/book" className="rounded-full bg-[var(--gold)] px-6 py-3 font-semibold text-[var(--navy)]">Get an instant quote</Link>
          <Link to="/airports" className="rounded-full border border-[var(--navy)]/20 px-6 py-3 font-semibold text-[var(--navy)]">All UK airports</Link>
        </div>
      </section>
    </SiteLayout>
  ),
  errorComponent: ({ error }) => (
    <SiteLayout>
      <section className="container-x py-24 text-center">
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="text-[var(--navy)]/70 mt-2">{error instanceof Error ? error.message : String(error)}</p>
      </section>
    </SiteLayout>
  ),
});

function AirportPage() {
  const data = Route.useLoaderData();
  const cmsAirportKey = Route.useParams().iata.toLowerCase();
  if (data.mode === "cms") {
    return (
      <>
        <SeoPageRenderer
          page={data.page}
          related={data.related}
          appendix={(() => {
            const guide = guideFor(`/airports/${cmsAirportKey}`);
            const faqs = data.page.sections.some((s) => s.section_type === "faqs")
              ? []
              : airportFaqFor(data.page.path);
            return (
              <>
                {cmsAirportKey === "edinburgh-airport" ? <EdinburghAirportGuideLinks /> : null}
                {guide ? <PlaceGuideBlock guide={guide} fares={data.guideFares} /> : null}
                <FaqBand items={faqs} />
              </>
            );
          })()}
        />
      </>
    );
  }

  const { airport, airports } = data;
  const iata = (airport.meta?.iata as string | undefined) ?? "";
  const name = airport.display_name ?? airport.name;
  const shortName = airport.short_name ?? airport.name.replace(/ Airport$/, "");
  const cityLine = [airport.town, airport.council, airport.region].filter(Boolean).join(", ");
  const others = airports.filter((a: Destination) => a.id !== airport.id).slice(0, 12);

  const features = [
    { icon: Plane, title: "Flight tracking", desc: "Add your flight number when you book and our team will track your flight and adjust your pickup if it lands early or late." },
    { icon: ShieldCheck, title: "Meet & greet", desc: "Add it to any booking for a small extra charge — your driver waits inside the terminal with a name board." },
    { icon: Clock, title: "24/7 dispatch", desc: "Book any airport transfer, any hour of the day, with a fixed price shown before you book." },
    { icon: MapPin, title: "Door-to-door service", desc: "From terminal to your hotel, office or home address anywhere in the UK." },
  ];

  return (
    <SiteLayout cta={{ heading: <>Book your <span className="text-gold">{shortName}</span> transfer</>, label: `Get a price for ${shortName}`, href: "#booking", trackAs: "final_cta_airport", subtitle: "Your journey details are already in the booking form above. Check the fixed price before you pay, or call our team any time." }}>
      <LocalPageHero
        breadcrumbs={[
          { name: "Home", href: "/" },
          { name: "Airports", href: "/airports" },
          ...(airport.region ? [{ name: airport.region, href: `/areas/region/${regionSlug(airport.region)}` }] : []),
          { name: shortName, href: `/airports/${airport.slug}` },
        ]}
        eyebrow="Airport Transfers"
        title={shortName}
        titleAccent="Transfers"
        subtitle={`Book a private, fixed-price transfer to or from ${name}. Flight tracking, optional meet & greet and 24/7 dispatch across the UK.`}
        facts={[
          ...(iata ? [{ label: "IATA", value: iata }] : []),
          ...(cityLine ? [{ label: "Location", value: cityLine }] : []),
        ]}
        prefill={{ pickup: name }}
        showMap={false}
        mapFocus={
          typeof airport.lat === "number" && typeof airport.lng === "number"
            ? { lat: airport.lat, lng: airport.lng, label: name }
            : null
        }
        image={(airport as { hero_image_url?: string | null }).hero_image_url ?? defaultLocalImage("airport")}
        imageAlt={`Cabslink ${name} transfers`}
        imageCaption={`${shortName} · airport transfers`}
        intro={{
          eyebrow: "What's included",
          heading: `${shortName} transfers at a glance`,
          body: (
            <DirectAnswer
              className="!border-0 !bg-transparent !p-0"
              sentences={[
            `Cabslink runs pre-booked private transfers to and from ${name}${iata ? ` (${iata})` : ""}${cityLine ? ` in ${cityLine}` : ""}.`,
            `Fares are fixed before you travel, and meet and greet is available on every booking for a small extra charge: your driver waits in arrivals with a name board.`,
              ]}
              updated={(airport as { updated_at?: string | null }).updated_at ?? null}
            />
          ),
          details: features.map((f) => ({ icon: f.icon, value: f.title, note: f.desc })),
        }}
      />

      {airport.slug === "edinburgh-airport" && <EdinburghAirportGuideLinks />}

      {/* How it works */}
      <section className="section-y bg-[var(--surface-2)]">
        <div className="container-x">
          <SectionHeader eyebrow="How it works" title={`Book ${shortName} transfers in three steps`} />
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {[
              { n: "01", t: "Enter your details", d: "Pick your date, time and drop-off address. Get a fixed price instantly." },
              { n: "02", t: "Confirm your ride", d: "Choose vehicle class and add extras like meet & greet or child seats." },
              { n: "03", t: "Meet your driver", d: `Your driver greets you inside ${shortName}'s arrivals hall. ${FACT_TEXT.flightTracking}` },
            ].map((s) => (
              <div key={s.n} className="rounded-2xl bg-card p-6 border border-border shadow-raised">
                <p className="font-mono text-xs text-[var(--gold-ink)] tracking-widest">{s.n}</p>
                <h3 className="mt-3 font-display text-xl font-semibold text-[var(--navy)]">{s.t}</h3>
                <p className="mt-2 text-sm text-[var(--navy)]/70">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Popular use cases */}
      <section className="section-y">
        <div className="container-x">
          <SectionHeader eyebrow="Who we drive" title={`${shortName} transfers for every kind of traveller`} />
          <ul className="mt-8 grid gap-3 md:grid-cols-2">
            {[
              "Business travellers needing quiet, on-time executive travel",
              "Families with luggage, prams and child seats sorted in advance",
              "Cruise passengers connecting to and from UK cruise ports",
              "Groups of up to 8 per vehicle, with multiple vehicles for larger parties",
              "Event guests and group parties with coordinated pickups",
              "VIP clients requiring discreet meet & greet and NDA drivers",
            ].map((line) => (
              <li key={line} className="flex items-start gap-3 rounded-xl border border-[var(--navy)]/10 bg-card p-4">
                <Check className="size-5 text-[var(--gold-ink)] flex-none" />
                <span className="text-sm text-[var(--navy)]">{line}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Other airports */}
      {others.length > 0 && (
        <section className="section-y bg-[var(--surface-2)]">
          <div className="container-x">
            <div className="flex items-end justify-between gap-6 flex-wrap mb-8">
              <SectionHeader eyebrow="More airports" title="Other UK airports we cover" />
              <Link
                to="/airports"
                className="rounded-full border border-[var(--navy)]/20 px-5 py-2.5 text-sm font-semibold text-[var(--navy)] hover:border-[var(--gold)]"
              >
                View all airports <ArrowRight className="size-3 inline-block" />
              </Link>
            </div>
            <div className="grid gap-3 grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {others.map((a: Destination) => {
                const oi = (a.meta?.iata as string | undefined) ?? "";
                return (
                  <Link
                    key={a.id}
                    to="/airports/$iata"
                    params={{ iata: a.slug }}
                    className="rounded-xl border border-[var(--navy)]/10 bg-card p-4 hover:border-[var(--gold)]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[var(--navy)]">
                        {a.short_name ?? a.name.replace(/ Airport$/, "")}
                      </span>
                      {oi && <span className="font-mono text-[10px] text-[var(--navy)]/70">{oi}</span>}
                    </div>
                    {a.region && <span className="mt-1 block text-xs text-[var(--navy)]/60">{a.region}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      )}


      <RelatedLinks center={typeof airport.lat === "number" && typeof airport.lng === "number" ? { lat: airport.lat, lng: airport.lng } : null} />

      {/* JSON-LD */}
      <AirportMapSection focus={
        typeof airport.lat === "number" && typeof airport.lng === "number"
          ? { lat: airport.lat, lng: airport.lng, label: name }
          : null
      } />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd({
            "@context": "https://schema.org",
            "@type": "Airport",
            name,
            iataCode: iata || undefined,
            address: cityLine ? { "@type": "PostalAddress", addressLocality: airport.town, addressRegion: airport.region, addressCountry: "GB" } : undefined,
            geo: airport.lat && airport.lng ? { "@type": "GeoCoordinates", latitude: airport.lat, longitude: airport.lng } : undefined,
          }),
        }}
      />
    </SiteLayout>
  );
}
