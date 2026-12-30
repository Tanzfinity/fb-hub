"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { useNotice } from "@/components/forms/notices";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import { TintBox } from "@/components/ui/tint-box";
import { formatDateTime, isoToLondonLocal, londonToday } from "@/core/time";
import type { SendChoices } from "../bill-load";
import { forgetBill, keepBill, keptBills, sendBill, type KeptBill } from "../bill-outbox";
import type { PageFile } from "../bill-pages";
import { sendBillPhotos } from "../bill-photo-actions";
import { BillPages, uploadPage } from "./bill-pages-field";

const send = (bill: KeptBill, refusedPage: string) =>
  sendBill(bill, {
    refusedPage,
    upload: async (b, page) => (await uploadPage(b.orgId, b.userId, page)) ?? false,
    hand: async (b, pages) => {
      const said = await sendBillPhotos({
        orgSlug: b.orgSlug,
        clientId: b.clientId,
        location: b.location,
        supplier: b.supplier,
        delivery: b.delivery,
        pages,
      });
      return { ok: said.status !== "error", message: said.message, retry: said.retry };
    },
  });

const CHANGED = "fbhub:bills-kept";
const RETRY_MS = 30_000;

/** Photos of one bill, from a phone in the kitchen. Nothing here has an amount. */
export function SendBillForm({
  orgSlug,
  orgId,
  userId,
  choices,
  lastPlace,
}: {
  orgSlug: string;
  orgId: string;
  userId: string;
  choices: SendChoices;
  /** Where the person sent the last one from. */
  lastPlace: string | null;
}) {
  const t = useTranslations("finance.bills.send");
  const router = useRouter();
  const notice = useNotice();
  const [pages, setPages] = useState<PageFile[]>([]);
  const [place, setPlace] = useState(
    choices.places.length === 1
      ? choices.places[0].id
      : (choices.places.find((p) => p.id === lastPlace)?.id ?? ""),
  );
  const [supplier, setSupplier] = useState("");
  const [delivery, setDelivery] = useState("");
  const [clientId, setClientId] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const deliveries = choices.deliveries.filter(
    (d) => d.location_id === place && (!supplier || !d.supplier_id || d.supplier_id === supplier),
  );
  const nameOf = (id: string | null) => choices.suppliers.find((s) => s.id === id)?.name;
  const today = londonToday();
  const when = (at: string) => {
    const local = isoToLondonLocal(at);
    return local.slice(0, 10) === today
      ? t("todayAt", { time: local.slice(11, 16) })
      : formatDateTime(at);
  };

  async function submit() {
    if (!pages.length) return setError(t("noPages"));
    if (!place) return setError(t("noPlace"));
    setError(null);
    setPending(true);
    const bill: KeptBill = {
      clientId,
      userId,
      orgSlug,
      orgId,
      location: place,
      supplier: supplier || null,
      supplierName: nameOf(supplier || null) ?? null,
      delivery: delivery || null,
      pages,
      at: new Date().toISOString(),
    };
    // On the phone first, so that nothing is lost if the page is closed half way.
    const saved = await keepBill(bill).then(
      () => true,
      () => false,
    );
    const said = navigator.onLine
      ? await send(bill, t("pageRefused"))
      : ({ state: "later" } as const);
    setPending(false);
    if (said.state === "refused" || (said.state === "later" && !saved)) {
      if (saved) await forgetBill(clientId).catch(() => undefined);
      return setError(said.state === "refused" ? said.message : t("notKept"));
    }
    if (said.state === "sent") {
      await forgetBill(clientId).catch(() => undefined);
      notice?.(t("sent"));
      router.refresh();
    } else notice?.(t("kept"));
    window.dispatchEvent(new Event(CHANGED));
    setPages([]);
    setSupplier("");
    setDelivery("");
    setClientId(crypto.randomUUID());
  }

  return (
    <form
      noValidate
      className="flex max-w-2xl flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending) void submit();
      }}
    >
      <BillPages
        title={t("photos")}
        pages={pages}
        onChange={(next) => {
          setPages(next);
          setError(null);
        }}
      />
      <TintBox heading="h2" tone="cream" title={t("help")} count={t("skip")}>
        <div className="border-border flex flex-col gap-4 border-t px-5 pt-4 pb-5">
          {choices.places.length > 1 ? (
            <Field id="send-place" label={t("place")}>
              <Select
                value={place}
                onChange={(e) => {
                  setPlace(e.target.value);
                  setDelivery("");
                }}
              >
                <option value="">{t("choosePlace")}</option>
                {choices.places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field id="send-supplier" label={t("supplier")}>
            <Select
              value={supplier}
              onChange={(e) => {
                setSupplier(e.target.value);
                setDelivery("");
              }}
            >
              <option value="">{t("noSupplier")}</option>
              {choices.suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          {deliveries.length ? (
            <Field id="send-delivery" label={t("delivery")}>
              <Select
                value={delivery}
                onChange={(e) => {
                  setDelivery(e.target.value);
                  const of = deliveries.find((d) => d.id === e.target.value)?.supplier_id;
                  if (of && nameOf(of)) setSupplier(of);
                }}
              >
                <option value="">{t("noDelivery")}</option>
                {deliveries.map((d) => (
                  <option key={d.id} value={d.id}>
                    {[when(d.at), supplier ? null : nameOf(d.supplier_id)]
                      .filter(Boolean)
                      .join(", ")}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
      </TintBox>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button type="submit" size="lg" disabled={pending} className="w-full sm:w-auto sm:self-start">
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {t(pending ? "sending" : "toOffice")}
      </Button>
    </form>
  );
}

/** Bills on this phone that were not sent yet. They go when the connection is back; one that was refused waits for the person. */
export function KeptBills({ userId, orgId }: { userId: string; orgId: string }) {
  const t = useTranslations("finance.bills.send");
  const router = useRouter();
  const notice = useNotice();
  const [bills, setBills] = useState<KeptBill[]>([]);
  const running = useRef(false);

  const look = useCallback(async () => setBills(await keptBills(userId, orgId)), [userId, orgId]);
  const flush = useCallback(async () => {
    await look();
    if (running.current || !navigator.onLine) return;
    running.current = true;
    let sent = 0;
    try {
      for (const bill of await keptBills(userId, orgId)) {
        if (bill.refused !== undefined) continue;
        const said = await send(bill, t("pageRefused"));
        if (said.state === "later") break;
        if (said.state === "refused") await keepBill({ ...bill, refused: said.message });
        else {
          await forgetBill(bill.clientId);
          sent += 1;
        }
      }
    } finally {
      running.current = false;
    }
    await look();
    if (sent) {
      notice?.(t("sentLater", { n: sent }));
      router.refresh();
    }
  }, [look, userId, orgId, notice, router, t]);

  useEffect(() => {
    const first = setTimeout(flush);
    // A weak signal, or our own server that did not answer, gives no "online" event: tried again while the page is open.
    const again = setInterval(flush, RETRY_MS);
    window.addEventListener("online", flush);
    window.addEventListener(CHANGED, look);
    return () => {
      clearTimeout(first);
      clearInterval(again);
      window.removeEventListener("online", flush);
      window.removeEventListener(CHANGED, look);
    };
  }, [flush, look]);

  const waiting = bills.filter((b) => b.refused === undefined).length;
  return (
    <div className="flex max-w-2xl flex-col gap-3 empty:hidden" aria-live="polite">
      {waiting ? <Alert tone="info">{t("waiting", { n: waiting })}</Alert> : null}
      {bills
        .filter((b) => b.refused !== undefined)
        .map((b) => (
          <Alert
            key={b.clientId}
            tone="danger"
            title={t("refused", {
              supplier: b.supplierName ?? t("unknown"),
              when: formatDateTime(b.at),
            })}
          >
            <span className="flex flex-col items-start gap-3">
              {b.refused}
              <span className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  onClick={async () => {
                    await keepBill({ ...b, refused: undefined });
                    void flush();
                  }}
                >
                  {t("tryAgain")}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={async () => {
                    await forgetBill(b.clientId);
                    void look();
                  }}
                >
                  {t("takeOff")}
                </Button>
              </span>
            </span>
          </Alert>
        ))}
    </div>
  );
}
