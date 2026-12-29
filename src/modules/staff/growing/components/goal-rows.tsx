import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Badge } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ActionRow, OpenRow } from "@/components/ui/open-row";
import { formatDate, londonToday } from "@/core/time";
import { addGoal, takeBack, updateGoal } from "../actions";
import { GOAL_STATES, type Goal } from "../types";
import { STATE_TONE } from "../words";

/** Take back something written by mistake: only its writer, for a day, until the other one adds to it. */
export async function TakeBack({
  slug,
  kind,
  id,
}: {
  slug: string;
  kind: "goal" | "meeting" | "note" | "feedback";
  id: string | number;
}) {
  const t = await getTranslations("hr.growing");
  return (
    <ActionForm action={takeBack}>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <SubmitButton size="sm" variant="ghost" className="-ms-4 self-start">
        {t("takeBack")}
      </SubmitButton>
    </ActionForm>
  );
}

/** One goal: opens to its story and, for whoever may, how it is going. */
export async function GoalRow({
  slug,
  goal: g,
  owner,
}: {
  slug: string;
  goal: Goal;
  owner: string;
}) {
  const t = await getTranslations("hr.growing");
  const whose =
    g.level === "person"
      ? owner
      : g.level === "business"
        ? t("businessGoal")
        : t("teamGoal", { team: g.team ?? "" });
  const meta = [
    whose,
    g.due_on ? t("due", { date: formatDate(g.due_on) }) : null,
    g.helps ? t("helps", { goal: g.helps }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const state = <Badge tone={STATE_TONE[g.state]}>{t(`states.${g.state}`)}</Badge>;
  const updates = g.updates ?? [];
  if (!g.can_change && !updates.length)
    return <ActionRow title={g.title} meta={meta} word={state} phoneFit />;
  return (
    <OpenRow title={g.title} meta={meta} word={state} phoneFit>
      <div className="flex flex-col gap-4">
        {g.by_name ? (
          <p className="text-muted-foreground text-sm">
            {t("setBy", { name: g.by_name, date: formatDate(g.at) })}
          </p>
        ) : null}
        {updates.length ? (
          <ul className="flex flex-col gap-3">
            {updates.map((u, i) => (
              <li key={i}>
                <p className="text-muted-foreground text-sm">
                  {[
                    `${u.by_name}, ${formatDate(u.at)}`,
                    u.state ? t(`states.${u.state}`) : null,
                    u.due_on ? t("newDate", { date: formatDate(u.due_on) }) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {u.body ? <p className="break-words whitespace-pre-line">{u.body}</p> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {g.can_change ? (
          <ActionForm action={updateGoal}>
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="goalId" value={g.id} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={`state-${g.id}`} label={t("howNow")}>
                <Select name="state" defaultValue={g.state}>
                  {GOAL_STATES.map((s) => (
                    <option key={s} value={s}>
                      {t(`states.${s}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id={`due-${g.id}`} label={t("dueLabel")}>
                <Input type="date" name="due" defaultValue={g.due_on ?? ""} />
              </Field>
            </div>
            {g.level === "person" ? (
              <Field id={`words-${g.id}`} label={t("fewWords")} optionalLabel={t("optional")}>
                <Textarea name="words" maxLength={1000} rows={2} />
              </Field>
            ) : null}
            <SubmitButton className="self-start">{t("save")}</SubmitButton>
          </ActionForm>
        ) : null}
        {g.mine ? <TakeBack slug={slug} kind="goal" id={g.id} /> : null}
      </div>
    </OpenRow>
  );
}

type Team = { location_id: string; department_id: string | null; name: string };
const key = (x: Team) => [x.location_id, x.department_id].filter(Boolean).join(":");

/** A new goal: for `person`, for one of `teams`, or for the business. */
export async function AddGoal({
  slug,
  person,
  supports = [],
  teams,
}: {
  slug: string;
  person?: string;
  supports?: { id: string; title: string }[];
  teams?: Team[];
}) {
  const t = await getTranslations("hr.growing");
  const level = person ? "person" : teams ? "team" : "business";
  return (
    <OpenRow title={t(`addGoalFor.${level}`)} openLabel={t("add")}>
      <ActionForm action={addGoal}>
        <input type="hidden" name="orgSlug" value={slug} />
        <input type="hidden" name="level" value={level} />
        <input type="hidden" name="person" value={person ?? ""} />
        <Field id={`${level}-title`} label={t("goal")} hint={person ? undefined : t("sharedHint")}>
          <Input name="title" required minLength={3} maxLength={200} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          {teams ? (
            <Field id={`${level}-team`} label={t("team")}>
              <Select name="team" required defaultValue={teams.length === 1 ? key(teams[0]!) : ""}>
                {teams.length === 1 ? null : <option value="">{t("chooseTeam")}</option>}
                {teams.map((x) => (
                  <option key={key(x)} value={key(x)}>
                    {x.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field id={`${level}-due`} label={t("dueLabel")} optionalLabel={t("optional")}>
            <Input type="date" name="due" min={londonToday()} />
          </Field>
          {supports.length ? (
            <Field id={`${level}-supports`} label={t("supports")} optionalLabel={t("optional")}>
              <Select name="supports" defaultValue="">
                <option value="">{t("none")}</option>
                {supports.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
        <SubmitButton className="self-start">{t("addGoalFor.person")}</SubmitButton>
      </ActionForm>
    </OpenRow>
  );
}
