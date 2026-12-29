// The integration framework's provider registry. Every provider here is switched off until
// both the deployment flags (flags.ts) and the database switch (private.integration_providers)
// turn it on. See docs/ACTIVATION.md.
import { createRegistry } from "./registry";
import {
  mockAccounting,
  mockApplicantSystem,
  mockEpos,
  mockHealthScheme,
  mockJobBoard,
  mockPayroll,
  mockPension,
  mockPms,
  mockReservations,
  mockSpaBooking,
} from "./providers/mock";
import { rezlynx } from "./providers/rezlynx";

export const integrationRegistry = createRegistry([
  rezlynx,
  mockPms,
  mockEpos,
  mockReservations,
  mockSpaBooking,
  mockAccounting,
  mockPayroll,
  mockPension,
  mockJobBoard,
  mockApplicantSystem,
  mockHealthScheme,
]);
