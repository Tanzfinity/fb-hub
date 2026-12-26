"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/client";
import { startDemo } from "./actions";
import { startWithRetry, type StartResult } from "./start";

/** One go: signs the visitor in anonymously, unless they are already, and asks for their demo. */
async function signInAndStart(): Promise<StartResult> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) {
      // A dropped connection is worth another go; a refusal is not.
      if (isAuthRetryableFetchError(error)) throw error;
      return { error: "unavailable" };
    }
  }
  return startDemo();
}

/** Signs the visitor in anonymously and opens their own sample workspace. */
export function DemoStarter({ autoStart }: { autoStart: boolean }) {
  const t = useTranslations("demo");
  const router = useRouter();
  const [state, setState] = useState<"idle" | "working" | "unavailable" | "busy">(
    autoStart ? "working" : "idle",
  );
  const [retrying, setRetrying] = useState(false);
  const started = useRef(false);
  const left = useRef(false);

  /** Does the work; only sets state after awaiting, so it is safe to call from an effect. */
  const run = async () => {
    if (started.current) return;
    started.current = true;
    const result = await startWithRetry(signInAndStart, {
      onRetry: () => setRetrying(true),
      hasLeft: () => left.current,
    });
    if (!result) return;
    if (!result.slug) {
      started.current = false;
      setRetrying(false);
      setState(result.error ?? "unavailable");
      return;
    }
    router.replace(`/app/${result.slug}`);
  };

  const start = () => {
    setState("working");
    void run();
  };

  // Leaving the page stops the retries, so nobody is pulled back into a demo.
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

  useEffect(() => {
    if (!autoStart) return;
    // Start once on load when asked to; `run` guards against repeats.
    const id = window.setTimeout(() => void run(), 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  return (
    <div className="flex flex-col gap-4">
      {state === "unavailable" ? <Alert tone="warning">{t("unavailable")}</Alert> : null}
      {state === "busy" ? <Alert tone="warning">{t("busy")}</Alert> : null}
      <Button
        size="lg"
        onClick={start}
        disabled={state === "working"}
        aria-busy={state === "working"}
      >
        {state === "working" ? (
          <Loader2 className="animate-spin" aria-hidden />
        ) : (
          <Play aria-hidden />
        )}
        {state === "working" ? t("preparing") : t("start")}
      </Button>
      <p role="status" className="text-muted-foreground text-center text-sm empty:-mt-4">
        {retrying ? t("retrying") : null}
      </p>
    </div>
  );
}
