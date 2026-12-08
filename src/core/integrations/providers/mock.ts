// Mock providers: development stand-ins for each kind of integration. They never call
// anything outside Taventra Hub (the transport is ignored) and return the fixtures in
// ../fixtures/mock-data.ts. Settings can make one fail on purpose, to try error handling:
//   { "simulate": "timeout" | "auth" | "rate_limited" | "fault" | "partial" }
// They are not live integrations and must never be described as one.
import { z } from "zod";
import { IntegrationError } from "../errors.ts";
import {
  accountingSuppliers,
  eposHours,
  pmsDays,
  spaAppointments,
  tableReservations,
} from "../fixtures/mock-data.ts";
import type {
  Capabilities,
  ExternalRecord,
  IntegrationKind,
  IntegrationProvider,
} from "../types.ts";

const mockConfig = z.object({
  simulate: z.enum(["none", "timeout", "auth", "rate_limited", "fault", "partial"]).default("none"),
  /** A label for the business's own reference, e.g. a property code. */
  reference: z.string().trim().max(40).optional(),
});
export type MockConfig = z.infer<typeof mockConfig>;

/** A webhook body for a mock provider: one record, flat scalar values only. */
const mockWebhookPayload = z.object({
  id: z.string().min(1).max(200),
  data: z.record(
    z.string().regex(/^[a-z][a-z0-9_]{0,40}$/),
    z.union([z.string().max(200), z.number(), z.boolean(), z.null()]),
  ),
});

type MockDefinition = {
  key: string;
  kind: IntegrationKind;
  capabilities: Capabilities;
  records?: (today: string) => ExternalRecord[];
  webhook?: { externalType: string; entityType: string };
};

export function createMockProvider(def: MockDefinition): IntegrationProvider<MockConfig> {
  const provider: IntegrationProvider<MockConfig> = {
    key: def.key,
    kind: def.kind,
    isMock: true,
    capabilities: def.capabilities,
    requiresCredential: false,
    configSchema: mockConfig,
  };
  const records = def.records;
  if (records) {
    provider.sync = async (ctx) => {
      switch (ctx.config.simulate) {
        case "timeout":
          throw new IntegrationError("timeout", "simulated timeout");
        case "auth":
          throw new IntegrationError("auth", "simulated refusal");
        case "rate_limited":
          throw new IntegrationError("rate_limited", "simulated rate limit");
        case "fault":
          throw new IntegrationError("fault", "simulated fault");
      }
      return { records: records(ctx.today), partial: ctx.config.simulate === "partial" };
    };
  }
  const hook = def.webhook;
  if (hook) {
    provider.handleWebhook = (delivery) => {
      const p = mockWebhookPayload.parse(delivery.payload);
      return [
        {
          externalType: hook.externalType,
          externalId: p.id,
          entityType: hook.entityType,
          data: p.data,
        },
      ];
    };
  }
  return provider;
}

const pullAndHooks: Capabilities = { pull: true, webhooks: true, push: false, fileExport: false };

export const mockPms = createMockProvider({
  key: "mock_pms",
  kind: "pms",
  capabilities: pullAndHooks,
  records: pmsDays,
  webhook: { externalType: "pms_day", entityType: "pms_daily_figure" },
});

export const mockEpos = createMockProvider({
  key: "mock_epos",
  kind: "epos",
  capabilities: pullAndHooks,
  records: eposHours,
  webhook: { externalType: "sale_hour", entityType: "sales_hour" },
});

export const mockReservations = createMockProvider({
  key: "mock_reservations",
  kind: "reservations",
  capabilities: pullAndHooks,
  records: tableReservations,
  webhook: { externalType: "reservation", entityType: "table_reservation" },
});

export const mockSpaBooking = createMockProvider({
  key: "mock_spa_booking",
  kind: "spa_booking",
  capabilities: pullAndHooks,
  records: spaAppointments,
  webhook: { externalType: "spa_booking", entityType: "spa_appointment" },
});

export const mockAccounting = createMockProvider({
  key: "mock_accounting",
  kind: "accounting",
  capabilities: { pull: true, webhooks: false, push: false, fileExport: false },
  records: () => accountingSuppliers(),
});

/** Payroll is a file the business imports (see ../payroll/exporters.ts); nothing to pull. */
export const mockPayroll = createMockProvider({
  key: "mock_payroll",
  kind: "payroll",
  capabilities: { pull: false, webhooks: false, push: false, fileExport: true },
});
