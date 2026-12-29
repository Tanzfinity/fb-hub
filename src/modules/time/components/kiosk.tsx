"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { CameraOff, Coffee, Delete, LogIn, LogOut, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDate } from "@/core/time";
import {
  kioskClock,
  kioskIdentify,
  kioskPhoto,
  type KioskPerson,
  type KioskReply,
} from "../kiosk-actions";
import {
  PIN_LENGTH,
  addDigit,
  countdown,
  kioskActions,
  orFailed,
  workedFor,
  type KioskAction,
} from "../kiosk-pad";
import { currentPosition, type Position } from "./geo";

type NoPhotoReason = "camera_unavailable" | "camera_denied" | "capture_failed";
type CameraStatus = "starting" | "on" | NoPhotoReason;

type Screen =
  | { kind: "pad" }
  | { kind: "person"; pin: string; person: KioskPerson }
  | { kind: "done"; action: KioskAction; name: string; photo: string | null; outside: boolean }
  | { kind: "locked"; until: number };

const RECOGNISED_SECONDS = 20;
const DONE_SECONDS = 6;

const londonTime = (d: Date | string = new Date()) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Europe/London",
  }).format(typeof d === "string" ? new Date(d) : d);

const ACTION_ICON: Record<KioskAction, typeof LogIn> = {
  in: LogIn,
  break_start: Coffee,
  break_end: Play,
  out: LogOut,
};
const ACTION_LABEL: Record<KioskAction, "in" | "breakStart" | "breakEnd" | "out"> = {
  in: "in",
  break_start: "breakStart",
  break_end: "breakEnd",
  out: "out",
};

/** Takes one frame from the camera as a JPEG under 300 KB, or null. */
async function capture(video: HTMLVideoElement): Promise<Blob | null> {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) return null;
  const scale = Math.min(1, 640 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.75, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (blob && blob.size < 290_000) return blob;
  }
  return null;
}

/**
 * The shared tablet at a property. It shows only a number pad; a person's first name
 * appears after their PIN. A photo is taken at each clock event; with no camera the
 * event still counts and the manager sees "No photo".
 */
export function Kiosk({
  token,
  organisation,
  location,
}: {
  token: string;
  organisation: string;
  location: string;
}) {
  const t = useTranslations("time.kiosk");
  const [now, setNow] = useState(() => new Date());
  const [screen, setScreen] = useState<Screen>({ kind: "pad" });
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [left, setLeft] = useState(RECOGNISED_SECONDS);
  const [camera, setCamera] = useState<CameraStatus>("starting");
  const [pending, start] = useTransition();
  const position = useRef<Position | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const photoUrl = useRef<string | null>(null);

  const stopCamera = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }, []);

  const reset = useCallback(() => {
    stopCamera();
    if (photoUrl.current) URL.revokeObjectURL(photoUrl.current);
    photoUrl.current = null;
    setPin("");
    setMessage(null);
    setScreen({ kind: "pad" });
  }, [stopCamera]);

  // The tablet's own location, read once if it is allowed (optional), and the clock.
  useEffect(() => {
    currentPosition(20000)
      .then((p) => (position.current = p))
      .catch(() => {});
    const tick = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      window.clearInterval(tick);
      stopCamera();
    };
  }, [stopCamera]);

  // The camera runs only while a recognised person is choosing what to do.
  useEffect(() => {
    if (screen.kind !== "person") return;
    if (!navigator.mediaDevices?.getUserMedia) return;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play().catch(() => {});
        }
        setCamera("on");
      })
      .catch((e: unknown) => {
        if (!cancelled)
          setCamera(
            e instanceof DOMException && e.name === "NotAllowedError"
              ? "camera_denied"
              : "camera_unavailable",
          );
      });
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [screen.kind, stopCamera]);

  // Timers: back to the pad after 20 s on the person screen and 6 s after a confirmation.
  useEffect(() => {
    if (screen.kind === "pad") return;
    if (screen.kind === "locked") {
      const timer = window.setTimeout(reset, Math.max(0, screen.until - Date.now()));
      return () => window.clearTimeout(timer);
    }
    const total = screen.kind === "person" ? RECOGNISED_SECONDS : DONE_SECONDS;
    const startedAt = Date.now();
    const tick = window.setInterval(() => {
      const remaining = total - Math.floor((Date.now() - startedAt) / 1000);
      setLeft(remaining);
      if (remaining <= 0) reset();
    }, 250);
    return () => window.clearInterval(tick);
  }, [screen, reset]);

  const handleError = useCallback(
    (reply: Extract<KioskReply, { ok: false }>) => {
      setPin("");
      if (reply.error === "locked") {
        stopCamera();
        setScreen({ kind: "locked", until: Date.now() + (reply.retryIn ?? 120) * 1000 });
        return;
      }
      if (reply.error === "no_kiosk") {
        window.location.reload();
        return;
      }
      setScreen({ kind: "pad" });
      setMessage(
        reply.error === "wrong_pin"
          ? t("wrongPin")
          : reply.error === "not_here"
            ? t("notHere")
            : (reply.message ?? t("failed")),
      );
    },
    [stopCamera, t],
  );

  const identify = useCallback(
    (full: string) => {
      start(async () => {
        const reply = await orFailed(() => kioskIdentify({ token, pin: full }));
        if (!reply.ok) return handleError(reply);
        setMessage(null);
        // The countdown and camera state start afresh with each person (set here, not in an effect).
        setLeft(RECOGNISED_SECONDS);
        setCamera(
          "getUserMedia" in (navigator.mediaDevices ?? {}) ? "starting" : "camera_unavailable",
        );
        setScreen({ kind: "person", pin: full, person: reply.person });
      });
    },
    [token, handleError],
  );

  const press = useCallback(
    (digit: string) => {
      if (pending || screen.kind !== "pad") return;
      const next = addDigit(pin, digit);
      if (next === pin) return;
      setMessage(null);
      setPin(next);
      if (next.length === PIN_LENGTH) identify(next);
    },
    [pending, screen.kind, pin, identify],
  );

  // A keyboard (or a tablet's hardware keys) works too.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen.kind !== "pad") return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") setPin((p) => p.slice(0, -1));
      else if (e.key === "Escape") setPin("");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen.kind, press]);

  const act = (action: KioskAction) => {
    if (screen.kind !== "person" || pending) return;
    const { pin: personPin, person } = screen;
    start(async () => {
      let photo: Blob | null = null;
      let reason: NoPhotoReason | null = camera === "on" || camera === "starting" ? null : camera;
      if (!reason) {
        photo = video.current && camera === "on" ? await capture(video.current) : null;
        if (!photo) reason = camera === "on" ? "capture_failed" : "camera_unavailable";
      }
      stopCamera();
      const reply = await orFailed(() =>
        kioskClock({
          token,
          pin: personPin,
          action,
          lat: position.current?.lat ?? null,
          lng: position.current?.lng ?? null,
          accuracy: position.current?.accuracy ?? null,
          noPhotoReason: reason,
        }),
      );
      if (!reply.ok) return handleError(reply);
      let shown: string | null = null;
      if (photo && reply.ticket) {
        shown = URL.createObjectURL(photo);
        photoUrl.current = shown;
        const fd = new FormData();
        fd.set("ticket", reply.ticket);
        fd.set("photo", photo, "clock.jpg");
        void kioskPhoto(fd)
          .then((r) => {
            if (!r.ok) setMessage(t("photoFailed"));
          })
          .catch(() => setMessage(t("photoFailed")));
      }
      setPin("");
      setMessage(null);
      setLeft(DONE_SECONDS);
      setScreen({
        kind: "done",
        action,
        name: person.name,
        photo: shown,
        outside: reply.outside,
      });
    });
  };

  const time = londonTime(now);

  return (
    <main
      data-look="sunrise-colours"
      className="bg-sidebar text-sidebar-foreground flex min-h-dvh flex-col gap-6 p-6 sm:p-10"
    >
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sidebar-muted text-sm font-medium tracking-wide uppercase">
            {organisation}
          </p>
          <h1 className="text-2xl font-bold tracking-tight">{location}</h1>
        </div>
        <p className="text-5xl font-light tabular-nums" aria-label={t("timeNow", { time })}>
          {time}
        </p>
      </header>

      <div className="flex flex-1 items-center justify-center">
        {screen.kind === "pad" ? (
          <section aria-labelledby="kiosk-pad" className="flex flex-col items-center gap-6">
            <div className="text-center">
              <h2 id="kiosk-pad" className="text-3xl font-bold">
                {t("padTitle")}
              </h2>
              <p className="text-sidebar-muted mt-1">{t("padHint")}</p>
            </div>
            <div
              className="flex gap-4"
              role="status"
              aria-live="polite"
              aria-label={pending ? t("checking") : t("pinProgress", { count: pin.length })}
            >
              {Array.from({ length: PIN_LENGTH }, (_, i) => (
                <span
                  key={i}
                  aria-hidden
                  className={cn(
                    "size-5 rounded-full border-2",
                    i < pin.length
                      ? "border-sidebar-active bg-sidebar-active"
                      : "border-sidebar-muted",
                  )}
                />
              ))}
            </div>
            {message ? (
              <p role="alert" className="bg-warning/20 rounded-md px-4 py-2 text-lg font-medium">
                {message}
              </p>
            ) : null}
            <div className="grid grid-cols-3 gap-3 sm:gap-4">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <PadKey key={d} onClick={() => press(d)} disabled={pending}>
                  {d}
                </PadKey>
              ))}
              <PadKey onClick={() => setPin("")} disabled={pending} quiet>
                <span className="text-lg">{t("clear")}</span>
              </PadKey>
              <PadKey onClick={() => press("0")} disabled={pending}>
                0
              </PadKey>
              <PadKey
                onClick={() => setPin((p) => p.slice(0, -1))}
                disabled={pending}
                quiet
                label={t("delete")}
              >
                <Delete aria-hidden className="size-8" />
              </PadKey>
            </div>
            <p className="text-sidebar-muted max-w-md text-center text-sm">{t("photoNotice")}</p>
          </section>
        ) : screen.kind === "person" ? (
          <section
            aria-labelledby="kiosk-hello"
            className="grid w-full max-w-5xl items-center gap-8 md:grid-cols-[minmax(0,470px)_1fr]"
          >
            <div className="bg-sidebar-foreground/10 relative aspect-[4/3] w-full overflow-hidden rounded-2xl">
              <video
                ref={video}
                muted
                playsInline
                aria-label={t("cameraTitle")}
                className={cn(
                  "size-full -scale-x-100 object-cover",
                  camera !== "on" && "invisible",
                )}
              />
              {camera !== "on" ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  {camera === "starting" ? (
                    <p>{t("cameraStarting")}</p>
                  ) : (
                    <>
                      <CameraOff aria-hidden className="size-10" />
                      <p>{t("cameraOff")}</p>
                    </>
                  )}
                </div>
              ) : null}
            </div>
            <div className="flex flex-col gap-5">
              <div>
                <h2 id="kiosk-hello" className="text-4xl font-bold">
                  {t("hello", { name: screen.person.name })}
                </h2>
                <p className="text-sidebar-muted mt-2 text-lg">
                  {screen.person.state === "in" && screen.person.since
                    ? t("since.in", {
                        time: londonTime(screen.person.since),
                        ...workedFor(screen.person.since, now.getTime()),
                      })
                    : screen.person.state === "break" && screen.person.breakSince
                      ? t("since.break", { time: londonTime(screen.person.breakSince) })
                      : t("since.out")}
                </p>
                {screen.person.missed ? (
                  <p className="mt-2 text-lg">
                    {t("missed", { date: formatDate(screen.person.missed) })}
                  </p>
                ) : null}
              </div>
              {kioskActions(screen.person.state).map((a, i) => {
                const Icon = ACTION_ICON[a];
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => act(a)}
                    disabled={pending}
                    aria-busy={pending}
                    className={cn(
                      "focus-visible:outline-sidebar-active flex h-20 items-center justify-center gap-3 rounded-xl text-2xl font-semibold focus-visible:outline-4 focus-visible:outline-offset-2 disabled:opacity-60",
                      i === 0
                        ? "bg-sidebar-active text-sidebar-active-foreground"
                        : "bg-sidebar-foreground text-sidebar",
                    )}
                  >
                    <Icon aria-hidden className="size-7" />
                    {t(ACTION_LABEL[a])}
                  </button>
                );
              })}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={reset}
                  className="focus-visible:outline-sidebar-active min-h-11 rounded-md px-2 text-lg underline underline-offset-4 focus-visible:outline-2"
                >
                  {t("notYou")}
                </button>
                <p className="text-sidebar-muted text-sm" aria-live="off">
                  {t("backIn", { seconds: Math.max(0, left) })}
                </p>
              </div>
            </div>
          </section>
        ) : screen.kind === "done" ? (
          <section
            aria-live="polite"
            className="flex max-w-xl flex-col items-center gap-6 text-center"
          >
            {screen.photo ? (
              <figure className="flex flex-col items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the photo just taken */}
                <img
                  src={screen.photo}
                  alt={t("photoAlt")}
                  className="h-48 w-64 -scale-x-100 rounded-xl object-cover"
                />
                <figcaption className="text-sidebar-muted text-sm">{t("photoTaken")}</figcaption>
              </figure>
            ) : (
              <p className="bg-warning/20 flex items-center gap-2 rounded-md px-4 py-2">
                <CameraOff aria-hidden className="size-5 shrink-0" />
                {t("noPhotoTaken")}
              </p>
            )}
            <p className="text-3xl font-bold">
              {t(`done.${screen.action}`, { name: screen.name, time })}
            </p>
            {screen.outside ? <p className="text-sidebar-muted">{t("outside")}</p> : null}
            {message ? (
              <p role="alert" className="bg-warning/20 rounded-md px-4 py-2">
                {message}
              </p>
            ) : null}
          </section>
        ) : (
          <section role="alert" className="flex max-w-lg flex-col items-center gap-4 text-center">
            <h2 className="text-3xl font-bold">{t("lockedTitle")}</h2>
            <p className="text-6xl font-light tabular-nums">
              {countdown((screen.until - now.getTime()) / 1000)}
            </p>
            <p className="text-sidebar-muted text-lg">
              {t("locked", { time: countdown((screen.until - now.getTime()) / 1000) })}
            </p>
          </section>
        )}
      </div>
      <p className="text-sidebar-muted text-center text-xs">{t("privacy")}</p>
    </main>
  );
}

function PadKey({
  children,
  onClick,
  disabled,
  quiet,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  quiet?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        "focus-visible:outline-sidebar-active flex h-[76px] w-[min(112px,26vw)] items-center justify-center rounded-2xl text-4xl font-semibold transition-colors focus-visible:outline-4 focus-visible:outline-offset-2 active:scale-95 disabled:opacity-60 sm:h-[88px]",
        quiet
          ? "text-sidebar-foreground hover:bg-sidebar-foreground/10"
          : "bg-sidebar-foreground/10 hover:bg-sidebar-foreground/20",
      )}
    >
      {children}
    </button>
  );
}
