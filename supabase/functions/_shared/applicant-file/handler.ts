// Taventra Hub · an applicant's PDF, sent by their browser (shared by the applicant-file Edge Function, its tests and the local app).

/** The bucket's own limit. */
export const MAX_FILE_BYTES = 5_242_880;

/** 24 random bytes as lower-case hex, made by public.job_public_apply. */
export const isTicket = (value: string | null | undefined): value is string =>
  typeof value === "string" && /^[0-9a-f]{48}$/.test(value);

const has = (bytes: Uint8Array, text: string, from: number) => {
  for (let i = 0; i < text.length; i++) if (bytes[from + i] !== text.charCodeAt(i)) return false;
  return true;
};

/**
 * null for a PDF within the limit; otherwise why not. It must begin with "%PDF-" at the first byte, so a web page or
 * a program with a PDF hidden further on is refused, and end as a PDF does. What is inside is not looked at: the
 * file is never opened by Taventra, only downloaded, and the page says that it is not checked for viruses.
 */
export function checkPdf(bytes: Uint8Array): "empty" | "too_large" | "not_pdf" | null {
  if (bytes.byteLength === 0) return "empty";
  if (bytes.byteLength > MAX_FILE_BYTES) return "too_large";
  if (!has(bytes, "%PDF-", 0)) return "not_pdf";
  for (let at = bytes.byteLength - 5; at >= Math.max(5, bytes.byteLength - 2048); at--)
    if (has(bytes, "%%EOF", at)) return null;
  return "not_pdf";
}

/** Reads no more than the limit, whatever the request says about its length. */
export async function readCapped(req: Request, limit: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return all;
}

export type Deps = {
  /** public.applicant_file_claim: null for a ticket that is unknown, used or older than 15 minutes. Throws on failure. */
  claim: (ticket: string) => Promise<{ id: string; path: string } | null>;
  upload: (path: string, bytes: Uint8Array) => Promise<void>;
  stored: (id: string) => Promise<void>;
  /** Outcomes and sizes only: never a ticket, path or name. */
  log: (fields: Record<string, unknown>) => void;
};

// The applicant's browser calls this from the job page. No cookie or sign-in is used: the one-time ticket is the permission.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-file-ticket, apikey, authorization",
  "Access-Control-Max-Age": "600",
};
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

/** The bytes are checked before the ticket is used up, so a wrong file can be changed for the right one. */
export async function handleFile(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "method" });
  const ticket = req.headers.get("x-file-ticket");
  if (!isTicket(ticket)) return reply(400, { error: "bad_ticket" });
  if (Number(req.headers.get("content-length") ?? "0") > MAX_FILE_BYTES)
    return reply(413, { error: "too_large" });
  const bytes = await readCapped(req, MAX_FILE_BYTES);
  if (bytes === null) return reply(413, { error: "too_large" });
  const problem = checkPdf(bytes);
  if (problem) return reply(400, { error: problem });
  let step = "claim";
  try {
    const claim = await deps.claim(ticket);
    if (!claim) return reply(403, { error: "ticket_used_or_expired" });
    step = "upload";
    await deps.upload(claim.path, bytes);
    step = "stored";
    await deps.stored(claim.id);
  } catch {
    deps.log({ fn: "applicant-file", outcome: `${step}_failed` });
    return reply(500, { error: `${step}_failed` });
  }
  deps.log({ fn: "applicant-file", outcome: "ok", bytes: bytes.byteLength });
  return reply(200, { ok: true });
}
