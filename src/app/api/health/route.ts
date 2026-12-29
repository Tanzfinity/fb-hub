import { databaseAnswers } from "./check";

export const dynamic = "force-dynamic";

/** For an outside uptime check: "ok" or "not ok", never why. */
export async function GET() {
  const ok = await databaseAnswers();
  return new Response(ok ? "ok" : "not ok", {
    status: ok ? 200 : 503,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
