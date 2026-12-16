/**
 * The shipping page hands customers a `/track?ref=<order reference>` link.
 * Keeping the parse pure lets the unit suite prove the handoff without
 * rendering the page or waiting on PostgREST.
 */
export function trackingRefFromSearch(search: string): string {
  return (new URLSearchParams(search).get("ref") ?? "").trim();
}
