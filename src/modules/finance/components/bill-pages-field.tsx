"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { TintBox } from "@/components/ui/tint-box";
import { compressImage } from "@/lib/images";
import { OTHER_PERSON, SIGNED_OUT } from "@/lib/signed-out";
import { createClient } from "@/lib/supabase/client";
import {
  BILL_BUCKET,
  BILL_PHOTO_SIDE,
  MAX_FILE_BYTES,
  MAX_PAGES,
  pageMime,
  pagePath,
  type PageFile,
  type PageProblem,
} from "../bill-pages";

/** A photo or PDF as it will be sent. The photo is made smaller here, on the phone. */
async function readPage(file: File): Promise<PageFile | PageProblem> {
  if (file.type === "application/pdf")
    return file.size > MAX_FILE_BYTES ? "tooLarge" : { blob: file, kind: "pdf" };
  try {
    return { blob: await compressImage(file, BILL_PHOTO_SIDE), kind: "jpg" };
  } catch {
    return "notRead";
  }
}

/** Puts one page in the private bucket. Null: it was refused. Throws without a connection. */
export async function uploadPage(orgId: string, userId: string, page: PageFile) {
  const supabase = createClient();
  // The bucket would refuse the page, and the bill with it, only because its person isn't signed in now: it waits for them.
  const { data, error: unknown } = await supabase.auth.getSession();
  if (unknown) throw unknown; // no connection to renew the sign-in
  if (data.session?.user.id !== userId) throw new Error(data.session ? OTHER_PERSON : SIGNED_OUT);
  const path = pagePath(orgId, userId, page.kind);
  const { error } = await supabase.storage
    .from(BILL_BUCKET)
    .upload(path, page.blob, { contentType: pageMime(page.kind), upsert: false });
  if (!error) return path;
  // Storage gives a status when it answered; without one there was no connection.
  const status = Number((error as { status?: unknown }).status ?? 0);
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) return null;
  throw error;
}

function Picture({ blob, alt, className }: { blob: Blob; alt: string; className: string }) {
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    if (img.current) img.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  // eslint-disable-next-line @next/next/no-img-element -- the person's own photo, still on this device
  return <img ref={img} alt={alt} className={className} />;
}

/**
 * The pages of a bill: a tile for each, and one that takes the next photo. A tile shows the page large, to see whether it can be
 * read, and takes it away.
 */
export function BillPages({
  pages,
  onChange,
  title,
}: {
  pages: PageFile[];
  onChange: (pages: PageFile[]) => void;
  title: string;
}) {
  const t = useTranslations("finance.bills.pages");
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<PageProblem | null>(null);
  const [open, setOpen] = useState<PageFile | null>(null);
  const large = open && pages.includes(open) ? open : null;

  async function add(files: File[]) {
    if (!files.length) return;
    setProblem(null);
    setBusy(true);
    const next = [...pages];
    for (const file of files) {
      if (next.length >= MAX_PAGES) {
        setProblem("tooMany");
        break;
      }
      const page = await readPage(file);
      if (typeof page === "string") setProblem(page);
      else next.push(page);
    }
    setBusy(false);
    onChange(next);
  }

  const picker = (props: React.ComponentProps<"input">) => (
    <input
      type="file"
      className="sr-only"
      disabled={busy}
      onChange={(e) => {
        // A copy: the browser's own list is emptied by the next line, while the first page is still being read.
        void add([...(e.target.files ?? [])]);
        e.target.value = "";
      }}
      {...props}
    />
  );
  const focus = "has-focus-visible:outline-ring has-focus-visible:outline-2";
  return (
    <TintBox
      heading="h2"
      tone="peach"
      title={title}
      count={pages.length ? t("count", { n: pages.length }) : undefined}
    >
      <div className="border-border flex flex-col gap-3 border-t p-4">
        <ul className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
          {pages.map((page, i) => (
            <li key={i}>
              <button
                type="button"
                aria-expanded={large === page}
                aria-controls={`${id}-large`}
                aria-label={t("look", { n: i + 1 })}
                onClick={() => setOpen(large === page ? null : page)}
                className="border-input bg-surface-muted relative flex h-30 w-full flex-col items-center justify-center overflow-hidden rounded-md border-[1.5px]"
              >
                {page.kind === "pdf" ? (
                  <FileText className="text-muted-foreground mb-5 size-8" aria-hidden />
                ) : (
                  <Picture
                    blob={page.blob}
                    alt=""
                    className="absolute inset-0 size-full object-cover"
                  />
                )}
                <span className="bg-surface text-foreground absolute inset-x-0 bottom-0 py-1 text-center text-sm font-semibold">
                  {t("page", { n: i + 1 })}
                </span>
              </button>
            </li>
          ))}
          {pages.length < MAX_PAGES ? (
            <li>
              <label
                className={`border-input bg-box-mauve text-accent-text relative flex h-30 cursor-pointer flex-col items-center justify-center rounded-md border-[1.5px] border-dashed px-1 text-center text-sm font-bold ${focus}`}
              >
                {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
                {t(busy ? "reading" : pages.length ? "add" : "first")}
                {picker({ accept: "image/*", capture: "environment" })}
              </label>
            </li>
          ) : null}
        </ul>
        <div id={`${id}-large`} className="empty:hidden">
          {large ? (
            <div className="flex flex-col items-start gap-2">
              {large.kind === "pdf" ? (
                <p>{t("pdf")}</p>
              ) : (
                <Picture
                  blob={large.blob}
                  alt={t("page", { n: pages.indexOf(large) + 1 })}
                  className="border-border w-full rounded-md border"
                />
              )}
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  onChange(pages.filter((p) => p !== large));
                  setOpen(null);
                }}
              >
                {t("remove")}
              </Button>
            </div>
          ) : null}
        </div>
        {problem ? (
          <Alert tone="danger">{t(`problem.${problem}`, { max: MAX_PAGES })}</Alert>
        ) : null}
        <label
          className={`text-accent-text relative inline-flex min-h-11 cursor-pointer items-center self-start rounded-md font-semibold underline underline-offset-4 ${focus}`}
        >
          {t("choose")}
          {picker({ accept: "image/*,application/pdf", multiple: true })}
        </label>
      </div>
      {pages.length ? (
        <p
          role="status"
          className="bg-success-tint text-success border-border rounded-b-[13px] border-t px-5 py-3 font-semibold"
        >
          {t("canRead")}
        </p>
      ) : null}
    </TintBox>
  );
}
