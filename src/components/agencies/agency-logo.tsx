import Image from "next/image";
import { initials } from "@/lib/discovery/home";
import { mediaUrl } from "@/lib/trips/media-url";

// An agency's logo, or an initials tile on `sand` when there is none (spec 0005 AC-12, spec 0006
// AC-2, AC-4, AC-6). Always decorative: the agency's name sits beside it.

const SIZES = {
  sm: { box: "size-12 text-body", pixels: "48px" },
  md: { box: "size-14 text-h2", pixels: "56px" },
  lg: { box: "size-20 text-h2 md:size-24 md:text-h1", pixels: "96px" },
} as const;

export function AgencyLogo({
  name,
  logoPath,
  size = "sm",
}: {
  /** The name shown on the page, for the initials. */
  name: string;
  logoPath: string | null;
  size?: keyof typeof SIZES;
}) {
  const { box, pixels } = SIZES[size];
  if (logoPath) {
    return (
      <span
        className={`relative shrink-0 overflow-hidden rounded-control bg-surface ring-1 ring-ink-muted/15 ${box}`}
      >
        <Image src={mediaUrl(logoPath)} alt="" fill sizes={pixels} className="object-contain p-1" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-control bg-sand font-bold text-primary ${box}`}
    >
      {initials(name)}
    </span>
  );
}
