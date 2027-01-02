import { describe, expect, it } from "vitest";
import { wouldRemoveLastActiveAdmin } from "./last-admin";

describe("last active admin", () => {
  it("blocks deactivating the last active admin", () => {
    expect(
      wouldRemoveLastActiveAdmin({
        targetRole: "ADMIN",
        targetActive: true,
        otherActiveAdminCount: 0,
      }),
    ).toBe(true);
  });

  it("allows deactivating an admin when another active admin remains", () => {
    expect(
      wouldRemoveLastActiveAdmin({
        targetRole: "ADMIN",
        targetActive: true,
        otherActiveAdminCount: 1,
      }),
    ).toBe(false);
  });

  it("does not treat sales users as last admin", () => {
    expect(
      wouldRemoveLastActiveAdmin({
        targetRole: "SALES",
        targetActive: true,
        otherActiveAdminCount: 0,
      }),
    ).toBe(false);
  });
});
