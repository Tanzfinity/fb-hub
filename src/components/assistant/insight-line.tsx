import Link from "@/components/ui/link";
import { RowChevron } from "@/components/ui/list-row";

/**
 * One "What your records show" line: a recorded fact (never a prediction or a score) that
 * links to the page it came from, with that page named. Renders an `<li>` for AssistantPanel.
 */
export function InsightLine({
  href,
  text,
  source,
}: {
  href: string;
  text: string;
  source: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="bg-surface border-border hover:bg-surface-muted flex min-h-11 items-center gap-3 rounded-sm border px-3 py-2"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-semibold">{text}</span>
          <span className="text-muted-foreground text-xs">{source}</span>
        </span>
        <RowChevron />
      </Link>
    </li>
  );
}
