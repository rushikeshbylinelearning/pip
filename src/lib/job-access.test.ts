import { describe, expect, it } from "vitest";
import {
  canViewJob,
  jobOwnerUserId,
  sanitizeJobResult,
  serializeJobForClient,
} from "./job-access";
import type { BackgroundJob } from "@prisma/client";

describe("job access", () => {
  it("reads owner id from payload", () => {
    expect(jobOwnerUserId({ userId: "u1", prospectIds: ["p1"] })).toBe("u1");
    expect(jobOwnerUserId({ format: "CSV" })).toBeNull();
    expect(jobOwnerUserId(null)).toBeNull();
  });

  it("strips raw payload fields from client results", () => {
    expect(
      sanitizeJobResult({
        userId: "u1",
        role: "SALES",
        prospectIds: ["p1"],
        filter: { q: "secret" },
        foundFree: 2,
        notFound: 1,
        stoppedReason: "BUDGET_EXCEEDED",
      }),
    ).toEqual({
      foundFree: 2,
      notFound: 1,
      stoppedReason: "BUDGET_EXCEEDED",
    });
  });

  it("never serializes the raw payload", () => {
    const job = {
      id: "j1",
      type: "enrich-prospects",
      status: "COMPLETED",
      total: 3,
      processed: 3,
      errors: 0,
      payload: { userId: "u1", prospectIds: ["hidden"], foundFree: 1 },
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    } as unknown as BackgroundJob;
    const serialized = serializeJobForClient(job);
    expect(serialized).not.toHaveProperty("payload");
    expect(serialized.result).toEqual({ foundFree: 1 });
  });

  it("lets admins see any job and others only their own", () => {
    const sales = { id: "s1", email: "s@x", name: "S", role: "SALES" as const };
    const admin = {
      id: "a1",
      email: "a@x",
      name: "A",
      role: "ADMIN" as const,
      access: { isAdmin: true } as never,
    };
    expect(canViewJob(sales, "s1")).toBe(true);
    expect(canViewJob(sales, "other")).toBe(false);
    expect(canViewJob(sales, null)).toBe(false);
    expect(canViewJob(admin, "other")).toBe(true);
    expect(canViewJob(admin, null)).toBe(true);
  });
});
