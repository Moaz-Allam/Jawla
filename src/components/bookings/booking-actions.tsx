"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";

// Spec 0004 AC-28: Share opens the phone's share sheet with the booking link (view only); where there
// is no share sheet it copies the link. Save as PDF opens the print dialog (the page has a print
// layout). Hidden when printing.

export function BookingActions({ url, reference }: { url: string; reference: string }) {
  const t = useTranslations("booking");
  const [copied, setCopied] = useState(false);

  async function share() {
    const title = t("shareTitle", { reference });
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        // Closing the share sheet is not an error worth a fallback.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 print:hidden">
      <Button variant="primary" onClick={share}>
        {t("share")}
      </Button>
      <Button variant="secondary" onClick={() => window.print()}>
        {t("print")}
      </Button>
      <p role="status" className="text-small font-semibold text-success">
        {copied ? t("copied") : ""}
      </p>
    </div>
  );
}
