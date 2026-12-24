import Link from "@/components/ui/link";

/**
 * One quiet line of words that filters the list under it, for pages that already have a row of
 * tabs. The choice is in the address.
 */
export function WordFilter({
  label,
  options,
}: {
  label: string;
  options: { href: string; label: string; active: boolean }[];
}) {
  return (
    <nav aria-label={label} className="-my-2 flex flex-wrap items-center gap-x-5 print:hidden">
      <span aria-hidden className="text-muted-foreground">
        {label}
      </span>
      {options.map((o) => (
        <Link
          key={o.href}
          href={o.href}
          aria-current={o.active ? "page" : undefined}
          className={
            o.active
              ? "inline-flex min-h-11 items-center font-bold"
              : "text-accent-text inline-flex min-h-11 items-center underline underline-offset-4"
          }
        >
          {o.label}
        </Link>
      ))}
    </nav>
  );
}
