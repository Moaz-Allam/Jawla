import { LegalPage, legalMetadata, type LegalPageProps } from "@/components/legal/legal-page";

// Customer Terms and Conditions v1.5 (owner; v1.2 effective 6 November 2026, section 7 updated 22 December 2026, sections 10.1 and 10.2 added 30 December 2026), English and Arabic.

export function generateMetadata(props: LegalPageProps) {
  return legalMetadata("terms", props);
}

export default function TermsPage(props: LegalPageProps) {
  return <LegalPage kind="terms" {...props} />;
}
