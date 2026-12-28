import type { ProfileInput, TaxPlan, TaxResult } from "./engine";
import { calculate, formatMoney, formatRate } from "./engine";

const RELIEF_LABELS: Record<string, string> = {
  earnedIncomeRelief: "Earned Income Relief",
  cpfRelief: "CPF Relief",
  spouseRelief: "Spouse Relief",
  qualifyingChildRelief: "Qualifying / Handicapped Child Relief",
  parentRelief: "Parent Relief",
  lifeInsuranceRelief: "Life Insurance Relief",
  cpfCashTopUpRelief: "CPF Cash Top-up Relief",
  srsRelief: "SRS Relief",
};

export const RESIDENCY_LABELS: Record<ProfileInput["residency"], string> = {
  citizen_or_spr: "Singapore Citizen or PR",
  foreigner: "Foreigner, tax resident (183+ days in Singapore)",
};

export const NON_RESIDENT_NOTE = "Non-residents are not supported.";

export const NOT_INCLUDED = [
  "Working Mother's Child Relief (WMCR)",
  "NSman reliefs",
  "Grandparent Caregiver Relief",
  "Foreign Domestic Worker Levy (FDWL) Relief",
  "Parenthood Tax Rebate",
];

export const LIMITATIONS_URL = "https://github.com/Gunjan94/sg-tax-planner/blob/main/docs/LIMITATIONS.md";

const ACTION_LABELS: Record<string, string> = {
  cpf_self: "Top up your own CPF",
  srs: "Contribute to SRS",
  cpf_family: "Top up a family member's CPF",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function row(label: string, value: string): string {
  return `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`;
}

function inputRows(profile: ProfileInput): string {
  const items: Array<[string, string]> = [
    ["Year of Assessment", String(profile.ya)],
    ["Age in income year", String(profile.age)],
    ["Residency", RESIDENCY_LABELS[profile.residency]],
    ["Monthly salary before CPF", formatMoney(Math.round(profile.monthlySalary * 100))],
    ["Months worked", String(profile.monthsEmployed)],
    ["Annual bonus / additional wages", formatMoney(Math.round(profile.annualBonus * 100))],
    ["Other employment income", formatMoney(Math.round(profile.otherEmploymentIncome * 100))],
    ["Allowable employment expenses", formatMoney(Math.round(profile.employmentExpenses * 100))],
    ["Other net income", formatMoney(Math.round(profile.otherIncome * 100))],
    ["Approved donations", formatMoney(Math.round(profile.donationsMade * 100))],
    [
      "Employee CPF",
      profile.cpfEmployeeOverride === null
        ? "Calculated from salary and age"
        : formatMoney(Math.round(profile.cpfEmployeeOverride * 100)),
    ],
    ["Spouse supported", profile.spouseSupported ? "Yes" : "No"],
    ["Children", String(profile.children)],
    ["Children with disability", String(profile.childrenWithDisability)],
    ["Parent dependants", String(profile.parents.length)],
    ["Life insurance premiums", formatMoney(Math.round(profile.lifeInsurancePremiums * 100))],
    ["Own CPF cash top-up", formatMoney(Math.round(profile.cpfCashTopupSelf * 100))],
    ["Family CPF cash top-up", formatMoney(Math.round(profile.cpfCashTopupFamily * 100))],
    ["SRS contribution", formatMoney(Math.round(profile.srsContribution * 100))],
  ];
  return items.map(([label, value]) => row(label, value)).join("");
}

export function buildReportHtml(
  profile: ProfileInput,
  result: TaxResult,
  taxPlan: TaxPlan,
  generatedAt = new Date(),
): string {
  const reliefRows = Object.entries(result.reliefs)
    .map(([key, value]) => row(RELIEF_LABELS[key] ?? key, formatMoney(value)))
    .join("");
  const warnings = result.warnings
    .map((warning) => `<li>${escapeHtml(warning.message)}</li>`)
    .join("");
  const optionRows = taxPlan.options
    .map(
      (option) =>
        `<tr><td>${escapeHtml(ACTION_LABELS[option.action] ?? option.action)}</td><td>${formatMoney(
          option.usefulAmount,
        )}</td><td><strong>${formatMoney(option.taxSaved)}</strong></td></tr>`,
    )
    .join("");
  const combined = taxPlan.combined;
  const generated = generatedAt.toLocaleString("en-SG", { dateStyle: "long", timeStyle: "short" });
  const title = `Singapore tax plan YA ${profile.ya}`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light; --ink:#16241d; --muted:#5f6f65; --green:#146c4b; --line:#d9e3dc; --paper:#f5f7f5; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
  main { max-width:820px; margin:32px auto; padding:0 20px 48px; }
  section { background:#fff; border:1px solid var(--line); border-radius:16px; padding:24px; margin:16px 0; }
  h1 { font-size:28px; line-height:1.2; margin:0 0 8px; letter-spacing:-.03em; }
  h2 { font-size:17px; margin:0 0 16px; }
  .muted { color:var(--muted); }
  .hero { background:#103f2f; color:#fff; }
  .hero .amount { font-size:48px; font-weight:750; letter-spacing:-.04em; margin:8px 0; }
  .hero .muted { color:#c7ded3; }
  table { width:100%; border-collapse:collapse; }
  th, td { text-align:left; padding:9px 6px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { color:var(--muted); font-weight:500; }
  td { text-align:right; font-variant-numeric:tabular-nums; }
  .grid { display:grid; grid-template-columns:repeat(3,1fr); gap:12px; }
  .stat { padding:14px; background:var(--paper); border-radius:10px; }
  .stat b { display:block; font-size:20px; }
  .warning { background:#fff8e6; border-color:#eed9a5; }
  .note { font-size:13px; color:var(--muted); }
  .saving { color:var(--green); }
  @media (max-width:600px) { .grid { grid-template-columns:1fr; } .hero .amount { font-size:40px; } }
  @media print { body { background:#fff; } main { margin:0 auto; } section { break-inside:avoid; box-shadow:none; } }
</style>
</head>
<body><main>
<header>
  <p class="muted">SG Tax Planner · Generated ${escapeHtml(generated)}</p>
  <h1>${escapeHtml(title)}</h1>
  <p class="muted">Income year ${profile.ya - 1} · Estimate for planning, not tax advice.</p>
</header>
<section class="hero">
  <div>Estimated tax payable</div>
  <div class="amount">${formatMoney(result.netTax)}</div>
  <div class="muted">Effective rate ${result.effectiveRate}% of total income · Marginal rate ${formatRate(
    result.marginalRate,
  )}</div>
</section>
<section>
  <h2>Summary</h2>
  <div class="grid">
    <div class="stat"><span class="muted">Total income</span><b>${formatMoney(result.totalIncome)}</b></div>
    <div class="stat"><span class="muted">Reliefs allowed</span><b>${formatMoney(result.reliefsAllowed)}</b></div>
    <div class="stat"><span class="muted">Chargeable income</span><b>${formatMoney(result.chargeableIncome)}</b></div>
  </div>
</section>
<section>
  <h2>Relief breakdown</h2>
  <table>${reliefRows}${row("Total reliefs allowed", formatMoney(result.reliefsAllowed))}</table>
</section>
<section>
  <h2>Year-end plan</h2>
  <p>The contribution deadline is <strong>${escapeHtml(taxPlan.deadline)}</strong>. Useful additional relief is ${formatMoney(
    taxPlan.usefulExtraRelief,
  )}.</p>
  <table><thead><tr><th>Action</th><th>Contribution</th><th>Tax saved</th></tr></thead><tbody>${optionRows}</tbody></table>
  <p>Combined plan: contribute <strong>${formatMoney(combined.totalContribution)}</strong> and pay an estimated <strong>${formatMoney(
    combined.netTaxAfter,
  )}</strong> in tax, saving <strong class="saving">${formatMoney(combined.taxSaved)}</strong>.</p>
  <p class="note">After the tax saving, ${formatMoney(
    combined.cashLockedAfterTaxSaving,
  )} of your contribution remains in CPF or SRS. This plan uses the order CPF, then SRS, then family CPF.</p>
</section>
${warnings ? `<section class="warning"><h2>Assumptions and checks</h2><ul>${warnings}</ul></section>` : ""}
<section>
  <h2>Inputs used</h2>
  <table>${inputRows(profile)}</table>
</section>
<section>
  <h2>Not included</h2>
  <p class="note">${escapeHtml(NON_RESIDENT_NOTE)} Reliefs not modelled: ${escapeHtml(NOT_INCLUDED.join(", "))}. See the project's docs/LIMITATIONS.md for the full list.</p>
</section>
<section>
  <h2>Keep this report</h2>
  <p class="note">This is a standalone file with no external dependencies. It can be reopened offline and printed with your browser. Use the separate Save inputs button in SG Tax Planner to keep an editable copy of your figures.</p>
  <p class="note">${escapeHtml(taxPlan.disclaimer)}</p>
</section>
</main></body></html>`;
}

export function downloadText(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadReport(profile: ProfileInput, result: TaxResult, taxPlan: TaxPlan): void {
  const report = buildReportHtml(profile, result, taxPlan);
  downloadText(`sg-tax-plan-ya${profile.ya}.html`, report, "text/html;charset=utf-8");
}

export function downloadInputs(profile: ProfileInput): void {
  const content = JSON.stringify({ type: "sg-tax-planner-inputs", version: 1, profile }, null, 2);
  downloadText(`sg-tax-inputs-ya${profile.ya}.json`, content, "application/json");
}

const FLAG_FIELDS = ["hasDisability", "spouseSupported", "spouseHasDisability", "familyTopupEligible"] as const;

export function parseInputs(text: string): ProfileInput {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  const root = data as { type?: string; profile?: Record<string, unknown> };
  if (root?.type !== "sg-tax-planner-inputs" || !root.profile || typeof root.profile !== "object") {
    throw new Error("Choose an inputs file downloaded from SG Tax Planner.");
  }
  // Copy only known fields, so unexpected keys in the file are ignored.
  const defaults = defaultProfileForImport();
  const merged: Record<string, unknown> = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (root.profile[key] !== undefined) merged[key] = root.profile[key];
  }
  const profile = merged as unknown as ProfileInput;
  if (typeof profile.ya !== "number") throw new Error("The saved file has an invalid Year of Assessment.");
  if (profile.residency !== "citizen_or_spr" && profile.residency !== "foreigner") {
    throw new Error("The saved file has an invalid residency.");
  }
  for (const key of FLAG_FIELDS) {
    if (typeof profile[key] !== "boolean") throw new Error("The saved file has an invalid yes/no field.");
  }
  const parentsOk =
    Array.isArray(profile.parents) &&
    profile.parents.length <= 2 &&
    profile.parents.every(
      (p) => p !== null && typeof p === "object" && typeof p.livingWithTaxpayer === "boolean" && typeof p.disability === "boolean",
    );
  if (!parentsOk) throw new Error("The saved file has invalid dependant details.");
  calculate(profile);
  return profile;
}

function defaultProfileForImport(): ProfileInput {
  // Imported files are complete, but defaults make older files forward-compatible.
  return {
    ya: 2027,
    age: 35,
    residency: "citizen_or_spr",
    hasDisability: false,
    monthlySalary: 0,
    monthsEmployed: 12,
    annualBonus: 0,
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
