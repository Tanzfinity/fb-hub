"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { formatDate, formatDateTime } from "@/core/time";
import { newProof, type Proof } from "@/core/visitor/proof";
import { PrintButton } from "../../components/print-button";
import { acceptDocument, documentChallenge, openDocument } from "../public-actions";
import { fullName } from "../schemas";
import type { AcceptError, PublicDocument } from "../types";
import { DocumentView } from "./document-view";

type Shown =
  | { state: "loading" | "incomplete" | "gone" | "failed" }
  | { state: "document"; document: PublicDocument };

const onHash = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};
const ask = () => newProof(documentChallenge, new AbortController().signal).catch(() => null);

/** Reads the private part of the link in the browser: it is never in a page address the server logs. */
export function OrganiserPage() {
  const token = useSyncExternalStore(
    onHash,
    () => window.location.hash.slice(1),
    () => null,
  );
  const [answer, setAnswer] = useState<{ token: string; shown: Shown } | null>(null);
  const load = useCallback(async (value: string) => {
    const r = await openDocument(value).catch(() => ({ ok: false }) as const);
    setAnswer({
      token: value,
      shown: !r.ok
        ? { state: "failed" }
        : r.document
          ? { state: "document", document: r.document }
          : { state: "gone" },
    });
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the answer arrives after the call
    if (token) void load(token);
  }, [token, load]);
  const shown: Shown =
    token === ""
      ? { state: "incomplete" }
      : token && answer?.token === token
        ? answer.shown
        : { state: "loading" };
  return (
    <OrganiserView
      key={token}
      shown={shown}
      onReload={() => (token ? load(token) : Promise.resolve())}
      accept={async (name, proof) => acceptDocument({ token, name, ...proof })}
    />
  );
}

export function OrganiserView({
  shown,
  onReload,
  accept,
}: {
  shown: Shown;
  onReload: () => Promise<void>;
  accept: (name: string, proof: Proof) => ReturnType<typeof acceptDocument>;
}) {
  const t = useTranslations("eventDocument");
  if (shown.state === "loading")
    return (
      <p role="status" className="text-muted-foreground flex items-center gap-2">
        <Loader2 className="size-4 animate-spin" aria-hidden /> {t("loading")}
      </p>
    );
  if (shown.state === "failed")
    return (
      <div className="flex flex-col items-start gap-3">
        <Alert tone="danger">{t("failed")}</Alert>
        <Button type="button" onClick={() => void onReload()}>
          {t("retry")}
        </Button>
      </div>
    );
  if (shown.state !== "document")
    return (
      <Alert tone="warning" title={t(`${shown.state}Title`)}>
        {t(`${shown.state}Body`)}
      </Alert>
    );

  const d = shown.document;
  const kind = t(`kinds.${d.kind}`);
  if (d.state !== "open" && d.state !== "accepted")
    return (
      <Alert tone="warning" title={t(`closed.${d.state}.title`, { kind })}>
        {t(`closed.${d.state}.body`, { venue: d.venue, phone: d.phone })}
      </Alert>
    );
  if (!d.content) return null;
  return (
    <div className="flex flex-col gap-6">
      {d.demo ? (
        <Alert tone="warning" live={false}>
          {t("demo", { kind })}
        </Alert>
      ) : null}
      {d.accepted ? <Accepted d={d} /> : null}
      {d.accepted && d.newer ? (
        <Alert live={false}>{t("newer", { venue: d.venue, phone: d.phone })}</Alert>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p>{t(d.accepted ? "keep" : "read", { venue: d.venue })}</p>
        <PrintButton label={t("print")} />
      </div>
      <div className="border-border bg-surface rounded-(--radius-box) border p-5 print:border-0 print:p-0">
        <DocumentView
          content={d.content}
          version={d.version}
          issuedAt={d.issued_at}
          fingerprint={d.fingerprint}
          toSign={d.state === "open"}
        />
      </div>
      {d.accepted ? null : <AcceptForm d={d} accept={accept} onReload={onReload} />}
    </div>
  );
}

function Accepted({ d }: { d: PublicDocument }) {
  const t = useTranslations("eventDocument");
  const a = d.accepted!;
  return (
    <Alert tone="success" title={t("accepted.title", { kind: t(`kinds.${d.kind}`) })}>
      {a.how === "online"
        ? t("accepted.online", { name: a.name, when: formatDateTime(a.at) })
        : t("accepted.paper", { name: a.name, date: formatDate(a.on) })}{" "}
      {t("accepted.next", { venue: d.venue, phone: d.phone })}
    </Alert>
  );
}

function AcceptForm({
  d,
  accept,
  onReload,
}: {
  d: PublicDocument;
  accept: (name: string, proof: Proof) => ReturnType<typeof acceptDocument>;
  onReload: () => Promise<void>;
}) {
  const t = useTranslations("eventDocument.accept");
  const tk = useTranslations("eventDocument.kinds");
  const [name, setName] = useState("");
  const [ticked, setTicked] = useState(false);
  const [wrong, setWrong] = useState<{ name?: boolean; tick?: boolean }>({});
  const [error, setError] = useState<AcceptError | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const proof = useRef<Promise<Proof | null> | null>(null);
  const kind = tk(d.kind);

  async function submit() {
    if (busy) return;
    const bad = { name: !fullName.safeParse(name).success, tick: !ticked };
    setWrong(bad);
    if (bad.name || bad.tick) {
      form.current?.querySelector<HTMLElement>(`[name="${bad.name ? "name" : "agree"}"]`)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const answer = await (proof.current ??= ask());
    const r = answer
      ? await accept(name, answer).catch(() => ({ ok: false, error: "generic" }) as const)
      : ({ ok: false, error: "generic" } as const);
    proof.current = null; // each check works once
    if (r.ok || r.error === "late" || r.error === "gone") {
      await onReload();
      window.scrollTo({ top: 0 });
    }
    setBusy(false);
    if (!r.ok) setError(r.error);
  }
  return (
    <form
      ref={form}
      noValidate
      onFocus={() => void (proof.current ??= ask())}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="border-border bg-surface flex flex-col gap-4 rounded-(--radius-box) border p-5 print:hidden"
    >
      <h2 className="text-lg font-bold">{t("title", { kind })}</h2>
      <p>{t(`body.${d.kind}`, { venue: d.venue })}</p>
      <Field id="ev-doc-name" label={t("name")} error={wrong.name ? t("nameError") : undefined}>
        <Input
          name="name"
          autoComplete="name"
          maxLength={120}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <div className="flex flex-col gap-1">
        <label className="flex min-h-11 items-center gap-2 font-semibold">
          <input
            data-controlled={ticked}
            type="checkbox"
            name="agree"
            required
            checked={ticked}
            aria-invalid={wrong.tick || undefined}
            aria-describedby={wrong.tick ? "ev-doc-agree-error" : undefined}
            onChange={(e) => setTicked(e.target.checked)}
            className="size-5 shrink-0"
          />
          {t("agree", { kind })}
        </label>
        {wrong.tick ? (
          <p id="ev-doc-agree-error" role="alert" className="text-danger text-sm font-semibold">
            {t("agreeError")}
          </p>
        ) : null}
      </div>
      <p className="text-muted-foreground text-sm">{t("recorded", { venue: d.venue })}</p>
      {error ? <Alert tone="danger">{t(`errors.${error}`, { phone: d.phone })}</Alert> : null}
      <Button type="submit" size="lg" className="self-start" aria-disabled={busy || undefined}>
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {t(busy ? "sending" : "button")}
      </Button>
    </form>
  );
}
