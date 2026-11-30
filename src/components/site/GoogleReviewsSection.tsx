import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ExternalLink } from "lucide-react";
import { googleReviewsQuery } from "@/lib/google-reviews-query";
import { GOOGLE_PROFILE_URL } from "@/lib/google-reviews.functions";
import { GoogleReviewStars } from "./GoogleReviewStars";
import { TrustpilotStars } from "./TrustpilotMark";
import { TestimonialCard, type TestimonialColumnItem } from "@/components/ui/testimonials-columns-1";
import { uniqueReviews } from "@/lib/unique-reviews";
import { TRUSTPILOT } from "@/lib/trustpilot";
import { useLooped } from "@/hooks/use-looped";

/** One endless row: the track holds two copies, the second hidden from assistive tech. */
function ReviewRow({ items, direction, label }: { items: TestimonialColumnItem[]; direction: "ltr" | "rtl"; label: string }) {
  const looped = useLooped();
  if (items.length === 0) return null;
  // Each half of the track must be wider than the screen for a seamless loop.
  const sets = Math.max(1, Math.ceil(8 / items.length));
  return (
    <div className="review-marquee" role="region" aria-label={label}>
      <div className={`review-marquee-track ${direction === "ltr" ? "review-marquee-ltr" : "review-marquee-rtl"}`}>
        {Array.from({ length: looped ? sets * 2 : 1 }, (_, set) =>
          items.map((item, index) => (
            <TestimonialCard key={`${set}-${item.name}-${index}`} item={item} copy={set > 0} className="w-[300px] shrink-0 sm:w-[340px]" />
          )),
        )}
      </div>
    </div>
  );
}

export function GoogleReviewsSection() {
  const { data, isPending } = useQuery(googleReviewsQuery);
  const hasRating = data && data.reviewCount > 0;
  const googleItems: TestimonialColumnItem[] = uniqueReviews((data?.reviews ?? []).filter((r) => r.excerpt?.trim())).map((review) => ({
    text: `“${review.excerpt}”`,
    name: review.author,
    role: `Google · ${review.dateLabel}`,
    href: review.url,
    meta: <GoogleReviewStars rating={review.stars} />,
  }));
  const trustpilotItems: TestimonialColumnItem[] = TRUSTPILOT.reviews.filter((r) => r.excerpt?.trim()).map((review) => ({
    text: `“${review.excerpt}”`,
    name: review.author,
    role: `Trustpilot · ${review.date}`,
    href: TRUSTPILOT.profileUrl,
    meta: <TrustpilotStars rating={review.stars} size="sm" />,
  }));
  return (
    <section className="section-y bg-background" aria-labelledby="google-reviews-heading">
      <div className="container-x">
        <div className="mx-auto max-w-[640px] text-center">
          <p className="text-xs font-semibold uppercase text-primary">Independent Reviews</p>
          <h2 id="google-reviews-heading" className="mt-6 font-display text-4xl font-bold text-foreground md:text-5xl">Cabslink reviews on Google &amp; Trustpilot.</h2>
          <p className="mt-4 text-sm text-muted-foreground md:text-base">Real reviews from our Google Business Profile and Trustpilot page.</p>
          <div className="mt-8 flex flex-wrap items-start justify-center gap-10">
            {hasRating ? (
              <div className="space-y-2">
                <p className="font-display text-4xl font-bold text-foreground">{data.rating.toFixed(1)} <span className="text-xl text-muted-foreground">/ 5</span></p>
                <GoogleReviewStars rating={data.rating} />
                <p className="text-sm text-muted-foreground">{data.reviewCount} reviews on Google</p>
              </div>
            ) : <p className="text-sm text-muted-foreground" role="status">{isPending ? "Loading Google reviews…" : "Read customer reviews on Google."}</p>}
            <div className="space-y-2">
              <p className="font-display text-4xl font-bold text-foreground">{TRUSTPILOT.rating.toFixed(1)} <span className="text-xl text-muted-foreground">/ 5</span></p>
              <TrustpilotStars rating={TRUSTPILOT.rating} size="sm" />
              <p className="text-sm text-muted-foreground">{TRUSTPILOT.reviewCount} reviews on Trustpilot</p>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-10 space-y-6">
        <ReviewRow items={googleItems} direction="ltr" label="Google reviews" />
        <ReviewRow items={trustpilotItems} direction="rtl" label="Trustpilot reviews" />
      </div>
      <div className="container-x mt-8 flex flex-wrap items-center justify-center gap-6">
        <a href={data?.profileUrl ?? GOOGLE_PROFILE_URL} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-2 text-sm font-semibold text-foreground underline decoration-primary underline-offset-4">Read reviews on Google <ExternalLink className="size-4" /></a>
        <a href={TRUSTPILOT.profileUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-2 text-sm font-semibold text-foreground underline decoration-primary underline-offset-4">Read reviews on Trustpilot <ExternalLink className="size-4" /></a>
        <Link to="/reviews" className="inline-flex items-center gap-2 text-sm font-semibold text-foreground underline decoration-primary underline-offset-4">All customer reviews <ArrowUpRight className="size-4" /></Link>
      </div>
    </section>
  );
}
