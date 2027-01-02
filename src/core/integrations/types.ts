// The provider contract for integrations with other systems (PMS, tills, reservations, spa
// booking, accounting, payroll, HR, communications). Pure types: nothing here calls anything.
//
// The database side (20261209400000–20261209400200) mirrors these names: connection status,
// sync run status, error codes and integration kinds are the same lists.
import type { z } from "zod";
import type { SendBatch, SendResult } from "./hr/send.ts";

export const INTEGRATION_KINDS = [
  "pms",
  "epos",
  "reservations",
  "spa_booking",
  "accounting",
  "payroll",
  "hr",
  "comms",
  "pension",
  "job_board",
  "applicant_system",
  "health_scheme",
] as const;
export type IntegrationKind = (typeof INTEGRATION_KINDS)[number];

export const CONNECTION_STATUSES = ["disabled", "configured", "active", "error"] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export const SYNC_ERROR_CODES = [
  "auth",
  "timeout",
  "rate_limited",
  "fault",
  "config",
  "validation",
] as const;
export type SyncErrorCode = (typeof SYNC_ERROR_CODES)[number];

export type Capabilities = {
  /** Taventra Hub asks the other system for records (polling). */
  pull: boolean;
  /** The other system sends signed updates to the webhook intake. */
  webhooks: boolean;
  /** Taventra Hub sends records to the other system. */
  push: boolean;
  /** Taventra Hub produces a file the business imports into the other system. */
  fileExport: boolean;
};

/**
 * One HTTP request to another system. Providers never call fetch themselves: the caller
 * injects the transport, so tests and mock providers run without any network.
 */
export type Transport = (request: {
  url: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  headers: Record<string, string>;
  /** Bytes: a photo. */
  body?: string | Uint8Array<ArrayBuffer>;
  signal?: AbortSignal;
}) => Promise<{
  status: number;
  text: string;
  /** The answer's own headers, names in lower case, where the system says something there (how long to wait). */
  headers?: Record<string, string>;
}>;

/** A transport that refuses every call: the default while no real provider is switched on. */
export const noNetwork: Transport = async () => {
  throw new Error("network_disabled");
};

/** What a provider receives for one sync. The credential comes from Vault via the claim. */
export type SyncContext<C> = {
  connectionId: string;
  organisationId: string;
  locationId: string | null;
  config: C;
  credential: string | null;
  transport: Transport;
  /** London calendar date, YYYY-MM-DD. */
  today: string;
  signal?: AbortSignal;
};

/**
 * A record from another system, already reduced to what Taventra Hub keeps (data
 * minimisation happens in the provider, before anything is stored).
 */
export type ExternalRecord = {
  /** The other system's record kind, e.g. "reservation" (lower snake case). */
  externalType: string;
  /** The other system's id for it, stable across syncs. */
  externalId: string;
  /** The Taventra Hub record kind it maps to, e.g. "pms_daily_figure". */
  entityType: string;
  data: Record<string, string | number | boolean | null>;
};

export type SyncResult = { records: ExternalRecord[]; partial: boolean };

export type WebhookDelivery = {
  deliveryId: string;
  eventType: string | null;
  payload: unknown;
};

export interface IntegrationProvider<C = Record<string, unknown>> {
  key: string;
  kind: IntegrationKind;
  /** A development stand-in: never calls anything outside Taventra Hub. */
  isMock: boolean;
  capabilities: Capabilities;
  /** True when the connection needs a credential stored in Vault before it can sync. */
  requiresCredential: boolean;
  /** Non-secret settings. Must never describe a password, key or token. */
  configSchema: z.ZodType<C>;
  /**
   * Ignored by the runner, which makes exactly one call per run (MAX_CALLS_PER_RUN); retries
   * are separate runs queued by the database. Kept so existing providers still type-check.
   */
  maxAttempts?: number;
  sync?(ctx: SyncContext<C>): Promise<SyncResult>;
  /**
   * Sends one batch about the business's own people or vacancies (HR companies only). Called at
   * most once per run, with allowed fields only. A try after a failure has the same keys, so the
   * company must treat a known key as a repeat; no provider may be added for one that doesn't.
   */
  send?(ctx: SyncContext<C>, batch: SendBatch): Promise<SendResult>;
  /** Turns a verified webhook delivery into records (no network). */
  handleWebhook?(delivery: WebhookDelivery, config: C): ExternalRecord[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyProvider = IntegrationProvider<any>;
