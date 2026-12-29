import "server-only";
import type { Supabase } from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";
import { DEFAULT_SETTINGS, type AutomationLevel, type Mode } from "./constants";
import { isLiveConfigured } from "./live";
import { loaded } from "@/lib/supabase/loaded";

export type AssistantSettings = {
  /** What the business chose. */
  chosenMode: Mode;
  /** What is actually used: live needs a key on the server too. */
  mode: Mode;
  automation: AutomationLevel;
  monthlyLimit: number;
  liveConnected: boolean;
};

export async function loadSettings(ws: Workspace, supabase: Supabase): Promise<AssistantSettings> {
  const { data } = await loaded(
    supabase
      .from("ai_settings")
      .select("mode, automation_level, monthly_limit")
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
  const s = data ?? DEFAULT_SETTINGS;
  const liveConnected = isLiveConfigured();
  return {
    chosenMode: s.mode,
    mode: s.mode === "live" && liveConnected ? "live" : "practice",
    automation: s.automation_level,
    monthlyLimit: s.monthly_limit,
    liveConnected,
  };
}
