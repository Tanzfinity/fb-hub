"use client";

import { ArrowLeft, Search } from "lucide-react";
import { usePathname } from "next/navigation";
import Link from "@/components/ui/link";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { NotificationsLink } from "./notifications-link";

/** A round 44 px button of the phone header (owner's pictures, 27/12/2026). */
export const PHONE_ICON_BUTTON =
  "bg-surface text-foreground hover:bg-surface-muted border-border border shadow-(--shadow-md)";
/** 44 px; with large text no more than leaves room for the page's name. */
const ROUND = "flex size-[min(2.75rem,13.75vw)] shrink-0 items-center justify-center rounded-full";

export type HeaderLink = { href: string; label: string };

/** 24 px; a longer name, or large text, no more than the room between the buttons. */
const titleSize = (title: string) =>
  title.length > 16
    ? "text-[min(1.5rem,5.4vw)]"
    : title.length > 12
      ? "text-[min(1.5rem,6.6vw)]"
      : "text-[min(1.5rem,8vw)]";

/** The page's name with the property under it. The property picker covers the whole of it. */
export function PhoneTitle({
  title,
  as: As = "p",
  property,
  titleProps,
}: {
  title: string;
  /** "h1" where the page has no heading of its own. */
  as?: "h1" | "h2" | "p";
  property?: React.ReactNode;
  titleProps?: React.ComponentProps<"h2">;
}) {
  return (
    <div className="has-[select:focus-visible]:outline-ring relative flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-md pl-1.5 has-[select:focus-visible]:outline-2">
      <As
        {...titleProps}
        className={cn(
          "truncate leading-[1.125] font-semibold tracking-[-0.025em] outline-none",
          titleSize(title),
        )}
      >
        {title}
      </As>
      <>{property}</>
    </div>
  );
}

export function SearchButton({ href, label }: HeaderLink) {
  return (
    <Link href={href} aria-label={label} className={cn(ROUND, PHONE_ICON_BUTTON)}>
      <Search className="size-[22px]" strokeWidth={1.9} aria-hidden />
    </Link>
  );
}

/** Back, as a round button: one step back in the phone's menu. */
export function BackButton({
  label,
  ...props
}: { label: string } & React.ComponentProps<"button">) {
  return (
    <button type="button" aria-label={label} {...props} className={cn(ROUND, PHONE_ICON_BUTTON)}>
      <ArrowLeft className="size-[22px]" strokeWidth={1.9} aria-hidden />
    </button>
  );
}

/** The four-pointed star of the pictures. */
function Star() {
  return (
    <svg viewBox="8 8 20 20" className="size-[26px]" fill="currentColor" aria-hidden>
      <path d="M18 9q.9 0 1.5 1.7c1.1 3.2 2.6 4.7 5.8 5.8Q27 17.1 27 18t-1.7 1.5c-3.2 1.1-4.7 2.6-5.8 5.8Q18.9 27 18 27t-1.5-1.7c-1.1-3.2-2.6-4.7-5.8-5.8Q9 18.9 9 18t1.7-1.5c3.2-1.1 4.7-2.6 5.8-5.8Q17.1 9 18 9z" />
    </svg>
  );
}

/**
 * The phone header (below 768 px; owner's pictures, 27/12/2026). On Home (Today for staff): the
 * person's initials, the page's name over the property, search or alerts, and Manager Assistant.
 * On other pages managers have the leaf, the property, search and New; staff the logo, alerts and
 * their account, with the property on the strip below (`PhoneContext`). It stays at the top while
 * the page scrolls (60 px, `--app-header-h`, which sticky page parts such as a checklist's
 * progress use as their `top`).
 */
export function PhoneHeader({
  home,
  title,
  titleAs,
  property,
  phoneProperty,
  search,
  notifications,
  assistant,
  newMenu,
  account,
}: {
  home: string;
  /** The name of the first page: Home, or Today. */
  title: string;
  titleAs: "h1" | "p";
  /** The property picker, beside the leaf. Without it the whole logo shows. */
  property?: React.ReactNode;
  /** The property picker under the title. */
  phoneProperty: React.ReactNode;
  search?: HeaderLink;
  notifications?: HeaderLink & { count: number };
  /** Only for people who may open it. */
  assistant?: HeaderLink;
  /** "New" (Phase A3), after search. On Home it is beside "Today". */
  newMenu?: React.ReactNode;
  account: React.ReactNode;
}) {
  const atHome = usePathname() === home;
  const alerts = notifications ? (
    <NotificationsLink
      {...notifications}
      className={cn(PHONE_ICON_BUTTON, "size-[min(2.75rem,13.75vw)]")}
    />
  ) : null;
  return (
    <header
      data-phone-header
      data-home={atHome ? "" : undefined}
      className={cn(
        "group/phone bg-header text-header-foreground sticky top-0 z-30 flex h-(--app-header-h) items-center gap-2 px-4 sm:px-8 md:hidden print:hidden",
        atHome && "phone-glow min-[401px]:max-sm:px-6",
      )}
    >
      {atHome ? (
        <>
          {account}
          <PhoneTitle title={title} as={titleAs} property={phoneProperty} />
          {search ? <SearchButton {...search} /> : null}
          {alerts}
          {assistant ? (
            <Link
              href={assistant.href}
              aria-label={assistant.label}
              className={cn(ROUND, "phone-star")}
            >
              <Star />
            </Link>
          ) : null}
        </>
      ) : (
        <>
          <Link
            href={home}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center rounded-md",
              property
                ? "min-w-8 [&_.font-display]:sr-only [&_svg]:size-[30px]"
                : // Below 360 px only the leaf is seen (the words are still read out): no sideways scroll.
                  "mr-auto max-[359px]:[&_.font-display]:sr-only",
            )}
          >
            <Logo compact />
          </Link>
          {property ? <div className="min-w-0 flex-1">{property}</div> : null}
          {newMenu}
          {search ? <SearchButton {...search} /> : null}
          {alerts}
          {property ? null : account}
        </>
      )}
    </header>
  );
}

/** The light strip under the phone header with the property picker; not on the first page, whose header has it. */
export function PhoneContext({
  home,
  label,
  children,
}: {
  home: string;
  /** The landmark's name. */
  label: string;
  children: React.ReactNode;
}) {
  if (usePathname() === home) return null;
  return (
    <section
      aria-label={label}
      data-phone-context
      className="bg-surface border-border flex min-w-0 items-center border-b px-4 py-2 md:hidden print:hidden"
    >
      {children}
    </section>
  );
}
