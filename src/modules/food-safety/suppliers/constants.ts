/** Supplier approval values shared by the server actions and the forms (match the database checks). */

export const SUPPLIER_STATUSES = ["not_assessed", "approved", "conditional", "suspended"] as const;
export const SUPPLIER_DOC_TYPES = ["certificate", "insurance", "specification", "other"] as const;
export const HYGIENE_RATINGS = [
  "5",
  "4",
  "3",
  "2",
  "1",
  "0",
  "pass",
  "improvement_required",
  "awaiting",
  "exempt",
] as const;

/** Private bucket; files at {org}/{supplier}/{uuid}.{ext}, food_safety.manage only. */
export const SUPPLIER_DOCS_BUCKET = "supplier-docs";
export const SUPPLIER_DOC_MAX_BYTES = 10 * 1024 * 1024;
export const SUPPLIER_DOC_EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
/** Signed links to supplier files last one minute (they are manager-only). */
export const SUPPLIER_DOC_LINK_SECONDS = 60;
