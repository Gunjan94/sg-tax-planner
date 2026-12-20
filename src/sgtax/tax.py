"""Deterministic tax computation for a Singapore tax resident individual.

No network calls, no randomness, no LLM. The same input always gives the same
output, so it can be tested against IRAS worked examples and used as the source
of truth that any AI explanation must quote.
"""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

from .cpf import employee_cpf
from .models import Profile, Result, Warning_
from .rules import Rules, load_rules

ZERO = Decimal(0)


def _cents(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def gross_tax(chargeable_income: Decimal, rules: Rules) -> Decimal:
    """Progressive tax on chargeable income using the YA's bracket table."""
    remaining = max(ZERO, chargeable_income)
    tax = ZERO
    for bracket in rules.brackets:
        if remaining <= 0:
            break
        taxed = remaining if bracket.width is None else min(remaining, bracket.width)
        tax += taxed * bracket.rate
        remaining -= taxed
    return _cents(tax)


def marginal_rate(chargeable_income: Decimal, rules: Rules) -> Decimal:
    """Rate that applies to the next dollar of chargeable income."""
    lower = ZERO
    for bracket in rules.brackets:
        if bracket.width is None or chargeable_income < lower + bracket.width:
            return bracket.rate
        lower += bracket.width
    return rules.brackets[-1].rate  # pragma: no cover


def bracket_edges(rules: Rules) -> list[Decimal]:
    """Upper edge of every bounded bracket, ascending."""
    edges, lower = [], ZERO
    for bracket in rules.brackets:
        if bracket.width is None:
            break
        lower += bracket.width
        edges.append(lower)
    return edges


def apply_relief_cap(claimed: Decimal, rules: Rules) -> Decimal:
    return min(claimed, rules.relief_cap)


def calculate(profile: Profile) -> Result:
    rules = load_rules(profile.ya)
    warnings: list[Warning_] = []

    if rules.status != "verified":
        warnings.append(Warning_("PROVISIONAL_RULES", rules.provisional_reason or "Rules are provisional."))

    # ---- Income -----------------------------------------------------------
    employment_income = (
        profile.monthly_salary * profile.months_employed + profile.annual_bonus + profile.other_employment_income
    )
    expenses = min(profile.employment_expenses, employment_income)
    net_employment = employment_income - expenses
    total_income = net_employment + profile.other_income

    donation_deduction = _cents(profile.donations_made * Decimal(rules.section("donation_deduction_multiplier")))
    assessable = max(ZERO, total_income - donation_deduction)

    # ---- Reliefs ----------------------------------------------------------
    cpf_contribution = employee_cpf(profile, rules)
    if profile.cpf_employee_override is not None:
        if profile.residency == "foreigner":
            warnings.append(
                Warning_(
                    "CPF_NOT_APPLICABLE",
                    "Foreigners cannot contribute to CPF, so the employee CPF amount is ignored.",
                )
            )
        else:
            warnings.append(Warning_("CPF_OVERRIDE", "Employee CPF was supplied by the caller, not computed."))

    reliefs: dict[str, Decimal] = {}

    eir_tiers = rules.section("earned_income_relief")["disability" if profile.has_disability else "standard"]
    tier_key = "below_55" if profile.age < 55 else "age_55_59" if profile.age < 60 else "age_60_plus"
    earned_income = max(ZERO, net_employment)
    reliefs["earned_income_relief"] = min(earned_income, Decimal(eir_tiers[tier_key]))

    reliefs["cpf_relief"] = cpf_contribution

    spouse = rules.section("spouse_relief")
    if profile.spouse_supported:
        if profile.spouse_income <= Decimal(spouse["spouse_income_limit"]):
            amount = spouse["disability_amount"] if profile.spouse_has_disability else spouse["amount"]
            reliefs["spouse_relief"] = Decimal(amount)
        else:
            warnings.append(Warning_("SPOUSE_INCOME_TOO_HIGH", "Spouse income is above the Spouse Relief limit."))

    qcr = rules.section("qualifying_child_relief")
    normal_children = profile.children - profile.children_with_disability
    qcr_total = normal_children * Decimal(qcr["amount"]) + profile.children_with_disability * Decimal(
        qcr["disability_amount"]
    )
    if qcr_total:
        reliefs["qualifying_child_relief"] = qcr_total

    parent_rules = rules.section("parent_relief")
    claimed_parents = profile.parents[: parent_rules["max_dependants"]]
    if len(profile.parents) > parent_rules["max_dependants"]:
        warnings.append(
            Warning_("PARENT_RELIEF_LIMIT", f"Parent Relief is limited to {parent_rules['max_dependants']} dependants.")
        )
    parent_total = ZERO
    for p in claimed_parents:
        key = ("disability_" if p.disability else "") + ("living_with" if p.living_with_taxpayer else "not_living_with")
        parent_total += Decimal(parent_rules[key])
    if parent_total:
        reliefs["parent_relief"] = parent_total

    # Life insurance relief is the gap between the cap and CPF relief.
    life_room = max(ZERO, Decimal(rules.section("life_insurance_relief_cap")) - cpf_contribution)
    life = min(profile.life_insurance_premiums, life_room)
    if life:
        reliefs["life_insurance_relief"] = life

    topup = rules.section("cpf_cash_top_up")
    self_topup = (
        Decimal(0) if profile.residency == "foreigner" else min(profile.cpf_cash_topup_self, Decimal(topup["self_cap"]))
    )
    family_topup = ZERO
    if profile.cpf_cash_topup_family:
        if profile.family_topup_eligible:
            family_topup = min(profile.cpf_cash_topup_family, Decimal(topup["family_cap"]))
        else:
            warnings.append(
                Warning_(
                    "FAMILY_TOPUP_NOT_ELIGIBLE",
                    "Family top-up is ignored because the recipient is not marked eligible.",
                )
            )
    if self_topup + family_topup:
        reliefs["cpf_cash_top_up_relief"] = self_topup + family_topup
    if profile.cpf_cash_topup_self > self_topup:
        if profile.residency == "foreigner":
            warnings.append(
                Warning_(
                    "OWN_CPF_TOPUP_NOT_ALLOWED",
                    "Foreigners cannot contribute to their own CPF account, so this top-up is ignored. "
                    "A top-up to an eligible family member's CPF account can still qualify.",
                )
            )
        else:
            warnings.append(Warning_("SELF_TOPUP_CAPPED", f"Self top-up relief is capped at ${topup['self_cap']:,}."))

    srs_cap = Decimal(
        rules.section("srs")["cap_foreigner" if profile.residency == "foreigner" else "cap_citizen_or_spr"]
    )
    srs = min(profile.srs_contribution, srs_cap)
    if srs:
        reliefs["srs_relief"] = srs
    if profile.srs_contribution > srs_cap:
        warnings.append(Warning_("SRS_CAPPED", f"SRS contributions above ${srs_cap:,} a year are not allowed."))

    claimed = sum(reliefs.values(), ZERO)
    allowed = apply_relief_cap(claimed, rules)
    cap_applied = claimed > rules.relief_cap
    if cap_applied:
        warnings.append(
            Warning_(
                "RELIEF_CAP_APPLIED",
                f"Reliefs of ${claimed:,} exceed the ${rules.relief_cap:,} cap; the excess is lost.",
            )
        )

    # ---- Tax --------------------------------------------------------------
    chargeable = max(ZERO, assessable - allowed)
    gross = gross_tax(chargeable, rules)
    rebate = min(_cents(gross * rules.rebate_rate), rules.rebate_cap) if rules.rebate_rate else ZERO
    net = max(ZERO, gross - rebate)

    return Result(
        ya=profile.ya,
        rules_status=rules.status,
        employment_income=employment_income,
        net_employment_income=net_employment,
        total_income=total_income,
        donation_deduction=donation_deduction,
        assessable_income=assessable,
        reliefs=reliefs,
        reliefs_claimed=claimed,
        reliefs_allowed=allowed,
        relief_cap_applied=cap_applied,
        chargeable_income=chargeable,
        gross_tax=gross,
        rebate=rebate,
        net_tax=net,
        marginal_rate=marginal_rate(chargeable, rules),
        effective_rate=_cents(net / total_income * 100) if total_income > 0 else ZERO,
        cpf_employee_contribution=cpf_contribution,
        warnings=warnings,
    )
