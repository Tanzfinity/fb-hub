"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { keepOnLoss, type KeepOptions } from "./connection";

/**
 * For a server action called straight from a component (not through ActionForm or useKeptForm):
 * `const r = await keep(() => saveThing(…))`. A lost connection comes back as a refusal with a
 * message, so the page stays and nothing typed is lost. Say `{ repeatable: true }` when the
 * action only reads, or saves once however often it is sent.
 */
export function useKeep() {
  const t = useTranslations("actions");
  return useCallback(
    <R>(call: () => Promise<R>, options?: KeepOptions) =>
      keepOnLoss(call, (key) => t(key), options),
    [t],
  );
}
