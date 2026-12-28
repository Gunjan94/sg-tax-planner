import { useId, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import {
  calculate,
  defaultProfile,
  formatMoney,
  formatRate,
  plan,
  TaxValidationError,
  type ParentInput,
  type ProfileInput,
  type TaxPlan,
  type TaxResult,
} from "./engine";
import {
  downloadInputs,
  downloadReport,
  LIMITATIONS_URL,
  NON_RESIDENT_NOTE,
  NOT_INCLUDED,
  parseInputs,
  RESIDENCY_LABELS,
} from "./report";
import "./styles.css";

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

const ACTION_LABELS: Record<string, string> = {
  cpf_self: "Top up your own CPF",
  srs: "Contribute to SRS",
  cpf_family: "Top up a family member's CPF",
};

function scrollToResults() {
  document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function safeOutcome(profile: ProfileInput): { result: TaxResult | null; taxPlan: TaxPlan | null; error: string } {
  try {
    return { result: calculate(profile), taxPlan: plan(profile), error: "" };
  } catch (error) {
    const message = error instanceof TaxValidationError ? error.message : "Enter valid figures to calculate.";
    return { result: null, taxPlan: null, error: message };
  }
}

function MoneyField({
  label,
  value,
  onChange,
  hint,
  required = false,
  max,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  hint?: string;
  required?: boolean;
  max?: number;
}) {
  const id = useId();
  return (
    <label className="field" htmlFor={id}>
      <span className="field-label">
        {label}
        {required && <span className="required">Required</span>}
      </span>
      <span className="money-input">
        <span aria-hidden="true">$</span>
        <input
          id={id}
          type="number"
          min="0"
          max={max}
          step="any"
          inputMode="decimal"
          value={Number.isFinite(value) ? value : ""}
          onChange={(event) => onChange(event.target.value === "" ? 0 : event.target.valueAsNumber)}
        />
      </span>
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min = 0,
  max,
  hint,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  hint?: string;
}) {
  const id = useId();
  return (
    <label className="field" htmlFor={id}>
      <span className="field-label">{label}</span>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        step="1"
        value={Number.isFinite(value) ? value : ""}
        onChange={(event) => onChange(event.target.value === "" ? 0 : event.target.valueAsNumber)}
      />
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

function CheckField({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="check-field">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        <span className="check-label">{label}</span>
        {hint && <span className="field-hint">{hint}</span>}
      </span>
    </label>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="form-section">
      <div className="section-heading">
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {children}
    </section>
  );
}

function ParentEditor({ parents, onChange }: { parents: ParentInput[]; onChange: (parents: ParentInput[]) => void }) {
  const update = (index: number, patch: Partial<ParentInput>) => {
    onChange(parents.map((parent, i) => (i === index ? { ...parent, ...patch } : parent)));
  };
  return (
    <div className="parent-editor">
      {parents.map((parent, index) => (
        <div className="parent-row" key={index}>
          <span className="parent-title">Dependant {index + 1}</span>
          <CheckField
            label="Lives with me"
            checked={parent.livingWithTaxpayer}
            onChange={(checked) => update(index, { livingWithTaxpayer: checked })}
          />
          <CheckField
            label="Has a disability"
            checked={parent.disability}
            onChange={(checked) => update(index, { disability: checked })}
          />
          <button className="text-button" type="button" onClick={() => onChange(parents.filter((_, i) => i !== index))}>
            Remove
          </button>
        </div>
      ))}
      {parents.length < 2 && (
        <button
          className="secondary-button"
          type="button"
          onClick={() => onChange([...parents, { livingWithTaxpayer: false, disability: false }])}
        >
          Add a parent or grandparent
        </button>
      )}
    </div>
  );
}

function ResultSummary({ result }: { result: TaxResult }) {
  return (
    <div className="tax-hero">
      <div className="tax-hero-top">
        <span>Estimated tax payable</span>
        <span className={`status-pill ${result.rulesStatus === "verified" ? "verified" : "provisional"}`}>
          {result.rulesStatus === "verified" ? "IRAS-verified rules" : "Provisional rules"}
        </span>
      </div>
      <div className="tax-amount">{formatMoney(result.netTax)}</div>
      <div className="tax-hero-meta">
        <span>YA {result.ya}</span>
        <span>{result.effectiveRate}% effective rate</span>
        <span>{formatRate(result.marginalRate)} marginal rate</span>
      </div>
    </div>
  );
}

function ReliefBreakdown({ result }: { result: TaxResult }) {
  return (
    <div className="breakdown">
      <div className="breakdown-row">
        <span>Employment income</span>
        <strong>{formatMoney(result.employmentIncome)}</strong>
      </div>
      <div className="breakdown-row">
        <span>Total income</span>
        <strong>{formatMoney(result.totalIncome)}</strong>
      </div>
      <div className="breakdown-row">
        <span>Reliefs allowed</span>
        <strong>−{formatMoney(result.reliefsAllowed)}</strong>
      </div>
      <div className="breakdown-row total">
        <span>Chargeable income</span>
        <strong>{formatMoney(result.chargeableIncome)}</strong>
      </div>
      <div className="breakdown-row">
        <span>Tax on chargeable income</span>
        <strong>{formatMoney(result.grossTax)}</strong>
      </div>
      {result.rebate > 0 && (
        <div className="breakdown-row">
          <span>Tax rebate</span>
          <strong>−{formatMoney(result.rebate)}</strong>
        </div>
      )}
      <div className="breakdown-row total">
        <span>Net tax payable</span>
        <strong>{formatMoney(result.netTax)}</strong>
      </div>
      <details className="relief-details">
        <summary>Reliefs included</summary>
        <div className="relief-list">
          {Object.entries(result.reliefs).map(([key, value]) => (
            <div className="breakdown-row" key={key}>
              <span>{RELIEF_LABELS[key] ?? key}</span>
              <span>{formatMoney(value)}</span>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

function PlanPanel({ taxPlan }: { taxPlan: TaxPlan }) {
  const { combined } = taxPlan;
  const hasSaving = combined.taxSaved > 0;
  return (
    <section className="result-card plan-card">
      <div className="result-card-heading">
        <div>
          <span className="eyebrow">Before {taxPlan.deadline}</span>
          <h2>Year-end tax plan</h2>
        </div>
        <span className="days-left">
          {taxPlan.deadlinePassed ? "Deadline passed" : `${taxPlan.daysLeft} days left`}
        </span>
      </div>
      {hasSaving ? (
        <>
          <div className="combined-plan">
            <div>
              <span className="muted">Suggested contributions</span>
              <strong>{formatMoney(combined.totalContribution)}</strong>
            </div>
            <div>
              <span className="muted">Estimated tax after</span>
              <strong>{formatMoney(combined.netTaxAfter)}</strong>
            </div>
            <div className="saving">
              <span>You could save</span>
              <strong>{formatMoney(combined.taxSaved)}</strong>
            </div>
          </div>
          <div className="option-list">
            {taxPlan.options
              .filter((option) => option.usefulAmount > 0)
              .map((option) => (
                <article className="plan-option" key={option.action}>
                  <div>
                    <h3>{ACTION_LABELS[option.action] ?? option.action}</h3>
                    <p>{option.note}</p>
                  </div>
                  <div className="option-figures">
                    <strong>{formatMoney(option.usefulAmount)}</strong>
                    <span className="saving">saves {formatMoney(option.taxSaved)}</span>
                  </div>
                </article>
              ))}
          </div>
          <p className="cash-note">
            {formatMoney(combined.cashLockedAfterTaxSaving)} of the contribution remains in CPF or SRS after the tax
            saving. Consider whether locking that cash away suits you.
          </p>
        </>
      ) : (
        <p className="empty-plan">
          No further CPF top-up or SRS contribution reduces your estimated tax under these rules. Your relief room is{" "}
          {formatMoney(taxPlan.reliefRoomUnderCap)}.
        </p>
      )}
    </section>
  );
}

export default function App() {
  const [profile, setProfile] = useState<ProfileInput>(defaultProfile);
  const [importError, setImportError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const outcome = useMemo(() => safeOutcome(profile), [profile]);

  const { result, taxPlan, error } = outcome;
  const update = <K extends keyof ProfileInput>(key: K, value: ProfileInput[K]) => {
    setProfile((current) => ({ ...current, [key]: value }));
  };

  const onImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setProfile(parseInputs(await file.text()));
      setImportError("");
    } catch (importFailure) {
      setImportError(importFailure instanceof Error ? importFailure.message : "Could not read that file.");
    }
    event.target.value = "";
  };

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="#top" aria-label="SG Tax Planner home">
          <span className="brand-mark">SG</span>
          <span>SG Tax Planner</span>
        </a>
        <span className="privacy-badge">
          <span className="privacy-dot" />
          Your figures stay in this browser
        </span>
      </header>

      <main id="top">
        <section className="intro">
          <p className="eyebrow">Singapore personal income tax</p>
          <h1>Know your tax.<br />Plan your next move.</h1>
          <p className="intro-copy">
            See what you owe and how much a CPF top-up or SRS contribution could save before the year-end deadline.
            No sign-up, no uploads, no server-side storage.
          </p>
        </section>

        <div className="workspace">
          <form
            className="input-panel"
            onSubmit={(event) => {
              event.preventDefault();
              scrollToResults();
            }}
          >
            <div className="form-actions-top">
              <button className="text-button" type="button" onClick={() => fileRef.current?.click()}>
                Load saved case
              </button>
              <input
                ref={fileRef}
                className="visually-hidden"
                type="file"
                accept="application/json,.json"
                onChange={onImport}
                aria-label="Load saved case"
              />
              <button className="text-button" type="button" onClick={() => setProfile(defaultProfile())}>
                Reset example
              </button>
            </div>
            {importError && (
              <p className="form-error" role="alert">
                {importError}
              </p>
            )}

            <Section title="Your situation" description="For the calendar year before the Year of Assessment.">
              <div className="field-grid two wide-first">
                <label className="field">
                  <span className="field-label">Year of Assessment</span>
                  <select value={profile.ya} onChange={(event) => update("ya", Number(event.target.value))}>
                    <option value={2027}>YA 2027 (income in 2026)</option>
                    <option value={2026}>YA 2026 (income in 2025)</option>
                  </select>
                </label>
                <NumberField label="Age in income year" value={profile.age} min={16} max={110} onChange={(value) => update("age", value)} />
              </div>
              <div className="field-grid">
                <label className="field">
                  <span className="field-label">Residency and CPF status</span>
                  <select
                    value={profile.residency}
                    onChange={(event) => update("residency", event.target.value as ProfileInput["residency"])}
                  >
                    <option value="citizen_or_spr">{RESIDENCY_LABELS.citizen_or_spr}</option>
                    <option value="foreigner">{RESIDENCY_LABELS.foreigner}</option>
                  </select>
                  <span className="field-hint">{NON_RESIDENT_NOTE}</span>
                </label>
                <div className="check-stack">
                  <CheckField
                    label="I have a disability"
                    checked={profile.hasDisability}
                    onChange={(checked) => update("hasDisability", checked)}
                  />
                </div>
              </div>
            </Section>

            <Section title="Income" description="Use annual amounts in Singapore dollars, before CPF deductions.">
              <div className="field-grid two">
                <MoneyField
                  label="Monthly salary"
                  required
                  value={profile.monthlySalary}
                  onChange={(value) => update("monthlySalary", value)}
                  hint="Average ordinary wage before employee CPF."
                />
                <MoneyField
                  label="Annual bonus"
                  value={profile.annualBonus}
                  onChange={(value) => update("annualBonus", value)}
                  hint="Additional wages, usually the Annual Wage Supplement (13th month) or a variable bonus."
                />
              </div>
              <div className="field-grid two">
                <NumberField
                  label="Months worked"
                  value={profile.monthsEmployed}
                  min={0}
                  max={12}
                  onChange={(value) => update("monthsEmployed", value)}
                />
                <MoneyField
                  label="Other employment income"
                  value={profile.otherEmploymentIncome}
                  onChange={(value) => update("otherEmploymentIncome", value)}
                  hint="Allowances or benefits not subject to CPF."
                />
              </div>
              <details className="more-fields">
                <summary>More income and deductions</summary>
                <div className="field-grid two details-content">
                  <MoneyField
                    label="Employment expenses"
                    value={profile.employmentExpenses}
                    onChange={(value) => update("employmentExpenses", value)}
                    hint="Only expenses allowable by IRAS."
                  />
                  <MoneyField
                    label="Other net income"
                    value={profile.otherIncome}
                    onChange={(value) => update("otherIncome", value)}
                    hint="For example, net rental income."
                  />
                  <MoneyField
                    label="Donations to approved IPCs"
                    value={profile.donationsMade}
                    onChange={(value) => update("donationsMade", value)}
                    hint="Qualifying donations receive a 2.5× deduction."
                  />
                </div>
              </details>
            </Section>

            <Section title="Family reliefs" description="Only claim what you qualify for. Leave this blank if it does not apply.">
              <CheckField
                label="I support my spouse"
                checked={profile.spouseSupported}
                onChange={(checked) => update("spouseSupported", checked)}
                hint="Spouse income must not exceed $8,000, unless your spouse has a disability."
              />
              {profile.spouseSupported && (
                <div className="nested-fields">
                  <CheckField
                    label="My spouse has a disability"
                    checked={profile.spouseHasDisability}
                    onChange={(checked) => update("spouseHasDisability", checked)}
                  />
                  <MoneyField
                    label="Spouse annual income"
                    value={profile.spouseIncome}
                    onChange={(value) => update("spouseIncome", value)}
                  />
                </div>
              )}
              <div className="field-grid two">
                <NumberField
                  label="Children"
                  value={profile.children}
                  max={10}
                  onChange={(value) => update("children", value)}
                />
                <NumberField
                  label="Children with disability"
                  value={profile.childrenWithDisability}
                  max={10}
                  onChange={(value) => update("childrenWithDisability", value)}
                />
              </div>
              <ParentEditor parents={profile.parents} onChange={(parents) => update("parents", parents)} />
            </Section>

            <Section title="CPF, SRS and other reliefs" description="Amounts already paid in the income year.">
              {profile.residency === "foreigner" && (
                <p className="inline-note">
                  Foreigners cannot contribute to their own CPF account. Employee CPF is set to $0. A cash top-up to
                  an eligible family member's CPF account can still qualify for relief.
                </p>
              )}
              <div className="field-grid two">
                {profile.residency !== "foreigner" && (
                  <MoneyField
                    label="Own CPF cash top-up"
                    value={profile.cpfCashTopupSelf}
                    onChange={(value) => update("cpfCashTopupSelf", value)}
                    hint="Up to $8,000 relief, subject to FRS headroom."
                  />
                )}
                <MoneyField
                  label="SRS contribution"
                  value={profile.srsContribution}
                  onChange={(value) => update("srsContribution", value)}
                  hint={profile.residency === "foreigner" ? "Foreigner cap: $35,700 a year." : "Cash contribution made by 31 December."}
                />
                <MoneyField
                  label="Family CPF cash top-up"
                  value={profile.cpfCashTopupFamily}
                  onChange={(value) => update("cpfCashTopupFamily", value)}
                />
                <MoneyField
                  label="Life insurance premiums"
                  value={profile.lifeInsurancePremiums}
                  onChange={(value) => update("lifeInsurancePremiums", value)}
                />
              </div>
              {profile.cpfCashTopupFamily > 0 && (
                <CheckField
                  label="The family recipient qualifies"
                  checked={profile.familyTopupEligible}
                  onChange={(checked) => update("familyTopupEligible", checked)}
                  hint="For a spouse or sibling, annual income must not exceed $8,000."
                />
              )}
              {profile.residency !== "foreigner" && (
              <details className="more-fields">
                <summary>Advanced CPF settings</summary>
                <div className="details-content">
                  <div className="field-grid two">
                    <label className="field">
                      <span className="field-label">Employee CPF</span>
                      <select
                        value={profile.cpfEmployeeOverride === null ? "auto" : "manual"}
                        onChange={(event) => update("cpfEmployeeOverride", event.target.value === "auto" ? null : 0)}
                      >
                        <option value="auto">Calculate for me</option>
                        <option value="manual">Enter annual amount</option>
                      </select>
                    </label>
                    {profile.cpfEmployeeOverride !== null && (
                      <MoneyField
                        label="Employee CPF for the year"
                        value={profile.cpfEmployeeOverride}
                        onChange={(value) => update("cpfEmployeeOverride", value)}
                      />
                    )}
                  </div>
                  <CheckField
                    label="I know my CPF SA/RA top-up headroom"
                    checked={profile.saRaTopupHeadroom !== null}
                    onChange={(checked) => update("saRaTopupHeadroom", checked ? 0 : null)}
                    hint="The planner uses this to avoid recommending a top-up that earns no relief. Leave this off if you do not know."
                  />
                  {profile.saRaTopupHeadroom !== null && (
                    <MoneyField
                      label="CPF SA/RA top-up headroom"
                      value={profile.saRaTopupHeadroom}
                      onChange={(value) => update("saRaTopupHeadroom", value)}
                      hint="The amount you can top up before reaching the Full Retirement Sum."
                    />
                  )}
                </div>
              </details>
              )}
            </Section>

            <div className="calculate-bar">
              <span>Results update as you type</span>
              <button className="primary-button" type="submit">
                See my results
              </button>
            </div>
          </form>

          <div className="results-panel" id="results">
            <div className="results-heading">
              <h2>Your result</h2>
              <div className="download-actions">
                <button className="secondary-button" type="button" onClick={() => downloadInputs(profile)}>
                  Save inputs
                </button>
                <button
                  className="primary-button"
                  type="button"
                  disabled={!result || !taxPlan}
                  onClick={() => result && taxPlan && downloadReport(profile, result, taxPlan)}
                >
                  Download report
                </button>
              </div>
            </div>
            {error && (
              <div className="error-banner" role="alert">
                {error}
              </div>
            )}
            {result && taxPlan ? (
              <>
                <details className="rule-warnings">
                  <summary>{taxPlan.rulesStatus === "provisional" ? "Provisional tax rules" : "Assumptions and checks"}</summary>
                  {taxPlan.warnings.map((warning) => (
                    <p key={warning.code}>{warning.message}</p>
                  ))}
                  <p>
                    <strong>Not included:</strong> {NOT_INCLUDED.join(", ")}. {NON_RESIDENT_NOTE}{" "}
                    <a href={LIMITATIONS_URL} target="_blank" rel="noreferrer">
                      Full list of limitations
                    </a>
                  </p>
                </details>
                <ResultSummary result={result} />
                <section className="result-card">
                  <h2>Tax breakdown</h2>
                  <ReliefBreakdown result={result} />
                </section>
                <PlanPanel taxPlan={taxPlan} />
                <section className="result-card download-card">
                  <h2>Keep this for later</h2>
                  <p>
                    Download a standalone report you can open offline, email or print. Save the inputs file to reopen
                    this case and change your figures later.
                  </p>
                  <div className="download-actions full">
                    <button
                      className="primary-button"
                      type="button"
                      onClick={() => downloadReport(profile, result, taxPlan)}
                    >
                      Download report
                    </button>
                    <button className="secondary-button" type="button" onClick={() => downloadInputs(profile)}>
                      Save inputs
                    </button>
                  </div>
                </section>
              </>
            ) : (
              <section className="result-card error-state">
                <h2>We need a little more information</h2>
                <p>Correct the input above to see your tax estimate and download a report.</p>
              </section>
            )}
            <p className="disclaimer">
              Estimate only, not tax or financial advice. Confirm your figures with IRAS and your CPF or SRS provider.
              Calculations run in your browser. No salary or personal data is sent anywhere.
            </p>
          </div>
        </div>

        <section className="how-it-works">
          <div>
            <p className="eyebrow">Built to be checked</p>
            <h2>Your numbers, not an AI guess.</h2>
            <p>
              The engine follows published IRAS rules and is tested against IRAS bracket tables. Provisional years are
              labelled, and every recommendation comes from recalculating your exact scenario.
            </p>
          </div>
          <div className="steps">
            <div>
              <span>01</span>
              <strong>Enter your details</strong>
              <p>Start with salary and bonus. Add family and relief details only when they apply.</p>
            </div>
            <div>
              <span>02</span>
              <strong>Compare year-end moves</strong>
              <p>See the tax saved and the cash that stays locked in CPF or SRS.</p>
            </div>
            <div>
              <span>03</span>
              <strong>Download and revisit</strong>
              <p>Keep the report or reload the inputs file for a later scenario.</p>
            </div>
          </div>
        </section>
      </main>

      <footer>
        <span>SG Tax Planner · Personal project</span>
        <span>
          Sources: <a href="https://www.iras.gov.sg/taxes/individual-income-tax" target="_blank" rel="noreferrer">IRAS</a>{" "}
          · <a href="https://www.cpf.gov.sg/" target="_blank" rel="noreferrer">CPF Board</a>
        </span>
      </footer>
    </div>
  );
}
