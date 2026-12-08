import Link from "@/components/ui/link";
import { Bell } from "lucide-react";
import { cn } from "@/lib/utils";

/** The bell in the top bar and the phone header, with the unread count (over 9 reads "9+"). */
export function NotificationsLink({
  href,
  label,
  count,
  className,
}: {
  href: string;
  /** Names the link and says the unread count in words. */
  label: string;
  count: number;
  className: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "relative flex size-11 shrink-0 items-center justify-center rounded-full",
        className,
      )}
      aria-label={label}
    >
      <Bell className="size-4.5" aria-hidden />
      {count > 0 ? (
        <span
          className="bg-danger-solid text-danger-solid-foreground absolute -top-1.5 -right-1.5 min-w-5 rounded-full px-1.5 text-center text-xs leading-5 font-extrabold tabular-nums"
          aria-hidden
        >
          {count > 9 ? "9+" : count}
        </span>
      ) : null}
    </Link>
  );
}
