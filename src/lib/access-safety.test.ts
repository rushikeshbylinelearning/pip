import { describe, expect, it } from "vitest";
import { evaluatePermission, type AccessContext } from "./access";
import { PERMISSIONS } from "./permissions";
import { wouldRemoveLastActiveAdmin } from "@/modules/users/last-admin";

function ctx(overrides: Partial<AccessContext> = {}): AccessContext {
  return {
    userId: "u1",
    status: "ACTIVE",
    active: true,
    roleId: "r1",
    roleKey: "sales",
    roleName: "Sales",
    isAdmin: false,
    permissions: [PERMISSIONS.PROSPECTS_VIEW],
    overrides: [],
    visibility: {
      mode: "ASSIGNED_ONLY",
      showUnassigned: false,
      organizationIds: [],
      campaignIds: [],
      countries: [],
    },
    teamId: null,
    teamMemberIds: [],
    ...overrides,
  };
}

describe("access safety and overrides", () => {
  it("ignores expired ALLOW overrides", () => {
    expect(
      evaluatePermission(
        ctx({
          overrides: [
            {
              key: PERMISSIONS.PROSPECTS_EXPORT,
              effect: "ALLOW",
              reason: "temp",
              expiresAt: new Date(Date.now() - 1000),
            },
          ],
        }),
        PERMISSIONS.PROSPECTS_EXPORT,
      ),
    ).toBe(false);
  });

  it("blocks removing the last active admin", () => {
    expect(
      wouldRemoveLastActiveAdmin({
        targetRole: "ADMIN",
        targetActive: true,
        otherActiveAdminCount: 0,
      }),
    ).toBe(true);
  });
});
