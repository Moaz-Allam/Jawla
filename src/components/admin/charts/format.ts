// Number formats shared by the admin charts (client and server). Pure.

export type ValueFormat = "egp" | "count" | "percent";

const egp = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "EGP",
  maximumFractionDigits: 0,
});
const egpCompact = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "EGP",
  notation: "compact",
  maximumFractionDigits: 1,
});
const count = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const countCompact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });

/** A value in full: money arrives in piasters. */
export function formatValue(value: number, format: ValueFormat): string {
  if (format === "egp") return egp.format(value / 100);
  if (format === "percent") return percent.format(value);
  return count.format(value);
}

/** An axis tick: in full under 10,000, compact above (one style per axis). */
export function formatTick(value: number, format: ValueFormat, max: number): string {
  if (format === "percent") return percent.format(value);
  const plain = format === "egp" ? value / 100 : value;
  const top = format === "egp" ? max / 100 : max;
  if (top < 10_000) return format === "egp" ? egp.format(plain) : count.format(plain);
  return format === "egp" ? egpCompact.format(plain) : countCompact.format(plain);
}
