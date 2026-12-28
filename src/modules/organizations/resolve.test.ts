import { describe, expect, it } from "vitest";
import { normalizeOrgName } from "@/lib/normalize";

describe("organization name resolution keys", () => {
  it("matches Gems Winchester import variant to GEMS Winchester School via normalized name", () => {
    const existing = normalizeOrgName("GEMS Winchester School");
    const incoming = normalizeOrgName("Gems Winchester School Dubai");
    expect(existing).toBe("gems winchester");
    expect(incoming.startsWith("gems winchester")).toBe(true);
  });
});