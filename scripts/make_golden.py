"""Regenerate web/tests/golden.json from the Python reference engine.

    uv run python scripts/make_golden.py

The browser engine is tested against this file (web/tests/engine.test.ts) and
tests/test_validation.py checks that the committed file matches this script.
To add a case, add an entry to CASES and run the script.
"""

from __future__ import annotations

import json
import re
from dataclasses import asdict
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any

from sgtax import Profile, calculate, plan

OUT = Path(__file__).resolve().parent.parent / "web" / "tests" / "golden.json"
TODAY = date(2026, 12, 17)

BASE: dict[str, Any] = {
    "ya": 2027,
    "age": 35,
    "residency": "citizen_or_spr",
    "has_disability": False,
    "monthly_salary": 7000,
    "months_employed": 12,
    "annual_bonus": 14000,
    "other_employment_income": 0.0,
    "employment_expenses": 0.0,
    "other_income": 0.0,
    "donations_made": 0.0,
    "cpf_employee_override": None,
    "spouse_supported": False,
    "spouse_has_disability": False,
    "spouse_income": 0.0,
    "children": 0,
    "children_with_disability": 0,
    "life_insurance_premiums": 0.0,
    "cpf_cash_topup_self": 0.0,
    "cpf_cash_topup_family": 0.0,
    "srs_contribution": 0.0,
    "sa_ra_topup_headroom": None,
    "family_topup_eligible": False,
    "parents": [],
}

HOME = {"living_with_taxpayer": True, "disability": False}
AWAY = {"living_with_taxpayer": False, "disability": False}

# name -> fields that differ from BASE
CASES: dict[str, dict[str, Any]] = {
    "sample-employee": {},
    "ordinary-singapore-employee": {"ya": 2026, "age": 30, "monthly_salary": 6000, "annual_bonus": 0.0},
    "family-two-children-parent": {
        "age": 38,
        "monthly_salary": 9500,
        "annual_bonus": 19000,
        "spouse_supported": True,
        "children": 2,
        "parents": [HOME, AWAY],
    },
    "foreigner-srs": {
        "age": 40,
        "residency": "foreigner",
        "monthly_salary": 11000,
        "annual_bonus": 0.0,
        "life_insurance_premiums": 8000,
        "srs_contribution": 35700,
    },
    "high-income-relief-cap": {
        "age": 40,
        "monthly_salary": 15000,
        "annual_bonus": 6000,
        "spouse_supported": True,
        "spouse_has_disability": True,
        "children": 3,
        "children_with_disability": 3,
        "cpf_cash_topup_self": 8000,
        "cpf_cash_topup_family": 8000,
        "srs_contribution": 15300,
        "family_topup_eligible": True,
    },
    "bonus-cpf-ceiling": {"age": 30, "monthly_salary": 12000, "annual_bonus": 30000},
    "age-58-override": {
        "ya": 2026,
        "age": 58,
        "monthly_salary": 6000,
        "annual_bonus": 0.0,
        "cpf_employee_override": 12000,
    },
    "near-bracket-edge": {"monthly_salary": 7500, "annual_bonus": 18000},
    "zero-income": {"age": 30, "monthly_salary": 0.0, "annual_bonus": 0.0},
    "donations": {"age": 30, "monthly_salary": 9000, "annual_bonus": 0.0, "donations_made": 1000},
    "family-topup-headroom": {"sa_ra_topup_headroom": 2000, "family_topup_eligible": True},
    "disability-age-62": {
        "age": 62,
        "has_disability": True,
        "monthly_salary": 9000,
        "annual_bonus": 0.0,
        "cpf_employee_override": 0,
    },
    "spouse-income-over-limit": {
        "age": 45,
        "monthly_salary": 10000,
        "annual_bonus": 0.0,
        "spouse_supported": True,
        "spouse_income": 9000,
    },
    "foreigner-own-cpf-topup": {
        "residency": "foreigner",
        "monthly_salary": 9000,
        "annual_bonus": 0.0,
        "cpf_employee_override": 5000,
        "cpf_cash_topup_self": 8000,
        "cpf_cash_topup_family": 8000,
        "family_topup_eligible": True,
    },
    # Employee CPF is floored to the whole dollar each month, so these salaries
    # give a non-integer product of salary and rate.
    "cpf-floor-7999-ya2027": {"monthly_salary": 7999, "annual_bonus": 0.0},
    "cpf-floor-3333.33-ya2026": {"ya": 2026, "age": 28, "monthly_salary": 3333.33, "annual_bonus": 0.0},
    "cpf-floor-5555.55-ya2026": {"ya": 2026, "age": 30, "monthly_salary": 5555.55, "annual_bonus": 3333.33},
    "cpf-floor-5555.55-ya2027": {"monthly_salary": 5555.55, "annual_bonus": 0.0},
    "cpf-floor-3333.33-ya2027": {"age": 28, "monthly_salary": 3333.33, "annual_bonus": 1111.11},
    "cpf-floor-age-58-ya2027": {"age": 58, "monthly_salary": 7999, "annual_bonus": 2222.22},
    "spouse-disability-high-income": {
        "age": 45,
        "monthly_salary": 10000,
        "annual_bonus": 0.0,
        "spouse_supported": True,
        "spouse_has_disability": True,
        "spouse_income": 50000,
    },
}

# Output fields that are not money; every other Decimal is emitted as integer cents.
NOT_MONEY = {"marginal_rate", "effective_rate", "tax_saved_per_1000"}


def camel(name: str) -> str:
    return re.sub(r"_([a-z0-9])", lambda m: m.group(1).upper(), name)


def web_value(value: Any, key: str = "") -> Any:
    """Convert engine output to the shape the browser engine returns (money in cents)."""
    if isinstance(value, Decimal):
        if key in NOT_MONEY:
            return int(value) if value == value.to_integral() else float(value)
        cents = value * 100
        assert cents == cents.to_integral(), f"{key}={value} is not a whole number of cents"
        return int(cents)
    if isinstance(value, dict):
        # Keys of "amounts" are action names, not field names.
        return {(k if key == "amounts" else camel(k)): web_value(v, k) for k, v in value.items()}
    if isinstance(value, list):
        return [web_value(v, key) for v in value]
    return value


def camel_parents(parents: list[dict[str, bool]]) -> list[dict[str, bool]]:
    return [{camel(k): v for k, v in p.items()} for p in parents]


def build() -> list[dict[str, Any]]:
    cases = []
    for name, changes in CASES.items():
        raw = {**BASE, **changes}
        profile = Profile.from_dict(raw)
        result = web_value(asdict(calculate(profile)))
        plan_out = web_value(plan(profile, today=TODAY))
        cases.append(
            {
                "name": name,
                "profile": {camel(k): camel_parents(v) if k == "parents" else v for k, v in raw.items()},
                "result": result,
                "plan": plan_out,
            }
        )
    return cases


def render() -> str:
    return json.dumps(build(), indent=2) + "\n"


if __name__ == "__main__":
    OUT.write_text(render(), encoding="utf-8")
    print(f"wrote {len(CASES)} cases to {OUT}")
