/** Staff document values shared by the server actions and the forms (match the database checks). */

export const STAFF_DOC_KINDS = ["right_to_work", "contract", "other"] as const;
export type StaffDocKind = (typeof STAFF_DOC_KINDS)[number];

/** How a right to work was checked: the three ways GOV.UK describes. */
export const CHECK_METHODS = ["original", "online", "provider"] as const;
export type CheckMethod = (typeof CHECK_METHODS)[number];

/** Private bucket; files at {org}/{membership}/{uuid}.{ext}. */
export const STAFF_DOCS_BUCKET = "staff-docs";
export const STAFF_DOC_MAX_BYTES = 10 * 1024 * 1024;
export const STAFF_DOC_EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
/** Download links last one minute. */
export const STAFF_DOC_LINK_SECONDS = 60;
