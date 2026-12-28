import { describe, expect, it } from "vitest";
import { orgPairKey } from "@/modules/intelligence/domains";

describe("orgPairKey", () => {
  it("orders ids so smaller is A", () => {
    const [a, b] = orgPairKey("b-uuid", "a-uuid");
    expect(a).toBe("a-uuid");
    expect(b).toBe("b-uuid");
  });
});