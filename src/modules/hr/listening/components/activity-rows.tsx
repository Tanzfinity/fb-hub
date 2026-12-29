import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { ActionRow } from "@/components/ui/open-row";
import { formatDate } from "@/core/time";
import { cancelActivity, joinActivity } from "../actions";
import type { Activity } from "../shared";

/** What is coming up: how many are coming for everybody, names only for those coming. */
export async function ActivityRows({
  slug,
  activities,
  hr = false,
}: {
  slug: string;
  activities: Activity[];
  /** HR's page: cancel in place of "I'm in". */
  hr?: boolean;
}) {
  const t = await getTranslations("hr.listening.activities");
  return (
    <div className="divide-border border-border divide-y border-t">
      {activities.map((a) => (
        <ActionRow
          key={a.id}
          title={a.title}
          word={a.cancelled ? t("cancelled") : undefined}
          alert={a.cancelled}
          meta={
            <>
              <p>
                {[
                  a.at ? t("dayAt", { date: formatDate(a.on), time: a.at }) : formatDate(a.on),
                  a.place,
                  hr ? (a.property ?? t("everybody")) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {a.details ? <p>{a.details}</p> : null}
              {a.cancelled ? null : (
                <p>
                  {a.in ? t("with", { names: a.names.join(", ") }) : t("coming", { n: a.count })}
                </p>
              )}
            </>
          }
        >
          {hr && a.can_cancel ? (
            <ActionForm action={cancelActivity}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="activityId" value={a.id} />
              <SubmitButton size="md" variant="secondary">
                <span>
                  {t("cancel")}
                  <span className="sr-only">, {a.title}</span>
                </span>
              </SubmitButton>
            </ActionForm>
          ) : null}
          {!hr && !a.cancelled ? (
            <ActionForm action={joinActivity}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="activityId" value={a.id} />
              <input type="hidden" name="coming" value={a.in ? "no" : "yes"} />
              <SubmitButton size="md" variant="secondary">
                <span>
                  {a.in ? t("leave") : t("join")}
                  <span className="sr-only">, {a.title}</span>
                </span>
              </SubmitButton>
            </ActionForm>
          ) : null}
        </ActionRow>
      ))}
    </div>
  );
}
