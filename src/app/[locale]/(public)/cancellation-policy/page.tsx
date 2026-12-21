import { LegalPage, legalMetadata, type LegalPageProps } from "@/components/legal/legal-page";

// Cancellation and Refund Policy (owner 2026-12-21): the Terms' cancellation and refund sections,
// word for word, in English and Arabic (`src/lib/legal/content.ts`).

export function generateMetadata(props: LegalPageProps) {
  return legalMetadata("cancellation", props);
}

export default function CancellationPolicyPage(props: LegalPageProps) {
  return <LegalPage kind="cancellation" {...props} />;
}
