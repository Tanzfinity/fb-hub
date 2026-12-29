type Result = { error?: { code?: string } | null };

/** 22P02: a word in the address where an id belongs. That is an address that does not exist. */
const NOT_AN_ID = "22P02";

/**
 * Waits for a read, and throws when it failed. Supabase returns errors instead of throwing them, so
 * a page that looks only at `data` shows a failed read as "nothing here" or "Page not found", or
 * shows default settings that could be saved over the real ones. Thrown, a page gets the error page
 * with "Try again" and a server action its "something went wrong" answer. Use it where the page
 * cannot be right without the read; where the rest is still useful, show the page's own load error.
 */
export async function loaded<P extends PromiseLike<unknown>>(read: P): Promise<Awaited<P>> {
  const result = await read;
  assertLoaded(result);
  return result;
}

/** The same for reads already waited for, such as a long `Promise.all`. */
export function assertLoaded(...results: unknown[]) {
  for (const result of results) {
    const error = (result as Result | null | undefined)?.error;
    if (error && error.code !== NOT_AN_ID)
      throw new Error(`This could not be loaded (${error.code || "unknown"})`);
  }
}
