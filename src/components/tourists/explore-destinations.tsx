import { buttonClasses } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

// Spec 0020 AC-6 (owner 2026-12-10): with no upcoming confirmed trip, My bookings and Settings offer
// "Explore destinations" (to `/destinations`).

export function ExploreDestinationsLink({ label }: { label: string }) {
  return (
    <Link href="/destinations" className={buttonClasses("primary", "w-full sm:w-fit")}>
      {label}
    </Link>
  );
}

/** My bookings: the sentence above the button, in its own card. */
export function ExploreDestinations({ text, label }: { text: string; label: string }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-card bg-muted p-5">
      <p className="text-body text-ink">{text}</p>
      <ExploreDestinationsLink label={label} />
    </div>
  );
}
