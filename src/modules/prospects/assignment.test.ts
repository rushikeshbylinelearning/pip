import { describe, expect, it, vi, beforeEach } from "vitest";

const prismaMock = {
  prospectAssignment: {
    updateMany: vi.fn(),
    create: vi.fn(),
    count: vi.fn(),
  },
};

vi.mock("@/lib/db", () => ({
  prisma: prismaMock,
}));

describe("recordProspectAssignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("closes open rows and creates one new row", async () => {
    const { recordProspectAssignment } = await import("./assignment-service");
    const tx = prismaMock as never;
    await recordProspectAssignment(tx, {
      prospectId: "p1",
      assignedToId: "u2",
      assignedById: "u1",
      reason: "MANUAL",
    });
    expect(prismaMock.prospectAssignment.updateMany).toHaveBeenCalledWith({
      where: { prospectId: "p1", endedAt: null },
      data: expect.objectContaining({ endedAt: expect.any(Date) }),
    });
    expect(prismaMock.prospectAssignment.create).toHaveBeenCalledTimes(1);
  });
});

describe("countOpenAssignmentsForProspect", () => {
  it("queries open assignment count", async () => {
    prismaMock.prospectAssignment.count.mockResolvedValue(1);
    const { countOpenAssignmentsForProspect } = await import("./assignment-service");
    const n = await countOpenAssignmentsForProspect("p1");
    expect(n).toBe(1);
  });
});