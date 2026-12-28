import { describe, expect, it } from "vitest";
import { budgetExhausted, type BudgetSnapshot } from "./verification-budget";

describe("budget stop", () => {
  const base: BudgetSnapshot = {
    monthlyUsed: 0,
    monthlyBudget: 10,
    monthlyRemaining: 10,
    dailyUsed: 0,
    dailyCap: 10,
    dailyRemaining: 10,
    userDailyUsed: 0,
    perUserDailyCap: 10,
    userDailyRemaining: 10,
    remaining: 10,
  };

  it("stops when remaining is 0", () => {
    expect(budgetExhausted({ ...base, remaining: 0 })).toBe(true);
    expect(budgetExhausted(base)).toBe(false);
  });
});
