import { resetConsent } from "@/lib/consent";
import { FACT_TEXT } from "@/lib/site-facts";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Mail, Phone, MapPin } from "lucide-react";
import { Logo } from "./Logo";
import { SITE } from "@/lib/site";
import { GOOGLE_PROFILE_URL } from "@/lib/google-reviews.functions";
import { SOCIALS } from "@/lib/social";

const services = [
  { to: "/airport-transfers", label: "Airport Transfers" },
  { to: "/vip-transfers", label: "VIP Transfers" },
  { to: "/corporate-travel", label: "Corporate Travel" },
  { to: "/tours", label: "Tours & Trips" },
  { to: "/fleet", label: "Our Fleet" },
  { to: "/drive-with-us", label: "Drive With Us" },
];

const links = [
  { to: "/", label: "Home" },
  { to: "/about", label: "About Us" },
  { to: "/services", label: "Services" },
  { to: "/travel-solutions", label: "Travel Solutions" },
  { to: "/areas", label: "Areas We Cover" },
  { to: "/routes", label: "Popular Routes" },
  { to: "/reviews", label: "Reviews" },
  { to: "/corporate-booking", label: "Corporate Booking" },
  { to: "/faq", label: "FAQs" },
  { to: "/manage-booking", label: "Manage booking" },
  { to: "/contact", label: "Contact" },
  { to: "/book", label: "Book Now" },
];

/** Main booking pages, so footer links favour them over policy pages. */
const popular = [
  { to: "/airports/$iata", params: { iata: "edinburgh-airport" }, label: "Edinburgh Airport transfers" },
  { to: "/airports/$iata", params: { iata: "glasgow-airport" }, label: "Glasgow Airport transfers" },
  { to: "/airports/$iata", params: { iata: "heathrow-airport" }, label: "Heathrow transfers" },
  { to: "/edinburgh-chauffeur", label: "Edinburgh chauffeur" },
  { to: "/private-hire", label: "Private hire" },
  { to: "/tours", label: "Private tours of Scotland" },
  { to: "/corporate-travel", label: "Corporate travel" },
  { to: "/minibus-hire", label: "Minibus hire" },
  { to: "/golf-transfers", label: "Golf transfers" },
] as const;

const legal = [
  { to: "/privacy", label: "Privacy Policy" },
  { to: "/terms", label: "Terms & Conditions" },
  { to: "/cookies", label: "Cookie Policy" },
  { to: "/booking-policy", label: "Booking & Cancellation" },
  { to: "/refund-policy", label: "Refund Policy" },
  { to: "/accessibility", label: "Accessibility" },
  { to: "/image-credits", label: "Image Credits" },
];

export function Footer() {
  return (
    <footer className="navy-scene">

      <div className="container-x pt-14 pb-16 grid gap-12 md:grid-cols-2 lg:grid-cols-5">

        <div>
          <Logo variant="gold" priority={false} />
          <p className="mt-4 text-sm text-navy-foreground/70 max-w-xs">
            Premium UK airport transfers and airport travel services — punctual,
            professional and effortlessly comfortable, around the clock.
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--gold)]">Quick Links</h3>
          <ul className="mt-5 space-y-1 text-sm text-navy-foreground/75 md:space-y-3">
            {links.map(l => (
              <li key={l.to}>{l.to.includes("#") ? (
                <a href={l.to} className="inline-flex min-h-11 items-center hover:text-[var(--gold)] md:min-h-0">{l.label}</a>
              ) : (
                <Link to={l.to} className="inline-flex min-h-11 items-center hover:text-[var(--gold)] md:min-h-0">{l.label}</Link>
              )}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--gold)]">Popular</h3>
          <ul className="mt-5 space-y-1 text-sm text-navy-foreground/75 md:space-y-3">
            {popular.map((p) => (
              <li key={p.label}><Link to={p.to} params={"params" in p ? p.params : undefined} className="inline-flex min-h-11 items-center hover:text-[var(--gold)] md:min-h-0">{p.label}</Link></li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--gold)]">Services</h3>
          <ul className="mt-5 space-y-1 text-sm text-navy-foreground/75 md:space-y-3">
            {services.map(s => (
              <li key={s.to}><Link to={s.to} className="inline-flex min-h-11 items-center hover:text-[var(--gold)] md:min-h-0">{s.label}</Link></li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--gold)]">Contact</h3>
          <ul className="mt-5 space-y-4 text-sm text-navy-foreground/80">
            <li className="flex gap-3"><MapPin className="size-4 shrink-0 mt-0.5 text-[var(--gold)]" /><span>{SITE.address}</span></li>
            <li className="flex gap-3"><Phone className="size-4 shrink-0 mt-0.5 text-[var(--gold)]" /><div><a href={`tel:${SITE.phoneUK.replace(/\s/g,"")}`} className="flex min-h-10 items-center hover:text-[var(--gold)] md:min-h-0">{SITE.phoneUK}</a></div></li>
            <li className="flex gap-3"><Mail className="size-4 shrink-0 mt-0.5 text-[var(--gold)]" /><a href={`mailto:${SITE.email}`} className="inline-flex min-h-10 items-center hover:text-[var(--gold)] md:min-h-0">{SITE.email}</a></li>
          </ul>
          <h3 className="mt-8 text-sm font-semibold uppercase tracking-wider text-[var(--gold)]">
            Follow Cabslink
          </h3>
          <ul className="mt-4 space-y-2">
            {SOCIALS.map(({ key, label, handle, url, Icon }) => (
              <li key={key}>
                <a
                  href={url}
                  aria-label={`${label} — ${handle}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center gap-3 rounded-full border border-navy-foreground/15 px-3 py-2 transition-colors hover:border-[var(--gold)]"
                >
                  <span className={`grid size-9 shrink-0 place-items-center rounded-full text-navy-foreground shadow-md transition-transform group-hover:scale-110 social-icon-${key}`}>
                    <Icon className="size-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-display text-sm font-semibold text-navy-foreground/85">{label}</span>
                    <span className="block truncate text-xs text-navy-foreground/70">{handle}</span>
                  </span>
                  <ArrowUpRight className="size-4 shrink-0 text-navy-foreground/60 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--gold)]" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="border-t border-navy-foreground/10">
        <div className="container-x py-5 flex flex-col gap-4 text-xs text-navy-foreground/60">
          <p>{FACT_TEXT.companyLine}</p>
          <ul className="flex flex-wrap justify-center gap-x-5 gap-y-2">
            {legal.map(l => (
              <li key={l.to}><Link to={l.to} className="inline-flex min-h-10 items-center hover:text-[var(--gold)] md:min-h-0">{l.label}</Link></li>
            ))}
            <li>
              <button
                type="button"
                onClick={() => resetConsent()}
                className="inline-flex min-h-10 items-center hover:text-[var(--gold)] md:min-h-0"
              >
                Cookie settings
              </button>
            </li>
          </ul>
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <p>© {new Date().getFullYear()} Cabslink. All rights reserved.</p>
            <a
              href={GOOGLE_PROFILE_URL}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex min-h-6 items-center hover:text-[var(--gold)]"
            >
              Reviews on Google
            </a>
            <p>Edinburgh · London · UK Wide</p>
          </div>

        </div>
      </div>
    </footer>
  );
}
