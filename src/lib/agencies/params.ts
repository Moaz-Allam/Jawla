import {
  DEFAULT_LINK,
  type ListingLink,
  normalizeQuery,
  parseListingPage,
  type SearchParams,
  searchWords,
} from "@/lib/discovery/params";

// The agency list's URL state (spec 0006 AC-1, AC-3): the search text and the page, normalized as the
// trip listing does (spec 0005 AC-1, AC-4). Anything else in the address is ignored.

export type AgencyListState = {
  /** The normalized search text ("" when there is none). */
  q: string;
  /** Lowercased search words, at most `platform.searchMaxWords`. */
  words: string[];
  page: number;
};

export function parseAgencyListParams(params: SearchParams): AgencyListState {
  const raw = Array.isArray(params.q) ? params.q[0] : params.q;
  const q = normalizeQuery(raw);
  return { q, words: searchWords(q), page: parseListingPage(params.page) };
}

/**
 * The state as a listing link (every other part at its default), so the trip listing's query
 * builder and numbered pages serve the agency list unchanged: `?q=...&page=N`, defaults left out.
 */
export function agencyListLink(state: Pick<AgencyListState, "q" | "page">): ListingLink {
  return { ...DEFAULT_LINK, q: state.q, page: state.page };
}
