/**
 * Browser tax engine.
 *
 * Uses the same versioned rules and the same calculation order as the Python
 * package in src/sgtax. Amounts are integer cents wherever possible; results
 * are tested against the Python engine's golden cases.
 *
 * No network calls, no storage, no LLM. The same input always gives the same
 * output, and the engine can be tested without a browser.
 */

import rules2026 from "../../src/sgtax/data/ya2026.json";
import rules2027 from "../../src/sgtax/data/ya2027.json";

export type Residency = "citizen_or_spr" | "foreigner";

export interface ParentInput {
  livingWithTaxpayer: boolean;
  disability: boolean;
}

export interface ProfileInput {
  ya: number;
  age: number;
  residency: Residency;
  hasDisability: boolean;
  monthlySalary: number;
  monthsEmployed: number;
  annualBonus: number;
  otherEmploymentIncome: number;
  employmentExpenses: number;
  otherIncome: number;
  donationsMade: number;
  cpfEmployeeOverride: number | null;
  spouseSupported: boolean;
  spouseHasDisability: boolean;
  spouseIncome: number;
  children: number;
  childrenWithDisability: number;
  parents: ParentInput[];
  lifeInsurancePremiums: number;
  cpfCashTopupSelf: number;
  cpfCashTopupFamily: number;
  srsContribution: number;
  saRaTopupHeadroom: number | null;
  familyTopupEligible: boolean;
}

export interface Warning {
  code: string;
  message: string;
}

export interface TaxResult {
  ya: number;
  rulesStatus: string;
  employmentIncome: number;
  netEmploymentIncome: number;
  totalIncome: number;
  donationDeduction: number;
  assessableIncome: number;
  reliefs: Record<string, number>;
  reliefsClaimed: number;
  reliefsAllowed: number;
  reliefCapApplied: boolean;
  chargeableIncome: number;
  grossTax: number;
  rebate: number;
  netTax: number;
  marginalRate: number;
  effectiveRate: number;
  cpfEmployeeContribution: number;
  warnings: Warning[];
}

export interface PlanOption {
  action: string;
  room: number;
  usefulAmount: number;
  taxSaved: number;
  taxSavedPer1000: number;
  note: string;
}

export interface TaxPlan {
  ya: number;
  rulesStatus: string;
  deadline: string;
  daysLeft: number;
  deadlinePassed: boolean;
  currentNetTax: number;
  marginalRate: number;
  reliefRoomUnderCap: number;
  usefulExtraRelief: number;
  options: PlanOption[];
  combined: {
    preferenceOrder: string[];
    amounts: Record<string, number>;
    totalContribution: number;
    netTaxAfter: number;
    taxSaved: number;
    cashLockedAfterTaxSaving: number;
  };
  bracketSweetSpots: Array<{
    extraReliefNeeded: number;
    chargeableIncomeAfter: number;
    taxSaved: number;
  }>;
  warnings: Warning[];
  disclaimer: string;
}

interface Rules {
  ya: number;
  income_year: number;
  status: string;
  provisional_reason?: string;
  verified_on: string;
  sources: string[];
  brackets: Array<{ width: number | null; rate: string }>;
  rebate: { rate: string; cap: string };
  relief_cap: number;
  earned_income_relief: Record<"standard" | "disability", Record<string, number>>;
  spouse_relief: { amount: number; disability_amount: number; spouse_income_limit: number };
  qualifying_child_relief: { amount: number; disability_amount: number };
  parent_relief: {
    max_dependants: number;
    living_with: number;
    not_living_with: number;
    disability_living_with: number;
    disability_not_living_with: number;
  };
  life_insurance_relief_cap: number;
  cpf_cash_top_up: { self_cap: number; family_cap: number; family_member_income_limit: number };
  srs: { cap_citizen_or_spr: number; cap_foreigner: number };
  donation_deduction_multiplier: string;
  cpf: {
    income_year: number;
    ow_ceiling_monthly: number;
    annual_wage_ceiling: number;
    bands: Array<{ max_age: number | null; employee_rate: string; total_rate: string }>;
    note: string;
  };
}

const RULES: Record<number, Rules> = { 2026: rules2026 as Rules, 2027: rules2027 as Rules };

export const ACTION_NOTES: Record<string, string> = {
  cpf_self:
    "Cash top-up to your own CPF Special or Retirement Account. Relief is capped at $8,000 and by the room left under the Full Retirement Sum. CPF must receive it by 31 December.",
  srs:
    "Supplementary Retirement Scheme contribution, in cash, by 31 December or your SRS operator's cut-off. The money is locked until retirement; only 50% of withdrawals are taxable then. No refund once contributed.",
  cpf_family:
    "Cash top-up to a spouse, parent, grandparent or sibling's CPF account. The recipient's annual income must not exceed $8,000 (spouse and siblings). Capped at $8,000.",
};

const ACTION_FIELDS = {
  cpf_self: "cpfCashTopupSelf",
  srs: "srsContribution",
  cpf_family: "cpfCashTopupFamily",
} as const;

const money = (value: number) => Math.round(value * 100);
const fromCents = (value: number) => value / 100;
const roundCents = (value: number) => Math.round(value);
// Python's Decimal.quantize uses ROUND_HALF_EVEN by default.
const roundHalfEven = (value: number) => {
  const floor = Math.floor(value);
  const fraction = value - floor;
  if (fraction > 0.5) return floor + 1;
  if (fraction < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
};

export class TaxValidationError extends Error {}

export function defaultProfile(): ProfileInput {
  return {
    ya: 2027,
    age: 35,
    residency: "citizen_or_spr",
    hasDisability: false,
    monthlySalary: 7000,
    monthsEmployed: 12,
    annualBonus: 14000,
    otherEmploymentIncome: 0,
    employmentExpenses: 0,
    otherIncome: 0,
    donationsMade: 0,
    cpfEmployeeOverride: null,
    spouseSupported: false,
    spouseHasDisability: false,
    spouseIncome: 0,
    children: 0,
    childrenWithDisability: 0,
    parents: [],
    lifeInsurancePremiums: 0,
    cpfCashTopupSelf: 0,
    cpfCashTopupFamily: 0,
    srsContribution: 0,
    saRaTopupHeadroom: null,
    familyTopupEligible: false,
  };
}

function rulesFor(ya: number): Rules {
  const rules = RULES[ya];
  if (!rules) throw new TaxValidationError(`No rules for YA ${ya}. Supported: 2026, 2027.`);
  return rules;
}

function validate(profile: ProfileInput): void {
  if (!Number.isInteger(profile.age) || profile.age < 16 || profile.age > 110) {
    throw new TaxValidationError("Age must be between 16 and 110.");
  }
  if (!Number.isInteger(profile.monthsEmployed) || profile.monthsEmployed < 0 || profile.monthsEmployed > 12) {
    throw new TaxValidationError("Months employed must be between 0 and 12.");
  }
  if (!Number.isInteger(profile.children) || profile.children < 0 || profile.children > 10) {
    throw new TaxValidationError("Number of children must be between 0 and 10.");
  }
  if (
    !Number.isInteger(profile.childrenWithDisability) ||
    profile.childrenWithDisability < 0 ||
    profile.childrenWithDisability > profile.children
  ) {
    throw new TaxValidationError("Children with disability cannot exceed the number of children.");
  }
  if (profile.parents.length > 2) {
    throw new TaxValidationError("The engine supports up to two parent dependants.");
  }
  const moneyFields: Array<[keyof ProfileInput, string]> = [
    ["monthlySalary", "Monthly salary"],
    ["annualBonus", "Annual bonus"],
    ["otherEmploymentIncome", "Other employment income"],
    ["employmentExpenses", "Employment expenses"],
    ["otherIncome", "Other income"],
    ["donationsMade", "Donations"],
    ["spouseIncome", "Spouse income"],
    ["lifeInsurancePremiums", "Life insurance premiums"],
    ["cpfCashTopupSelf", "Own CPF top-up"],
    ["cpfCashTopupFamily", "Family CPF top-up"],
    ["srsContribution", "SRS contribution"],
  ];
  for (const [key, label] of moneyFields) {
    const value = profile[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new TaxValidationError(`${label} must be zero or a positive number.`);
    }
    if (value > 10_000_000) {
      throw new TaxValidationError(`${label} is above the $10,000,000 limit for this calculator.`);
    }
  }
  if (
    profile.cpfEmployeeOverride !== null &&
    (!Number.isFinite(profile.cpfEmployeeOverride) || profile.cpfEmployeeOverride < 0)
  ) {
    throw new TaxValidationError("Employee CPF must be zero or a positive number.");
  }
  if (
    profile.saRaTopupHeadroom !== null &&
    (!Number.isFinite(profile.saRaTopupHeadroom) || profile.saRaTopupHeadroom < 0)
  ) {
    throw new TaxValidationError("CPF top-up headroom must be zero or a positive number.");
  }
}

function employeeCpf(profile: ProfileInput, rules: Rules): number {
  if (profile.residency === "foreigner") return 0;
  if (profile.cpfEmployeeOverride !== null) return money(profile.cpfEmployeeOverride);

  const { cpf } = rules;
  if (profile.monthlySalary > 0 && profile.monthlySalary <= 750) {
    throw new TaxValidationError(
      "Monthly wages of $750 or less use phased-in CPF rates. Enter the employee CPF contribution manually.",
    );
  }
  const band = cpf.bands.find((b) => b.max_age === null || profile.age <= b.max_age);
  if (!band) {
    throw new TaxValidationError(
      `No verified CPF rate for age ${profile.age} in income year ${cpf.income_year}. Enter the employee CPF contribution manually.`,
    );
  }
  // Employee share is floored to the whole dollar, as the CPF Board requires. Work in
  // integer cents and basis points so the floor is exact.
  const rateBp = Math.round(Number(band.employee_rate) * 10_000);
  const floorToDollar = (cents: number) => Math.floor((cents * rateBp) / 1_000_000) * 100;
  const monthlySubject = Math.min(money(profile.monthlySalary), money(cpf.ow_ceiling_monthly));
  const monthlyShare = floorToDollar(monthlySubject);
  const awRoom = Math.max(0, money(cpf.annual_wage_ceiling) - monthlySubject * profile.monthsEmployed);
  const awShare = floorToDollar(Math.min(money(profile.annualBonus), awRoom));
  return monthlyShare * profile.monthsEmployed + awShare;
}

function grossTax(chargeableIncome: number, rules: Rules): number {
  let remaining = Math.max(0, chargeableIncome);
  let tax = 0;
  for (const bracket of rules.brackets) {
    if (remaining <= 0) break;
    const width = bracket.width === null ? null : money(bracket.width);
    const taxed = width === null ? remaining : Math.min(remaining, width);
    tax += taxed * Number(bracket.rate);
    remaining -= taxed;
  }
  return roundCents(tax);
}

function marginalRate(chargeableIncome: number, rules: Rules): number {
  let lower = 0;
  for (const bracket of rules.brackets) {
    const width = bracket.width === null ? null : money(bracket.width);
    if (width === null || chargeableIncome < lower + width) return Number(bracket.rate);
    lower += width;
  }
  return Number(rules.brackets[rules.brackets.length - 1].rate);
}

function bracketEdges(rules: Rules): number[] {
  const edges: number[] = [];
  let lower = 0;
  for (const bracket of rules.brackets) {
    if (bracket.width === null) break;
    lower += money(bracket.width);
    edges.push(lower);
  }
  return edges;
}

export function calculate(profile: ProfileInput): TaxResult {
  validate(profile);
  const rules = rulesFor(profile.ya);
  const warnings: Warning[] = [];
  if (rules.status !== "verified") {
    warnings.push({ code: "PROVISIONAL_RULES", message: rules.provisional_reason ?? "Rules are provisional." });
  }

  const employmentIncome = money(
    profile.monthlySalary * profile.monthsEmployed + profile.annualBonus + profile.otherEmploymentIncome,
  );
  const expenses = Math.min(money(profile.employmentExpenses), employmentIncome);
  const netEmployment = employmentIncome - expenses;
  const totalIncome = netEmployment + money(profile.otherIncome);
  const donationDeduction = roundCents(money(profile.donationsMade) * Number(rules.donation_deduction_multiplier));
  const assessable = Math.max(0, totalIncome - donationDeduction);

  const cpfContribution = employeeCpf(profile, rules);
  if (profile.cpfEmployeeOverride !== null) {
    if (profile.residency === "foreigner") {
      warnings.push({
        code: "CPF_NOT_APPLICABLE",
        message: "Foreigners cannot contribute to CPF, so the employee CPF amount is ignored.",
      });
    } else {
      warnings.push({ code: "CPF_OVERRIDE", message: "Employee CPF was supplied by the caller, not computed." });
    }
  }

  const reliefs: Record<string, number> = {};
  const eir = rules.earned_income_relief[profile.hasDisability ? "disability" : "standard"];
  const tier = profile.age < 55 ? "below_55" : profile.age < 60 ? "age_55_59" : "age_60_plus";
  reliefs.earnedIncomeRelief = Math.min(Math.max(0, netEmployment), money(eir[tier]));
  reliefs.cpfRelief = cpfContribution;

  if (profile.spouseSupported) {
    const spouse = rules.spouse_relief;
    // The income limit does not apply when claiming Spouse Relief (Disability).
    if (profile.spouseHasDisability || money(profile.spouseIncome) <= money(spouse.spouse_income_limit)) {
      reliefs.spouseRelief = money(profile.spouseHasDisability ? spouse.disability_amount : spouse.amount);
    } else {
      warnings.push({
        code: "SPOUSE_INCOME_TOO_HIGH",
        message: "Spouse income is above the Spouse Relief limit.",
      });
    }
  }

  const normalChildren = profile.children - profile.childrenWithDisability;
  const qcr =
    normalChildren * money(rules.qualifying_child_relief.amount) +
    profile.childrenWithDisability * money(rules.qualifying_child_relief.disability_amount);
  if (qcr) reliefs.qualifyingChildRelief = qcr;

  let parentTotal = 0;
  for (const parent of profile.parents.slice(0, rules.parent_relief.max_dependants)) {
    const key = `${parent.disability ? "disability_" : ""}${parent.livingWithTaxpayer ? "living_with" : "not_living_with"}`;
    parentTotal += money(rules.parent_relief[key as keyof typeof rules.parent_relief] as number);
  }
  if (parentTotal) reliefs.parentRelief = parentTotal;

  const lifeRoom = Math.max(0, money(rules.life_insurance_relief_cap) - cpfContribution);
  const life = Math.min(money(profile.lifeInsurancePremiums), lifeRoom);
  if (life) reliefs.lifeInsuranceRelief = life;

  const topupRules = rules.cpf_cash_top_up;
  const selfTopup =
    profile.residency === "foreigner"
      ? 0
      : Math.min(money(profile.cpfCashTopupSelf), money(topupRules.self_cap));
  let familyTopup = 0;
  if (profile.cpfCashTopupFamily) {
    if (profile.familyTopupEligible) {
      familyTopup = Math.min(money(profile.cpfCashTopupFamily), money(topupRules.family_cap));
    } else {
      warnings.push({
        code: "FAMILY_TOPUP_NOT_ELIGIBLE",
        message: "Family top-up is ignored because the recipient is not marked eligible.",
      });
    }
  }
  if (selfTopup + familyTopup) reliefs.cpfCashTopUpRelief = selfTopup + familyTopup;
  if (profile.cpfCashTopupSelf > fromCents(selfTopup)) {
    if (profile.residency === "foreigner") {
      warnings.push({
        code: "OWN_CPF_TOPUP_NOT_ALLOWED",
        message:
          "Foreigners cannot contribute to their own CPF account, so this top-up is ignored. A top-up to an eligible family member's CPF account can still qualify.",
      });
    } else {
      warnings.push({
        code: "SELF_TOPUP_CAPPED",
        message: `Self top-up relief is capped at $${topupRules.self_cap.toLocaleString("en-SG")}.`,
      });
    }
  }

  const srsCap = money(
    profile.residency === "foreigner" ? rules.srs.cap_foreigner : rules.srs.cap_citizen_or_spr,
  );
  const srs = Math.min(money(profile.srsContribution), srsCap);
  if (srs) reliefs.srsRelief = srs;
  if (profile.srsContribution > fromCents(srsCap)) {
    warnings.push({
      code: "SRS_CAPPED",
      message: `SRS contributions above $${fromCents(srsCap).toLocaleString("en-SG")} a year are not allowed.`,
    });
  }

  const reliefsClaimed = Object.values(reliefs).reduce((sum, value) => sum + value, 0);
  const reliefCap = money(rules.relief_cap);
  const reliefsAllowed = Math.min(reliefsClaimed, reliefCap);
  const reliefCapApplied = reliefsClaimed > reliefCap;
  if (reliefCapApplied) {
    warnings.push({
      code: "RELIEF_CAP_APPLIED",
      message: `Reliefs of ${formatMoney(reliefsClaimed)} exceed the ${formatMoney(reliefCap)} cap; the excess is lost.`,
    });
  }

  const chargeable = Math.max(0, assessable - reliefsAllowed);
  const gross = grossTax(chargeable, rules);
  const rebateRate = Number(rules.rebate.rate);
  const rebate = rebateRate
    ? Math.min(roundCents(gross * rebateRate), money(Number(rules.rebate.cap)))
    : 0;
  const net = Math.max(0, gross - rebate);

  return {
    ya: profile.ya,
    rulesStatus: rules.status,
    employmentIncome,
    netEmploymentIncome: netEmployment,
    totalIncome,
    donationDeduction,
    assessableIncome: assessable,
    reliefs,
    reliefsClaimed,
    reliefsAllowed,
    reliefCapApplied,
    chargeableIncome: chargeable,
    grossTax: gross,
    rebate,
    netTax: net,
    marginalRate: marginalRate(chargeable, rules),
    effectiveRate: totalIncome > 0 ? roundCents((net / totalIncome) * 10000) / 100 : 0,
    cpfEmployeeContribution: cpfContribution,
    warnings,
  };
}

function withExtra(profile: ProfileInput, extra: Record<string, number>): ProfileInput {
  const changes: Partial<ProfileInput> = {};
  for (const [action, amount] of Object.entries(extra)) {
    if (!amount) continue;
    const field = ACTION_FIELDS[action as keyof typeof ACTION_FIELDS];
    (changes as Record<string, number>)[field] = profile[field] + fromCents(amount);
  }
  return { ...profile, ...changes };
}

function room(profile: ProfileInput, action: string): number {
  const rules = rulesFor(profile.ya);
  const topup = rules.cpf_cash_top_up;
  if (action === "srs") {
    const cap = profile.residency === "foreigner" ? rules.srs.cap_foreigner : rules.srs.cap_citizen_or_spr;
    return Math.max(0, money(cap) - money(profile.srsContribution));
  }
  if (action === "cpf_self") {
    if (profile.residency === "foreigner") return 0;
    let roomLeft = Math.max(0, money(topup.self_cap) - money(profile.cpfCashTopupSelf));
    if (profile.saRaTopupHeadroom !== null) {
      roomLeft = Math.min(roomLeft, money(profile.saRaTopupHeadroom));
    }
    return roomLeft;
  }
  if (!profile.familyTopupEligible) return 0;
  return Math.max(0, money(topup.family_cap) - money(profile.cpfCashTopupFamily));
}

export function plan(
  profile: ProfileInput,
  today = new Date(),
  preference: string[] = ["cpf_self", "srs", "cpf_family"],
): TaxPlan {
  const rules = rulesFor(profile.ya);
  const base = calculate(profile);
  const deadline = new Date(Date.UTC(rules.income_year, 11, 31));
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const daysLeft = Math.round((deadline.getTime() - todayUtc) / 86_400_000);

  const reliefRoom = Math.max(0, money(rules.relief_cap) - base.reliefsClaimed);
  const usefulLimit = Math.min(reliefRoom, base.chargeableIncome);

  const options: PlanOption[] = Object.keys(ACTION_FIELDS).map((action) => {
    const actionRoom = room(profile, action);
    const amount = Math.min(actionRoom, usefulLimit);
    const saved = amount > 0 ? base.netTax - calculate(withExtra(profile, { [action]: amount })).netTax : 0;
    return {
      action,
      room: actionRoom,
      usefulAmount: amount,
      taxSaved: saved,
      taxSavedPer1000: amount ? roundHalfEven((saved / amount) * 100_000) / 100 : 0,
      note: ACTION_NOTES[action],
    };
  });

  let remaining = usefulLimit;
  const combinedAmounts: Record<string, number> = {};
  for (const action of preference) {
    const take = Math.min(room(profile, action), remaining);
    if (take > 0) {
      combinedAmounts[action] = take;
      remaining -= take;
    }
  }
  const combinedTotal = Object.values(combinedAmounts).reduce((sum, value) => sum + value, 0);
  const after = Object.keys(combinedAmounts).length ? calculate(withExtra(profile, combinedAmounts)) : base;

  const reachable = Math.min(
    usefulLimit,
    Object.keys(ACTION_FIELDS).reduce((sum, action) => sum + room(profile, action), 0),
  );
  const sweetSpots: TaxPlan["bracketSweetSpots"] = [];
  for (const edge of bracketEdges(rules).reverse()) {
    if (edge >= base.chargeableIncome) continue;
    const needed = base.chargeableIncome - edge;
    if (needed > reachable) break;
    sweetSpots.push({
      extraReliefNeeded: needed,
      chargeableIncomeAfter: edge,
      taxSaved: grossTax(base.chargeableIncome, rules) - grossTax(edge, rules),
    });
  }

  return {
    ya: profile.ya,
    rulesStatus: rules.status,
    deadline: deadline.toISOString().slice(0, 10),
    daysLeft,
    deadlinePassed: daysLeft < 0,
    currentNetTax: base.netTax,
    marginalRate: base.marginalRate,
    reliefRoomUnderCap: reliefRoom,
    usefulExtraRelief: usefulLimit,
    options,
    combined: {
      preferenceOrder: preference,
      amounts: combinedAmounts,
      totalContribution: combinedTotal,
      netTaxAfter: after.netTax,
      taxSaved: base.netTax - after.netTax,
      cashLockedAfterTaxSaving: combinedTotal - (base.netTax - after.netTax),
    },
    bracketSweetSpots: sweetSpots,
    warnings: base.warnings,
    disclaimer:
      "Estimate for planning. Not tax or financial advice. Confirm with IRAS and your SRS or CPF provider.",
  };
}

export function formatMoney(cents: number): string {
  return new Intl.NumberFormat("en-SG", {
    style: "currency",
    currency: "SGD",
    minimumFractionDigits: Number.isInteger(cents / 100) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatRate(rate: number): string {
  return `${(rate * 100).toFixed(1).replace(".0", "")}%`;
}
