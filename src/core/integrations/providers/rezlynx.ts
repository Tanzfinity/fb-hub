// The existing Guestline RezLynx client, registered as a provider through an adapter.
//
// Nothing about RezLynx changes: the live path is still pms_connections → pms_queue_sync →
// the pms-sync Edge Function → pms_claim_job / pms_write_figures, and this adapter calls the
// same runSync (supabase/functions/_shared/rezlynx/run.ts) with the same window (London
// today and the next 13 days), the same endpoint allow-list and the same counts-only result.
// It lets the framework describe RezLynx (kind, capabilities, settings) and run it through the
// common contract with an injected transport. It is switched off in the registry flags and
// in private.integration_providers, and no RezLynx call has been made with real credentials
// (docs/INTEGRATIONS_RESEARCH.md §4a, LAUNCH_REMINDERS §3).
import { z } from "zod";
import {
  runSync,
  type ClaimedJob,
  type Post,
} from "../../../../supabase/functions/_shared/rezlynx/run.ts";
import { IntegrationError } from "../errors";
import { addDays } from "../fixtures/mock-data";
import type { IntegrationProvider } from "../types";

const rezlynxConfig = z.object({
  siteId: z.string().trim().min(1).max(40),
  interfaceId: z.number().int().min(1).max(2_147_483_647),
  operatorCode: z.string().trim().min(1).max(40),
  /** Must be on the allow-list: runSync refuses any other host. */
  endpointUrl: z.url(),
});
export type RezlynxConfig = z.infer<typeof rezlynxConfig>;

/** Days synced, as pms_claim_job: today and the next 13 days. */
export const REZLYNX_WINDOW_DAYS = 14;

export const rezlynx: IntegrationProvider<RezlynxConfig> = {
  key: "rezlynx",
  kind: "pms",
  isMock: false,
  capabilities: { pull: true, webhooks: false, push: false, fileExport: false },
  requiresCredential: true,
  configSchema: rezlynxConfig,
  // pms-sync makes one attempt per job (runSync logs in again itself on an expired session)
  maxAttempts: 1,
  async sync(ctx) {
    if (!ctx.credential) throw new IntegrationError("config", "credential missing");
    const job: ClaimedJob = {
      connection_id: ctx.connectionId,
      site_id: ctx.config.siteId,
      interface_id: ctx.config.interfaceId,
      operator_code: ctx.config.operatorCode,
      password: ctx.credential,
      endpoint_url: ctx.config.endpointUrl,
      window_start: ctx.today,
      window_end: addDays(ctx.today, REZLYNX_WINDOW_DAYS - 1),
    };
    // The SOAP call goes through the injected transport (none while switched off).
    const post: Post = (url, action, body) =>
      ctx.transport({
        url,
        method: "POST",
        headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"${action}"` },
        body,
        signal: ctx.signal,
      });
    const result = await runSync(job, post, ctx.today);
    if (!result.ok) {
      throw new IntegrationError(result.code, `rezlynx ${result.code}`);
    }
    return {
      partial: result.partial,
      records: result.days.map(({ day, ...counts }) => ({
        externalType: "pms_day",
        externalId: day,
        entityType: "pms_daily_figure",
        data: { day, ...counts },
      })),
    };
  },
};
