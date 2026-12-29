import type { Json } from "@/lib/supabase/database.types";

/** What the page showed (`SeenField`), or null when it is missing or unreadable: such a save is refused. */
export function readSeen(fd: FormData, name = "seen"): Json {
  try {
    return JSON.parse(String(fd.get(name) ?? ""));
  } catch {
    return null;
  }
}
