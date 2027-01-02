"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { orLost } from "../lost";
import { carriedWords, carryWords } from "../carry";
import {
  REPORT_KINDS,
  firstName,
  namedPeople,
  readersLeft,
  toNamed,
  writesAbout,
  type Colleague,
  type Named,
  type ReadersAnswer,
} from "../shared";
import { readersAt, sendReport } from "../speak-up-actions";

const OUTSIDE = "outside";
const CHOICE =
  "border-input has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-14 cursor-pointer items-center gap-3 rounded-sm border-[1.5px] px-4 py-2 has-focus-visible:outline-2";

/**
 * Speak up (drawing 3). Who it is about comes first, because it decides who can read it; with
 * nobody left there is no box to write in. Nothing typed is kept on the phone, sent before "Send"
 * or put in the address.
 */
export function SpeakUpForm({
  orgSlug,
  colleagues,
  locations,
  defaultLocationId,
  first,
}: {
  orgSlug: string;
  colleagues: Colleague[];
  locations: { id: string; name: string }[];
  defaultLocationId: string;
  /** Who can read a report about the default property. */
  first: ReadersAnswer;
}) {
  const t = useTranslations("hr.speakUp");
  const clientId = useRef<string | null>(null);
  const [chosen, setChosen] = useState<Named[]>([]);
  const [typed, setTyped] = useState("");
  const [locationId, setLocationId] = useState(defaultLocationId);
  const [answer, setAnswer] = useState(first);
  const [pick, setPick] = useState<string | null>(null);
  const [kind, setKind] = useState<(typeof REPORT_KINDS)[number]>("harassment");
  const [text, setText] = useState(carriedWords);
  const [carried] = useState(() => carriedWords() !== "");
  useEffect(() => carryWords(""), []);
  const ta = useTranslations("actions");
  const [nameless, setNameless] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ code?: string; reader: string; note?: string } | null>(null);
  const [pending, start] = useTransition();

  const about = namedPeople(chosen, typed, colleagues);
  const readers = readersLeft(answer.readers, about);
  // A choice only holds while that person can still read it.
  const reader = readers.find((r) => r.user_id === pick);
  const outside = pick === OUTSIDE || readers.length === 0;

  function add() {
    const name = typed.replace(/\s+/g, " ").trim();
    if (name.length < 2 || chosen.length >= 9) return;
    setChosen([...chosen, toNamed(name, colleagues)]);
    setTyped("");
  }

  function changePlace(id: string) {
    setError(null);
    start(async () => {
      const result = await orLost(readersAt(orgSlug, id), t("errors.lost"), ta);
      if (result.status !== "success") return setError(result.message ?? t("errors.details"));
      setLocationId(id);
      setAnswer(result.data as ReadersAnswer);
      setPick(null);
    });
  }

  function send() {
    if (!reader) return setError(t("errors.reader"));
    if (text.trim().length < 2) return setError(t("errors.text"));
    setError(null);
    // The same id until it is sent, so a second press or a lost answer never makes two.
    const id = (clientId.current ??= crypto.randomUUID());
    start(async () => {
      const result = await orLost(
        sendReport(orgSlug, {
          clientId: id,
          kind,
          locationId,
          about: about.map((p) => ("user_id" in p ? { user_id: p.user_id } : { name: p.name })),
          reader: reader.user_id,
          text,
          nameless,
        }),
        t("errors.lostSending"),
        ta,
      );
      if (result.status !== "success") return setError(result.message ?? t("errors.details"));
      clientId.current = null;
      setDone({ code: result.value, reader: firstName(reader.name), note: result.warning });
      setChosen([]);
      setTyped("");
      setText("");
      setPick(null);
      setNameless(false);
    });
  }

  if (done) {
    return (
      <TintBox heading="h2" tone="peach" title={t("done.title", { name: done.reader })}>
        <BoxBody role="status">
          {done.note ? <Alert tone="warning">{done.note}</Alert> : null}
          {done.code ? (
            <>
              <p>{t("done.code")}</p>
              <p
                data-testid="report-code"
                className="bg-tint rounded-sm px-3 py-3 text-center font-mono text-lg font-bold"
              >
                {done.code}
              </p>
              <p className="font-semibold">{t("done.codeOnce")}</p>
              <p>{t("done.tomorrow", { name: done.reader })}</p>
            </>
          ) : (
            <p>{t("done.named", { name: done.reader })}</p>
          )}
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            onClick={() => setDone(null)}
          >
            {done.code ? t("done.written") : t("done.close")}
          </Button>
        </BoxBody>
      </TintBox>
    );
  }

  return (
    <form
      autoComplete="off"
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {carried ? (
        <Alert tone="info" live={false}>
          {t("carried")}
        </Alert>
      ) : null}
      <TintBox heading="h2" tone="peach" title={t("about.title")}>
        <BoxBody>
          <p>{t("about.promise")}</p>
          {chosen.length ? (
            <ul className="flex flex-col gap-2">
              {chosen.map((p, i) => (
                <li
                  key={i}
                  className="border-input flex min-h-12 items-center justify-between gap-3 rounded-sm border-[1.5px] pl-4"
                >
                  <span className="min-w-0 font-semibold break-words">{p.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    className="px-3"
                    onClick={() => setChosen(chosen.filter((_, j) => j !== i))}
                  >
                    <span>
                      {t("about.remove")}
                      <span className="sr-only">, {p.name}</span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <Field
            id="speak-about"
            label={chosen.length ? t("about.another") : t("about.name")}
            hint={t("about.hint")}
          >
            <Input
              list="speak-colleagues"
              value={typed}
              maxLength={120}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                add();
              }}
            />
          </Field>
          <datalist id="speak-colleagues">
            {colleagues.map((c) => (
              <option key={c.userId} value={c.name}>
                {c.role}
              </option>
            ))}
          </datalist>
          {typed.trim().length > 1 ? (
            <Button type="button" variant="secondary" className="self-start" onClick={add}>
              {t("about.add")}
            </Button>
          ) : null}
        </BoxBody>
      </TintBox>

      <TintBox heading="h2" tone="cream" title={t("reader.title")}>
        <BoxBody>
          {locations.length > 1 ? (
            <Field id="speak-place" label={t("place")}>
              <Select
                value={locationId}
                disabled={pending}
                onChange={(e) => changePlace(e.target.value)}
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {readers.length ? (
            <fieldset className="flex flex-col gap-2.5">
              <legend className="sr-only">{t("reader.title")}</legend>
              {readers.map((r) => (
                <label key={r.user_id} className={CHOICE}>
                  <input
                    type="radio"
                    name="reader"
                    data-controlled={reader?.user_id === r.user_id}
                    checked={reader?.user_id === r.user_id}
                    onChange={() => setPick(r.user_id)}
                    className="accent-primary size-5 shrink-0"
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold break-words">{r.name}</span>
                    <span className="text-muted-foreground text-sm">{r.role}</span>
                  </span>
                </label>
              ))}
              {answer.outside_name ? (
                <label className={CHOICE}>
                  <input
                    type="radio"
                    name="reader"
                    data-controlled={pick === OUTSIDE}
                    checked={pick === OUTSIDE}
                    onChange={() => setPick(OUTSIDE)}
                    className="accent-primary size-5 shrink-0"
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold">{t("reader.outside")}</span>
                    <span className="text-muted-foreground text-sm">
                      {t("reader.outsideHint", {
                        name: answer.outside_name,
                        phone: answer.outside_phone ?? "",
                      })}
                    </span>
                  </span>
                </label>
              ) : null}
            </fieldset>
          ) : (
            <Alert tone="warning" title={t("reader.nobody")}>
              {t("reader.nobodyHint")}
            </Alert>
          )}
          {readers.length && outside ? <p role="status">{t("reader.outsideNext")}</p> : null}
        </BoxBody>
      </TintBox>

      {outside ? (
        error ? (
          <Alert tone="danger">{error}</Alert>
        ) : null
      ) : (
        <>
          <TintBox heading="h2" tone="mauve" title={t("text.title")}>
            <BoxBody>
              <Field id="speak-kind" label={t("text.kind")}>
                <Select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as (typeof REPORT_KINDS)[number])}
                >
                  {REPORT_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(`kinds.${k}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="speak-text" label={t("text.label")}>
                <Textarea
                  rows={6}
                  maxLength={8000}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </Field>
              {reader && writesAbout(text, reader.name) ? (
                <Alert tone="warning">
                  {t("text.readerNamed", { name: firstName(reader.name) })}
                </Alert>
              ) : null}
            </BoxBody>
            {answer.nameless ? (
              <div className="border-border flex flex-col gap-2 border-t px-5 py-3">
                <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold">{t("nameless.label")}</span>
                    <span className="text-muted-foreground text-sm">{t("nameless.hint")}</span>
                  </span>
                  <input
                    type="checkbox"
                    data-controlled={nameless}
                    checked={nameless}
                    onChange={(e) => setNameless(e.target.checked)}
                    className="accent-primary size-6 shrink-0"
                  />
                </label>
                {nameless ? <p className="text-sm">{t("nameless.truth")}</p> : null}
              </div>
            ) : null}
          </TintBox>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <Button type="submit" className="w-full" disabled={pending || !reader}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {reader ? t("send", { name: firstName(reader.name) }) : t("sendNobody")}
          </Button>
        </>
      )}
    </form>
  );
}
