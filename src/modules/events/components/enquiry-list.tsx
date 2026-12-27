import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { formatDate, formatTime } from "@/core/time";
import { cn } from "@/lib/utils";
import { answerEnquiry } from "../actions";
import { received, type Enquiry, type RoomsForDay } from "../enquiries";

const COLUMNS =
  "lg:grid lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1.8fr)_minmax(0,1fr)_11rem] lg:gap-x-6";
const CONTACT_ROW = "flex flex-wrap gap-x-4 md:contents";
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

/** One line of facts, with its column name for phones and screen readers. */
function Cell({
  label,
  first,
  second,
}: {
  label: string;
  first: React.ReactNode;
  second?: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 gap-3 lg:flex-col lg:gap-0">
      <span className="text-muted-foreground w-24 shrink-0 text-sm leading-6 lg:sr-only">
        {label}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="break-words">{first}</span>
        {second ? (
          <span className="text-muted-foreground text-sm break-words">{second}</span>
        ) : null}
      </span>
    </div>
  );
}

/** Enquiries as rows (approved drawing 2, 25/12/2026): new ones can become a booking. */
export async function EnquiryList({
  orgSlug,
  enquiries,
  rooms,
  manages,
  now,
  today,
}: {
  orgSlug: string;
  enquiries: Enquiry[];
  /** Which rooms could take each one; only for the new ones. */
  rooms: Map<string, RoomsForDay> | null;
  /** May answer them: false for somebody who only reads. */
  manages: boolean;
  now: number;
  today: string;
}) {
  const t = await getTranslations("events.enquiries");
  const te = await getTranslations("events");
  const base = `/app/${orgSlug}/events`;

  const roomLines = (e: Enquiry): [string, string | null] => {
    if (e.wanted_on < today) return [t("rooms.past"), null];
    const r = rooms?.get(e.id);
    if (!r) return [t("rooms.unknown"), null];
    if (r.state === "none_set_up") return [t("rooms.noneSetUp"), null];
    const name = (f: RoomsForDay["free"][number]) =>
      f.holds
        ? t(f.standing ? "rooms.standing" : "rooms.sized", { name: f.name, holds: f.holds })
        : f.name;
    if (r.state === "all" && r.total > 1) return [t("rooms.all", { count: r.total }), null];
    if (r.free.length) {
      const [one, ...more] = r.free.map(name);
      return [one, more.join(", ") || null];
    }
    return [
      t(r.state === "taken" ? "rooms.taken" : "rooms.tooSmall"),
      r.held
        ? r.held.until
          ? t("rooms.heldUntil", { name: r.held.name, date: formatDate(r.held.until) })
          : t("rooms.held", { name: r.held.name })
        : null,
    ];
  };

  return (
    <div
      data-raised="plain"
      className="border-border bg-surface overflow-hidden rounded-(--radius-box) border"
    >
      <div aria-hidden className={cn("bg-box-peach hidden px-5 py-3 font-bold", COLUMNS)}>
        <span>{t("columns.enquiry")}</span>
        <span>{t("columns.date")}</span>
        <span>{rooms ? t("columns.rooms") : t("columns.answer")}</span>
        <span>{t("columns.received")}</span>
      </div>
      <ul className="divide-border border-border divide-y lg:border-t">
        {enquiries.map((e) => {
          const age = received(e.created_at, now);
          const isNew = e.status === "new";
          const title = t("line", { type: te(`types.${e.event_type}`), guests: e.guests });
          const [first, second] = isNew
            ? roomLines(e)
            : [t(`statuses.${e.status}`), e.answered_at ? formatDate(e.answered_at) : null];
          return (
            <li key={e.id} className="flex flex-col gap-1 px-5 py-4">
              <div className={cn("flex flex-col gap-2", COLUMNS)}>
                <div className="flex min-w-0 flex-col">
                  <h2 className="font-bold break-words">{title}</h2>
                  <span className="text-muted-foreground text-sm break-words">
                    {e.date_flexible
                      ? t("canMove", { who: e.company ?? e.name })
                      : (e.company ?? e.name)}
                  </span>
                </div>
                <Cell
                  label={t("columns.date")}
                  first={`${weekday.format(new Date(`${e.wanted_on}T00:00:00Z`))} ${formatDate(e.wanted_on)}`}
                  second={
                    [
                      e.start_time ? t("from", { time: formatTime(e.start_time) }) : null,
                      e.date_flexible ? null : t("fixed"),
                    ]
                      .filter(Boolean)
                      .join(", ") || null
                  }
                />
                <Cell
                  label={isNew ? t("columns.rooms") : t("columns.answer")}
                  first={first}
                  second={second}
                />
                <Cell
                  label={t("columns.received")}
                  first={
                    isNew && age.late ? (
                      <span className="bg-warning-tint text-warning inline-flex rounded-full px-3 py-0.5 text-sm font-semibold">
                        {t(`waiting.${age.unit as "hours" | "days"}`, { n: age.n })}
                      </span>
                    ) : (
                      t(`ago.${age.unit}`, { n: age.n })
                    )
                  }
                />
                {isNew && manages ? (
                  <Button asChild size="md" className="mt-2 self-start lg:mt-0">
                    <Link href={`${base}/new?enquiry=${e.id}`}>
                      {t("start")}
                      <span className="sr-only">: {title}</span>
                    </Link>
                  </Button>
                ) : e.event_id ? (
                  <Button asChild size="md" variant="secondary" className="mt-2 self-start lg:mt-0">
                    <Link href={`${base}/${e.event_id}`}>
                      {t("openBooking")}
                      <span className="sr-only">: {title}</span>
                    </Link>
                  </Button>
                ) : null}
              </div>
              <details>
                <summary className="text-accent-text inline-flex min-h-11 cursor-pointer list-none items-center underline underline-offset-4 [&::-webkit-details-marker]:hidden">
                  {t("details")}
                  <span className="sr-only">: {title}</span>
                </summary>
                <div className="flex max-w-3xl flex-col gap-4 pt-1 pb-2">
                  {/* On a phone, a fact that does not fit beside its name goes under it. */}
                  <dl className="flex flex-col gap-x-4 gap-y-1 md:grid md:grid-cols-[auto_minmax(0,1fr)]">
                    <div className={CONTACT_ROW}>
                      <dt className="text-muted-foreground w-20 shrink-0 md:w-auto">
                        {t("contact.name")}
                      </dt>
                      <dd className="max-w-full min-w-0 break-words">
                        {[e.name, e.company].filter(Boolean).join(", ")}
                      </dd>
                    </div>
                    <div className={CONTACT_ROW}>
                      <dt className="text-muted-foreground w-20 shrink-0 md:w-auto">
                        {t("contact.phone")}
                      </dt>
                      <dd>
                        <a
                          className="text-accent-text underline underline-offset-4"
                          href={`tel:${e.phone.replace(/[^0-9+]/g, "")}`}
                        >
                          {e.phone}
                        </a>
                      </dd>
                    </div>
                    <div className={CONTACT_ROW}>
                      <dt className="text-muted-foreground w-20 shrink-0 md:w-auto">
                        {t("contact.email")}
                      </dt>
                      <dd className="max-w-full min-w-0 break-words">
                        <a
                          className="text-accent-text underline underline-offset-4"
                          href={`mailto:${encodeURIComponent(e.email)}?subject=${encodeURIComponent(t("contact.subject", { ref: e.ref }))}`}
                        >
                          {e.email}
                        </a>
                      </dd>
                    </div>
                    <div className={CONTACT_ROW}>
                      <dt className="text-muted-foreground w-20 shrink-0 md:w-auto">
                        {t("contact.reference")}
                      </dt>
                      <dd>{e.ref}</dd>
                    </div>
                  </dl>
                  {e.message ? (
                    <p className="break-words whitespace-pre-line">{e.message}</p>
                  ) : (
                    <p className="text-muted-foreground">{t("noMessage")}</p>
                  )}
                  {!manages || e.status === "booked" ? null : (
                    <div className="flex flex-wrap gap-3">
                      {(isNew ? (["declined", "spam"] as const) : (["new"] as const)).map(
                        (status) => (
                          <ActionForm key={status} action={answerEnquiry} className="gap-2">
                            <input type="hidden" name="orgSlug" value={orgSlug} />
                            <input type="hidden" name="enquiryId" value={e.id} />
                            <input type="hidden" name="status" value={status} />
                            <SubmitButton size="md" variant="secondary">
                              {t(`answers.${status}`)}
                              <span className="sr-only">: {title}</span>
                            </SubmitButton>
                          </ActionForm>
                        ),
                      )}
                    </div>
                  )}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
