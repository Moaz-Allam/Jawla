import { getTranslations, setRequestLocale } from "next-intl/server";
import { Pagination } from "@/components/admin/pagination";
import { StatusBadge } from "@/components/ui/status-badge";
import { parsePage } from "@/lib/admin/paging";
import { agenciesWithoutLogin, listStaff } from "@/lib/admin/queries";
import { agencyIdSchema } from "@/lib/admin/schemas";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { CreateStaffForm } from "./create-staff-form";
import { StaffRowActions } from "./staff-row-actions";

type Props = { searchParams: Promise<{ page?: string | string[]; agency?: string | string[] }> };

export default async function StaffPage({ searchParams }: Props) {
  setRequestLocale("en");
  const me = await requireStaffPage("admin", "en");
  const query = await searchParams;
  const page = parsePage(query.page);
  const preselected = agencyIdSchema.safeParse(
    Array.isArray(query.agency) ? query.agency[0] : query.agency,
  );
  const supabase = await createClient();
  const [{ rows, total }, openAgencies] = await Promise.all([
    listStaff(supabase, page),
    agenciesWithoutLogin(supabase),
  ]);
  const t = await getTranslations({ locale: "en", namespace: "admin" });

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("staff.title")}</h1>
        <p className="mt-2 max-w-2xl text-body text-ink-muted">{t("staff.intro")}</p>
      </header>

      <section
        id="create"
        aria-labelledby="create-staff"
        className="rounded-card bg-surface p-5 shadow-card md:p-6"
      >
        <h2 id="create-staff" className="mb-4 text-h2 font-bold text-ink md:text-h2-lg">
          {t("staff.createTitle")}
        </h2>
        <CreateStaffForm
          agencies={openAgencies}
          preselectedAgencyId={preselected.success ? preselected.data : null}
        />
      </section>

      <section aria-labelledby="staff-list">
        <h2 id="staff-list" className="sr-only">
          {t("staff.title")}
        </h2>
        {rows.length === 0 ? (
          <p className="rounded-card border border-dashed border-ink-muted/40 bg-surface p-6 text-body text-ink-muted">
            {t("staff.empty")}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-card bg-surface shadow-card">
            <table className="w-full min-w-[48rem] text-start text-body">
              <thead className="border-b border-ink-muted/20 text-small text-ink-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("staff.columns.name")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("staff.columns.role")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("staff.columns.status")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("staff.columns.actions")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isSelf = row.userId === me.userId;
                  return (
                    <tr
                      key={row.userId}
                      className="border-b border-ink-muted/10 align-top last:border-b-0"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">
                          {row.displayName}
                          {isSelf && (
                            <span className="ms-2 text-small font-normal text-ink-muted">
                              ({t("staff.you")})
                            </span>
                          )}
                        </p>
                        <p className="text-small text-ink-muted" dir="ltr">
                          <span data-ph-mask className="ph-no-capture">
                            {row.email}
                          </span>
                        </p>
                        {row.phone && (
                          <p className="text-small text-ink-muted" dir="ltr">
                            <span data-ph-mask className="ph-no-capture">
                              {row.phone}
                            </span>
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-small">
                        <p>{t(`staff.roles.${row.role}`)}</p>
                        {row.agency && <p className="text-ink-muted">{row.agency.name}</p>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1.5">
                          {row.disabledAt ? (
                            <StatusBadge tone="danger">{t("status.disabled")}</StatusBadge>
                          ) : row.agency?.disabledAt ? (
                            <StatusBadge tone="danger">{t("status.disabled")}</StatusBadge>
                          ) : (
                            <StatusBadge tone="success">{t("status.active")}</StatusBadge>
                          )}
                          {row.mustChangePassword && (
                            <StatusBadge tone="warning">{t("status.mustChange")}</StatusBadge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StaffRowActions
                          userId={row.userId}
                          displayName={row.displayName}
                          isDisabled={row.disabledAt !== null}
                          isSelf={isSelf}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} total={total} path="/admin/staff" />
      </section>
    </div>
  );
}
