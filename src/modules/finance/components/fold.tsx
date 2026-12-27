/** A smaller part that opens in place, inside an open row. */
export function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details>
      <summary className="hover:bg-surface-muted flex min-h-11 cursor-pointer items-center px-4 font-semibold">
        {title}
      </summary>
      <div className="flex flex-col gap-5 px-4 pt-2 pb-5">{children}</div>
    </details>
  );
}
