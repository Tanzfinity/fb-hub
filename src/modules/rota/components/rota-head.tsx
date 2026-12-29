import { PageHelp } from "@/components/help/page-help";

/**
 * The rota page head, laid out as the FINAL-rota board (owner, 12/12/2026): the title and the
 * week line on the left, the week's buttons on the right (two to a row on phones), the department
 * pills under them. No hooks, so the server page (day view) and the client board (week view)
 * both use it.
 */
export function RotaHead({
  title,
  line,
  actions,
  hint,
  departments,
  notices,
}: {
  title: string;
  line: React.ReactNode;
  actions: React.ReactNode;
  /** One line under the buttons: why one of them is grey. */
  hint?: React.ReactNode;
  departments?: React.ReactNode;
  /** Small notice buttons (busy days, warnings, lock, practice) beside the week line. */
  notices?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          {/* The "?" is taller than the title; the negative margin keeps the lines under it still. */}
          <div className="-my-1.5 flex items-center justify-between gap-3 sm:-my-0.75 lg:justify-start">
            <h1 className="text-[26px] leading-tight font-bold tracking-[-0.025em] sm:text-[30px]">
              {title}
            </h1>
            <PageHelp />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="text-muted-foreground text-sm">{line}</p>
            {notices ? (
              <div className="flex flex-wrap items-center gap-2 print:hidden">{notices}</div>
            ) : null}
          </div>
        </div>
        <div className="flex flex-col gap-1.5 print:hidden">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
            {actions}
          </div>
          {hint ? <p className="text-muted-foreground text-sm lg:text-right">{hint}</p> : null}
        </div>
      </div>
      {departments}
    </div>
  );
}
