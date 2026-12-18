import { describe, expect, it } from "vitest";
import golden from "./golden.json";
import { calculate, defaultProfile, plan, TaxValidationError, type ProfileInput } from "../src/engine";

function profile(raw: Record<string, unknown>): ProfileInput {
  const p: Record<string, unknown> = { ...defaultProfile() };
  for (const [key, value] of Object.entries(raw)) {
    if (key === "parents") {
      p[key] = value;
    } else if (typeof value === "string" && key !== "residency") {
      p[key] = Number(value);
    } else {
      p[key] = value;
    }
  }
  return p as unknown as ProfileInput;
}

const cases = golden as Array<{
  name: string;
  profile: Record<string, unknown>;
  result: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  plan: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}>;

describe("Python engine parity", () => {
  for (const c of cases) {
    it(`matches ${c.name}`, () => {
      const p = profile(c.profile);
      const result = calculate(p);
      const moneyKeys = [
        "employmentIncome",
        "netEmploymentIncome",
        "totalIncome",
        "donationDeduction",
        "assessableIncome",
        "reliefsClaimed",
        "reliefsAllowed",
        "chargeableIncome",
        "grossTax",
        "rebate",
        "netTax",
        "cpfEmployeeContribution",
      ];
      for (const key of moneyKeys) {
        expect(result[key as keyof typeof result], `${c.name}: ${key}`).toBe(c.result[key]);
      }
      expect(result.marginalRate).toBe(c.result.marginalRate);
      expect(result.effectiveRate).toBe(c.result.effectiveRate);
      expect(result.reliefs).toEqual(c.result.reliefs);
      expect(result.warnings.map((w) => w.code)).toEqual(c.result.warnings.map((w: { code: string }) => w.code));

      const p2 = plan(p, new Date("2026-12-17T00:00:00Z"));
      expect(p2.currentNetTax).toBe(c.plan.currentNetTax);
      expect(p2.deadline).toBe(c.plan.deadline);
      expect(p2.daysLeft).toBe(c.plan.daysLeft);
      expect(p2.reliefRoomUnderCap).toBe(c.plan.reliefRoomUnderCap);
      expect(p2.combined).toEqual(c.plan.combined);
      expect(p2.options).toEqual(c.plan.options);
      expect(p2.bracketSweetSpots).toEqual(c.plan.bracketSweetSpots);
    });
  }
});

describe("validation", () => {
  it("rejects a negative amount", () => {
    expect(() => calculate({ ...defaultProfile(), monthlySalary: -1 })).toThrow(TaxValidationError);
  });

  it("asks for manual CPF when the 2026 age band is not loaded", () => {
    expect(() => calculate({ ...defaultProfile(), ya: 2026, age: 58 })).toThrow(/manually/);
  });

  it("computes the sample tax a user will see first", () => {
    const result = calculate(defaultProfile());
    expect(result.netTax).toBe(316800);
    expect(plan(defaultProfile(), new Date("2026-12-17T00:00:00Z")).combined.taxSaved).toBe(163100);
  });
});
