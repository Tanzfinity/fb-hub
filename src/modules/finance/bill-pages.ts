/** The private bucket of the photos of bills: {business}/{person}/{random}. The policies allow only that folder. */
export const BILL_BUCKET = "bill-files";
export const MAX_PAGES = 20;
/** The bucket refuses larger files. A photo is made smaller on the phone first, so only a PDF can be. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Small print must stay readable, so a bill is sent larger than other photos. */
export const BILL_PHOTO_SIDE = 2400;

export type PageKind = "jpg" | "pdf";
export type PageFile = { blob: Blob; kind: PageKind };

export const pageMime = (kind: PageKind) => (kind === "pdf" ? "application/pdf" : "image/jpeg");
export const isPdf = (path: string) => path.toLowerCase().endsWith(".pdf");
export const pagePath = (orgId: string, userId: string, kind: PageKind) =>
  `${orgId}/${userId}/${crypto.randomUUID()}.${kind}`;

/** What the person sees when a file can't be used. */
export type PageProblem = "notRead" | "tooLarge" | "tooMany";
