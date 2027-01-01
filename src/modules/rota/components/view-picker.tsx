import Link from "@/components/ui/link";
import { CalendarRange } from "lucide-react";
import { Input, Label } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import { MoreMenu } from "./more-menu";

type Labels = {
  label: string;
  day: string;
  week: string;
  fortnight: string;
  dates: string;
  from: string;
  to: string;
  show: string;
};

const option =
  "text-foreground hover:bg-surface-muted focus-visible:ring-ring inline-flex h-11 flex-1 items-center justify-center rounded-[8px] px-3 text-sm max-[359px]:px-1.5 font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none sm:h-8 sm:flex-none";
const selected = "bg-primary/8 ring-primary font-semibold ring-1";

/**
 * How managers see the rota (owner, 15/12/2026): Day, Week, 2 weeks, or a free date range.
 * Day and Week are the editable views; 2 weeks and Dates open the read-only overview, whose
 * days link back to them. Plain links and a GET form, so a view can be bookmarked or shared.
 * No hooks: the server pages render it, and the client board receives it as part of `nav`.
 */
export function ViewPicker({
  current,
  hrefs,
  dates,
  labels,
}: {
  /** The view on screen; "month" is reached from More and marks nothing here. */
  current: "day" | "week" | "fortnight" | "custom" | "month";
  hrefs: { day: string; week: string; fortnight: string };
  /** The Dates… form: the range page, the dates to start from and the department filter. */
  dates: { start: string; end: string; action: string; dept: string };
  labels: Labels;
}) {
  const link = (key: "day" | "week" | "fortnight") => (
    <Link
      href={hrefs[key]}
      aria-current={current === key ? "page" : undefined}
      className={cn(option, current === key && selected)}
    >
      {labels[key]}
    </Link>
  );
  return (
    <div
      role="group"
      aria-label={labels.label}
      className="bg-surface border-border col-span-2 flex items-center gap-1 rounded-[10px] border p-1 shadow-xs print:hidden"
    >
      {link("day")}
      {link("week")}
      {link("fortnight")}
      <MoreMenu
        label={
          <>
            <CalendarRange className="size-4 shrink-0" aria-hidden />
            {labels.dates}
          </>
        }
        summaryClassName={cn(
          option,
          "w-full cursor-pointer list-none gap-1.5 sm:w-auto",
          current === "custom" && selected,
        )}
        panelClassName="w-72 p-3 text-foreground"
      >
        <form action={dates.action} method="get" className="flex flex-col gap-3">
          <input type="hidden" name="span" value="custom" />
          <input type="hidden" name="dept" value={dates.dept} />
          <div className="flex flex-col gap-1">
            <Label htmlFor="rota-range-start">{labels.from}</Label>
            <Input
              id="rota-range-start"
              type="date"
              name="start"
              defaultValue={dates.start}
              required
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="rota-range-end">{labels.to}</Label>
            <Input id="rota-range-end" type="date" name="end" defaultValue={dates.end} required />
          </div>
          <button
            type="submit"
            className="bg-primary text-primary-foreground focus-visible:ring-ring inline-flex h-11 items-center justify-center rounded-[10px] px-4 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none sm:h-10"
          >
            {labels.show}
          </button>
        </form>
      </MoreMenu>
    </div>
  );
}
