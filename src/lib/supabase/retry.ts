/**
 * One more try after a statement timeout (Postgres 57014), and only that.
 *
 * Why (09/12/2026): the live database is a free-plan Nano instance. When it has been idle,
 * the Overview's first load sends a burst of parallel queries and the first one or two can
 * pass the 8-second limit, although each takes well under a second once warm (Action Centre
 * about 0.2 s). The earlier immediate retry (removed 07/12/2026) doubled the load while the
 * burst was still running. This one waits a short, varied moment after the 8-second failure,
 * when the burst has finished, and tries once: never more, and never for other errors.
 */
export const STATEMENT_TIMEOUT = "57014";
export const TIMEOUT_RETRY_DELAY_MS = { min: 500, max: 1500 } as const;

type Result = { error: { code?: string } | null };

export async function retryAfterTimeout<R extends Result>(read: () => PromiseLike<R>): Promise<R> {
  const first = await read();
  if (first.error?.code !== STATEMENT_TIMEOUT) return first;
  const { min, max } = TIMEOUT_RETRY_DELAY_MS;
  // Varied so that several loaders that timed out together do not retry together.
  const wait = min + Math.floor(Math.random() * (max - min));
  await new Promise((resolve) => setTimeout(resolve, wait));
  return read();
}
