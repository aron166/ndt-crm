import "@testing-library/jest-dom";
import { vi } from "vitest";

// The signed-in person's business comes from their session (lib/access/current.ts), which a unit test does not have:
// every test works in business 1. The tests of the choice itself use vi.unmock.
vi.mock("@/lib/access/current", () => ({ currentTenantId: async () => 1, NO_TENANT: 0 }));
