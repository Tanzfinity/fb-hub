import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";

/**
 * Where a property's QR code points. After sign-in it opens the Clock page for
 * that property with the code, which proves the phone was at the poster.
 */
export default async function ClockCodePage({ params }: PageProps<"/clock/[code]">) {
  const { code } = await params;
  if (!/^[0-9a-f]{32}$/.test(code)) notFound();
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("clock_resolve_qr", { p_code: code }));
  const found = data as { slug: string; location_id: string } | null;
  if (!found) notFound();
  redirect(`/app/${found.slug}/clock?location=${found.location_id}&code=${code}`);
}
