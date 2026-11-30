import { normalizeHead } from "@/lib/seo/page-head";
import { createFileRoute } from "@tanstack/react-router";
import { Target, Clock, Luggage, MapPin } from "lucide-react";
import { SportsServicePage, type SportsServiceContent } from "@/components/site/SportsServicePage";
import { sportsFaqSchema } from "@/components/site/SportsServicePage.head";
import { parseServiceCopy, mergeFaqs } from "@/lib/service-copy";
import { SPORTS_SERVICE_COPY } from "@/content/sports-service-copy";
import golfImg from "@/assets/services/golf.jpg";

const TITLE = "Golf Transfers Scotland — St Andrews & Courses | Cabslink";
const DESC =
  "Private golf transfers across Scotland. Door-to-door travel to St Andrews, Carnoustie, Turnberry and Gleneagles, with room for clubs and fixed pricing.";

const URL = "https://cabslink.com/golf-transfers";

const faqs = [
  { q: "Is there room for golf clubs?", a: "Yes. We match your group to a vehicle class with dedicated space for full-size golf bags, trolleys and luggage — tell us the number of bags when you book." },
  { q: "Can you cover multi-course golf itineraries?", a: "We regularly run multi-day golf tours across the East Neuk, Ayrshire and the Highlands, with the same driver for the whole trip where possible." },
  { q: "Do you collect from the airport?", a: "Yes. We meet flights at Edinburgh, Glasgow, Aberdeen, Prestwick and Dundee, then travel straight to your course or hotel. Add your flight number when you book and our team will track your flight and adjust your pickup if it lands early or late." },
];

const copy = parseServiceCopy(SPORTS_SERVICE_COPY["/golf-transfers"]);
const allFaqs = mergeFaqs(faqs, copy.faqs);

const content: SportsServiceContent = {
  eyebrow: "Golf transfers",
  h1: "Golf transfers to Scotland's finest courses.",
  subtitle: "Travel to St Andrews, Carnoustie, Turnberry and Gleneagles in a vehicle with proper space for clubs, bags and your group.",
  breadcrumbLabel: "Golf Transfers",
  image: golfImg,
  imageAlt: "Swilcan Bridge and the R&A Clubhouse on the Old Course, St Andrews",
  intro: {
    title: "Golf travel built around tee times",
    body: "Your driver plans around the first tee, not the traffic report. Fixed prices, generous club space and local knowledge of every approach road and clubhouse entrance.",
  },
  features: [
    { icon: Luggage, title: "Space for clubs", desc: "Estates, MPVs and vans sized for full golf bags and cases." },
    { icon: Clock, title: "Tee-time punctuality", desc: "Pickups timed to arrive comfortably before your first tee." },
    { icon: MapPin, title: "Course knowledge", desc: "Drivers who know clubhouse entrances, ranges and drop-off points." },
    { icon: Target, title: "Multi-course itineraries", desc: "One driver across several days and several courses." },
  ],
  venues: {
    title: "Courses and regions we cover",
    venues: ["St Andrews (Old Course)", "Carnoustie Golf Links", "Trump Turnberry", "Gleneagles", "Royal Troon", "Muirfield", "Kingsbarns", "Castle Stuart", "Royal Dornoch"],
  },
  faqs: allFaqs,
  copy,
  specificPage: { lead: "Heading to the Old Course or Kingsbarns? Timings, bag space and multi-course plans are on our", label: "St Andrews golf transfers page", to: "/st-andrews-golf-transfers" },
};

export const Route = createFileRoute("/golf-transfers")({
  head: () => normalizeHead({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: URL },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: URL }],
    scripts: [{ type: "application/ld+json", children: JSON.stringify(sportsFaqSchema(allFaqs)) }],
  }),
  component: () => <SportsServicePage content={content} />,
});
