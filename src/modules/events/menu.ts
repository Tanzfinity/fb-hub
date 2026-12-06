/** Event menu files: what may be attached, where it is stored and how versions are grouped. */

export const MAX_MENU_BYTES = 10_485_760;
/** Versions an event can hold, withdrawn ones included (ev_add_menu enforces it again). */
export const MAX_MENU_VERSIONS = 20;

/** Whether another version can be added, from the versions this person can see. */
export function menuLimitReached(menus: { version: number }[]): boolean {
  return menus.length >= MAX_MENU_VERSIONS || menus.some((m) => m.version >= MAX_MENU_VERSIONS);
}

const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** For the file picker's `accept` attribute. */
export const MENU_ACCEPT = Object.keys(EXTENSIONS).join(",");

/** Checked in the browser before uploading; the database and the bucket enforce it again. */
export function checkMenuFile(file: { type: string; size: number }): "ok" | "type" | "size" {
  if (!(file.type in EXTENSIONS)) return "type";
  if (file.size < 1 || file.size > MAX_MENU_BYTES) return "size";
  return "ok";
}

/**
 * Storage path `<org>/<event>/<user>/<uuid>.<ext>`, the extension from the MIME type. The
 * person's file name is kept in the database only, never in the path.
 */
export function menuUploadPath(org: string, eventId: string, userId: string, mimeType: string) {
  const ext = EXTENSIONS[mimeType] ?? "bin";
  return `${org}/${eventId}/${userId}/${crypto.randomUUID()}.${ext}`;
}

/** The newest version that is not withdrawn, and everything else (newest first). */
export function menuVisibleTo<T extends { version: number; withdrawn_at: string | null }>(
  menus: T[],
): { current: T | null; older: T[] } {
  const sorted = [...menus].sort((a, b) => b.version - a.version);
  const current = sorted.find((m) => !m.withdrawn_at) ?? null;
  return { current, older: sorted.filter((m) => m !== current) };
}

/**
 * Runs a withdrawal and always settles: a refusal keeps the server's message, and a network
 * failure (the call rejects) becomes a refusal with no message, so the question never stays busy.
 */
export async function settleWithdraw(
  call: () => Promise<{ status?: string; message?: string | null }>,
): Promise<{ ok: boolean; message: string | null }> {
  try {
    const result = await call();
    return result.status === "success"
      ? { ok: true, message: null }
      : { ok: false, message: result.message ?? null };
  } catch {
    return { ok: false, message: null };
  }
}
