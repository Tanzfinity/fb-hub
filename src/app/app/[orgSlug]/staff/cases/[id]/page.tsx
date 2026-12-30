import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Button } from "@/components/ui/button";
import { Alert, Badge } from "@/components/ui/feedback";
import { ActionRow, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { listTeam } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, formatDateTime } from "@/core/time";
import { assertLoaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import {
  AddHandlerForm,
  AddPersonForm,
  ChangeKindForm,
  FileButtons,
  FileForm,
  HoldForm,
  MessageForm,
  NoteForm,
  RemoveHandler,
  RemovePerson,
  StateButton,
  StepForm,
} from "@/modules/hr/cases/components/case-forms";
import type { CaseFile, CaseStep } from "@/modules/hr/cases/shared";

/** The same words for every case: the browser keeps page titles in its history. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.cases");
  return { title: t("title") };
}

const GRID =
  "grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-5 py-2.5 md:grid-cols-[minmax(0,1fr)_7rem_12rem_4.5rem]";

/** One case (drawing 3). Whoever doesn't handle it gets "not found", as for a case that never was. */
export default async function CasePage({ params }: PageProps<"/app/[orgSlug]/staff/cases/[id]">) {
  const { orgSlug, id } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "hr.cases")) notFound();
  const t = await getTranslations("hr.cases");
  const slug = ws.organisation.slug;
  const back = { href: `/app/${slug}/staff/cases`, label: t("title") };
  if (!twoStepOk(ws)) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <MfaRequired next={back.href} />
      </div>
    );
  }
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const [{ data, error }, team] = await Promise.all([
    supabase.rpc("hr_case", { p_case: id }),
    listTeam(ws),
  ]);
  // P0002: not there, or not for this person. Anything else is a failed read and is said.
  if (error && error.code !== "P0002") assertLoaded({ error });
  if (!data) notFound();
  const c = data as unknown as CaseFile;
  const at = { orgSlug: slug, caseId: c.id };
  const open = c.state === "open";
  const names = t.raw("steps.names") as Record<string, string>;
  const what = t.raw("log.what") as Record<string, string>;
  const stepName = (s: CaseStep) => s.title ?? names[s.key ?? ""] ?? "";
  const detail = (l: CaseFile["log"][number]) =>
    l.what === "kind_changed"
      ? t(`kinds.${l.detail as CaseFile["kind"]}`)
      : l.what.startsWith("step_")
        ? (names[l.detail ?? ""] ?? l.detail)
        : l.detail;
  const others = [
    ...c.raised_by.map((p) => ({ ...p, role: "raised_by" as const })),
    ...c.witnesses.map((p) => ({ ...p, role: "witness" as const })),
  ];
  const able = c.handlers.filter((h) => h.able).length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={back}
        keepBack
        title={t("caseTitle", { kind: t(`kinds.${c.kind}`).toLowerCase() })}
        eyebrow={[
          t("openedOn", { date: formatDate(c.opened_on) }),
          c.location,
          c.nameless ? t("nameless") : null,
        ]
          .filter(Boolean)
          .join(", ")}
        actions={
          open ? (
            <Button asChild>
              <a href="#add-note">{t("notes.add")}</a>
            </Button>
          ) : undefined
        }
      />
      {open ? null : (
        <Alert tone="info" live={false}>
          {t("isClosed", { date: formatDate(c.closed_on!) })}
        </Alert>
      )}

      <TintBox heading="h2" tone="peach" title={t("steps.title")} count={t("steps.yours")}>
        <OpenRows>
          <div
            aria-hidden
            className="text-muted-foreground hidden grid-cols-[minmax(0,1fr)_7rem_12rem_4.5rem] gap-x-3 px-5 py-2 text-sm font-semibold md:grid"
          >
            <span>{t("steps.step")}</span>
            <span>{t("steps.date")}</span>
            <span>{t("steps.who")}</span>
          </div>
          {c.steps.map((s) => {
            const who =
              s.by_name ??
              (s.key === "received" && c.origin === "report"
                ? t("steps.sentInApp")
                : s.key === "appeal"
                  ? t("steps.somebodyNew")
                  : "");
            const cells = (
              <span className="flex min-w-0 flex-col md:contents">
                <span className="font-semibold break-words">
                  {stepName(s)} {s.done ? <Badge tone="success">{t("steps.isDone")}</Badge> : null}
                </span>
                <span className="max-md:text-muted-foreground max-md:text-sm">
                  {s.on ? formatDate(s.on) : t("steps.notSet")}
                </span>
                <span className="max-md:text-muted-foreground break-words max-md:text-sm">
                  {who}
                  {s.same_person ? (
                    <span className="text-warning block text-sm font-semibold">
                      {t("steps.same")}
                    </span>
                  ) : null}
                </span>
              </span>
            );
            return open ? (
              <details key={s.id}>
                <summary
                  className={`${GRID} hover:bg-surface-muted cursor-pointer list-none focus-visible:outline-offset-[-3px] [&::-webkit-details-marker]:hidden`}
                >
                  {cells}
                  <span aria-hidden className="text-accent-text justify-self-end font-bold">
                    {t("steps.change")}
                  </span>
                </summary>
                <div className="border-border border-t px-5 pt-4 pb-5">
                  <StepForm at={at} step={s} handlers={c.handlers} />
                </div>
              </details>
            ) : (
              <div key={s.id} className={GRID}>
                {cells}
              </div>
            );
          })}
          {open ? (
            <OpenRow title={t("steps.another")}>
              <StepForm at={at} handlers={c.handlers} />
            </OpenRow>
          ) : null}
        </OpenRows>
      </TintBox>

      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
        <TintBox heading="h2" tone="cream" title={t("handlers.title")}>
          <OpenRows>
            {c.handlers.map((h) => (
              <ActionRow
                key={h.user_id}
                title={h.name}
                meta={h.able ? t(`handlers.doing.${h.does}`) : t("handlers.notAble")}
              >
                {open ? <RemoveHandler at={at} id={h.user_id} name={h.name} me={h.me} /> : null}
              </ActionRow>
            ))}
            {open && able < 2 ? (
              <p className="text-muted-foreground px-5 py-3 text-sm">{t("handlers.alone")}</p>
            ) : null}
            {open ? (
              <OpenRow title={t("handlers.another")}>
                <AddHandlerForm at={at} people={c.can_add} />
              </OpenRow>
            ) : null}
          </OpenRows>
        </TintBox>

        <TintBox heading="h2" tone="mauve" title={t("people.never")}>
          <OpenRows>
            {c.about.map((p) => (
              <ActionRow
                key={p.id}
                title={p.name}
                meta={p.here ? t("people.named") : t("people.notHere")}
              >
                {open ? <RemovePerson at={at} id={p.id} name={p.name} /> : null}
              </ActionRow>
            ))}
            <ActionRow title={t("people.everybody")} meta={t("people.noSign")} />
          </OpenRows>
        </TintBox>
      </div>

      <TintBox heading="h2" tone="mauve" title={t("notes.title")} count={t("notes.recorded")}>
        <OpenRows>
          {c.notes.map((n) => (
            <div key={n.id} className="px-5 py-3">
              <p className="font-semibold">
                {formatDateTime(n.at)}, {n.by}
              </p>
              <p className="break-words whitespace-pre-line">{n.text}</p>
            </div>
          ))}
          {c.files.map((f) => (
            <ActionRow key={f.id} title={f.title} meta={`${formatDate(f.on)}, ${f.by}`}>
              <FileButtons at={at} id={f.id} title={f.title} canRemove={open} />
            </ActionRow>
          ))}
          {!c.notes.length && !c.files.length ? (
            <p className="text-muted-foreground px-5 py-3">{t("notes.none")}</p>
          ) : null}
          {open ? (
            <OpenRow id="add-note" title={t("notes.add")} open>
              <NoteForm {...at} />
            </OpenRow>
          ) : null}
          {open ? (
            <OpenRow title={t("files.another")}>
              <FileForm at={at} orgId={ws.organisation.id} />
            </OpenRow>
          ) : null}
        </OpenRows>
      </TintBox>

      {c.can_message ? (
        <TintBox heading="h2" tone="peach" title={t("messages.title")}>
          <OpenRows>
            {c.messages.map((m, i) => (
              <div key={i} className="px-5 py-3">
                <p className="font-semibold">
                  {m.by ? `${formatDate(m.on)}, ${m.by}` : formatDate(m.on)}
                </p>
                <p className="break-words whitespace-pre-line">{m.text}</p>
              </div>
            ))}
            {open ? (
              <div className="px-5 pt-4 pb-5">
                <MessageForm {...at} />
              </div>
            ) : null}
          </OpenRows>
        </TintBox>
      ) : null}

      <TintBox heading="h2" tone="cream" title={t("people.title")}>
        <OpenRows>
          {others.map((p) => (
            <ActionRow key={p.id} title={p.name} meta={t(`people.roles.${p.role}`)}>
              {open ? <RemovePerson at={at} id={p.id} name={p.name} /> : null}
            </ActionRow>
          ))}
          {c.nameless ? (
            <ActionRow title={t("people.unknown")} meta={t("people.unknownHint")} />
          ) : null}
          {open ? (
            <OpenRow title={t("people.another")}>
              <AddPersonForm
                at={at}
                colleagues={team.map((m) => ({
                  userId: m.userId,
                  name: m.name,
                  role: m.roleName,
                }))}
              />
            </OpenRow>
          ) : !others.length && !c.nameless ? (
            <p className="text-muted-foreground px-5 py-3">{t("people.none")}</p>
          ) : null}
        </OpenRows>
      </TintBox>

      <TintBox heading="h2" tone="cream" title={t("more")}>
        <OpenRows>
          <OpenRow title={t("log.title")} meta={t("log.hint")}>
            <ul className="flex flex-col gap-1.5 text-sm">
              {c.log.map((l, i) => (
                <li key={i} className="break-words">
                  {l.at ? formatDateTime(l.at) : formatDate(l.on)}: {what[l.what] ?? l.what}
                  {l.detail ? ` (${detail(l)})` : ""}
                  {l.by ? `, ${l.by}` : ""}
                </li>
              ))}
            </ul>
          </OpenRow>
          <OpenRow title={t("sar.title")}>
            <p>{t("sar.body")}</p>
          </OpenRow>
          {open ? (
            <OpenRow title={t("kind")} meta={t(`kinds.${c.kind}`)}>
              <ChangeKindForm at={at} kind={c.kind} />
            </OpenRow>
          ) : null}
          <OpenRow title={t("hold.title")} meta={c.held ? t("hold.on") : t("hold.off")}>
            <HoldForm at={at} held={c.held} />
          </OpenRow>
          <OpenRow title={open ? t("close.close") : t("close.open")} meta={t("close.hint")}>
            <StateButton at={at} state={c.state} />
          </OpenRow>
        </OpenRows>
      </TintBox>
      <p className="text-muted-foreground text-sm">{t("note")}</p>
    </div>
  );
}
