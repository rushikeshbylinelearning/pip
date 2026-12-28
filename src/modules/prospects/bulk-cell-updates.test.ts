import { describe, expect, it } from "vitest";
import { ProspectStatus } from "@prisma/client";

const STATUSES = new Set<string>(Object.values(ProspectStatus));

describe("paste validation", () => {
  it("accepts valid status values", () => {
    expect(STATUSES.has("NEW")).toBe(true);
    expect(STATUSES.has("NOT_A_STATUS")).toBe(false);
  });
});