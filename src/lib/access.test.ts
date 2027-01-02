import { describe, expect, it } from "vitest";
import { evaluatePermission, type AccessContext } from "./access";
import { PERMISSIONS } from "./permissions";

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
      mode: "ALL",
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

describe("evaluatePermission", () => {
  it("denies inactive users before any other rule", () => {
    expect(
      evaluatePermission(
        ctx({ isAdmin: true, status: "DEACTIVATED", active: false }),
        PERMISSIONS.PROSPECTS_EXPORT,
      ),
    ).toBe(false);
  });

  it("allows admin everything", () => {
    expect(
      evaluatePermission(ctx({ isAdmin: true, permissions: [] }), PERMISSIONS.USERS_MANAGE),
    ).toBe(true);
  });

  it("lets DENY beat ALLOW and role grants", () => {
    expect(
      evaluatePermission(
        ctx({
          permissions: [PERMISSIONS.PROSPECTS_EXPORT],
          overrides: [
            {
              key: PERMISSIONS.PROSPECTS_EXPORT,
              effect: "DENY",
              reason: "test",
              expiresAt: null,
            },
          ],
        }),
        PERMISSIONS.PROSPECTS_EXPORT,
      ),
    ).toBe(false);
  });

  it("lets ALLOW grant a permission the role lacks", () => {
    expect(
      evaluatePermission(
        ctx({
          overrides: [
            {
              key: PERMISSIONS.PROSPECTS_EXPORT,
              effect: "ALLOW",
              reason: "Migrated",
              expiresAt: null,
            },
          ],
        }),
        PERMISSIONS.PROSPECTS_EXPORT,
      ),
    ).toBe(true);
  });

  it("uses the role permission when no override exists", () => {
    expect(evaluatePermission(ctx(), PERMISSIONS.PROSPECTS_VIEW)).toBe(true);
    expect(evaluatePermission(ctx(), PERMISSIONS.PROSPECTS_EXPORT)).toBe(false);
  });
});
