import type { LucideIcon } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check } from "lucide-react";
import { SiteLayout } from "@/components/site/SiteLayout";
import { PageHero, SectionHeader } from "@/components/site/PageHero";
import { FaqBand, PageBand } from "@/components/site/PageBand";
import type { ServiceCopy } from "@/lib/service-copy";
import { Button } from "@/components/ui/button";

export type SportsServiceContent = {
  eyebrow: string;
  h1: string;
  subtitle: string;
  breadcrumbLabel: string;
  image: string;
  imageAlt: string;
  intro: { title: string; body: string };
  features: { icon: LucideIcon; title: string; desc: string }[];
  venues: { title: string; venues: string[] };
  faqs: { q: string; a: string }[];
  /** Owner copy sections shown below the intro, plus the FAQ heading. */
  copy?: ServiceCopy;
  /** One contextual link to a more specific page, shown under the intro. */
  specificPage?: { lead: string; label: string; to: "/st-andrews-golf-transfers" };
};

export function SportsServicePage({ content }: { content: SportsServiceContent }) {
  return (
    <SiteLayout cta={{ heading: <>Plan your <span className="text-gold">trip</span></>, label: "Get a fixed price", trackAs: "final_cta_sports" }}>
      <PageHero
        eyebrow={content.eyebrow}
        title={content.h1}
        subtitle={content.subtitle}
        primaryLabel="Get a fixed price"
        primaryTo="/book"
        breadcrumbs={[
          { label: "Home", to: "/" },
          { label: "Services", to: "/services" },
          { label: content.breadcrumbLabel },
        ]}
      />

      <section className="section-y">
        <div className="container-x grid items-center gap-12 lg:grid-cols-2">
          <img
            src={content.image}
            alt={content.imageAlt}
            width={1280}
            height={960}
            loading="lazy"
            className="aspect-[4/3] w-full rounded-3xl object-cover shadow-[var(--shadow-elegant)] lg:order-2"
          />
          <div>
            <SectionHeader eyebrow={content.eyebrow} title={content.intro.title} subtitle={content.intro.body} />
            <ul className="mt-6 space-y-4">
              {content.features.map((f) => (
                <li key={f.title} className="flex gap-4">
                  <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--gold)]/15 text-[var(--gold-ink)]">
                    <f.icon className="size-5" />
                  </div>
                  <div>
                    <h3 className="font-display font-semibold text-[var(--navy)]">{f.title}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{f.desc}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild variant="gold" className="rounded-lg">
                <Link to="/book">Get a fixed price <ArrowRight className="size-4" /></Link>
              </Button>
              <Button asChild variant="outline" className="rounded-lg">
                <Link to="/fleet">View vehicle classes</Link>
              </Button>
            </div>
            {content.specificPage && (
              <p className="mt-6 text-sm text-muted-foreground">
                {content.specificPage.lead}{" "}
                <Link to={content.specificPage.to} className="font-semibold text-gold-ink underline underline-offset-4">{content.specificPage.label}</Link>
              </p>
            )}
          </div>
        </div>
      </section>

      {content.copy?.sections.map((sec) => (
        <PageBand key={sec.title} title={sec.title} narrow>
          <div className="space-y-4 text-base leading-relaxed text-[var(--navy)]/80">
            {sec.blocks.map((b, i) =>
              b.kind === "h3" ? (
                <h3 key={i} className="pt-4 font-display text-xl font-semibold text-[var(--navy)]">{b.text}</h3>
              ) : b.kind === "ul" ? (
                <ul key={i} className="space-y-2">
                  {b.items.map((it) => (
                    <li key={it} className="flex gap-3">
                      <Check className="mt-1 size-4 shrink-0 text-[var(--gold-ink)]" /> <span>{it}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p key={i}>{b.text}</p>
              ),
            )}
          </div>
        </PageBand>
      ))}

      <section className="bg-muted/40 section-y">
        <div className="container-x">
          <SectionHeader eyebrow="Where we travel" title={content.venues.title} />
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {content.venues.venues.map((v) => (
              <li key={v} className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-sm font-medium text-[var(--navy)] shadow-raised">
                <Check className="size-4 shrink-0 text-[var(--gold-ink)]" /> {v}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <FaqBand items={content.faqs} {...(content.copy?.faqTitle ? { title: content.copy.faqTitle } : {})} />
    </SiteLayout>
  );
}
export { sportsFaqSchema } from "@/components/site/SportsServicePage.head";
