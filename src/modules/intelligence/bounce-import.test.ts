import { describe, expect, it } from "vitest";
import {
  classifyBounceEvent,
  detectBounceColumns,
  parseBounceCsv,
} from "./bounce-import";

describe("bounce import mapping", () => {
  it("detects columns", () => {
    const cols = detectBounceColumns(["Email Address", "Event", "Date", "Reason"]);
    expect(cols.email).toBe(0);
    expect(cols.event).toBe(1);
    expect(cols.date).toBe(2);
    expect(cols.reason).toBe(3);
  });

  it("maps events", () => {
    expect(classifyBounceEvent("hard bounce")).toBe("hard_bounce");
    expect(classifyBounceEvent("permanent")).toBe("hard_bounce");
    expect(classifyBounceEvent("soft bounce")).toBe("soft_bounce");
    expect(classifyBounceEvent("delivered")).toBe("delivered");
    expect(classifyBounceEvent("opened")).toBe("opened");
    expect(classifyBounceEvent("replied")).toBe("replied");
    expect(classifyBounceEvent("unsubscribe")).toBe("unsubscribe");
    expect(classifyBounceEvent("complaint")).toBe("complaint");
  });

  it("parses a CSV", () => {
    const csv = `email,status,date
ada@school.edu,hard bounce,2026-01-01
bob@school.edu,delivered,2026-01-02
`;
    const parsed = parseBounceCsv(csv);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]?.event).toBe("hard_bounce");
    expect(parsed.rows[1]?.event).toBe("delivered");
  });
});
