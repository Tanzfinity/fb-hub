import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate, formatDateTime, isoToLondonLocal, londonToday } from "@/core/time";
import {
  changeImprovement,
  moveTalk,
  planTalk,
  sayFeedback,
  sayInTalk,
  startImprovement,
  writeUpTalk,
} from "../actions";
import { TALK_KINDS, type Growing, type Meeting, type Note } from "../types";
import { sortTalks } from "../words";
import { GoalRow, TakeBack } from "./goal-rows";

type Props = { slug: string; person: string; growing: Growing };

/** `whole`: the talk itself can still be taken back, so its first words have no button of their own. */
function Notes({
  slug,
  notes,
  kind,
  whole = false,
}: {
  slug: string;
  notes: Note[];
  kind: "note" | "feedback";
  whole?: boolean;
}) {
  if (!notes.length) return null;
  return (
    <ul className="flex flex-col gap-3">
      {notes.map((n) => (
        <li key={n.id}>
          <p className="text-muted-foreground text-sm">
            {n.by_name}, {formatDate(n.at)}
          </p>
          <p className="break-words whitespace-pre-line">{n.body}</p>
          {n.mine && !whole ? <TakeBack slug={slug} kind={kind} id={n.id} /> : null}
        </li>
      ))}
    </ul>
  );
}

async function Say({ slug, meeting, label }: { slug: string; meeting: string; label: string }) {
  const t = await getTranslations("hr.growing");
  return (
    <ActionForm action={sayInTalk}>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="meetingId" value={meeting} />
      <Field id={`say-${meeting}`} label={label}>
        <Textarea name="words" required minLength={2} maxLength={4000} rows={3} />
      </Field>
      <SubmitButton variant="secondary" className="self-start">
        {t("addWords")}
      </SubmitButton>
    </ActionForm>
  );
}

async function KindField({ id }: { id: string }) {
  const t = await getTranslations("hr.growing");
  return (
    <Field id={id} label={t("kind")}>
      <Select name="kind" defaultValue="one_to_one">
        {TALK_KINDS.map((k) => (
          <option key={k} value={k}>
            {t(`kinds.${k}`)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

async function WriteUp({
  slug,
  person,
  meeting,
}: {
  slug: string;
  person: string;
  meeting?: Meeting;
}) {
  const t = await getTranslations("hr.growing");
  const id = meeting?.id ?? "new";
  const today = londonToday();
  const day = meeting?.planned_at ? isoToLondonLocal(meeting.planned_at).slice(0, 10) : today;
  return (
    <ActionForm action={writeUpTalk}>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="person" value={person} />
      <input type="hidden" name="meetingId" value={meeting?.id ?? ""} />
      {meeting ? <input type="hidden" name="kind" value={meeting.kind} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        {meeting ? null : <KindField id="up-kind" />}
        <Field id={`on-${id}`} label={t("day")}>
          <Input
            type="date"
            name="on"
            required
            max={today}
            defaultValue={day > today ? today : day}
          />
        </Field>
      </div>
      <Field id={`up-${id}`} label={t("said")} hint={t("noHealth")}>
        <Textarea name="words" required minLength={2} maxLength={4000} rows={4} />
      </Field>
      <SubmitButton className="self-start">{t("saveTalk")}</SubmitButton>
    </ActionForm>
  );
}

/** One-to-ones and reviews: what is planned, what was said, and both sides' words. */
export async function TalksBox({ slug, person, growing: g }: Props) {
  const t = await getTranslations("hr.growing");
  const { planned, held } = sortTalks(g.meetings);
  const manager = g.side === "manager";
  const reader = g.side === "hr";
  const row = (m: Meeting) => (
    <OpenRow
      key={m.id}
      title={m.held_on ? formatDate(m.held_on) : t("cancelled")}
      meta={t("with", { kind: t(`kinds.${m.kind}`), name: m.by_name })}
      phoneFit
    >
      <div className="flex flex-col gap-4">
        {m.shared ? <p className="text-muted-foreground text-sm">{t("sharedTalk")}</p> : null}
        <Notes slug={slug} notes={m.notes} kind="note" whole={m.mine} />
        {m.cancelled || reader ? null : <Say slug={slug} meeting={m.id} label={t("yourWords")} />}
        {m.mine ? <TakeBack slug={slug} kind="meeting" id={m.id} /> : null}
      </div>
    </OpenRow>
  );
  return (
    <TintBox
      heading="h2"
      tone="mauve"
      title={t("talks")}
      count={reader || g.share_one_to_ones ? undefined : t("bothRead")}
    >
      {g.others_talked ? (
        <BoxBody className="text-muted-foreground">{t("othersTalked", { name: g.name })}</BoxBody>
      ) : !planned.length && !held.length ? (
        <BoxBody className="text-muted-foreground">{t("noTalks")}</BoxBody>
      ) : null}
      <OpenRows>
        {planned.map((m) => (
          <OpenRow
            key={m.id}
            title={formatDateTime(m.planned_at)}
            meta={t("with", { kind: t(`kinds.${m.kind}`), name: m.by_name })}
            word={t("plannedWord")}
            phoneFit
          >
            <div className="flex flex-col gap-5">
              {m.shared ? <p className="text-muted-foreground text-sm">{t("sharedTalk")}</p> : null}
              <Notes slug={slug} notes={m.notes} kind="note" />
              {reader ? null : <Say slug={slug} meeting={m.id} label={t("toTalkAbout")} />}
              {manager ? (
                <>
                  <WriteUp slug={slug} person={person} meeting={m} />
                  <ActionForm action={moveTalk}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="meetingId" value={m.id} />
                    <Field id={`at-${m.id}`} label={t("anotherTime")}>
                      <Input
                        type="datetime-local"
                        name="at"
                        required
                        defaultValue={isoToLondonLocal(m.planned_at)}
                      />
                    </Field>
                    <SubmitButton variant="secondary" className="self-start">
                      {t("move")}
                    </SubmitButton>
                  </ActionForm>
                  <ActionForm action={moveTalk}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="meetingId" value={m.id} />
                    <input type="hidden" name="cancel" value="1" />
                    <SubmitButton variant="ghost" className="self-start">
                      {t("cancel")}
                    </SubmitButton>
                  </ActionForm>
                </>
              ) : null}
            </div>
          </OpenRow>
        ))}
        {held.slice(0, 3).map(row)}
        {held.length > 3 ? (
          <OpenRow title={t("earlier", { n: held.length - 3 })} flush>
            {held.slice(3).map(row)}
          </OpenRow>
        ) : null}
        {manager ? (
          <>
            <OpenRow title={t("planOne")} openLabel={t("add")}>
              <ActionForm action={planTalk}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="person" value={person} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <KindField id="plan-kind" />
                  <Field id="plan-at" label={t("when")}>
                    <Input type="datetime-local" name="at" required />
                  </Field>
                </div>
                <SubmitButton className="self-start">{t("planIt")}</SubmitButton>
              </ActionForm>
            </OpenRow>
            <OpenRow title={t("writeUp")} openLabel={t("add")}>
              <WriteUp slug={slug} person={person} />
            </OpenRow>
          </>
        ) : null}
      </OpenRows>
    </TintBox>
  );
}

/** Short words at any time; the person can answer. Nothing is drawn for the person until there is some. */
export async function FeedbackBox({ slug, person, growing: g }: Props) {
  const t = await getTranslations("hr.growing");
  if (!g.feedback.length && g.side !== "manager") return null;
  return (
    <TintBox heading="h2" tone="cream" title={t("feedback")}>
      {g.feedback.length ? (
        <BoxBody>
          <Notes slug={slug} notes={g.feedback} kind="feedback" />
        </BoxBody>
      ) : null}
      {g.side === "hr" ? null : (
        <OpenRows>
          <OpenRow title={t(g.side === "self" ? "answer" : "giveFeedback")} openLabel={t("add")}>
            <ActionForm action={sayFeedback}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="person" value={person} />
              <Field id="feedback-words" label={t("yourWords")} hint={t("noHealth")}>
                <Textarea name="words" required minLength={2} maxLength={2000} rows={3} />
              </Field>
              <SubmitButton className="self-start">{t("send")}</SubmitButton>
            </ActionForm>
          </OpenRow>
        </OpenRows>
      )}
    </TintBox>
  );
}

/** Improvement plans: goals, the help offered, and until when. Only drawn when there is one. */
export async function PlansBox({
  slug,
  growing: g,
  owner,
}: {
  slug: string;
  growing: Growing;
  owner: string;
}) {
  const t = await getTranslations("hr.growing");
  const { plans } = sortTalks(g.meetings);
  const today = londonToday();
  if (!plans.length)
    return g.side === "hr" && !g.left ? (
      <TintBox heading="h2" tone="mauve" title={t("improvement")}>
        <BoxBody className="text-muted-foreground">{t("noPlan")}</BoxBody>
      </TintBox>
    ) : null;
  return (
    <>
      {plans.map((m) => {
        const running = (m.ends_on ?? "") >= today;
        return (
          <TintBox
            key={m.id}
            heading="h2"
            tone="mauve"
            title={t("improvement")}
            count={t(running ? "until" : "ended", { date: formatDate(m.ends_on) })}
            description={t("planWho")}
          >
            <BoxBody>
              <div>
                <h3 className="font-bold">{t("helpOffered")}</h3>
                <p className="break-words whitespace-pre-line">{m.help}</p>
              </div>
              <Notes slug={slug} notes={m.notes} kind="note" whole={m.mine} />
              {m.mine ? <TakeBack slug={slug} kind="meeting" id={m.id} /> : null}
            </BoxBody>
            <OpenRows>
              {g.goals
                .filter((x) => x.plan_id === m.id)
                .map((x) => (
                  <GoalRow key={x.id} slug={slug} goal={x} owner={owner} />
                ))}
              {g.side === "hr" ? null : (
                <OpenRow title={t("addWords")} openLabel={t("add")}>
                  <Say slug={slug} meeting={m.id} label={t("yourWords")} />
                </OpenRow>
              )}
              {g.side === "manager" && running ? (
                <OpenRow title={t("changeEnd")} openLabel={t("change")}>
                  <ActionForm action={changeImprovement}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="meetingId" value={m.id} />
                    <Field id={`ends-${m.id}`} label={t("ends")}>
                      <Input
                        type="date"
                        name="ends"
                        required
                        min={today}
                        defaultValue={m.ends_on ?? ""}
                      />
                    </Field>
                    <Field id={`why-${m.id}`} label={t("why")}>
                      <Textarea name="words" required minLength={2} maxLength={4000} rows={2} />
                    </Field>
                    <SubmitButton className="self-start">{t("save")}</SubmitButton>
                  </ActionForm>
                </OpenRow>
              ) : null}
            </OpenRows>
          </TintBox>
        );
      })}
    </>
  );
}

/** For a manager, at the end of the page: a review with goals, help and dates. */
export async function StartImprovement({ slug, person }: { slug: string; person: string }) {
  const t = await getTranslations("hr.growing");
  return (
    <TintBox heading="h2" tone="cream" title={t("improvement")}>
      <OpenRows>
        <OpenRow title={t("startPlan")} meta={t("startPlanHint")} openLabel={t("start")}>
          <ActionForm action={startImprovement} className="max-w-3xl">
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="person" value={person} />
            <p className="text-muted-foreground text-sm">{t("planWho")}</p>
            <Field id="plan-words" label={t("planWords")} hint={t("noHealth")}>
              <Textarea name="words" required minLength={2} maxLength={4000} rows={3} />
            </Field>
            <Field id="plan-goals" label={t("planGoals")} hint={t("planGoalsHint")}>
              <Textarea name="goals" required minLength={3} maxLength={2100} rows={3} />
            </Field>
            <Field id="plan-help" label={t("planHelp")}>
              <Textarea name="help" required minLength={2} maxLength={4000} rows={2} />
            </Field>
            <Field id="plan-ends" label={t("ends")}>
              <Input type="date" name="ends" required min={londonToday()} />
            </Field>
            <SubmitButton className="self-start">{t("startPlan")}</SubmitButton>
          </ActionForm>
        </OpenRow>
      </OpenRows>
    </TintBox>
  );
}
