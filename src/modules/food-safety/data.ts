import "server-only";
import { getTranslations } from "next-intl/server";
import type { Supabase } from "@/core/server-action";
import { loaded } from "@/lib/supabase/loaded";

/** Display names for the given user ids (RLS: people in the caller's organisations). */
export async function loadNames(supabase: Supabase, ids: (string | null | undefined)[]) {
  return (await loadNamesResult(supabase, ids)).names;
}

/** As `loadNames`, and whether the read failed (so a record never looks as if nobody made it). */
export async function loadNamesResult(supabase: Supabase, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  const t = await getTranslations("common");
  // "" is for a record whose person was erased: it has no id any more.
  const names = new Map([["", t("formerColleague")]]);
  if (!unique.length) return { names, failed: false };
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, preferred_name")
    .in("id", unique);
  if (!error) for (const id of unique) names.set(id, t("formerColleague"));
  for (const p of data ?? [])
    names.set(p.id, p.preferred_name || p.full_name || t("unnamedColleague"));
  return { names, failed: Boolean(error) };
}

/** Short-lived links to photo evidence (RLS: only photos on records the caller can see). */
export async function signPhotos(supabase: Supabase, paths: (string | null | undefined)[]) {
  const unique = [...new Set(paths.filter((p): p is string => !!p))];
  if (!unique.length) return new Map<string, string>();
  const { data } = await loaded(
    supabase.storage.from("food-safety-photos").createSignedUrls(unique, 600),
  );
  return new Map(
    (data ?? [])
      .filter((d) => d.path && d.signedUrl && !d.error)
      .map((d) => [d.path as string, d.signedUrl]),
  );
}
