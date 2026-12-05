import { LegalPage, legalMetadata, type LegalPageProps } from "@/components/legal/legal-page";

// Privacy Policy v1.0 (owner, effective 6 November 2026), English and Arabic.

export function generateMetadata(props: LegalPageProps) {
  return legalMetadata("privacy", props);
}

export default function PrivacyPage(props: LegalPageProps) {
  return <LegalPage kind="privacy" {...props} />;
}
