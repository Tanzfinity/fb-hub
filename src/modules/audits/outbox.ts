/**
 * Device outbox for audit answers recorded without a connection.
 * See src/lib/outbox.ts for how entries are kept and replayed.
 */
import { createOutbox } from "@/lib/outbox";
import type { AnswerResult } from "./constants";

export type AuditOutboxEntry = {
  orgSlug: string;
  runId: string;
  questionId: string;
  result: AnswerResult;
  note: string | null;
  photoPath: string | null;
  actionOwner: string | null;
  actionDueOn: string | null;
  clientId: string;
  answeredAt: string;
  /** What was asked, to say which answer was not saved. Not sent on. */
  label?: string;
};

export const auditOutbox = createOutbox<AuditOutboxEntry>("fbhub.audit-outbox.v1.");
