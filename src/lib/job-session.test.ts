import { describe, expect, it } from "vitest";
import { ACCESS_REMOVED_MESSAGE } from "./job-session";

describe("job access removal", () => {
  it("uses a clear stop message", () => {
    expect(ACCESS_REMOVED_MESSAGE).toMatch(/access was removed/i);
  });
});
