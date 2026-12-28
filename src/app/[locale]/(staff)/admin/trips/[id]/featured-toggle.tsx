"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { useRouter } from "@/i18n/navigation";
import { setTripFeatured } from "@/lib/trips/standard/actions";
import { useActionError } from "../../use-action-error";

/** Spec 0031: a standard trip has no editor to save the flag with, so it saves by itself. */
export function FeaturedToggle({ tripId, featured }: { tripId: string; featured: boolean }) {
  const t = useTranslations("admin.trips.form");
  const message = useActionError();
  const router = useRouter();
  const ready = useHydrated();
  const [checked, setChecked] = useState(featured);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const change = (next: boolean) => {
    setChecked(next);
    setFailure(null);
    startTransition(async () => {
      const result = await setTripFeatured({ tripId, featured: next });
      if (!result.ok) {
        setChecked(!next);
        setFailure(message(result.code));
      }
      router.refresh();
    });
  };

  return (
    <section className="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card">
      <label className="flex min-h-11 items-center gap-3 text-body font-semibold text-ink">
        <input
          type="checkbox"
          checked={checked}
          disabled={!ready || pending}
          onChange={(event) => change(event.target.checked)}
          className="size-5 accent-primary"
        />
        {t("featured")}
      </label>
      {failure && <Notice tone="error">{failure}</Notice>}
    </section>
  );
}
