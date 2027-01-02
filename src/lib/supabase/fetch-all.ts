import { PostgrestError } from "@supabase/supabase-js";

/**
 * Supabase (PostgREST) returns at most 1,000 rows per request (the project's
 * `max_rows`), silently dropping the rest. Queries that can return more —
 * shifts or time entries over several weeks for a whole business — must read
 * every page with this helper. The query needs a stable order that ends with
 * a unique column (for example `.order("starts_at").order("id")`).
 */
export const TOO_MANY_ROWS = "too_many_rows";
export const PAGE_SIZE = 1000;
const MAX_ROWS = 100_000;

/** More rows than one page can hold: an error, so that no report ever shows a part as the whole. */
const tooMany = () =>
  new PostgrestError({
    message: "Too many rows for one page",
    details: "",
    hint: "",
    code: TOO_MANY_ROWS,
  });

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
    if (!data || data.length < PAGE_SIZE) return { data: rows, error: null };
  }
  return { data: null, error: tooMany() };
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

/**
 * Reads a long `.in("id", ids)` list in chunks of at most `size` (capped at
 * 200) ids, run in parallel, so the URL stays short. Each chunk must return
 * fewer than 1,000 rows. Rows come back in chunk order.
 */
export async function fetchInChunks<T>(
  ids: string[],
  size: number,
  page: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>,
): Promise<{ data: T[] | null; error: PostgrestError | null }> {
  if (ids.length === 0) return { data: [], error: null };
  const step = Math.max(1, Math.min(size, 200));
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += step) chunks.push(ids.slice(i, i + step));
  const results = await Promise.all(chunks.map((c) => page(c)));
  const failed = results.find((r) => r.error);
  if (failed) return { data: null, error: failed.error };
  return { data: results.flatMap((r) => r.data ?? []), error: null };
}

/** The first `limit` rows, or every row when `limit` is null (one month of a list: see month-view.ts). */
export function fetchRecent<T>(
  limit: number | null,
  page: Parameters<typeof fetchAll<T>>[0],
): ReturnType<typeof fetchAll<T>> {
  if (limit === null) return fetchAll<T>(page);
  return Promise.resolve(page(0, limit - 1));
}
