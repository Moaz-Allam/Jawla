import { BOOKING_STATUSES } from "@/lib/bookings/status";
import { parsePage } from "./paging";

// URL state of the admin operations pages (spec 0009 AC-1, AC-4, AC-9). Pure. Invalid values are
// dropped silently; empty fields count as absent.

type Raw = Record<string, string | string[] | undefined>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REFERENCE = /^(BK-)?[0-9A-HJKMNP-TV-Z]{6}$/;

function first(raw: Raw, key: string): string | null {
  const value = raw[key];
  const text = (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
  return text === "" ? null : text;
}

function uuid(raw: Raw, key: string): string | null {
  const value = first(raw, key)?.toLowerCase() ?? null;
  return value && UUID.test(value) ? value : null;
}

/** A real calendar date `YYYY-MM-DD` (a Cairo date in these filters), else null. */
export function calendarDate(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value
    : null;
}

export const BOOKING_FILTER_STATUSES = [...BOOKING_STATUSES, "EXPIRED"] as const;
export type BookingFilterStatus = (typeof BOOKING_FILTER_STATUSES)[number];

export type BookingSearch = {
  reference: string | null;
  customer: string | null;
  agency: string | null;
  trip: string | null;
  from: string | null;
  to: string | null;
  status: BookingFilterStatus | null;
  page: number;
};

/** AC-1: a reference in any case with or without `BK-`; the customer text up to 120 characters. */
export function parseBookingSearch(raw: Raw): BookingSearch {
  const reference = first(raw, "reference")?.toUpperCase() ?? null;
  const customer = first(raw, "customer");
  const status = first(raw, "status");
  return {
    reference: reference && REFERENCE.test(reference) ? reference : null,
    customer: customer && customer.length <= 120 ? customer : null,
    agency: uuid(raw, "agency"),
    trip: uuid(raw, "trip"),
    from: calendarDate(first(raw, "from")),
    to: calendarDate(first(raw, "to")),
    status: BOOKING_FILTER_STATUSES.find((value) => value === status) ?? null,
    page: parsePage(raw.page),
  };
}

/** True when any booking filter is set (the empty state then offers "Clear filters"). */
export function hasBookingFilters(search: BookingSearch): boolean {
  return Object.entries(search).some(([key, value]) => key !== "page" && value !== null);
}

export const PAYMENT_TABS = [
  "all",
  "pending",
  "paid",
  "failed",
  "refund_pending",
  "refunded",
] as const;
export type PaymentTab = (typeof PAYMENT_TABS)[number];

/** The payment statuses each tab lists (AC-4): CREATED payments appear under Pending. */
export const PAYMENT_TAB_STATUSES: Record<PaymentTab, readonly string[] | null> = {
  all: null,
  pending: ["CREATED", "PENDING"],
  paid: ["PAID"],
  failed: ["FAILED"],
  refund_pending: ["REFUND_PENDING"],
  refunded: ["REFUNDED"],
};

export function parsePaymentsQuery(raw: Raw): { tab: PaymentTab; page: number } {
  const tab = first(raw, "tab");
  return { tab: PAYMENT_TABS.find((value) => value === tab) ?? "all", page: parsePage(raw.page) };
}

export const SETTLEMENT_STATUSES = [
  "NOT_ELIGIBLE",
  "ELIGIBLE",
  "PROCESSING",
  "SETTLED",
  "HELD",
] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

export type SettlementQuery = {
  /** Default `ELIGIBLE` (AC-9); `all` lists every status. */
  status: SettlementStatus | "all";
  agency: string | null;
  from: string | null;
  to: string | null;
  page: number;
};

export function parseSettlementQuery(raw: Raw): SettlementQuery {
  const status = first(raw, "status");
  return {
    status:
      status === "all"
        ? "all"
        : (SETTLEMENT_STATUSES.find((value) => value === status) ?? "ELIGIBLE"),
    agency: uuid(raw, "agency"),
    from: calendarDate(first(raw, "from")),
    to: calendarDate(first(raw, "to")),
    page: parsePage(raw.page),
  };
}
