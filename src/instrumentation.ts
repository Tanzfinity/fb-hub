import type { Instrumentation } from "next";
import { reportFault, type FaultKind } from "@/lib/log/faults";
import { createLogger } from "@/lib/log/logger";

const KIND: Record<string, FaultKind> = {
  render: "page",
  route: "route",
  action: "action",
  proxy: "proxy",
};

/**
 * Every error the server did not handle: one line in the log and one count in the Taventra Console.
 * The address asked for is left out of both, since it can name a business, a person or a share link.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  const fields = {
    kind: KIND[context.routeType] ?? "page",
    route: context.routePath,
    digest: (error as { digest?: string } | null)?.digest,
    error,
  };
  createLogger().error("request.failed", fields);
  await reportFault("request.failed", fields);
};
