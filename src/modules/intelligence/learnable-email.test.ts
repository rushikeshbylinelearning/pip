import { describe, expect, it } from "vitest";
import { isLearnableEmail, isSubdomainOf } from "./learnable-email";

describe("isLearnableEmail", () => {
  it("learns imported unverified mail", () => {
    expect(
      isLearnableEmail({
        source: "IMPORTED",
        status: "UNVERIFIED",
        provenance: "IMPORTED",
      }),
    ).toBe(true);
  });

  it("does not learn generated guesses", () => {
    expect(
      isLearnableEmail({
        source: "GENERATED",
        status: "UNVERIFIED",
        provenance: "PATTERN_INFERRED",
      }),
    ).toBe(false);
  });

  it("learns generated mail after confirmation", () => {
    expect(
      isLearnableEmail({
        source: "GENERATED",
        status: "CONFIRMED",
        provenance: "PATTERN_INFERRED",
      }),
    ).toBe(true);
  });
});

describe("isSubdomainOf", () => {
  it("treats ag.arizona.edu as a child of arizona.edu", () => {
    expect(isSubdomainOf("ag.arizona.edu", "arizona.edu")).toBe(true);
    expect(isSubdomainOf("arizona.edu", "arizona.edu")).toBe(false);
  });
});
