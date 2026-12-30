import { OFFER_SORTS, type OfferSort } from "./compare";

// The address of the traveler's offers (spec 0033 AC-12, AC-13): how they are sorted and which one is open.

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

type OffersView = { sort: OfferSort; offer?: string | null };
type Params = Record<string, string | string[] | undefined>;

export function parseOffersView(params: Params): { sort: OfferSort; offer: string | null } {
  const sort = OFFER_SORTS.find((item) => item === params.sort) ?? "newest";
  const { offer } = params;
  return { sort, offer: typeof offer === "string" && UUID.test(offer) ? offer : null };
}

/** `/custom-trips`, with only what differs from the plain page. */
export function offersPath({ sort, offer }: OffersView): string {
  const query = new URLSearchParams();
  if (sort !== "newest") query.set("sort", sort);
  if (offer) query.set("offer", offer);
  const text = query.toString();
  return `/custom-trips${text ? `?${text}` : ""}`;
}
