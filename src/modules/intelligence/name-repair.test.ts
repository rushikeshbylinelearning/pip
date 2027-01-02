import { describe, expect, it } from "vitest";
import { proposeClearNameRepair } from "./name-repair";

describe("proposeClearNameRepair", () => {
  it("repairs honorific plus full name in last name", () => {
    expect(
      proposeClearNameRepair({
        firstName: "dr.",
        lastName: "addie miller",
        email: "amiller@nbcsd.k12.ms.us",
      }),
    ).toMatchObject({ firstName: "addie", lastName: "miller" });
  });

  it("repairs swapped duplicated first name", () => {
    expect(
      proposeClearNameRepair({
        firstName: "justin franklin",
        lastName: "justin",
        email: "justin.franklin@aurumprep.org",
      }),
    ).toMatchObject({ firstName: "justin", lastName: "franklin" });
  });

  it("strips a middle initial when the email matches the surname", () => {
    expect(
      proposeClearNameRepair({
        firstName: "eric",
        lastName: "c. whipple",
        email: "ewhipple@cooperstowncs.org",
      }),
    ).toMatchObject({ firstName: "eric", lastName: "whipple" });
  });

  it("repairs a clear honorific even when the mailbox uses a longer first name", () => {
    expect(
      proposeClearNameRepair({
        firstName: "dr.",
        lastName: "dan wilson",
        email: "daniel.wilson@wcsdny.org",
      }),
    ).toMatchObject({ firstName: "dan", lastName: "wilson" });
  });

  it("drops a parenthetical nickname instead of keeping it as a surname token", () => {
    expect(
      proposeClearNameRepair({
        firstName: "benjamin",
        lastName: "(ben) barkley",
        email: "bbarkley@srk12.org",
      }),
    ).toMatchObject({ firstName: "benjamin", lastName: "barkley" });
  });

  it("drops a leading initial when the mailbox uses the given name", () => {
    expect(
      proposeClearNameRepair({
        firstName: "m. scott",
        lastName: "boone",
        email: "sboone@johnmarshall.edu",
      }),
    ).toMatchObject({ firstName: "scott", lastName: "boone" });
  });

  it("does not invent a missing surname", () => {
    expect(
      proposeClearNameRepair({
        firstName: "julie",
        lastName: "d",
        email: "jdebolt@auburn.wednet.edu",
      }),
    ).toBeNull();
  });

  it("does not guess a mismatched person", () => {
    expect(
      proposeClearNameRepair({
        firstName: "rebecca",
        lastName: "howland",
        email: "helene.potter@cengage.com",
      }),
    ).toBeNull();
  });
});
