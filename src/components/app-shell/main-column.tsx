/**
 * The page column: the full width beside the sidebar on every page (owner, 11/12/2026), with the
 * same padding everywhere. Pages that read best narrower (forms, guides) cap their own content.
 */
export function MainColumn({ children }: { children: React.ReactNode }) {
  return (
    <main
      id="main"
      className="w-full min-w-0 flex-1 px-4 pt-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:px-8 md:pt-[26px] md:pb-9"
    >
      {children}
    </main>
  );
}
