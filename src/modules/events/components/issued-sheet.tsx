import { getTranslations } from "next-intl/server";
import { formatClock, formatDate, formatDateTime } from "@/core/time";
import { groupBySection, guestsToCater, type SheetSnapshot } from "../constants";
import { MenuSection, type SheetMenuState } from "./menu-section";

/**
 * An issued function sheet, as frozen when it was issued (no prices). Laid out for
 * reading on a phone and for printing on A4.
 */
export async function IssuedSheet({
  snapshot,
  version,
  issuedAt,
  issuedBy,
  changeNote,
  orgSlug,
  menu,
}: {
  snapshot: SheetSnapshot;
  version: number;
  issuedAt: string;
  issuedBy: string | null;
  changeNote: string | null;
  orgSlug: string;
  /** What the viewer may do with the menu version recorded on this sheet. */
  menu: SheetMenuState;
}) {
  const t = await getTranslations("events.issued");
  const te = await getTranslations("events");
  const ta = await getTranslations("allergens.names");
  const tm = await getTranslations("events.menu");
  const sameDay = formatDate(snapshot.starts_at) === formatDate(snapshot.ends_at);
  const facts: [string, string | null][] = [
    [
      t("when"),
      sameDay
        ? t("whenSameDay", {
            date: formatDate(snapshot.starts_at),
            from: formatClock(snapshot.starts_at),
            to: formatClock(snapshot.ends_at),
          })
        : t("whenRange", {
            from: formatDateTime(snapshot.starts_at),
            to: formatDateTime(snapshot.ends_at),
          }),
    ],
    [t("where"), [snapshot.space, snapshot.location].filter(Boolean).join(", ") || null],
    [te("form.type"), te(`types.${snapshot.event_type}`)],
    [
      t("guests"),
      snapshot.final_guests !== null
        ? t("guestsFinal", { count: guestsToCater(snapshot) })
        : t("guestsExpected", { count: snapshot.guests }),
    ],
    [te("form.layout"), snapshot.layout ? te(`layouts.${snapshot.layout}`) : null],
    [te("form.coordinator"), snapshot.coordinator],
  ];
  const groups = groupBySection(snapshot.lines);
  const dietaryGuests = snapshot.dietary.reduce((n, d) => n + d.guests, 0);

  return (
    <article className="flex flex-col gap-6 print:gap-4 print:text-[11pt]">
      <header className="flex flex-col gap-1">
        <p className="text-muted-foreground text-sm">
          {t("version", { version, date: formatDateTime(issuedAt) })}
          {issuedBy ? ` · ${t("issuedBy", { name: issuedBy })}` : ""}
        </p>
        <h2 className="text-2xl font-semibold">{snapshot.title}</h2>
        {changeNote ? (
          <p className="text-sm">
            <span className="font-medium">{t("changes")}</span> {changeNote}
          </p>
        ) : null}
      </header>

      <dl className="grid gap-3 text-sm sm:grid-cols-2 print:grid-cols-2">
        {facts
          .filter(([, v]) => v)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
      </dl>

      {snapshot.team_notes ? (
        <section aria-labelledby="sheet-notes" className="flex flex-col gap-1">
          <h3 id="sheet-notes" className="font-semibold">
            {t("notes")}
          </h3>
          <p className="text-sm whitespace-pre-line">{snapshot.team_notes}</p>
        </section>
      ) : null}

      {snapshot.fields?.length ? (
        <section aria-labelledby="sheet-extra" className="flex break-inside-avoid flex-col gap-2">
          <h3 id="sheet-extra" className="border-border border-b pb-1 font-semibold">
            {t("extraDetails")}
          </h3>
          <dl className="grid gap-3 text-sm sm:grid-cols-2 print:grid-cols-2">
            {snapshot.fields.map((f, i) => (
              <div key={i}>
                <dt className="text-muted-foreground">{f.name}</dt>
                <dd className="font-medium whitespace-pre-line">{f.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      <MenuSection
        orgSlug={orgSlug}
        state={menu}
        labels={{
          title: tm("title"),
          open: tm("open"),
          openError: tm("openError"),
          version: menu.kind === "none" ? "" : tm("sheetVersion", { version: menu.version }),
          withdrawn: tm("withdrawnShort"),
          note: tm("note"),
        }}
      />

      {groups.map((g) => (
        <section
          key={g.section}
          aria-labelledby={`sheet-${g.section}`}
          className="flex break-inside-avoid flex-col gap-2"
        >
          <h3 id={`sheet-${g.section}`} className="border-border border-b pb-1 font-semibold">
            {te(`sections.${g.section}`)}
          </h3>
          <ul className="flex flex-col gap-2">
            {g.lines.map((l, i) => (
              <li key={i} className="flex gap-3 text-sm">
                <span className="w-12 shrink-0 font-semibold tabular-nums">{l.at_time ?? ""}</span>
                <span className="flex-1">
                  {l.description}
                  {l.notes ? (
                    <span className="text-muted-foreground block text-sm">{l.notes}</span>
                  ) : null}
                </span>
                {l.quantity !== null ? (
                  <span className="shrink-0 tabular-nums">× {l.quantity}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section aria-labelledby="sheet-diet" className="flex break-inside-avoid flex-col gap-2">
        <h3 id="sheet-diet" className="border-border border-b pb-1 font-semibold">
          {t("dietary", { count: dietaryGuests })}
        </h3>
        {snapshot.dietary.length ? (
          <ul className="flex flex-col gap-2">
            {snapshot.dietary.map((d, i) => (
              <li key={i} className="text-sm">
                <span className="font-semibold">{d.guest_label}</span>
                {d.guests > 1 ? ` (${t("dietGuests", { count: d.guests })})` : ""}: {d.requirement}
                {d.allergens.length ? (
                  <span className="text-muted-foreground block text-sm">
                    {t("avoid", { list: d.allergens.map((a) => ta(a)).join(", ") })}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">{t("noDietary")}</p>
        )}
        <p className="text-muted-foreground text-sm">{t("allergyNote")}</p>
      </section>
    </article>
  );
}
