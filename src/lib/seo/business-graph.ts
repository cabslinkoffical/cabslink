/**
 * Site-wide structured data: ONE business entity
 * (@id https://cabslink.com/#business, LocalBusiness + TaxiService) and ONE
 * WebSite node with SearchAction. Emitted once from __root.tsx; every other
 * page references the business by @id and must not redeclare it.
 * Real facts only — values come from FACTS / SITE.
 */
import { SITE } from "@/lib/site";
import { FACTS } from "@/lib/site-facts";

export const BUSINESS_ID = "https://cabslink.com/#business";
export const WEBSITE_ID = "https://cabslink.com/#website";
export const SHARE_IMAGE = "https://cabslink.com/og-image.jpg";

/** Article author for team bylines: the organisation, linked to the About page. */
export const TEAM_AUTHOR = { "@type": "Organization", name: "Cabslink", url: "https://cabslink.com/about" } as const;

export function businessGraph(opts: { googleBusinessProfileUrl?: string | null } = {}) {
  const sameAs = [
    "https://www.trustpilot.com/review/cabslink.com",
    ...Object.values(SITE.social),
    "https://uk.pinterest.com/cabslink/",
    "https://x.com/Cabslink_",
    ...(opts.googleBusinessProfileUrl ? [opts.googleBusinessProfileUrl] : []),
  ];
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": ["LocalBusiness", "TaxiService"],
        "@id": BUSINESS_ID,
        name: SITE.name,
        legalName: FACTS.company.legalName,
        url: SITE.url,
        logo: "https://cabslink.com/__l5e/assets-v1/4150bb87-69a7-4e1d-bedb-54293074a958/cabslink-logo-gold.png",
        image: SHARE_IMAGE,
        email: SITE.email,
        telephone: SITE.phoneUK,
        identifier: { "@type": "PropertyValue", name: "Companies House number", value: FACTS.company.companyNumber },
        address: {
          "@type": "PostalAddress",
          streetAddress: SITE.addressParts.street,
          addressLocality: SITE.addressParts.locality,
          addressRegion: SITE.addressParts.region,
          postalCode: SITE.addressParts.postalCode,
          addressCountry: SITE.addressParts.country,
        },
        // 263a Leith Walk, EH6 8NY (owner-supplied, Nov 2026).
        geo: { "@type": "GeoCoordinates", latitude: 55.9672, longitude: -3.1762 },
        openingHoursSpecification: {
          "@type": "OpeningHoursSpecification",
          dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
          opens: "00:00",
          closes: "23:59",
        },
        priceRange: "££",
        areaServed: [
          { "@type": "City", name: "Edinburgh" },
          { "@type": "Country", name: "Scotland" },
          { "@type": "Country", name: "United Kingdom" },
        ],
        sameAs,
      },
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        name: SITE.name,
        alternateName: ["Cabs Link", "cabslink.com"],
        url: SITE.url,
        inLanguage: "en-GB",
        publisher: { "@id": BUSINESS_ID },
        potentialAction: {
          "@type": "SearchAction",
          target: "https://cabslink.com/search?q={search_term_string}",
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}
