import type { Role } from "../common/auth/auth.types.js";

// Development accounts, created at startup (never in production), one per role plus a second customer.
// Their password is SEED_PASSWORD from .env, so no password and no hash is ever committed.
// The order is retained for deterministic in-memory unit-test fixtures. Persistent PostgreSQL
// ids are generated after the existing Day 78 user rows and must never use these constants.
export const SEED_USERS: ReadonlyArray<{ email: string; roles: Role[]; restaurantId?: number }> = [
  { email: "staff@example.et", roles: ["staff"] },
  { email: "almaz@example.et", roles: ["customer"] },
  { email: "dawit@example.et", roles: ["customer"] },
  { email: "kebede@example.et", roles: ["courier"] },
  { email: "abyssinia@example.et", roles: ["restaurant"], restaurantId: 1 },
];

// Deterministic IDs for orders.seed.ts and other in-memory unit-test fixtures only.
export const SEED_USER_ID = { staff: 1, almaz: 2, dawit: 3, kebede: 4, abyssinia: 5 } as const;
