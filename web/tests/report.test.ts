import { describe, expect, it } from "vitest";
import { calculate, defaultProfile, plan } from "../src/engine";
import { buildReportHtml, parseInputs } from "../src/report";

function file(profile: Record<string, unknown>): string {
  return JSON.stringify({ type: "sg-tax-planner-inputs", version: 1, profile });
}

describe("parseInputs", () => {
  it("round-trips a saved case", () => {
    const saved = { ...defaultProfile(), monthlySalary: 5555.55, residency: "foreigner" };
    expect(parseInputs(file(saved))).toEqual(saved);
  });

  it("fills missing fields from defaults", () => {
    expect(parseInputs(file({ ya: 2026, age: 30, monthlySalary: 4000 })).annualBonus).toBe(0);
  });

  it.each([
    ["an unknown residency", { residency: "<img src=x onerror=alert(1)>" }],
    ["a non-string residency", { residency: 1 }],
    ["a text year", { ya: "2027" }],
    ["a text flag", { spouseSupported: "false" }],
    ["a numeric flag", { hasDisability: 1 }],
    ["a null parent", { parents: [null] }],
    ["a parent with a text flag", { parents: [{ livingWithTaxpayer: "yes", disability: false }] }],
    ["more than two parents", { parents: Array(3).fill({ livingWithTaxpayer: true, disability: false }) }],
    ["a text amount", { monthlySalary: "5000" }],
  ])("rejects %s", (_label, patch) => {
    expect(() => parseInputs(file({ ...defaultProfile(), ...patch }))).toThrow(/saved file|must be/);
  });

  it("ignores unknown keys and does not pollute prototypes", () => {
    const text = '{"type":"sg-tax-planner-inputs","version":1,"profile":{"ya":2027,"age":35,"extra":1,"__proto__":{"polluted":true}}}';
    const parsed = parseInputs(text);
    expect(parsed).not.toHaveProperty("extra");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
  });
});

describe("report", () => {
  it("states the residency limit and the reliefs it does not model", () => {
    const profile = defaultProfile();
    const html = buildReportHtml(profile, calculate(profile), plan(profile, new Date("2026-12-17T00:00:00Z")));
    expect(html).toContain("Non-residents are not supported");
    expect(html).toContain("Working Mother&#39;s Child Relief");
    expect(html).toContain("Parenthood Tax Rebate");
  });

  it("labels the foreigner option as tax resident", () => {
    const profile = { ...defaultProfile(), residency: "foreigner" as const };
    const html = buildReportHtml(profile, calculate(profile), plan(profile, new Date("2026-12-17T00:00:00Z")));
    expect(html).toContain("Foreigner, tax resident (183+ days in Singapore)");
  });
});
