import { MenuOpenButton } from "./menu-open-button";

export type SheetMenuState =
  | { kind: "none" }
  | { kind: "open"; id: string; version: number; fileName: string; withdrawn: boolean }
  | { kind: "gone"; version: number };

/**
 * Works out what the issued sheet shows for the menu version it recorded. `visible` is what the
 * viewer's own query (through RLS) returned for that menu id: nothing means they may not see
 * it, which is the case once a version is withdrawn for anyone without a sheet or menu role.
 */
export function sheetMenuState(
  snapshotMenu: { id: string; version: number; file_name: string } | null | undefined,
  visible: { id: string; withdrawn_at: string | null } | null,
): SheetMenuState {
  if (!snapshotMenu) return { kind: "none" };
  if (!visible) return { kind: "gone", version: snapshotMenu.version };
  return {
    kind: "open",
    id: snapshotMenu.id,
    version: snapshotMenu.version,
    fileName: snapshotMenu.file_name,
    withdrawn: visible.withdrawn_at !== null,
  };
}

/**
 * The menu line on an issued sheet: a link to the version, "Menu withdrawn", or nothing. It is
 * printed too (file name, version and the allergen note), without the Open button.
 */
export function MenuSection({
  orgSlug,
  state,
  labels,
}: {
  orgSlug: string;
  state: SheetMenuState;
  labels: {
    title: string;
    open: string;
    openError: string;
    version: string;
    withdrawn: string;
    note: string;
  };
}) {
  if (state.kind === "none") return null;
  return (
    <section aria-labelledby="sheet-menu" className="flex break-inside-avoid flex-col gap-2">
      <h3 id="sheet-menu" className="border-border border-b pb-1 font-semibold">
        {labels.title}
      </h3>
      {state.kind === "gone" ? (
        <p className="text-sm font-medium">{labels.withdrawn}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="min-w-0 break-words">
            <span className="font-medium">{state.fileName}</span>{" "}
            <span className="text-muted-foreground">({labels.version})</span>
            {state.withdrawn ? (
              <span className="text-muted-foreground"> · {labels.withdrawn}</span>
            ) : null}
          </span>
          <span className="print:hidden">
            <MenuOpenButton
              orgSlug={orgSlug}
              menuId={state.id}
              label={labels.open}
              errorLabel={labels.openError}
            />
          </span>
        </div>
      )}
      <p className="text-muted-foreground text-sm">{labels.note}</p>
    </section>
  );
}
