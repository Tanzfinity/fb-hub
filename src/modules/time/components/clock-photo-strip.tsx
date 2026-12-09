import { getTranslations } from "next-intl/server";
import { CameraOff } from "lucide-react";
import { isoToLondonLocal } from "@/core/time";
import type { ClockPhoto } from "../photos";

/** Small photos from the tablet for one time entry: each opens full size (signed link). */
export async function ClockPhotoStrip({ photos, name }: { photos: ClockPhoto[]; name: string }) {
  if (photos.length === 0) return null;
  const t = await getTranslations("time.sheets.photos");
  const missing = photos.filter((p) => p.state === "none").length;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ul className="flex flex-wrap gap-2" aria-label={t("label", { name })}>
        {photos.map((p) => {
          const label = t("event", {
            kind: t(`kind.${p.kind}`),
            time: isoToLondonLocal(p.takenAt).slice(11, 16),
          });
          return (
            <li key={p.id}>
              {p.state === "photo" && p.url ? (
                <a
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  className="focus-visible:outline-ring block rounded-md focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link to a private photo */}
                  <img
                    src={p.url}
                    alt={label}
                    width={48}
                    height={36}
                    loading="lazy"
                    className="border-border h-9 w-12 rounded-md border object-cover"
                  />
                </a>
              ) : (
                <span
                  title={label}
                  className={
                    p.state === "deleted"
                      ? "border-border text-muted-foreground flex h-9 w-12 items-center justify-center rounded-md border text-[10px]"
                      : "border-warning text-warning flex h-9 w-12 items-center justify-center rounded-md border border-dashed"
                  }
                >
                  {p.state === "deleted" ? (
                    t("deletedShort")
                  ) : (
                    <CameraOff aria-hidden className="size-4" />
                  )}
                  <span className="sr-only">
                    {label}: {p.state === "deleted" ? t("deleted") : t("none")}
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {missing > 0 ? (
        <span className="bg-warning/12 text-warning rounded-md px-2 py-0.5 text-xs font-medium">
          {t("noPhotoChip", { count: missing })}
        </span>
      ) : null}
    </div>
  );
}
