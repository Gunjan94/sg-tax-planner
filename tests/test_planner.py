from datetime import date
from decimal import Decimal as D

from sgtax import Profile, calculate, plan, to_jsonable

TODAY = date(2026, 12, 17)


def profile(**kw):
    base = dict(ya=2027, age=35, monthly_salary=D(7000), annual_bonus=D(14000))
    base.update(kw)
    return Profile(**base)


def option(result, name):
    return next(o for o in result["options"] if o["action"] == name)


def test_srs_saving_matches_marginal_rate():
    # Chargeable 77,400 sits in the 7% bracket; 15,300 of SRS saves 15,300 x 7% = 1,071.
    r = plan(profile(), today=TODAY)
    assert option(r, "srs")["useful_amount"] == D(15_300)
    assert option(r, "srs")["tax_saved"] == D("1071.00")
    assert option(r, "cpf_self")["tax_saved"] == D("560.00")


def test_combined_plan_follows_preference_order():
    r = plan(profile(), today=TODAY, preference=("cpf_self", "srs"))
    c = r["combined"]
    assert c["amounts"] == {"cpf_self": D(8_000), "srs": D(15_300)}
    # Chargeable 77,400 - 23,300 = 54,100 -> tax 550 + 14,100 x 7% = 1,537
    assert c["net_tax_after"] == D("1537.00")
    assert c["tax_saved"] == D("1631.00")
    assert c["cash_locked_after_tax_saving"] == D("21669.00")


def test_planner_agrees_with_calculator():
    p = profile()
    r = plan(p, today=TODAY)
    from dataclasses import replace

    after = calculate(replace(p, srs_contribution=D(15_300), cpf_cash_topup_self=D(8_000)))
    assert r["combined"]["net_tax_after"] == after.net_tax


def test_no_saving_when_relief_cap_already_reached():
    # CPF 20,400 + EIR 1,000 + spouse (disability) 5,500 + 3 children (disability) 22,500
    # + top-ups 16,000 + SRS 15,300 = 80,700, already above the 80,000 cap.
    p = profile(
        monthly_salary=D(15_000),
        annual_bonus=D(6_000),
        spouse_supported=True,
        spouse_has_disability=True,
        children=3,
        children_with_disability=3,
        cpf_cash_topup_self=D(8_000),
        cpf_cash_topup_family=D(8_000),
        family_topup_eligible=True,
        srs_contribution=D(15_300),
    )
    assert calculate(p).reliefs_claimed == D(80_700)
    r = plan(p, today=TODAY)
    assert r["relief_room_under_cap"] == D(0)
    assert r["combined"]["tax_saved"] == D(0)


def test_headroom_limits_self_topup():
    r = plan(profile(sa_ra_topup_headroom=D(2_000)), today=TODAY)
    assert option(r, "cpf_self")["useful_amount"] == D(2_000)


def test_family_topup_unavailable_without_eligible_recipient():
    r = plan(profile(), today=TODAY)
    assert option(r, "cpf_family")["room"] == D(0)
    r = plan(profile(family_topup_eligible=True), today=TODAY)
    assert option(r, "cpf_family")["room"] == D(8_000)


def test_deadline_and_days_left():
    r = plan(profile(), today=TODAY)
    assert r["deadline"] == "2026-12-31"
    assert r["days_left"] == 14
    assert not r["deadline_passed"]
    late = plan(profile(), today=date(2027, 1, 5))
    assert late["deadline_passed"]


def test_sweet_spot_when_edge_is_within_reach():
    # Chargeable income just above the $80,000 edge: a small contribution drops the marginal rate.
    p = profile(monthly_salary=D(7500), annual_bonus=D(18000))
    result = calculate(p)
    r = plan(p, today=TODAY)
    needed = result.chargeable_income - D(80_000)
    assert needed > 0
    spot = next(s for s in r["bracket_sweet_spots"] if s["chargeable_income_after"] == D(80_000))
    assert spot["extra_relief_needed"] == needed


def test_output_is_json_serialisable():
    import json

    out = to_jsonable(plan(profile(), today=TODAY))
    json.dumps(out)
    assert out["combined"]["tax_saved"] == "1631"
    assert out["deadline"] == "2026-12-31"
