import { Link } from "@tanstack/react-router";
import { ArrowRight, Plane } from "lucide-react";

/**
 * /airports/edinburgh-airport is the single main Edinburgh Airport transfer
 * page. Supporting pages link up to it near the top; it links back down to them.
 */
export function MainEdinburghAirportLink() {
  return (
    <div className="border-b border-border bg-background">
      <p className="container-x flex flex-wrap items-center gap-x-2 gap-y-1 py-3 text-sm text-muted-foreground">
        <Plane className="size-4 shrink-0 text-gold-ink" aria-hidden="true" />
        <span>Booking a pickup or drop-off? See our main</span>
        <Link to="/airports/$iata" params={{ iata: "edinburgh-airport" }} className="font-semibold text-gold-ink underline underline-offset-4">
          Edinburgh Airport transfers
        </Link>
        <span>page.</span>
      </p>
    </div>
  );
}

export function EdinburghAirportGuideLinks() {
  const links = [
    { label: "Edinburgh Airport taxi prices", node: <Link to="/edinburgh-airport-taxi-prices" className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm font-semibold text-foreground hover:border-gold">Edinburgh Airport taxi prices<ArrowRight className="size-4 shrink-0 text-gold-ink" aria-hidden="true" /></Link> },
    { label: "Edinburgh Airport to city centre transfer", node: <Link to="/routes/$slug" params={{ slug: "edinburgh-airport-to-city-centre" }} className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm font-semibold text-foreground hover:border-gold">Edinburgh Airport to city centre transfer<ArrowRight className="size-4 shrink-0 text-gold-ink" aria-hidden="true" /></Link> },
    { label: "Airport to city centre: tram, bus or taxi?", node: <Link to="/guides/$slug" params={{ slug: "edinburgh-airport-to-city-centre" }} className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm font-semibold text-foreground hover:border-gold">Airport to city centre: tram, bus or taxi?<ArrowRight className="size-4 shrink-0 text-gold-ink" aria-hidden="true" /></Link> },
  ];
  return (
    <div className="bg-background pb-10 pt-2">
      <div className="container-x">
        <p className="text-[11px] font-semibold uppercase tracking-normal text-gold-ink">Plan your Edinburgh Airport journey</p>
        <ul className="mt-4 grid gap-3 md:grid-cols-3">
          {links.map((l) => <li key={l.label}>{l.node}</li>)}
        </ul>
      </div>
    </div>
  );
}
