import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "@/lib/permissions";

describe("permission catalog", () => {
  it("includes assignment split and export keys", () => {
    expect(PERMISSIONS.PROSPECTS_ASSIGN_SELF).toBe("prospects.assign_self");
    expect(PERMISSIONS.PROSPECTS_ASSIGN_ANY).toBe("prospects.assign_any");
    expect(PERMISSIONS.PROSPECTS_EXPORT).toBe("prospects.export");
  });
});
