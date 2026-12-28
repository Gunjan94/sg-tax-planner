"""Engine tests.

Golden values come from IRAS: the YA 2026 rate table, the worked relief-cap
example on the IRAS tax reliefs page, and the cell notes of the YA 2026 IRAS
calculator. Expected numbers in the profile tests were worked out by hand and
are written out in the comments so a reviewer can follow them.
"""

from decimal import Decimal as D

import pytest

from sgtax import Parent, Profile, UnsupportedYearError, ValidationError, calculate, load_rules, plan
from sgtax.tax import apply_relief_cap, gross_tax, marginal_rate

# Cumulative "Gross Tax Payable" column of the IRAS resident rate table (YA 2024 onwards).
IRAS_CUMULATIVE = {
    20_000: 0,
    30_000: 200,
    40_000: 550,
    80_000: 3_350,
    120_000: 7_950,
    160_000: 13_950,
    200_000: 21_150,
    240_000: 28_750,
    280_000: 36_550,
    320_000: 44_550,
    500_000: 84_150,
    1_000_000: 199_150,
}


@pytest.mark.parametrize("ya", [2026, 2027])
@pytest.mark.parametrize(("income", "expected"), IRAS_CUMULATIVE.items())
def test_gross_tax_matches_iras_table_at_every_bracket_edge(ya, income, expected):
    assert gross_tax(D(income), load_rules(ya)) == D(expected)


def test_iras_worked_example_chargeable_70000_is_2650():
    # IRAS tax reliefs page: chargeable income $70,000 -> $550 + $30,000 x 7% = $2,650.
    assert gross_tax(D(70_000), load_rules(2026)) == D("2650.00")


def test_iras_worked_example_relief_cap():
    # Total reliefs of $86,650 are capped at $80,000.
    assert apply_relief_cap(D(86_650), load_rules(2026)) == D(80_000)


def test_marginal_rate_steps_up_at_each_edge():
    rules = load_rules(2026)
    assert marginal_rate(D(19_999), rules) == D(0)
    assert marginal_rate(D(20_000), rules) == D("0.02")
    assert marginal_rate(D(40_000), rules) == D("0.07")
    assert marginal_rate(D(2_000_000), rules) == D("0.24")


def test_typical_employee_ya2027():
    # 35 years old, $7,000 a month for 12 months, $14,000 bonus.
    # Employment income = 84,000 + 14,000 = 98,000
    # CPF: 20% x 7,000 x 12 = 16,800; bonus room = 102,000 - 84,000 = 18,000 so 20% x 14,000 = 2,800 -> 19,600
    # Earned Income Relief 1,000. Reliefs 20,600. Chargeable 77,400.
    # Tax: 550 + 37,400 x 7% = 3,168.00
    r = calculate(Profile(ya=2027, age=35, monthly_salary=D(7000), annual_bonus=D(14000)))
    assert r.employment_income == D(98_000)
    assert r.cpf_employee_contribution == D(19_600)
    assert r.reliefs["earned_income_relief"] == D(1_000)
    assert r.reliefs_allowed == D(20_600)
    assert r.chargeable_income == D(77_400)
    assert r.net_tax == D("3168.00")
    assert r.marginal_rate == D("0.07")
    assert any(w.code == "PROVISIONAL_RULES" for w in r.warnings)


def test_cpf_reaches_statutory_maximum_of_20400():
    r = calculate(Profile(ya=2027, age=30, monthly_salary=D(12_000), annual_bonus=D(30_000)))
    assert r.cpf_employee_contribution == D(20_400)  # 1,600 x 12 + 20% x 6,000


def test_relief_cap_is_applied_and_reported():
    r = calculate(
        Profile(
            ya=2027,
            age=40,
            monthly_salary=D(15_000),
            srs_contribution=D(15_300),
            cpf_cash_topup_self=D(8_000),
            cpf_cash_topup_family=D(8_000),
            family_topup_eligible=True,
            spouse_supported=True,
            children=3,
            parents=(Parent(living_with_taxpayer=True), Parent(living_with_taxpayer=True)),
        )
    )
    # CPF 19,200 (no bonus: 1,600 x 12) + EIR 1,000 + spouse 2,000 + 3 children 12,000
    # + parents 18,000 + CPF top-ups 16,000 + SRS 15,300 = 83,500
    assert r.reliefs_claimed == D(83_500)
    assert r.reliefs_allowed == D(80_000)
    assert r.relief_cap_applied
    assert any(w.code == "RELIEF_CAP_APPLIED" for w in r.warnings)


def test_srs_is_capped_by_residency():
    citizen = calculate(Profile(ya=2027, age=30, monthly_salary=D(9000), srs_contribution=D(40_000)))
    foreigner = calculate(
        Profile(ya=2027, age=30, residency="foreigner", monthly_salary=D(9000), srs_contribution=D(40_000))
    )
    assert citizen.reliefs["srs_relief"] == D(15_300)
    assert foreigner.reliefs["srs_relief"] == D(35_700)
    assert foreigner.cpf_employee_contribution == D(0)


def test_foreigner_cannot_use_own_cpf_topup_but_can_use_family_topup():
    profile = Profile(
        ya=2027,
        age=35,
        residency="foreigner",
        monthly_salary=D(9000),
        cpf_cash_topup_self=D(8_000),
        cpf_cash_topup_family=D(8_000),
        family_topup_eligible=True,
    )
    result = calculate(profile)
    assert result.cpf_employee_contribution == D(0)
    assert result.reliefs["cpf_cash_top_up_relief"] == D(8_000)
    assert any(w.code == "OWN_CPF_TOPUP_NOT_ALLOWED" for w in result.warnings)
    assert plan(profile)["options"][0]["room"] == D(0)
    assert not any(o["action"] == "cpf_self" and o["useful_amount"] for o in plan(profile)["options"])


def test_foreigner_cpf_override_is_ignored():
    result = calculate(
        Profile(ya=2027, age=35, residency="foreigner", monthly_salary=D(9000), cpf_employee_override=D(5000))
    )
    assert result.cpf_employee_contribution == D(0)
    assert any(w.code == "CPF_NOT_APPLICABLE" for w in result.warnings)


def test_life_insurance_relief_is_gap_between_cap_and_cpf():
    # Zero CPF (foreigner): full 5,000 available.
    r = calculate(
        Profile(ya=2027, age=30, residency="foreigner", monthly_salary=D(9000), life_insurance_premiums=D(8000))
    )
    assert r.reliefs["life_insurance_relief"] == D(5_000)
    # With CPF of 19,200 there is no gap left.
    r = calculate(Profile(ya=2027, age=30, monthly_salary=D(8000), life_insurance_premiums=D(8000)))
    assert "life_insurance_relief" not in r.reliefs


def test_family_topup_ignored_unless_recipient_eligible():
    r = calculate(Profile(ya=2027, age=30, monthly_salary=D(9000), cpf_cash_topup_family=D(5000)))
    assert "cpf_cash_top_up_relief" not in r.reliefs
    assert any(w.code == "FAMILY_TOPUP_NOT_ELIGIBLE" for w in r.warnings)


def test_donations_get_two_and_a_half_times_deduction():
    r = calculate(Profile(ya=2027, age=30, monthly_salary=D(9000), donations_made=D(1000)))
    assert r.donation_deduction == D("2500.00")
    assert r.assessable_income == r.total_income - D("2500.00")


def test_earned_income_relief_by_age_and_disability():
    base = dict(ya=2027, monthly_salary=D(9000))
    assert calculate(Profile(age=40, **base)).reliefs["earned_income_relief"] == D(1_000)
    assert calculate(Profile(age=57, cpf_employee_override=D(0), **base)).reliefs["earned_income_relief"] == D(6_000)
    assert calculate(Profile(age=62, cpf_employee_override=D(0), **base)).reliefs["earned_income_relief"] == D(8_000)
    assert calculate(Profile(age=40, has_disability=True, **base)).reliefs["earned_income_relief"] == D(4_000)


def test_ya2026_is_verified_and_has_no_provisional_warning():
    r = calculate(Profile(ya=2026, age=30, monthly_salary=D(6000)))
    assert r.rules_status == "verified"
    assert not any(w.code == "PROVISIONAL_RULES" for w in r.warnings)


def test_zero_income_gives_zero_tax():
    r = calculate(Profile(ya=2027, age=30))
    assert r.net_tax == D(0)
    assert r.effective_rate == D(0)


def test_cpf_age_band_not_loaded_requires_override():
    with pytest.raises(ValidationError, match="cpf_employee_override"):
        calculate(Profile(ya=2026, age=58, monthly_salary=D(6000)))
    r = calculate(Profile(ya=2026, age=58, monthly_salary=D(6000), cpf_employee_override=D(12_000)))
    assert r.cpf_employee_contribution == D(12_000)
    assert any(w.code == "CPF_OVERRIDE" for w in r.warnings)


def test_low_wage_requires_override():
    with pytest.raises(ValidationError, match="phased-in"):
        calculate(Profile(ya=2027, age=30, monthly_salary=D(600)))


def test_unsupported_year():
    with pytest.raises(UnsupportedYearError):
        calculate(Profile(ya=2019, age=30))


def test_from_dict_rejects_unknown_and_negative_fields():
    with pytest.raises(ValidationError, match="Unknown fields"):
        Profile.from_dict({"ya": 2027, "age": 30, "salary": 1})
    with pytest.raises(ValidationError, match="negative"):
        Profile.from_dict({"ya": 2027, "age": 30, "monthly_salary": -5})
    with pytest.raises(ValidationError, match="number"):
        Profile.from_dict({"ya": 2027, "age": 30, "monthly_salary": "abc"})


def test_from_dict_parses_parents_and_decimals():
    p = Profile.from_dict(
        {"ya": 2027, "age": 30, "monthly_salary": "5000.50", "parents": [{"living_with_taxpayer": True}]}
    )
    assert p.monthly_salary == D("5000.50")
    assert p.parents[0].living_with_taxpayer


def test_employee_cpf_is_floored_to_the_whole_dollar_each_month():
    # 20% x 7,999 = 1,599.80, floored to 1,599 a month; x 12 = 19,188 (not 19,197.60).
    r = calculate(Profile(ya=2027, age=35, monthly_salary=D(7999)))
    assert r.cpf_employee_contribution == D(19_188)
    # Bonus is floored once: 20% x 1,111.11 = 222.222 -> 222.
    r = calculate(Profile(ya=2027, age=28, monthly_salary=D("3333.33"), annual_bonus=D("1111.11")))
    assert r.cpf_employee_contribution == D(666) * 12 + D(222)
