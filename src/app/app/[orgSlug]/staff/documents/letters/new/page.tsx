import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { byName } from "@/core/people-search";
import { listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { LetterForm } from "@/modules/hr/letters/components/letter-form";
import { LETTER_KINDS, forPerson, startingContent } from "@/modules/hr/letters/content";
import type { HrLetter, LetterTemplate } from "@/modules/hr/letters/types";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.letters");
  return { title: t("new") };
}

const query = z.object({
  person: z.uuid().optional().catch(undefined),
  kind: z.enum(LETTER_KINDS).optional().catch(undefined),
  from: z.uuid().optional().catch(undefined),
  replaces: z.uuid().optional().catch(undefined),
});

/** Who it is for, what kind and what to start from; then the page to fill in. */
export default async function NewLetterPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/documents/letters/new">) {
  const { orgSlug } = await params;
  const { person, kind, from, replaces } = query.parse(await searchParams);
  const ws = await getHrWorkspace(orgSlug);
  const t = await getTranslations("hr.letters");
  const base = `/app/${ws.organisation.slug}/staff/documents/letters`;
  const back = { href: base, label: t("title") };
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("new")} back={back} />
        <MfaRequired next={`${base}/new`} />
      </div>
    );
  const supabase = await createClient();
  const [team, { data: saved }, { current }] = await Promise.all([
    listTeam(ws),
    supabase.rpc("hr_letter_templates", { p_org: ws.organisation.id }),
    getCurrentProperty(ws),
  ]);
  const templates = (saved ?? []) as unknown as LetterTemplate[];
  // Nobody writes their own letter.
  const people = team
    .filter((p) => p.inReach && p.membershipId && p.membershipId !== ws.membershipId)
    .sort(byName);
  const chosen = people.find((p) => p.membershipId === person);

  if (!chosen || !kind)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("new")} description={t("newHint")} back={back} />
        <TintBox heading="h2" tone="peach" title={t("choose.title")}>
          <BoxBody>
            <form method="get" className="flex flex-col gap-4 md:max-w-lg">
              <Field id="n-person" label={t("choose.person")}>
                <Select name="person" required defaultValue={chosen?.membershipId ?? ""}>
                  <option value="">{t("choose.personPlaceholder")}</option>
                  {people.map((p) => (
                    <option key={p.membershipId} value={p.membershipId}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="n-kind" label={t("choose.kind")}>
                <Select name="kind" defaultValue={kind ?? "contract"}>
                  {LETTER_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(`kinds.${k}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              {templates.length ? (
                <Field id="n-from" label={t("choose.from")} hint={t("choose.fromHint")}>
                  <Select name="from" defaultValue="">
                    <option value="">{t("choose.start")}</option>
                    {templates.map((x) => (
                      <option key={x.id} value={x.id}>
                        {`${x.name} (${t(`kinds.${x.kind}`)})`}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <Button type="submit" size="lg" className="self-start max-md:w-full">
                {t("choose.next")}
              </Button>
            </form>
          </BoxBody>
        </TintBox>
      </div>
    );

  const [{ data: profile }, { data: member }, { data: place }, old] = await Promise.all([
    supabase
      .from("staff_profiles")
      .select("job_title")
      .eq("membership_id", chosen.membershipId)
      .maybeSingle(),
    supabase.from("memberships").select("starts_on").eq("id", chosen.membershipId).maybeSingle(),
    current
      ? supabase
          .from("locations")
          .select("name, address_line1, address_line2, town, postcode")
          .eq("id", current.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    replaces ? supabase.rpc("hr_letter", { p_id: replaces }) : Promise.resolve(null),
  ]);
  const before = old?.data as unknown as HrLetter | undefined;
  if (replaces && before?.membership_id !== chosen.membershipId) notFound();
  const known = {
    employer: ws.organisation.name,
    address: place
      ? [place.name, place.address_line1, place.address_line2, place.town, place.postcode]
          .filter(Boolean)
          .join(", ")
      : "",
    job: profile?.job_title,
    firstDay: member?.starts_on ? formatDate(member.starts_on) : null,
  };
  const template = templates.find((x) => x.id === from);
  const realKind = before?.kind ?? template?.kind ?? kind;
  const content = before
    ? before.content
    : template
      ? forPerson(realKind, template.content, known)
      : startingContent(realKind, known);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("forPerson", { kind: t(`kinds.${realKind}`), name: chosen.name })}
        back={back}
      />
      <Alert tone="warning" live={false}>
        {t("startingPoint")}
      </Alert>
      <LetterForm
        orgSlug={ws.organisation.slug}
        membershipId={chosen.membershipId}
        kind={realKind}
        content={content}
        replaces={replaces}
      />
    </div>
  );
}
