import type { ReactNode } from "react";
import { PublicSurface } from "@/components/public/public-surface";

// Every customer page (home, discovery, trip, compare, checkout, booking, legal): the public surface
// of spec 0013. Route groups change no address.
export default function PublicLayout({ children }: { children: ReactNode }) {
  return <PublicSurface>{children}</PublicSurface>;
}
