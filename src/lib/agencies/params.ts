import {
  DEFAULT_LINK,
  type ListingLink,
  normalizeQuery,
  parseDestination,
  parseListingPage,
  type SearchParams,
  searchWords,
} from "@/lib/discovery/params";

// The agency list's URL state (spec 0006 AC-1, AC-3): the search text and the page, normalized as the
// trip listing does (spec 0005 AC-1, AC-4), plus the owner's filters of 2026-12-05: a destination
// (`dest`, a slug in its valid shape; the page drops one with no visible trips) and "Verified providers
// only" (`verified=1`). Anything else in the address is ignored.

export type AgencyListState = {
  /** The normalized search text ("" when there is none). */
  q: string;
  /** Lowercased search words, at most `platform.searchMaxWords`. */
  words: string[];
  dest: string | null;
  verified: boolean;
  page: number;
};

export function parseAgencyListParams(params: SearchParams): AgencyListState {
  const raw = Array.isArray(params.q) ? params.q[0] : params.q;
  const q = normalizeQuery(raw);
  const verified = Array.isArray(params.verified) ? params.verified[0] : params.verified;
  return {
    q,
    words: searchWords(q),
    dest: parseDestination(params.dest),
    verified: verified === "1",
    page: parseListingPage(params.page),
  };
}

/**
 * The state as a listing link (every other part at its default), so the trip listing's query
 * builder and numbered pages serve the agency list unchanged: `?dest=...&verified=1&q=...&page=N`,
 * defaults left out.
 */
export function agencyListLink(
  state: Pick<AgencyListState, "q" | "page"> & Partial<Pick<AgencyListState, "dest" | "verified">>,
): ListingLink {
  return {
    ...DEFAULT_LINK,
    dest: state.dest ?? null,
    verified: state.verified ?? false,
    q: state.q,
    page: state.page,
  };
}
