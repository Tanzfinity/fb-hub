"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowLeft, Coffee, Delete, LogIn, LogOut, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import { kioskClock } from "../kiosk-actions";
import { currentPosition, type Position } from "./geo";

type Person = {
  membership_id: string;
  name: string;
  state: "in" | "break" | "out";
  has_pin: boolean;
};
type Action = "in" | "break_start" | "break_end" | "out";

const londonTime = () =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Europe/London",
  }).format(new Date());

/**
 * The shared tablet at a property. Tap your name, choose what you're doing,
 * enter your PIN. It returns to the list on its own after a few seconds.
 */
export function Kiosk({
  token,
  organisation,
  location,
  people,
}: {
  token: string;
  organisation: string;
  location: string;
  people: Person[];
}) {
  const t = useTranslations("time.kiosk");
  const router = useRouter();
  const [now, setNow] = useState(londonTime);
  const [person, setPerson] = useState<Person | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const position = useRef<Position | null>(null);

  // The tablet's own location, read once if it is allowed (optional).
  useEffect(() => {
    currentPosition(20000)
      .then((p) => (position.current = p))
      .catch(() => {});
    const tick = window.setInterval(() => setNow(londonTime()), 15000);
    const refresh = window.setInterval(() => router.refresh(), 60000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(refresh);
    };
  }, [router]);

  // Back to the list after inactivity or a confirmation.
  useEffect(() => {
    if (!person && !done) return;
    const timer = window.setTimeout(reset, done ? 4000 : 30000);
    return () => window.clearTimeout(timer);
  }, [person, action, pin, done]);

  function reset() {
    setPerson(null);
    setAction(null);
    setPin("");
    setError(null);
    setDone(null);
  }

  const submit = (fullPin: string) => {
    if (!person || !action) return;
    start(async () => {
      const result = await kioskClock({
        token,
        membershipId: person.membership_id,
        pin: fullPin,
        action,
        lat: position.current?.lat ?? null,
        lng: position.current?.lng ?? null,
        accuracy: position.current?.accuracy ?? null,
      });
      if (result.ok) {
        setDone(t(`done.${action}`, { name: person.name, time: londonTime() }));
        setPerson(null);
        setAction(null);
        setPin("");
        router.refresh();
      } else {
        setError(result.message);
        setPin("");
      }
    });
  };

  const press = (digit: string) => {
    if (pending) return;
    const next = (pin + digit).slice(0, 6);
    setPin(next);
    setError(null);
  };

  const actionsFor = (p: Person): { action: Action; label: string; icon: typeof LogIn }[] =>
    p.state === "out"
      ? [{ action: "in", label: t("in"), icon: LogIn }]
      : p.state === "break"
        ? [
            { action: "break_end", label: t("breakEnd"), icon: Play },
            { action: "out", label: t("out"), icon: LogOut },
          ]
        : [
            { action: "break_start", label: t("breakStart"), icon: Coffee },
            { action: "out", label: t("out"), icon: LogOut },
          ];

  return (
    <main className="bg-background flex min-h-dvh flex-col gap-6 p-6 sm:p-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{organisation}</p>
          <h1 className="text-3xl font-bold tracking-tight">{location}</h1>
        </div>
        <p className="text-5xl font-light tabular-nums" aria-label={t("timeNow", { time: now })}>
          {now}
        </p>
      </header>

      {done ? (
        <div className="flex flex-1 items-center justify-center">
          <Alert tone="success" className="max-w-xl text-xl">
            {done}
          </Alert>
        </div>
      ) : !person ? (
        <section aria-labelledby="kiosk-who" className="flex flex-col gap-4">
          <h2 id="kiosk-who" className="text-xl font-semibold">
            {t("who")}
          </h2>
          {people.length === 0 ? (
            <p className="text-muted-foreground">{t("nobody")}</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {people.map((p) => (
                <li key={p.membership_id}>
                  <button
                    type="button"
                    onClick={() => setPerson(p)}
                    className="border-border bg-surface hover:bg-surface-muted focus-visible:outline-ring flex min-h-24 w-full flex-col items-start justify-between rounded-lg border p-4 text-left focus-visible:outline-2"
                  >
                    <span className="text-lg font-semibold">{p.name}</span>
                    <span
                      className={cn(
                        "rounded-md px-2 py-0.5 text-xs font-medium",
                        p.state === "in"
                          ? "bg-success/12 text-success"
                          : p.state === "break"
                            ? "bg-warning/12 text-warning"
                            : "bg-surface-muted text-muted-foreground",
                      )}
                    >
                      {t(`state.${p.state}`)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section className="mx-auto flex w-full max-w-md flex-col gap-5">
          <Button variant="ghost" className="self-start" onClick={reset}>
            <ArrowLeft aria-hidden />
            {t("back")}
          </Button>
          <h2 className="text-2xl font-bold">{t("hello", { name: person.name })}</h2>
          {!person.has_pin ? (
            <Alert tone="info">{t("noPin")}</Alert>
          ) : !action ? (
            <div className="flex flex-col gap-3">
              {actionsFor(person).map((a) => (
                <Button
                  key={a.action}
                  size="lg"
                  variant="accent"
                  className="h-16 text-lg"
                  onClick={() => setAction(a.action)}
                >
                  <a.icon aria-hidden />
                  {a.label}
                </Button>
              ))}
            </div>
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                submit(pin);
              }}
            >
              <label htmlFor="kiosk-pin" className="text-lg font-semibold">
                {t("enterPin")}
              </label>
              <input
                id="kiosk-pin"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                pattern="\d{4,6}"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="border-input bg-surface h-16 rounded-md border-[1.5px] text-center text-3xl tracking-[0.5em]"
              />
              {error ? <Alert tone="danger">{error}</Alert> : null}
              <div className="grid grid-cols-3 gap-3">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                  <Button
                    key={d}
                    type="button"
                    variant="secondary"
                    className="h-16 text-2xl sm:h-16"
                    onClick={() => press(d)}
                  >
                    {d}
                  </Button>
                ))}
                <Button
                  type="button"
                  variant="ghost"
                  className="h-16 sm:h-16"
                  onClick={() => setPin(pin.slice(0, -1))}
                  aria-label={t("delete")}
                >
                  <Delete aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-16 text-2xl sm:h-16"
                  onClick={() => press("0")}
                >
                  0
                </Button>
                <Button
                  type="submit"
                  variant="accent"
                  className="h-16 text-lg sm:h-16"
                  disabled={pin.length < 4 || pending}
                  aria-busy={pending}
                >
                  {t("ok")}
                </Button>
              </div>
            </form>
          )}
        </section>
      )}
      <p className="text-muted-foreground mt-auto text-xs">{t("privacy")}</p>
    </main>
  );
}
