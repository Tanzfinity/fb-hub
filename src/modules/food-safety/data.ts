import "server-only";
import type { Supabase } from "@/core/server-action";

/** Display names for the given user ids (RLS: people in the caller's organisations). */
export async function loadNames(supabase: Supabase, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map<string, string>();
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, preferred_name, email")
    .in("id", unique);
  return new Map(
    (data ?? []).map((p) => [p.id, p.preferred_name || p.full_name || p.email || "—"]),
  );
}

/** Short-lived links to photo evidence (RLS: only photos on records the caller can see). */
export async function signPhotos(supabase: Supabase, paths: (string | null | undefined)[]) {
  const unique = [...new Set(paths.filter((p): p is string => !!p))];
  if (!unique.length) return new Map<string, string>();
  const { data } = await supabase.storage.from("food-safety-photos").createSignedUrls(unique, 600);
  return new Map(
    (data ?? [])
      .filter((d) => d.path && d.signedUrl && !d.error)
      .map((d) => [d.path as string, d.signedUrl]),
  );
}
