import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LegalDocument } from "@/components/legal/legal-document";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { brand } from "@/config/brand";
import { routing } from "@/i18n/routing";
import { pageMetadata } from "@/lib/discovery/seo";
import { LEGAL_PATHS, legalDocument, type LegalKind } from "@/lib/legal/content";

export type LegalPageProps = { params: Promise<{ locale: string }> };

/** Title, description, canonical, and language alternates for a legal page; indexable. */
export async function legalMetadata(
  kind: LegalKind,
  { params }: LegalPageProps,
): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: `legal.${kind}` });
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: t("metaTitle", { brand: brand.name[locale] }),
    description: t("metaDescription", { brand: brand.name[locale] }),
    path: LEGAL_PATHS[kind],
    search: "",
    indexable: true,
    ogImage: null,
  });
}

/** `/terms`, `/privacy`, and `/cancellation-policy` (and `/ar/...`): the owner's document in the page language. */
export async function LegalPage({ kind, params }: { kind: LegalKind } & LegalPageProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader locale={locale} />
      <main className="flex-1">
        <LegalDocument document={legalDocument(kind, locale)} />
      </main>
      <PublicFooter locale={locale} />
    </div>
  );
}
