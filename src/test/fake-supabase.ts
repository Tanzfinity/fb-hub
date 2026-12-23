/**
 * A stand-in Supabase client for page tests: each table, function or bucket answers with the
 * result given for its name (an empty list, or null after `maybeSingle`, when none is given).
 */
export type FakeResult = { data?: unknown; count?: number | null; error?: { code: string } | null };

/** A read that failed: what Supabase returns for a statement timeout. */
export const FAILED: FakeResult = { data: null, count: null, error: { code: "57014" } };

export function fakeSupabase(results: Record<string, FakeResult>) {
  const query = (name: string) => {
    let single = false;
    const q: unknown = new Proxy(
      {},
      {
        get: (_target, method) => {
          if (method === "then")
            return (done: (r: FakeResult) => unknown, fail: (e: unknown) => unknown) => {
              const { data = single ? null : [], count = 0, error = null } = results[name] ?? {};
              return Promise.resolve({ data, count, error }).then(done, fail);
            };
          return () => {
            if (method === "maybeSingle" || method === "single") single = true;
            return q;
          };
        },
      },
    );
    return q;
  };
  return {
    from: query,
    rpc: query,
    // No file ever gets a link: what a page shows when signing fails.
    storage: {
      from: () => ({
        createSignedUrls: async () => ({ data: [], error: null }),
        createSignedUrl: async () => ({ data: null, error: { message: "failed" } }),
      }),
    },
  };
}
