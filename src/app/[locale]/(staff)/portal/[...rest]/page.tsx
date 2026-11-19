import { notFound } from "next/navigation";

// Spec 0007 AC-1: any unknown portal address gets the portal's own 404, inside the portal frame (the
// layout's sign in routing runs first).
export default function PortalUnknownPage() {
  notFound();
}
