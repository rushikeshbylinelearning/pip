import { describe, expect, it, vi, beforeEach } from "vitest";

const prismaMock = {
  prospectExport: { findMany: vi.fn(), update: vi.fn() },
  user: { findUnique: vi.fn() },
};

const enqueue = vi.fn();

vi.mock("@/lib/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/queue", () => ({
  enqueue,
  JOB_PROSPECT_EXPORT: "prospect-export",
}));

describe("resumeStalledProspectExports", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("re-enqueues pending exports after worker restart", async () => {
    prismaMock.prospectExport.findMany.mockResolvedValue([
      {
        id: "exp1",
        status: "RUNNING",
        userId: "u1",
        format: "XLSX",
        filterSummary: {},
        options: { columnIds: ["firstName"], scope: "filter" },
        backgroundJobId: "job1",
      },
    ]);
    prismaMock.prospectExport.update.mockResolvedValue({});
    prismaMock.user.findUnique.mockResolvedValue({
      id: "u1",
      email: "a@b.c",
      name: "Admin",
      role: "ADMIN",
    });

    const { resumeStalledProspectExports } = await import("./prospect-export-job");
    await resumeStalledProspectExports();

    expect(prismaMock.prospectExport.update).toHaveBeenCalled();
    expect(enqueue).toHaveBeenCalledWith(
      "prospect-export",
      expect.objectContaining({ exportId: "exp1" }),
      expect.any(Object),
    );
  });
});