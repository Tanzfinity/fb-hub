import type { ReactNode } from "react";
import { prerender } from "react-dom/static";

/**
 * Test helper: what a streamed part shows, as plain HTML. With no `stopAfterMs` it waits for every
 * part to arrive; with it, whatever is still waiting then shows its fallback, as in the browser.
 */
export async function drawn(node: ReactNode, stopAfterMs?: number): Promise<string> {
  const stop = new AbortController();
  const timer = stopAfterMs === undefined ? undefined : setTimeout(() => stop.abort(), stopAfterMs);
  const { prelude } = await prerender(node, {
    signal: stop.signal,
    onError: () => {},
    // Every part in its own place, however long the page.
    progressiveChunkSize: Infinity,
  });
  clearTimeout(timer);
  return (await new Response(prelude as ReadableStream).text())
    .replaceAll(/<!--.*?-->/g, "")
    .replaceAll(/<template[^>]*><\/template>/g, "");
}
