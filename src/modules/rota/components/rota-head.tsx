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
  departments,
}: {
  title: string;
  line: React.ReactNode;
  actions: React.ReactNode;
  departments?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-bold tracking-[-0.025em] sm:text-[30px]">
            {title}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">{line}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end print:hidden [&>*]:w-full sm:[&>*]:w-auto">
          {actions}
        </div>
      </div>
      {departments}
    </div>
  );
}
