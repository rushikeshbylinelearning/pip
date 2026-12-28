import { describe, expect, it } from "vitest";
import {
  emptyBucket,
  hitRate,
  rankOfEmail,
  recordHit,
} from "./evaluate-engine";

describe("evaluation hit-rate math", () => {
  it("ranks true email", () => {
    expect(
      rankOfEmail(
        [{ email: "a@x.com" }, { email: "b@x.com" }, { email: "c@x.com" }],
        "B@x.com",
      ),
    ).toBe(2);
    expect(rankOfEmail([{ email: "a@x.com" }], "z@x.com")).toBeNull();
  });

  it("computes top-1 and top-3 rates", () => {
    let b = emptyBucket();
    b = recordHit(b, 1);
    b = recordHit(b, 3);
    b = recordHit(b, null);
    expect(b.n).toBe(3);
    expect(hitRate(b, "top1")).toBeCloseTo(1 / 3);
    expect(hitRate(b, "top3")).toBeCloseTo(2 / 3);
  });

  it("AI extra-hit math", () => {
    const offTop1 = 10;
    const onTop1 = 12;
    const extra = onTop1 - offTop1;
    const cost = 0.4;
    expect(extra).toBe(2);
    expect(cost / extra).toBeCloseTo(0.2);
    expect(onTop1 > offTop1).toBe(true);
  });
});
