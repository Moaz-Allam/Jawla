import { pageWindow } from "@/lib/pagination";

// Numbered paging for admin lists (spec 0002 AC-13): 50 per page, `?page=N`, exact totals.

export { pageWindow };

export const PAGE_SIZE = 50;

/** `?page=N` → a page number of at least 1; anything else → 1. */
export function parsePage(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

/** Inclusive row range for PostgREST `.range(from, to)`. */
export function pageRange(page: number, size = PAGE_SIZE): { from: number; to: number } {
  const from = (page - 1) * size;
  return { from, to: from + size - 1 };
}

export function pageCount(total: number, size = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}
