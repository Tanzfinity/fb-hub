import type { Metadata } from "next";
import { DEPARTMENT_COLOURS, deptClass } from "@/core/department-colours";
import { AutoSubmitSelect } from "@/components/forms/auto-submit-select";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Building2, ChevronDown, MapPin, Plus, Store } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { DEPARTMENT_KINDS } from "@/core/schemas";
import { lastOfItsKind } from "@/core/last-department";
import { NATIONS, suggestNation } from "@/core/nations";
import { can, getWorkspace } from "@/core/tenancy";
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
}: PageProps<"/app/[orgSlug]/settings/locations">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "locations.manage") && !can(workspace, "org.manage")) notFound();
  const editable = can(workspace, "locations.manage");
  const t = await getTranslations("settings");
  const tk = await getTranslations("departmentKinds");
  const tcol = await getTranslations("departmentColours");
  const slug = workspace.organisation.slug;

  const supabase = await createClient();
  const [{ data: locations }, { data: departments }, { data: outlets }] = await Promise.all([
    supabase
      .from("locations")
      .select("id, name, address_line1, address_line2, town, postcode, phone, nation, archived_at")
      .eq("organisation_id", workspace.organisation.id)
      .order("name"),
    supabase
      .from("departments")
      .select("id, name, kind, colour, location_id, archived_at")
      .eq("organisation_id", workspace.organisation.id)
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("outlets")
      .select("id, name, location_id, archived_at")
      .eq("organisation_id", workspace.organisation.id)
      .is("archived_at", null)
      .order("name"),
  ]);

  const active = (locations ?? []).filter((l) => !l.archived_at);
  const archived = (locations ?? []).filter((l) => l.archived_at);

  return (
    <div className="flex flex-col gap-6">
      {editable ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("locations.addTitle")}</CardTitle>
            <CardDescription>{t("locations.addDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={createLocation}>
              <input type="hidden" name="orgSlug" value={slug} />
              <LocationFields t={t} />
              <SubmitButton className="self-start">
                <Plus aria-hidden />
                {t("locations.add")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {active.length === 0 ? (
        <Card>
          <EmptyState icon={MapPin} title={t("locations.empty")} body={t("locations.emptyBody")} />
        </Card>
      ) : (
        <ul className="flex flex-col gap-4">
          {active.map((loc) => {
            const locDepartments = (departments ?? []).filter((d) => d.location_id === loc.id);
            const locOutlets = (outlets ?? []).filter((o) => o.location_id === loc.id);
            const address = [loc.address_line1, loc.town, loc.postcode].filter(Boolean).join(", ");
            return (
              <li key={loc.id}>
                <Card>
                  <CardHeader className="flex-row items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <span className="bg-neutral-tint text-foreground flex size-11 shrink-0 items-center justify-center rounded-full">
                        <MapPin className="text-primary size-5" aria-hidden />
                      </span>
                      <div>
                        <CardTitle>{loc.name}</CardTitle>
                        <CardDescription>{address || t("locations.noAddress")}</CardDescription>
                      </div>
                    </div>
                    {editable ? (
                      <ActionForm action={archiveLocation} hideSuccess>
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="locationId" value={loc.id} />
                        <SubmitButton variant="ghost" size="sm" className="h-11 sm:h-9">
                          {t("archive")}
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </CardHeader>
                  <CardContent className="flex flex-col gap-6">
                    {editable ? (
                      <details className="group border-border rounded-md border">
                        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                          {t("locations.editDetails")}
                          <ChevronDown
                            className="size-4 transition-transform group-open:rotate-180"
                            aria-hidden
                          />
                        </summary>
                        <div className="border-border border-t p-4">
                          <ActionForm action={updateLocation}>
                            <input type="hidden" name="orgSlug" value={slug} />
                            <input type="hidden" name="locationId" value={loc.id} />
                            <LocationFields t={t} location={loc} idPrefix={loc.id} />
                            <SubmitButton className="self-start">{t("save")}</SubmitButton>
                          </ActionForm>
                        </div>
                      </details>
                    ) : null}

                    <div className="grid gap-6 md:grid-cols-2">
                      <section className="flex min-w-0 flex-col gap-3">
                        <h3 className="flex items-center gap-2 text-base font-semibold">
                          <Building2 className="text-muted-foreground size-4" aria-hidden />
                          {t("locations.departments")}
                        </h3>
                        {locDepartments.length === 0 ? (
                          <p className="text-muted-foreground text-sm">
                            {t("locations.noDepartments")}
                          </p>
                        ) : (
                          <ul className="flex flex-col gap-2">
                            {locDepartments.map((d) => {
                              const last = lastOfItsKind(d, departments ?? [], loc.id);
                              const removeForm = (label: string) => (
                                <ActionForm action={archiveDepartment} hideSuccess>
                                  <input type="hidden" name="orgSlug" value={slug} />
                                  <input type="hidden" name="departmentId" value={d.id} />
                                  <SubmitButton
                                    variant="link"
                                    size="sm"
                                    className="h-11 px-2 sm:h-8"
                                  >
                                    {label}
                                  </SubmitButton>
                                </ActionForm>
                              );
                              return (
                                <li
                                  key={d.id}
                                  className="bg-background flex flex-wrap items-center justify-between gap-2 rounded-sm px-3 py-2"
                                >
                                  <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                                    <span
                                      className={`${deptClass(d.colour)} dept-swatch size-3 shrink-0 rounded-full`}
                                      aria-hidden
                                    />
                                    {d.name}
                                    <Badge>{tk(d.kind as never)}</Badge>
                                  </span>
                                  {editable ? (
                                    <ActionForm
                                      action={setDepartmentColour}
                                      hideSuccess
                                      className="ml-auto"
                                    >
                                      <input type="hidden" name="orgSlug" value={slug} />
                                      <input type="hidden" name="departmentId" value={d.id} />
                                      <AutoSubmitSelect
                                        name="colour"
                                        defaultValue={d.colour}
                                        aria-label={t("locations.colourFor", { name: d.name })}
                                        className="h-11 w-32 text-base sm:h-9 sm:text-sm"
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
                                    <details className="group open:basis-full">
                                      <summary className="text-primary flex h-11 cursor-pointer list-none items-center px-2 text-sm font-semibold underline-offset-4 hover:underline sm:h-8 [&::-webkit-details-marker]:hidden">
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
                            <div className="flex flex-col gap-2 sm:flex-row">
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
                                className="sm:w-48"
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
                                className="sm:w-40"
                              >
                                <option value="">{t("locations.colourAuto")}</option>
                                {DEPARTMENT_COLOURS.map((c) => (
                                  <option key={c} value={c}>
                                    {tcol(c)}
                                  </option>
                                ))}
                              </Select>
                            </div>
                            <SubmitButton
                              variant="secondary"
                              size="sm"
                              className="h-11 self-start sm:h-9"
                            >
                              <Plus aria-hidden />
                              {t("locations.addDepartment")}
                            </SubmitButton>
                          </ActionForm>
                        ) : null}
                      </section>

                      <section className="flex min-w-0 flex-col gap-3">
                        <h3 className="flex items-center gap-2 text-base font-semibold">
                          <Store className="text-muted-foreground size-4" aria-hidden />
                          {t("locations.outlets")}
                        </h3>
                        <p className="text-muted-foreground -mt-2 text-xs">
                          {t("locations.outletsHint")}
                        </p>
                        {locOutlets.length === 0 ? (
                          <p className="text-muted-foreground text-sm">
                            {t("locations.noOutlets")}
                          </p>
                        ) : (
                          <ul className="flex flex-col gap-2">
                            {locOutlets.map((o) => (
                              <li
                                key={o.id}
                                className="bg-background flex flex-wrap items-center justify-between gap-2 rounded-sm px-3 py-2 text-sm"
                              >
                                {o.name}
                                {editable ? (
                                  <ActionForm action={archiveOutlet} hideSuccess>
                                    <input type="hidden" name="orgSlug" value={slug} />
                                    <input type="hidden" name="outletId" value={o.id} />
                                    <SubmitButton
                                      variant="link"
                                      size="sm"
                                      className="h-11 px-2 sm:h-8"
                                    >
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
                            <Input
                              name="name"
                              required
                              maxLength={80}
                              placeholder={t("locations.outletPlaceholder")}
                              aria-label={t("locations.outletName")}
                            />
                            <SubmitButton
                              variant="secondary"
                              size="sm"
                              className="h-11 self-start sm:h-9"
                            >
                              <Plus aria-hidden />
                              {t("locations.addOutlet")}
                            </SubmitButton>
                          </ActionForm>
                        ) : null}
                      </section>
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {archived.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("locations.archivedTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {archived.map((loc) => (
                <li key={loc.id} className="flex items-center justify-between py-3 text-sm">
                  <span className="text-muted-foreground">{loc.name}</span>
                  {editable ? (
                    <ActionForm action={archiveLocation} hideSuccess>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="locationId" value={loc.id} />
                      <input type="hidden" name="archive" value="false" />
                      <SubmitButton variant="secondary" size="sm" className="h-11 sm:h-9">
                        {t("restore")}
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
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
