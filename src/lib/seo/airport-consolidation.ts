/**
 * One main page per airport (owner-approved, Nov 2026): the old
 * /airport-transfers/{city} pages overlapped the /airports/{slug} pages, so
 * they permanently redirect there and every internal link uses the final URL.
 */
export const AIRPORT_PAGE_REDIRECTS: Record<string, string> = {
  "/airport-transfers/edinburgh": "/airports/edinburgh-airport",
  "/airport-transfers/glasgow": "/airports/glasgow-airport",
  "/airport-transfers/aberdeen": "/airports/aberdeen-airport",
  "/airport-transfers/inverness": "/airports/inverness-airport",
};

/** The final URL for an internal link (redirected paths resolve to their target). */
export function finalPath(path: string): string {
  return AIRPORT_PAGE_REDIRECTS[path] ?? path;
}
