/** The words the licence copy box needs. Kept out of the client file so the server page can read the list. */
export const COPY_LABELS = [
  "noFile",
  "fileType",
  "fileSize",
  "upload",
  "copyError",
  "openCopy",
  "noCopy",
  "copyField",
  "copyHint",
  "replaceCopy",
  "uploadCopy",
] as const;
export type CopyLabel = (typeof COPY_LABELS)[number];
