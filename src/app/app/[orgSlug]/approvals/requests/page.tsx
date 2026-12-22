import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CalendarCheck2, Filter } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRows } from "@/components/ui/list-row";
import Link from "@/components/ui/link";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { loadRequestsForReview, type ReviewFilters } from "@/modules/rota/requests/data";
import { ReviewRequestRow } from "@/modules/rota/requests/components/review-request-row";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("requests.review");
  return { title: t("title") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES = ["open", "pending", "clarification_requested", "decided"] as const;

/**
 * Holiday and unavailability requests for a rota manager: filters, cover and conflicts, and
 * decisions. Only people the manager can manage (RLS), never their own requests.
 */
export default async function ReviewRequestsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/approvals/requests">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  if (!can(ws, "rota.manage")) notFound();
  const t = await getTranslations("requests");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}`;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const status = (STATUSES as readonly string[]).includes(str("status"))
    ? (str("status") as ReviewFilters["status"])
    : "open";
  const filters: ReviewFilters = {
    department: UUID.test(str("department")) ? str("department") : null,
    person: UUID.test(str("person")) ? str("person") : null,
    from: DATE.test(str("from")) ? str("from") : null,
    to: DATE.test(str("to")) ? str("to") : null,
    type: str("type") === "unavailability" || UUID.test(str("type")) ? str("type") : null,
    status,
  };
  const data = await loadRequestsForReview(ws, filters);
  const departmentNames = new Map(data.departments.map((d) => [d.id, d.name]));
  const keep = new URLSearchParams(
    Object.entries({
      department: filters.department ?? "",
      person: filters.person ?? "",
      from: filters.from ?? "",
      to: filters.to ?? "",
      type: filters.type ?? "",
    }).filter(([, v]) => v),
  );
  const hrefFor = (s: string) => {
    const q = new URLSearchParams(keep);
    if (s !== "open") q.set("status", s);
    const qs = q.toString();
    return `${base}/approvals/requests${qs ? `?${qs}` : ""}`;
  };
  const filtered = keep.toString() !== "";

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("review.title")}
        description={t("review.description")}
        back={{ href: `${base}/approvals`, label: t("review.back") }}
      />

      <LinkTabs
        label={t("review.statusLabel")}
        tabs={STATUSES.map((s) => ({
          href: hrefFor(s),
          label: t(`review.statusTabs.${s}`),
          active: status === s,
        }))}
      />

      <details open={filtered} className="border-border bg-surface rounded-md border p-4">
        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
          <Filter className="size-4" aria-hidden />
          {t("review.filters")}
        </summary>
        <form method="get" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {status !== "open" ? <input type="hidden" name="status" value={status} /> : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="f-department">{t("review.department")}</Label>
            <Select id="f-department" name="department" defaultValue={filters.department ?? ""}>
              <option value="">{t("review.all")}</option>
              {data.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="f-person">{t("review.person")}</Label>
            <Select id="f-person" name="person" defaultValue={filters.person ?? ""}>
              <option value="">{t("review.everyone")}</option>
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="f-type">{t("review.type")}</Label>
            <Select id="f-type" name="type" defaultValue={filters.type ?? ""}>
              <option value="">{t("review.allTypes")}</option>
              {data.leaveTypes.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
              <option value="unavailability">{t("kinds.unavailability")}</option>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="f-from">{t("review.from")}</Label>
            <Input id="f-from" name="from" type="date" defaultValue={filters.from ?? ""} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="f-to">{t("review.to")}</Label>
            <Input id="f-to" name="to" type="date" defaultValue={filters.to ?? ""} />
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Button type="submit">{t("review.apply")}</Button>
            {filtered ? (
              <Link
                href={hrefFor(status)
                  .split("?")[0]
                  .concat(status !== "open" ? `?status=${status}` : "")}
                className="text-accent-text inline-flex min-h-11 items-center px-2 text-sm font-semibold hover:underline"
              >
                {t("review.clear")}
              </Link>
            ) : null}
          </div>
        </form>
      </details>

      {data.limited ? <Alert tone="info">{t("review.limited")}</Alert> : null}

      {data.failed.requests ? <Alert tone="danger">{t("review.loadFailed")}</Alert> : null}
      {data.failed.overlaps || data.failed.shifts || data.failed.busy || data.failed.details ? (
        <Alert tone="danger">{t("review.detailsFailed")}</Alert>
      ) : null}

      {data.items.length === 0 ? (
        data.failed.requests ? null : (
          <EmptyState
            icon={CalendarCheck2}
            title={t("review.empty")}
            body={filtered ? t("review.emptyFiltered") : t("review.emptyBody")}
          />
        )
      ) : (
        <ListRows>
          {data.items.map((r) => (
            <ReviewRequestRow
              key={r.id}
              r={r}
              failed={data.failed}
              orgSlug={slug}
              base={base}
              names={data.names}
              departmentNames={departmentNames}
              me={ws.membershipId}
            />
          ))}
        </ListRows>
      )}
    </div>
  );
}
