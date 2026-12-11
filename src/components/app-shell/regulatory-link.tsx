"use client";

import { Suspense, use } from "react";
import { Scale } from "lucide-react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

type Props = {
  href: string;
  /** "Regulatory Intelligence": the link's name and tooltip. */
  label: string;
  /** Read after the name when there is a count, with {count} filled in (", 3 to review"). */
  countLabel: string;
  /** Started by the layout, not awaited: the badge fills in when it arrives (null: no badge). */
  count: Promise<number | null>;
  className: string;
};

/** The scales button beside Notifications: opens Regulatory Intelligence, with items to review. */
export function RegulatoryLink(props: Props) {
  return (
    <Suspense fallback={<Button {...props} value={null} />}>
      <Counted {...props} />
    </Suspense>
  );
}

function Counted(props: Props) {
  return <Button {...props} value={use(props.count)} />;
}

function Button({
  href,
  label,
  countLabel,
  className,
  value,
}: Omit<Props, "count"> & { value: number | null }) {
  const count = value ?? 0;
  return (
    <Link
      href={href}
      title={label}
      className={cn(
        "relative flex size-11 shrink-0 items-center justify-center rounded-full",
        className,
      )}
    >
      <Scale className="size-4.5" aria-hidden />
      <span className="sr-only">
        {count > 0 ? label + countLabel.replace("{count}", String(count)) : label}
      </span>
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
