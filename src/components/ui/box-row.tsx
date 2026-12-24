import Link from "@/components/ui/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * One row in a tinted box, as in the approved My work picture: bold title, quiet line, one word, then Open or
 * its own buttons. On a phone the whole row opens it, and the buttons sit under the line.
 */
export function BoxRow({
  href,
  title,
  sub,
  word,
  alert = false,
  open,
  prefetch,
  buttons,
  more,
  className,
}: {
  href: string;
  title: React.ReactNode;
  sub: React.ReactNode;
  word: React.ReactNode;
  /** Red: late, expired or urgent. */
  alert?: boolean;
  /** The word on the Open button. */
  open: string;
  prefetch?: false;
  /** Decide it here instead of opening it. */
  buttons?: React.ReactNode;
  /** A quiet line under the row (the full form). */
  more?: React.ReactNode;
  className?: string;
}) {
  return (
    <li data-row className={cn("border-border border-t first:border-t-0", className)}>
      <div className="relative md:flex md:items-center md:gap-4 md:px-5 md:py-[11px]">
        <div className="flex min-h-[61px] items-center gap-3 px-5 py-2 md:min-h-0 md:flex-1 md:gap-4 md:p-0">
          <div className="min-w-0 flex-1">
            <p className="leading-[1.3] font-semibold break-words md:leading-[1.45] md:font-bold">
              {title}
            </p>
            <p className="text-muted-foreground text-sm md:text-[15px]">{sub}</p>
          </div>
          <span
            className={cn(
              "text-sm font-bold whitespace-nowrap md:text-base",
              alert ? "text-(--danger-text)" : "text-accent-text",
            )}
          >
            {word}
          </span>
        </div>
        {buttons ?? (
          <>
            <Link href={href} prefetch={prefetch} className="absolute inset-0 md:hidden">
              <span className="sr-only">
                {open}, {title}
              </span>
            </Link>
            <Link
              href={href}
              prefetch={prefetch}
              className={cn(buttonVariants({ variant: "secondary" }), "max-md:hidden")}
            >
              <span>
                {open}
                <span className="sr-only">, {title}</span>
              </span>
            </Link>
          </>
        )}
      </div>
      {more}
    </li>
  );
}
