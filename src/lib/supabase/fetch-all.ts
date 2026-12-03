import type { PostgrestError } from "@supabase/supabase-js";

/**
 * Supabase (PostgREST) returns at most 1,000 rows per request (the project's
 * `max_rows`), silently dropping the rest. Queries that can return more —
 * shifts or time entries over several weeks for a whole business — must read
 * every page with this helper. The query needs a stable order that ends with
 * a unique column (for example `.order("starts_at").order("id")`).
 */
export const PAGE_SIZE = 1000;
const MAX_ROWS = 100_000;

export async function fetchAll<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>,
): Promise<{ data: T[] | null; error: PostgrestError | null }> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return { data: rows, error: null };
}

/**
 * Like fetchAll, for a time range split into `parts` windows read in parallel
 * (for example 17 weeks of shifts). `page` gets each window's start and end
 * (ISO, end exclusive). Rows come back in window order.
 */
export async function fetchAllInWindows<T>(
  startIso: string,
  endIso: string,
  parts: number,
  page: (
    windowStart: string,
    windowEnd: string,
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>,
): Promise<{ data: T[] | null; error: PostgrestError | null }> {
  const start = Date.parse(startIso);
  const span = Date.parse(endIso) - start;
  if (!(span > 0)) return { data: [], error: null };
  const bounds = Array.from({ length: parts + 1 }, (_, i) =>
    i === parts ? endIso : new Date(start + Math.round((span * i) / parts)).toISOString(),
  );
  const results = await Promise.all(
    bounds.slice(0, -1).map((b, i) => fetchAll<T>((from, to) => page(b, bounds[i + 1], from, to))),
  );
  const failed = results.find((r) => r.error);
  if (failed) return { data: null, error: failed.error };
  return { data: results.flatMap((r) => r.data ?? []), error: null };
}
