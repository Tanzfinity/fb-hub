import { PrintButton } from "./print-button";
import { ShareSheetButtons } from "./share-sheet-buttons";

type ShareProps = Parameters<typeof ShareSheetButtons>[0];

/**
 * The buttons at the top of an issued sheet. Writers share it (audited); readers get the
 * browser's print only, because the audit refuses them.
 */
export function SheetHeaderActions({
  writer,
  share,
  printLabel,
}: {
  writer: boolean;
  share: ShareProps;
  printLabel: string;
}) {
  return writer ? <ShareSheetButtons {...share} /> : <PrintButton label={printLabel} />;
}
