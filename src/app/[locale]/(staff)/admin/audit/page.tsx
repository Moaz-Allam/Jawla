import { getTranslations, setRequestLocale } from "next-intl/server";
import { Pagination } from "@/components/admin/pagination";
import { buttonClasses } from "@/components/ui/button";
import { SelectField } from "@/components/ui/field";
import { describeChanges, formatCairo } from "@/lib/admin/audit-format";
import { parsePage } from "@/lib/admin/paging";
import { bookingAuditIds } from "@/lib/admin/operations-queries";
import { AUDIT_ENTITIES, type AuditEntityFilter, listAudit } from "@/lib/admin/queries";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

type Props = {
  searchParams: Promise<{
    page?: string | string[];
    entityType?: string | string[];
    booking?: string | string[];
  }>;
};

function parseEntity(raw: string | string[] | undefined): AuditEntityFilter | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return AUDIT_ENTITIES.find((entity) => entity === value) ?? null;
}

// Spec 0002 AC-13, spec 0003 AC-16: newest first, 50 per page, filter by entity type, actor and
// subject names, field labels, Cairo time, amounts in EGP.
export default async function AuditPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const query = await searchParams;
  const page = parsePage(query.page);
  const entity = parseEntity(query.entityType);
  // Spec 0009 AC-3: every entry of one booking, its payments, refunds, and settlement.
  const rawBooking =
    (Array.isArray(query.booking) ? query.booking[0] : query.booking)?.trim().toUpperCase() ?? "";
  const booking = /^BK-[0-9A-HJKMNP-TV-Z]{6}$/.test(rawBooking) ? rawBooking : null;
  const supabase = await createClient();
  const entityIds = booking ? await bookingAuditIds(supabase, booking) : null;
  const t = await getTranslations({ locale: "en", namespace: "admin.audit" });
  const tVerification = await getTranslations({ locale: "en", namespace: "admin.verification" });
  const { rows, total, names } = await listAudit(
    supabase,
    page,
    entity,
    (key) =>
      tVerification.has(`requirements.${key}`) ? tVerification(`requirements.${key}`) : key,
    entityIds,
  );
  const fieldLabel = (field: string) => (t.has(`fields.${field}`) ? t(`fields.${field}`) : field);
  const entityLabel = (type: string) => (t.has(`entity.${type}`) ? t(`entity.${type}`) : type);

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
        {booking && (
          <p className="mt-2 text-body font-semibold text-ink">
            {t("bookingFilter", { reference: booking })}
          </p>
        )}
      </header>

      <form method="get" className="flex flex-wrap items-end gap-3">
        <div className="w-56">
          <SelectField label={t("filter")} name="entityType" defaultValue={entity ?? ""}>
            <option value="">{t("filterAll")}</option>
            {AUDIT_ENTITIES.map((option) => (
              <option key={option} value={option}>
                {t(`entities.${option}`)}
              </option>
            ))}
          </SelectField>
        </div>
        {booking && <input type="hidden" name="booking" value={booking} />}
        <button type="submit" className={buttonClasses("secondary")}>
          {t("apply")}
        </button>
      </form>

      {rows.length === 0 ? (
        <p className="rounded-card border border-dashed border-ink-muted/40 bg-surface p-6 text-body text-ink-muted">
          {t("empty")}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-card bg-surface shadow-card">
          <table className="w-full min-w-[52rem] text-start text-small">
            <thead className="border-b border-ink-muted/20 text-ink-muted">
              <tr>
                {(["time", "actor", "action", "entity", "changes"] as const).map((column) => (
                  <th key={column} scope="col" className="px-4 py-3 text-start font-semibold">
                    {t(`columns.${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-ink-muted/10 align-top last:border-b-0">
                  <td className="px-4 py-3 whitespace-nowrap text-ink">
                    <time dateTime={row.occurredAt}>{formatCairo(row.occurredAt)}</time>
                  </td>
                  <td className="px-4 py-3 text-ink">
                    {row.actorId === null ? (
                      <span className="text-ink-muted">{t("system")}</span>
                    ) : (
                      <>
                        <span>{row.actorName ?? row.actorId.slice(0, 8)}</span>
                        {/* Recorded role, so a renamed account can't pass as an admin or system. */}
                        <span className="block text-ink-muted">
                          {t(
                            `roles.${row.actorRole === "admin" || row.actorRole === "tourist" ? row.actorRole : "agency"}`,
                          )}
                        </span>
                      </>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <code className="font-mono text-ink">{row.action}</code>
                  </td>
                  <td className="px-4 py-3 text-ink">
                    <span className="block text-ink-muted">{entityLabel(row.entityType)}</span>
                    <span lang="en" dir="auto">
                      {row.entityName ??
                        (row.entityType === "site_settings"
                          ? t("siteSettingsSubject")
                          : row.entityId.slice(0, 8))}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <dl className="flex flex-col gap-1">
                      {describeChanges(row.oldValue, row.newValue, names).map((change) => (
                        <div key={change.field} className="flex flex-wrap gap-x-2">
                          <dt className="font-semibold text-ink">{fieldLabel(change.field)}</dt>
                          <dd className="text-ink-muted">
                            <span className="line-through decoration-ink-muted/60">
                              {change.before ?? t("empty_value")}
                            </span>{" "}
                            <span aria-hidden="true" className="inline-block rtl:rotate-180">
                              →
                            </span>{" "}
                            <span className="text-ink">{change.after ?? t("empty_value")}</span>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        page={page}
        total={total}
        path="/admin/audit"
        query={{ ...(entity ? { entityType: entity } : {}), ...(booking ? { booking } : {}) }}
      />
    </div>
  );
}
