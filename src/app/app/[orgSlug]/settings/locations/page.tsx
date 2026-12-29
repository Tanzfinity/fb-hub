import type { Metadata } from "next";
import { DEPARTMENT_COLOURS, deptClass } from "@/core/department-colours";
import { AutoSubmitSelect } from "@/components/forms/auto-submit-select";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, OpenRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { DEPARTMENT_KINDS } from "@/core/schemas";
import { lastOfItsKind } from "@/core/last-department";
import { NATIONS, suggestNation } from "@/core/nations";
import { can, getWorkspace } from "@/core/tenancy";
import { SettingsTop } from "../_parts/settings-top";
import {
  archiveDepartment,
  setDepartmentColour,
  archiveLocation,
  archiveOutlet,
  createDepartment,
  createLocation,
  createOutlet,
  updateLocation,
} from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("locations") };
}

type Location = {
  id: string;
  name: string;
  address_line1: string | null;
  address_line2: string | null;
  town: string | null;
  postcode: string | null;
  phone: string | null;
  nation: string | null;
  archived_at: string | null;
};

export default async function LocationsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/settings/locations">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "locations.manage") && !can(workspace, "org.manage")) notFound();
  const editable = can(workspace, "locations.manage");
  const { new: newParam, archived: archivedParam } = await searchParams;
  const adding = editable && newParam === "property";
  const t = await getTranslations("settings");
  const tk = await getTranslations("departmentKinds");
  const tcol = await getTranslations("departmentColours");
  const tc = await getTranslations("common");
  const slug = workspace.organisation.slug;

  const supabase = await createClient();
  const [{ data: locations }, { data: departments }, { data: outlets }] = await Promise.all([
    loaded(
      supabase
        .from("locations")
        .select(
          "id, name, address_line1, address_line2, town, postcode, phone, nation, archived_at",
        )
        .eq("organisation_id", workspace.organisation.id)
        .order("name"),
    ),
    loaded(
      supabase
        .from("departments")
        .select("id, name, kind, colour, location_id, archived_at")
        .eq("organisation_id", workspace.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase
        .from("outlets")
        .select("id, name, location_id, archived_at")
        .eq("organisation_id", workspace.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
  ]);

  const active = (locations ?? []).filter((l) => !l.archived_at);
  const archived = (locations ?? []).filter((l) => l.archived_at);

  const base = `/app/${slug}/settings/locations`;
  const showArchived = archivedParam === "1" && archived.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <SettingsTop
        ws={workspace}
        title={t("nav.locations")}
        description={t("locations.addDescription")}
        actions={
          editable && !adding ? (
            <Button asChild>
              <Link href={`${base}?new=property#new-property`}>{t("locations.addTitle")}</Link>
            </Button>
          ) : undefined
        }
      />

      {adding ? (
        <TintBox
          heading="h2"
          id="new-property"
          title={t("locations.addTitle")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <BoxBody>
            <ActionForm action={createLocation}>
              <input type="hidden" name="orgSlug" value={slug} />
              <LocationFields t={t} />
              <div className="flex flex-wrap gap-2">
                <SubmitButton>{t("locations.add")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={base}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}

      {showArchived ? (
        <ListRows title={t("locations.archivedTitle")} count={archived.length}>
          {archived.map((loc) => (
            <ListRow
              key={loc.id}
              title={loc.name}
              fullTitle
              trailing={
                editable ? (
                  <ActionForm action={archiveLocation} hideSuccess>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="locationId" value={loc.id} />
                    <input type="hidden" name="archive" value="false" />
                    <SubmitButton variant="secondary" size="md">
                      {t("restore")}
                    </SubmitButton>
                  </ActionForm>
                ) : null
              }
            />
          ))}
        </ListRows>
      ) : (
        <ListRows title={t("nav.locations")} count={active.length}>
          {active.length === 0 ? (
            <EmptyState title={t("locations.empty")} body={t("locations.emptyBody")} />
          ) : (
            active.map((loc) => {
              const locDepartments = (departments ?? []).filter((d) => d.location_id === loc.id);
              const locOutlets = (outlets ?? []).filter((o) => o.location_id === loc.id);
              const address = [loc.address_line1, loc.town, loc.postcode]
                .filter(Boolean)
                .join(", ");
              return (
                <OpenRow
                  key={loc.id}
                  title={loc.name}
                  meta={`${address || t("locations.noAddress")} · ${t("locations.counts", {
                    departments: locDepartments.length,
                    outlets: locOutlets.length,
                  })}`}
                  // One property: nothing to choose, so it starts open.
                  open={active.length === 1}
                >
                  <div className="flex flex-col gap-6">
                    <section className="flex flex-col gap-2">
                      <h3 className="font-bold">{t("locations.departments")}</h3>
                      {locDepartments.length === 0 ? (
                        <p className="text-muted-foreground">{t("locations.noDepartments")}</p>
                      ) : (
                        <ul className="divide-border divide-y">
                          {locDepartments.map((d) => {
                            const last = lastOfItsKind(d, departments ?? [], loc.id);
                            const removeForm = (label: string) => (
                              <ActionForm action={archiveDepartment} hideSuccess>
                                <input type="hidden" name="orgSlug" value={slug} />
                                <input type="hidden" name="departmentId" value={d.id} />
                                <SubmitButton variant="link" size="md" className="px-2">
                                  {label}
                                </SubmitButton>
                              </ActionForm>
                            );
                            return (
                              <li
                                key={d.id}
                                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2"
                              >
                                <span className="flex min-w-0 flex-1 basis-40 items-center gap-2.5">
                                  <span
                                    className={`${deptClass(d.colour)} dept-swatch size-3 shrink-0 rounded-full`}
                                    aria-hidden
                                  />
                                  <span className="min-w-0 break-words">
                                    <span className="font-semibold">{d.name}</span>{" "}
                                    <span className="text-muted-foreground text-sm">
                                      {tk(d.kind as never)}
                                    </span>
                                  </span>
                                </span>
                                {editable ? (
                                  <ActionForm action={setDepartmentColour} hideSuccess>
                                    <input type="hidden" name="orgSlug" value={slug} />
                                    <input type="hidden" name="departmentId" value={d.id} />
                                    <AutoSubmitSelect
                                      name="colour"
                                      defaultValue={d.colour}
                                      aria-label={t("locations.colourFor", { name: d.name })}
                                      className="w-36"
                                    >
                                      {DEPARTMENT_COLOURS.map((c) => (
                                        <option key={c} value={c}>
                                          {tcol(c)}
                                        </option>
                                      ))}
                                    </AutoSubmitSelect>
                                  </ActionForm>
                                ) : null}
                                {editable && !last ? removeForm(t("remove")) : null}
                                {/* Removing the last of its kind hands its work to the others: say so first. */}
                                {editable && last ? (
                                  <details className="open:basis-full">
                                    <summary className="text-accent-text flex h-11 cursor-pointer list-none items-center px-2 font-bold underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden">
                                      {t("remove")}
                                      <span className="sr-only"> {d.name}</span>
                                    </summary>
                                    <div className="flex flex-col items-start gap-2 pt-1">
                                      <Alert tone="warning">
                                        {t("locations.lastOfKind", {
                                          kind: tk(last),
                                          property: loc.name,
                                        })}
                                      </Alert>
                                      {removeForm(t("locations.removeAnyway"))}
                                    </div>
                                  </details>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {editable ? (
                        <ActionForm action={createDepartment} hideSuccess>
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="locationId" value={loc.id} />
                          <div className="flex flex-col gap-2 md:flex-row">
                            <Input
                              name="name"
                              required
                              maxLength={80}
                              placeholder={t("locations.departmentPlaceholder")}
                              aria-label={t("locations.departmentName")}
                            />
                            <Select
                              name="kind"
                              aria-label={t("locations.departmentKind")}
                              defaultValue="other"
                              className="md:w-48"
                            >
                              {DEPARTMENT_KINDS.map((k) => (
                                <option key={k} value={k}>
                                  {tk(k)}
                                </option>
                              ))}
                            </Select>
                            <Select
                              name="colour"
                              aria-label={t("locations.departmentColour")}
                              defaultValue=""
                              className="md:w-48"
                            >
                              <option value="">{t("locations.colourAuto")}</option>
                              {DEPARTMENT_COLOURS.map((c) => (
                                <option key={c} value={c}>
                                  {tcol(c)}
                                </option>
                              ))}
                            </Select>
                            <SubmitButton
                              variant="secondary"
                              size="md"
                              className="shrink-0 self-start"
                            >
                              {t("locations.addDepartment")}
                            </SubmitButton>
                          </div>
                        </ActionForm>
                      ) : null}
                    </section>

                    <section className="border-border flex flex-col gap-2 border-t pt-4">
                      <h3 className="font-bold">
                        {t("locations.outlets")}{" "}
                        <span className="text-muted-foreground text-sm font-normal">
                          {t("locations.outletsHint")}
                        </span>
                      </h3>
                      {locOutlets.length === 0 ? (
                        <p className="text-muted-foreground">{t("locations.noOutlets")}</p>
                      ) : (
                        <ul className="divide-border divide-y">
                          {locOutlets.map((o) => (
                            <li
                              key={o.id}
                              className="flex flex-wrap items-center justify-between gap-2 py-2"
                            >
                              <span className="min-w-0 font-semibold break-words">{o.name}</span>
                              {editable ? (
                                <ActionForm action={archiveOutlet} hideSuccess>
                                  <input type="hidden" name="orgSlug" value={slug} />
                                  <input type="hidden" name="outletId" value={o.id} />
                                  <SubmitButton variant="link" size="md" className="px-2">
                                    {t("remove")}
                                  </SubmitButton>
                                </ActionForm>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      )}
                      {editable ? (
                        <ActionForm action={createOutlet} hideSuccess>
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="locationId" value={loc.id} />
                          <div className="flex flex-col gap-2 md:flex-row">
                            <Input
                              name="name"
                              required
                              maxLength={80}
                              placeholder={t("locations.outletPlaceholder")}
                              aria-label={t("locations.outletName")}
                            />
                            <SubmitButton
                              variant="secondary"
                              size="md"
                              className="shrink-0 self-start"
                            >
                              {t("locations.addOutlet")}
                            </SubmitButton>
                          </div>
                        </ActionForm>
                      ) : null}
                    </section>

                    {editable ? (
                      <section className="border-border flex flex-col gap-3 border-t pt-4">
                        <details>
                          <summary className="text-accent-text flex min-h-11 cursor-pointer list-none items-center font-bold underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden">
                            {t("locations.editDetails")}
                          </summary>
                          <ActionForm action={updateLocation} className="pt-2">
                            <input type="hidden" name="orgSlug" value={slug} />
                            <input type="hidden" name="locationId" value={loc.id} />
                            <LocationFields t={t} location={loc} idPrefix={loc.id} />
                            <SubmitButton className="self-start">{t("save")}</SubmitButton>
                          </ActionForm>
                        </details>
                        <ActionForm action={archiveLocation} hideSuccess>
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="locationId" value={loc.id} />
                          <SubmitButton variant="secondary" size="md" className="self-start">
                            {t("archive")}
                          </SubmitButton>
                        </ActionForm>
                      </section>
                    ) : null}
                  </div>
                </OpenRow>
              );
            })
          )}
        </ListRows>
      )}

      {archived.length > 0 ? (
        <Link
          href={showArchived ? base : `${base}?archived=1`}
          className="text-muted-foreground inline-flex min-h-11 items-center self-start text-sm underline"
        >
          {showArchived
            ? t("locations.hideArchived")
            : t("locations.showArchived", { count: archived.length })}
        </Link>
      ) : null}
    </div>
  );
}

function LocationFields({
  t,
  location,
  idPrefix = "new",
}: {
  t: Awaited<ReturnType<typeof getTranslations<"settings">>>;
  location?: Location;
  idPrefix?: string;
}) {
  // A suggestion only pre-selects the choice; nothing is saved until the person saves.
  const suggested = location && !location.nation ? suggestNation(location.postcode) : null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Field id={`${idPrefix}-name`} label={t("locations.name")}>
          <Input name="name" required maxLength={120} defaultValue={location?.name} />
        </Field>
      </div>
      <Field id={`${idPrefix}-address1`} label={t("locations.addressLine1")}>
        <Input
          name="addressLine1"
          maxLength={200}
          defaultValue={location?.address_line1 ?? ""}
          autoComplete="address-line1"
        />
      </Field>
      <Field id={`${idPrefix}-address2`} label={t("locations.addressLine2")}>
        <Input
          name="addressLine2"
          maxLength={200}
          defaultValue={location?.address_line2 ?? ""}
          autoComplete="address-line2"
        />
      </Field>
      <Field id={`${idPrefix}-town`} label={t("locations.town")}>
        <Input
          name="town"
          maxLength={100}
          defaultValue={location?.town ?? ""}
          autoComplete="address-level2"
        />
      </Field>
      <Field id={`${idPrefix}-postcode`} label={t("locations.postcode")}>
        <Input
          name="postcode"
          maxLength={10}
          defaultValue={location?.postcode ?? ""}
          autoComplete="postal-code"
        />
      </Field>
      <Field
        id={`${idPrefix}-nation`}
        label={t("locations.nation")}
        hint={suggested ? t("locations.nationSuggested") : t("locations.nationHint")}
      >
        <Select name="nation" defaultValue={location?.nation ?? suggested ?? ""}>
          <option value="">{t("locations.nationNotSet")}</option>
          {NATIONS.map((n) => (
            <option key={n} value={n}>
              {t(`locations.nations.${n}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`${idPrefix}-phone`} label={t("locations.phone")}>
        <Input
          name="phone"
          type="tel"
          maxLength={30}
          defaultValue={location?.phone ?? ""}
          autoComplete="tel"
        />
      </Field>
    </div>
  );
}
