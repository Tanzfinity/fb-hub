// Mock providers: development stand-ins for each kind of integration. They never call
// anything outside Taventra Hub (the transport is ignored) and return the fixtures in
// ../fixtures/mock-data.ts. Settings can make one fail on purpose, to try error handling:
//   { "simulate": "timeout" | "auth" | "rate_limited" | "fault" | "partial" }
// They are not live integrations and must never be described as one.
import { z } from "zod";
import { IntegrationError } from "../errors.ts";
import type { SendBatch, SendResult } from "../hr/send.ts";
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
  /** What a practice company sends back about the made-up people it was sent. */
  comeIn?: (batch: SendBatch, today: string) => Record<string, string>[];
};

/** Fails on purpose when the settings say so. */
function simulate(config: MockConfig): void {
  switch (config.simulate) {
    case "timeout":
      throw new IntegrationError("timeout", "simulated timeout");
    case "auth":
      throw new IntegrationError("auth", "simulated refusal");
    case "rate_limited":
      throw new IntegrationError("rate_limited", "simulated rate limit");
    case "fault":
      throw new IntegrationError("fault", "simulated fault");
  }
}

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
      simulate(ctx.config);
      return { records: records(ctx.today), partial: ctx.config.simulate === "partial" };
    };
  }
  const comeIn = def.comeIn;
  if (comeIn) {
    provider.send = async (ctx, batch): Promise<SendResult> => {
      simulate(ctx.config);
      // "partial": answers the first half only, so that trying again can be seen
      const n = ctx.config.simulate === "partial" ? Math.ceil(batch.lines.length / 2) : undefined;
      return {
        answers: batch.lines.slice(0, n).map((l) => ({ key: l.key, ok: true })),
        comeIn: comeIn(batch, ctx.today),
      };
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

// Companies that HR works with. They get made-up people only (private.hr_partner_practice) and
// answer without calling anybody.
const sends: Capabilities = { pull: false, webhooks: false, push: true, fileExport: true };
const person = (b: SendBatch, i: number) => String(b.lines[i]?.data.person_ref ?? "");
const vacancy = (b: SendBatch) => String(b.lines[0]?.data.vacancy_ref ?? "");
const madeUpApplicant = {
  name: "Dana Practice",
  email: "dana.practice@example.test",
  phone: "01632 960001",
};

export const mockPayroll = createMockProvider({
  key: "mock_payroll",
  kind: "payroll",
  capabilities: sends,
  comeIn: (b, today) =>
    b.lines.slice(0, 2).map((_, i) => ({ person_ref: person(b, i), pay_slip_on: today })),
});

export const mockPension = createMockProvider({
  key: "mock_pension",
  kind: "pension",
  capabilities: sends,
  comeIn: (b, today) =>
    ["joined", "opted_out"]
      .slice(0, b.lines.length)
      .map((state, i) => ({ person_ref: person(b, i), state, state_on: today })),
});

export const mockJobBoard = createMockProvider({
  key: "mock_job_board",
  kind: "job_board",
  capabilities: sends,
  comeIn: (b, today): Record<string, string>[] => [
    { vacancy_ref: vacancy(b), advert_state: "live", advert_on: today },
    { vacancy_ref: vacancy(b), ...madeUpApplicant },
  ],
});

export const mockApplicantSystem = createMockProvider({
  key: "mock_applicant_system",
  kind: "applicant_system",
  capabilities: sends,
  comeIn: (b) => [{ vacancy_ref: vacancy(b), ...madeUpApplicant, stage: "interview" }],
});

export const mockHealthScheme = createMockProvider({
  key: "mock_health_scheme",
  kind: "health_scheme",
  capabilities: sends,
  comeIn: (b, today) => [{ person_ref: person(b, 0), state: "accepted", state_on: today }],
});
